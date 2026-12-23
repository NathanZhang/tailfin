#!/usr/bin/env node
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CDP_PORT, connectCDP, launchChrome, sleep } from './record-showcase/browser-recorder.mjs';

if (process.argv.includes('--help')) {
  console.log(
    'Run pnpm build and pnpm preview, then pnpm playtest:clouds [balanced|high|ultra|performance]. Uses CHROME_BIN and PREVIEW_BASE_URL.',
  );
  process.exit(0);
}
const quality = process.argv[2] ?? 'high';
assert(['performance', 'balanced', 'high', 'ultra'].includes(quality));
const base = new URL(process.env.PREVIEW_BASE_URL || 'http://127.0.0.1:4173/');
assert(
  ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) && base.protocol === 'http:',
  'Use a local preview',
);

async function setup() {
  const s = window.__STAGE__;
  s.setManualLoop(true);
  s.setHudVisible(false);
  s.setControlsOpen(false);
  await s.call('setAircraft', 'a350-1000');
  s.call('setAutopilot', true);
  s.call('setTimeOfDay', 21, 228);
  window.advance = async (count, dt = 0) => {
    for (let i = 0; i < count; i++) await s.stepFrame(dt);
  };
  window.start = async (weather, pitch, visible, altitude = 7950) => {
    s.call('setWeather', weather);
    s.call('setCloudCoverage', 0.67);
    s.call('setShot', 1);
    s.call('teleportToLocation', {
      lat: 68,
      lon: 13,
      headingDeg: 90,
      label: 'Lofoten',
      recommendedAltM: altitude,
      view: { yaw: 0.42, pitch, zoom: 1 },
      exactAltitude: true,
    });
    s.call('setLayerVisible', 'aircraft', visible);
    await advance(41);
  };
  window.readGray = async (png) => {
    const image = await createImageBitmap(
      await (await fetch('data:image/png;base64,' + png)).blob(),
    );
    const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
    context.drawImage(image, 0, 0);
    const data = context.getImageData(0, 0, image.width, image.height).data;
    image.close();
    return Array.from(
      { length: data.length / 4 },
      (_, i) => (data[i * 4] * 54 + data[i * 4 + 1] * 183 + data[i * 4 + 2] * 19) / 256,
    );
  };
  return s.getStats().backend;
}

async function timeClouds() {
  const renderer = window.__STAGE__.getRenderer();
  const device = renderer.backend.device;
  if (!device.features.has('timestamp-query')) return 'GPU timestamps unavailable';
  const frames = 64;
  const queries = device.createQuerySet({ type: 'timestamp', count: frames * 3 });
  const size = frames * 3 * 8;
  const output = device.createBuffer({
    size,
    usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
  });
  const read = device.createBuffer({
    size,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  const proto = GPUCommandEncoder.prototype;
  const original = proto.beginRenderPass;
  let index = 0;
  try {
    proto.beginRenderPass = function (descriptor) {
      const name = renderer.getRenderTarget()?.texture?.name;
      const slot =
        name === 'output'
          ? 0
          : name === 'VolumetricClouds.rawColor'
            ? 1
            : name?.startsWith('VolumetricClouds.accum')
              ? 2
              : -1;
      if (slot < 0) return original.call(this, descriptor);
      const at = index * 3 + slot;
      return original.call(this, {
        ...descriptor,
        timestampWrites: { querySet: queries, endOfPassWriteIndex: at },
      });
    };
    for (; index < frames; index++) await advance(1, 1 / 60);
    const encoder = device.createCommandEncoder();
    encoder.resolveQuerySet(queries, 0, frames * 3, output, 0);
    encoder.copyBufferToBuffer(output, 0, read, 0, size);
    device.queue.submit([encoder.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const time = new BigUint64Array(read.getMappedRange());
    const ms = Array.from({ length: frames }, (_, i) => {
      const scene = time[i * 3];
      const march = time[i * 3 + 1];
      const resolve = time[i * 3 + 2];
      if (!scene || march <= scene || (resolve && resolve < march))
        throw Error('Invalid cloud pass timing at frame ' + i);
      return Number((resolve || march) - scene) / 1e6;
    }).toSorted((a, b) => a - b);
    return { medianMs: ms[frames / 2], p95Ms: ms[Math.floor(frames * 0.95)] };
  } finally {
    proto.beginRenderPass = original;
    read.destroy();
    output.destroy();
    queries.destroy();
  }
}

const profileDir = await mkdtemp(join(tmpdir(), 'tailfin-clouds-'));
const chrome = launchChrome({ profileDir, width: 1440, height: 810 });
const delta = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;
try {
  const cdp = await connectCDP(CDP_PORT);
  const run = (expression) => cdp.eval(expression);
  const errors = [];
  cdp.on('Runtime.exceptionThrown', ({ exceptionDetails: e }) =>
    errors.push(e.exception?.description || e.text),
  );
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Network.setBlockedURLs', { urls: ['https://*'] });
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 810,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await cdp.send('Page.navigate', { url: base.href });
  const deadline = Date.now() + 60000;
  while (!(await run("!!window.__STAGE__?.call('getMetrics')?.tileStats"))) {
    assert(Date.now() < deadline, 'Preview failed to load');
    await sleep(150);
  }
  assert.match(await run('(' + setup.toString() + ')()'), /WebGPU/);
  const sample = async (x, y, width, height) => {
    const { data } = await cdp.send('Page.captureScreenshot', {
      format: 'png',
      clip: { x, y, width, height, scale: 1 },
    });
    return run('readGray(' + JSON.stringify(data) + ')');
  };
  async function orbit(hidden) {
    await run("start('golden-cumulus',.32," + !hidden + ')');
    const mouse = (type, i, buttons) =>
      cdp.send('Input.dispatchMouseEvent', {
        type,
        button: 'left',
        buttons,
        clickCount: 1,
        x: 750 + 3 * i,
        y: 420 + 0.6 * i,
      });
    const wing = () => sample(422, 410, 256, 128);
    await mouse('mousePressed', 0, 1);
    for (let i = 1; i < 24; i++) {
      await mouse('mouseMoved', i, 1);
      await run('advance(1)');
    }
    const before = await wing();
    if (hidden) await run("window.__STAGE__.call('setLayerVisible','aircraft',true)");
    await mouse('mouseMoved', 24, 1);
    await run('advance(1)');
    const after = await wing();
    await mouse('mouseReleased', 24, 0);
    return { before, after };
  }
  for (const preset of ['balanced', 'ultra']) {
    await run("window.__STAGE__.call('setQuality'," + JSON.stringify(preset) + ')');
    const frames = preset === 'ultra' ? 16 : 8;
    await run("start('golden-cumulus',.17,true)");
    const cloud = () => sample(260, 340, 160, 145);
    let last = await cloud();
    assert(Math.max(...last) - Math.min(...last) > 60, 'Cloud sample is blank');
    const right = await sample(1170, 418, 176, 144);
    assert(
      Math.max(...right) - Math.min(...right) > 55,
      'Cloud reconstruction is blank on the right',
    );
    let noise = 0;
    for (let i = 0; i < frames; i++) {
      await run('advance(1)');
      const frame = await cloud();
      noise += delta(last, frame) / frames;
      last = frame;
    }
    const normal = await orbit(false);
    const reveal = await orbit(true);
    const ghost = delta(normal.after, reveal.after);
    console.log(preset, 'mean absolute luma delta (0–255)', { noise, ghost });
    assert(delta(normal.before, reveal.before) > 5, 'Aircraft did not cover the probe');
    assert(delta(normal.before, normal.after) > 1, 'Camera did not move');
    assert(noise < 1 && ghost < 0.55, 'Unstable clouds or a trailing wing silhouette');
  }
  await run("window.__STAGE__.call('setQuality'," + JSON.stringify(quality) + ')');
  for (const [weather, pitch, alt] of [
    ['golden-cumulus', 0.17, 7950],
    ['overcast-rain', 0.34, 10400],
    ['thunderstorm', 0.01, 9200],
    ['imc-storm', 0, 6500],
  ]) {
    await run('start(' + JSON.stringify(weather) + ',' + pitch + ',true,' + alt + ')');
    await run('advance(23,1/60)');
    console.log(quality, weather, await run('(' + timeClouds.toString() + ')()'));
  }
  assert.deepEqual(errors, []);
  cdp.ws.close();
} finally {
  if (chrome.exitCode === null && !chrome.signalCode) {
    const closed = once(chrome, 'exit');
    chrome.kill();
    await closed;
  }
  await rm(profileDir, { recursive: true, force: true, maxRetries: 3 });
}
