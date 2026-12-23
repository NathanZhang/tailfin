import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { desktopFiles } from './release-manifest.mjs';

const [platform, binary] = process.argv.slice(2);
assert(Object.hasOwn(desktopFiles, platform), 'Unknown smoke test target');
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const app = spawn(resolve(binary), ['--serve-only'], {
  cwd: process.env.RUNNER_TEMP,
  stdio: ['ignore', 'inherit', 'inherit'],
  windowsHide: true,
});
const stopped = once(app, 'close');
const signal = AbortSignal.timeout(20_000);
const origin = 'http://127.0.0.1:37269';

async function openHome() {
  while (app.exitCode === null && app.signalCode === null) {
    try {
      const page = await fetch(origin, { signal });
      assert.equal(page.status, 200);
      return await page.text();
    } catch (error) {
      if (error.cause?.code !== 'ECONNREFUSED') throw error;
      await delay(100, undefined, { signal });
    }
  }
  throw new Error('The desktop app exited before serving its first page.');
}

try {
  const html = await Promise.race([openHome(), stopped.then(() => '')]);
  const metadata = html.match(/window\.__TAILFIN_DESKTOP__\s*=\s*(\{[^}]+\})/);
  assert(metadata, 'Missing desktop metadata');
  assert.deepEqual(JSON.parse(metadata[1]), { version, platform });
  const entry = html.match(/src="(\/assets\/[-.\w]+\.js)"/);
  assert(entry, 'Missing production entry point');
  const script = await fetch(origin + entry[1], { signal });
  assert.equal(script.status, 200);
  assert.match(script.headers.get('content-type'), /javascript/);
  assert((await script.text()).length > 0, 'Empty game script');
  const notices = await fetch(origin + '/licenses.txt', { signal });
  assert.equal(notices.status, 200);
  assert.match(await notices.text(), /MIT License/i);
} finally {
  app.kill();
  await stopped;
}
