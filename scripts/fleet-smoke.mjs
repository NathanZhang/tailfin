#!/usr/bin/env node
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { access, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { catalogModule } from './catalog-module.mjs';
import { launchChrome, connectCDP, CHROME_BIN } from './record-showcase/browser-recorder.mjs';

if (process.argv.includes('--help')) {
  console.log(
    'Run from the Tailfin root after pnpm build and pnpm preview.\n' +
      'pnpm playtest:fleet [http://127.0.0.1:4173/]\n' +
      'Uses CHROME_BIN and PREVIEW_BASE_URL when set. Tests every registered aircraft and camera.',
  );
  process.exit(0);
}

const base = new URL(process.argv[2] ?? process.env.PREVIEW_BASE_URL ?? 'http://127.0.0.1:4173/');
assert(
  ['http:', 'https:'].includes(base.protocol) &&
    ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) &&
    !base.username &&
    !base.password &&
    !base.search &&
    !base.hash,
  'Supply a local Tailfin preview URL without a query, credentials or fragment.',
);

const {
  module: { FLEET, DEFAULT_AIRCRAFT, supportsCamera, vehicleSpec, riders, resolveRider },
} = await catalogModule(process.cwd(), 'config/fleet.catalog.ts');
const {
  module: { CAMERA_SHOTS, ASSET_BASE },
} = await catalogModule(process.cwd(), 'config/constants.ts');
await access(CHROME_BIN);
const ids = Object.keys(FLEET);
assert(ids.length > 0 && CAMERA_SHOTS.length > 0, 'Fleet or camera catalog is empty.');
assert.equal(new Set(CAMERA_SHOTS.map((s) => s.id)).size, CAMERA_SHOTS.length, 'Duplicate shot ID');

async function waitFor(check, label, ms = 15000) {
  const end = Date.now() + ms;
  do {
    const value = await check();
    if (value) return value;
    await delay(125);
  } while (Date.now() < end);
  throw Error('Timeout waiting for ' + label);
}

async function activePort(dir, chrome) {
  return waitFor(async () => {
    if (chrome.exitCode !== null || chrome.signalCode) throw Error('Chrome exited during startup');
    try {
      const contents = await readFile(join(dir, 'DevToolsActivePort'), 'utf8');
      const port = Number(contents.split('\n')[0]);
      if (Number.isInteger(port) && port > 0 && port < 65536) return port;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }, 'Chrome');
}

async function checkMedia(run) {
  const files = await readdir('public' + ASSET_BASE, { recursive: true, withFileTypes: true });
  const paths = files
    .filter((file) => file.isFile() && /\.(webp|mp3|glb|txt)$/i.test(file.name))
    .map((file) => join(file.parentPath, file.name).replaceAll('\\', '/').slice('public/'.length));
  const failed = await run(`(async () => {
    const decoder = new OfflineAudioContext(1, 1, 44100);
    const failed = [];
    for (const file of ${JSON.stringify(paths)}) {
      try {
        const response = await fetch(new URL(file, document.baseURI));
        if (!response.ok || response.headers.get('Content-Type')?.startsWith('text/html')) throw Error('unavailable');
        if (file.endsWith('.webp')) (await createImageBitmap(await response.blob())).close();
        if (file.endsWith('.mp3')) await decoder.decodeAudioData(await response.arrayBuffer());
      } catch (error) {
        failed.push(file + ' ' + error.message);
      }
    }
    return failed;
  })()`);
  assert.deepEqual(failed, [], 'Preview assets missing or not decodable: ' + failed.join(', '));
  console.log('PASS', paths.length, 'local assets, including image and audio decoding');
}

async function checkBacklight(run) {
  await waitFor(() => run("!!window.__STAGE__.call('getAircraftAction')"), 'backlit model');
  const sample = await run(`(async () => {
    const stage = window.__STAGE__;
    stage.setManualLoop(true);
    stage.call('setTimeOfDay',12,135);
    await stage.stepFrame(1/60);
    stage.call('setLayerVisible','clouds', false);
    const canvas = document.createElement('canvas');
    canvas.width=480;
    canvas.height=270;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    async function pixels(visible) {
      stage.call('setLayerVisible','aircraft',visible);
      await stage.stepFrame(0);
      const presented = stage.stepFrame(0);
      ctx.drawImage(stage.getCanvas(),0,0,480,270);
      await presented;
      return ctx.getImageData(60,32,360,210).data;
    }
    try {
      const background = await pixels(false);
      const frame = await pixels(true);
      let count = 0, dark = 0;
      for(let i=0; i<frame.length; i+=4) {
        const r=frame[i], g=frame[i+1], b=frame[i+2];
        const delta = Math.abs(r-background[i])+Math.abs(g-background[i+1])+Math.abs(b-background[i+2]);
        if(delta<42)continue;
        count++;
        if(0.2126*r+0.7152*g+0.0722*b<18)dark++;
      }
      return {count,dark};
    } finally {
      stage.call('setLayerVisible','aircraft',true);
      stage.call('setLayerVisible','clouds',true);
      stage.setManualLoop(false);
    }
  })()`);
  assert(sample.count > 2400, 'Backlit silhouette is missing. Sampled ' + sample.count + ' pixels');
  const fraction = sample.dark / sample.count;
  assert(
    fraction < 0.25,
    'Lost shadow detail across ' + Math.round(fraction * 100) + '% of the backlit subject',
  );
  console.log(
    'PASS backlight',
    sample.count,
    'subject pixels,',
    Math.round(fraction * 100) + '% in deep shadow',
  );
}

async function inspect(cdp) {
  const run = (source) => cdp.eval(source);
  const errors = [];
  cdp.on('Runtime.exceptionThrown', ({ exceptionDetails }) => {
    errors.push(exceptionDetails.exception?.description || exceptionDetails.text);
  });
  cdp.on('Runtime.consoleAPICalled', ({ type, args }) => {
    if (type === 'error') errors.push(args.map((a) => a.value ?? a.description).join(' '));
  });
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  const requested = new Set();
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  cdp.on('Network.requestWillBeSent', ({ request }) => {
    const { origin, pathname } = new URL(request.url);
    const prefix = new URL(ASSET_BASE.slice(1) + '/', base).pathname;
    if (origin === base.origin && pathname.startsWith(prefix))
      requested.add(pathname.slice(prefix.length));
  });
  const aircraftFiles = (id, choice) => {
    const { model, textures } = FLEET[id].assets;
    const rider = resolveRider(id, choice);
    return [model, ...Object.values(textures), ...(rider ? [riders[rider].assets.model] : [])];
  };
  function checkStartup(id, choice) {
    const available = [
      ...new Set([
        ...ids.flatMap((key) => aircraftFiles(key, null)),
        ...Object.values(riders).map((r) => r.assets.model),
      ]),
    ];
    assert.deepEqual(
      available.filter((name) => requested.has(name)).toSorted(),
      [...new Set(aircraftFiles(id, choice))].toSorted(),
      'Unexpected startup assets for ' +
        id +
        '. Requested ' +
        available.filter((name) => requested.has(name)).join(', '),
    );
    console.log('PASS', id, 'direct startup, only selected aircraft assets');
  }
  const navigation = await cdp.send('Page.navigate', { url: base.href });
  if (navigation.errorText) throw Error('Preview unavailable. ' + navigation.errorText);
  await waitFor(
    () =>
      run(
        "window.__STAGE__?.sceneId === 'tailfin' && !!window.__STAGE__?.call('getMetrics')?.tileStats && !!document.querySelector('.tf-hotspot')",
      ),
    'Tailfin runtime',
    75000,
  );
  assert.equal(
    await run('location.origin'),
    base.origin,
    'Preview redirected to a different origin',
  );
  const start = await run("window.__STAGE__.call('getMetrics')");
  assert(start.isWebGPU, 'The scene did not start on WebGPU.');
  assert.equal(start.aircraft, DEFAULT_AIRCRAFT, 'Incorrect default aircraft');
  checkStartup(start.aircraft);
  await run('window.__STAGE__.setControlsOpen(true)');
  await waitFor(
    () => run("!!document.querySelector('[data-destination-tab=hangar]')"),
    'flight menu',
  );
  await run("document.querySelector('[data-destination-tab=hangar]').click()");
  await waitFor(() => run("!!document.querySelector('[data-airframe]')"), 'hangar');
  const cards = await run(
    "Array.from(document.querySelectorAll('[data-airframe]'), n => n.dataset.airframe)",
  );
  assert.deepEqual(
    cards.toSorted(),
    ids.toSorted(),
    'Opened build and local aircraft catalog disagree.',
  );
  await run('window.__STAGE__.setControlsOpen(false)');
  await waitFor(() => run("!document.querySelector('dialog[open]')"), 'flight menu to close');
  await run('window.__STAGE__.setManualLoop(true)');

  async function check(id, shots) {
    const before = await run("window.__STAGE__.call('getMetrics').aircraft");
    try {
      await run("window.__STAGE__.call('setAircraft'," + JSON.stringify(id) + ')');
      for (const { id: shot, mode } of shots) {
        const state = await run(`(async()=>{
          const stage = window.__STAGE__;
          await stage.call('setShot', ${JSON.stringify(shot)});
          await stage.stepFrame(1/60);
          const m = stage.call('getMetrics');
          const t = m.telemetry;
          const canvas = stage.getCanvas();
          return {
            id: m.aircraft, mode: m.cameraMode,
            finite: [t.posX,t.posY,t.posZ,t.headingDeg,t.rollDeg,t.pitchDeg,t.tasKt].every(Number.isFinite),
            ready: m.isWebGPU && canvas?.isConnected && canvas.width>0 && canvas.height>0
          };
        })()`);
        assert.deepEqual(
          state,
          { id, mode, finite: true, ready: true },
          'Unexpected state for ' + id + ' / ' + mode + ' ' + JSON.stringify(state),
        );
      }
      console.log('PASS', id, shots.length, 'camera checks');
      const action = FLEET[id].action;
      if (!action) {
        assert.equal(await run("window.__STAGE__.call('getAircraftAction')"), null);
        assert.equal(await run("window.__STAGE__.call('triggerAircraftAction')"), false);
        return;
      }
      const result = await run(`(async()=>{
        const stage=window.__STAGE__;
        const state=()=>stage.call('getAircraftAction');
        stage.call('setAutopilot',true);
        stage.call('setActionCamera',true);
        const started=stage.call('triggerAircraftAction');
        await stage.stepFrame(1/60);
        const active=state();
        const repeated=stage.call('triggerAircraftAction');
        await stage.stepFrame(0);
        const paused=state();
        stage.call('setShot',${JSON.stringify(shots[0].id)});
        await stage.stepFrame(1/60);
        return {started,active,repeated,paused,override:state()};
      })()`);
      assert.equal(result.started, true);
      assert.equal(result.repeated, false);
      assert.equal(result.active.following, vehicleSpec(id)?.primary?.follow ?? true);
      assert(result.active.busy && result.active.elapsedSeconds > 0);
      assert.deepEqual(result.paused, result.active);
      assert(!result.override.following && result.override.busy);
      assert(result.override.elapsedSeconds > result.active.elapsedSeconds);
      console.log('PASS', id, action, 'trigger, lockout, pause and camera override');
    } catch (error) {
      const after = await run("window.__STAGE__?.call('getMetrics')?.aircraft").catch(
        () => undefined,
      );
      const reason = String(error.message).split('\n')[0];
      errors.push([id, reason, 'selection ' + before + ' -> ' + after].join(' | '));
    }
  }
  let pairs = 0;
  for (const id of ids) {
    const shots = CAMERA_SHOTS.filter(({ mode }) => supportsCamera(id, mode));
    await check(id, shots);
    pairs += shots.length;
  }
  await check(start.aircraft, [CAMERA_SHOTS[0]]);
  const trial = await run(`(async () => {
    const s = window.__STAGE__;
    const {lat,lon}= s.call('getTelemetry');
    const gate = {lat, lon, radiusM:100};
    s.call('startCourse',{gates:[gate],limitSeconds:10});
    await s.stepFrame(0);
    const paused = s.call('getActivity');
    await s.stepFrame(1/60);
    const reached = s.call('getActivity');
    s.call('endActivity');
    return [paused.phase, paused.elapsedSeconds, reached.phase, reached.completed, s.call('getActivity').phase];
  })()`);
  assert.deepEqual(trial, ['running', 0, 'completed', 1, 'free']);
  console.log('PASS timed course, pause, completion and free flight');
  await run('window.__STAGE__.setManualLoop(false)');
  const direct = new Set([
    ids.find((id) => id !== DEFAULT_AIRCRAFT),
    ...ids.filter((id) => vehicleSpec(id)),
  ]);
  async function checkSharedView(other, choice) {
    requested.clear();
    const url = new URL(base);
    url.search =
      '?flight=tf:version=1;lat=68;lon=13;alt=6100;hdg=90;aircraft=' +
      other +
      (choice === null ? ';rider=-' : '') +
      ';shot=1;weather=sky-clear;cloud=0.3;sunEl=20;sunAz=120' +
      ';yaw=2.18;pitch=-1.04;zoom=0.24;panX=-0.09;panY=0.04';
    await cdp.send('Page.navigate', { url: url.href });
    await waitFor(
      () =>
        run(
          'location.href === ' +
            JSON.stringify(url.href) +
            " && document.readyState === 'complete'",
        ),
      'shared page',
    );
    await waitFor(
      () =>
        run(
          "window.__STAGE__?.call('getMetrics')?.aircraft === " +
            JSON.stringify(other) +
            " && !!document.querySelector('.tf-hotspot')",
        ),
      'direct flyby into ' + other,
      75000,
    );
    checkStartup(other, choice);
    assert.equal(
      await run("window.__STAGE__.call('getRider'," + JSON.stringify(other) + ')'),
      resolveRider(other, choice),
    );
    const shot = () => run("window.__STAGE__.call('getView')");
    assert.deepEqual(await shot(), {
      yaw: 2.18,
      pitch: -1.04,
      zoom: 0.24,
      pan: { x: -0.09, y: 0.04 },
    });
    await run("window.__STAGE__.call('setShot',1)");
    assert.deepEqual(await shot(), { yaw: 0, pitch: 0, zoom: 1 });
    const geo = await run("window.__STAGE__.call('getTelemetry')");
    assert(
      Math.abs(geo.lat - 68) < 0.05 && Math.abs(geo.lon - 13) < 0.05,
      'Direct flyby missed its coordinates',
    );
    if (other === 'vesper' && choice === undefined) await checkBacklight(run);
  }
  for (const other of direct) {
    if (!other) continue;
    if (resolveRider(other, undefined)) await checkSharedView(other, null);
    await checkSharedView(other);
  }
  await checkMedia(run);
  await delay(350);
  if (errors.length) throw Error([...new Set(errors)].join('\n'));
  console.log('OK', ids.length, 'aircraft,', pairs, 'model/camera pairs, return to default.');
}

const profileDir = await mkdtemp(join(tmpdir(), 'tailfin-fleet-smoke-'));
let chrome;
try {
  chrome = launchChrome({ profileDir, cdpPort: 0, width: 1440, height: 820 });
  await once(chrome, 'spawn');
  const port = await activePort(profileDir, chrome);
  await inspect(await connectCDP(port));
} catch (error) {
  console.error('FAIL', error.message);
  process.exitCode = 1;
} finally {
  if (chrome?.pid && chrome.exitCode === null && chrome.signalCode === null) {
    const ended = once(chrome, 'exit');
    const timeout = setTimeout(() => chrome.kill('SIGKILL'), 5000);
    chrome.kill('SIGTERM');
    await ended;
    clearTimeout(timeout);
  }
  await rm(profileDir, { recursive: true, force: true, maxRetries: 6 });
}
