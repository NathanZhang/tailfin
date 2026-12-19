import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { CDP_PORT, launchChrome, connectCDP, sleep } from './record-showcase/browser-recorder.mjs';
import { lockFlight, captureFlightFrame } from './record-showcase/flight-capture.mjs';
import { checkFlightTransitions } from './playtest-flight.mjs';

const origin = new URL(process.env.PREVIEW_BASE_URL || 'http://127.0.0.1:4173/');
if (!['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname))
  throw Error('Start a local preview before testing');
const out = resolve(process.env.TAILFIN_REPORT || 'exports/playtest');
mkdirSync(out, { recursive: true });
const profileDir = mkdtempSync(resolve(tmpdir(), 'tailfin-playtest-'));
const chrome = launchChrome({ profileDir, width: 1440, height: 820 });
const errors = [];
const checks = [];
try {
  const cdp = await connectCDP(CDP_PORT);
  const run = (source) => cdp.eval(source);
  cdp.on('Runtime.exceptionThrown', ({ exceptionDetails: e }) =>
    errors.push(e.exception?.description || e.text),
  );
  cdp.on('Runtime.consoleAPICalled', ({ type, args }) => {
    if (type === 'error') errors.push(args.map((a) => a.value ?? a.description).join(' '));
  });
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  const size = (width, height) =>
    cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
  const wait = async (expr, limit = 30000) => {
    const start = Date.now();
    while (Date.now() - start < limit) {
      if (await run(expr)) return;
      await sleep(150);
    }
    throw Error('Timeout ' + expr + ' ' + (await run('document.body.innerText.slice(0,160)')));
  };
  async function snap(name) {
    await sleep(330);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'webp', quality: 94 });
    writeFileSync(resolve(out, name + '.webp'), Buffer.from(data, 'base64'));
    console.log('Captured', name);
    checks.push(name);
  }
  const press = async (code, key, windowsVirtualKeyCode) => {
    for (const type of ['keyDown', 'keyUp'])
      await cdp.send('Input.dispatchKeyEvent', { type, code, key, windowsVirtualKeyCode });
    await sleep(250);
  };
  const esc = () => press('Escape', 'Escape', 27);
  const click = async (selector) => {
    await run('document.querySelector(' + JSON.stringify(selector) + ').click()');
    await sleep(160);
  };
  const tab = async (name) => {
    await run('document.querySelector(\'[data-destination-tab="' + name + '"]\').click()');
    await sleep(270);
    if (name === 'hangar') {
      await wait("!!document.querySelector('.tf-hangar-view img')");
      const widths = await run(`Promise.all(Array.from(
        document.querySelectorAll('.tf-hangar-view img'),
        async img => { await img.decode(); return img.naturalWidth; }
      ))`);
      assert.ok(widths.length >= 2 && widths.every((width) => width === 1280));
    }
  };
  await size(1440, 700);
  // Pin initial copy only in this disposable profile, regardless of the host OS.
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `if(location.origin===${JSON.stringify(origin.origin)} && !localStorage.getItem('tailfin:language')){
      localStorage.setItem('tailfin:language',JSON.stringify('en'));
      localStorage.setItem('tailfin:recent',JSON.stringify([{
        id:'lofoten-islands',name:'Lofoten',region:'NO',lat:68,lon:13,headingDeg:0,recommendedAltM:5000
      }]));
    }`,
  });
  const start = Date.now();
  await cdp.send('Page.navigate', { url: origin.href });
  await wait(
    "window.__STAGE__?.call('getMetrics')?.tileStats && !!document.querySelector('.tf-hotspot')",
    60000,
  );
  const readyMs = Date.now() - start;
  await run('window.s=window.__STAGE__;s.sceneId');
  assert.equal(await run('s.sceneId'), 'tailfin');
  await sleep(3300);
  const stats = await run('s.getStats()');
  console.log(
    'GPU',
    stats.backend,
    'ready ms',
    readyMs,
    'fps',
    stats.fps,
    'p95',
    stats.p95FrameTimeMs,
  );
  assert.match(stats.backend, /WebGPU/);
  const adapter = await run(`(async () => {
    const gpu = await navigator.gpu?.requestAdapter();
    if (!gpu) return null;
    const { vendor, architecture, isFallbackAdapter } = gpu.info;
    return { vendor, architecture, isFallbackAdapter };
  })()`);
  console.log('WebGPU adapter', adapter);
  assert.ok(adapter && !adapter.isFallbackAdapter, 'A hardware WebGPU adapter is required');
  await snap('wide');
  await press('KeyH', 'h', 72);
  assert.ok(await run("!!document.querySelector('.tf-hud')"));
  await snap('instruments');
  await press('KeyH', 'h', 72);
  await press('KeyK', 'k', 75);
  await wait("document.body.innerText.includes('Saved to album')", 10000);
  await esc();
  await wait("!!document.querySelector('dialog[open]')");
  await wait(`!!document.querySelector('.tf-destination-hero img[data-landmark]')?.naturalWidth &&
    Array.from(document.querySelectorAll('.tf-tile img[data-landmark]')).slice(0,4).every(img=>img.naturalWidth)`);
  await snap('destinations');
  await run(`Object.defineProperty(navigator, 'clipboard', {
    configurable: true, value: { writeText: async value => { window.copiedFlyby = value } }
  })`);
  await run(`document.querySelector('[aria-label="Copy flyby link"]').click()`);
  await wait('!!window.copiedFlyby');
  const link = new URL(await run('window.copiedFlyby'));
  assert.equal(link.origin, origin.origin);
  assert.deepEqual([...link.searchParams.keys()], ['flight']);
  assert.match(link.search, /^\?flight=tf:version=1;landmark=[a-z0-9-]+$/);
  assert.equal(link.hash, '');
  await run(`delete navigator.clipboard`);
  const openLanguages = async () => {
    await run(
      `(() => {const trigger=document.querySelector('.tf-language-trigger');trigger.focus();trigger.click()})()`,
    );
    await wait("!!document.querySelector('.tf-language[data-open]')");
  };
  const switchLanguage = async (code) => {
    await openLanguages();
    await run(`document.querySelector('[data-language="${code}"]').click()`);
    await wait(
      `document.documentElement.lang==='${code}'&&!document.querySelector('.tf-language[data-open]')`,
    );
    assert.equal(await run("JSON.parse(localStorage.getItem('tailfin:language'))"), code);
    assert.ok(await run('s===window.__STAGE__ && s.getCanvas()===window.flightCanvas'));
    assert.ok(await run("!!document.querySelector('.tf-dialog[open]')"));
  };
  await run('window.flightCanvas=s.getCanvas();true');
  await openLanguages();
  await press('Home', 'Home', 36);
  assert.equal(await run('document.activeElement.dataset.language'), 'auto');
  await press('ArrowRight', 'ArrowRight', 39);
  assert.equal(await run('document.activeElement.dataset.language'), 'en');
  await snap('languages');
  await esc();
  await wait(
    "!document.querySelector('.tf-language[data-open]')&&!!document.querySelector('.tf-dialog[open]')",
  );
  assert.ok(await run("document.activeElement.matches('.tf-language-trigger')"));
  await switchLanguage('zh-CN');
  await run("document.querySelector('.tf-find input').focus()");
  await cdp.send('Input.insertText', { text: '大棱镜' });
  await wait("document.querySelector('.tf-hero-info h2')?.innerText.includes('黄石')");
  await snap('atlas-zh');
  await click('.tf-storage-trigger');
  await wait("document.querySelector('[data-area=recent] h3').innerText.includes('1')");
  await click('[data-area=recent] button');
  await click('.tf-confirm-clear .tf-circle');
  assert.ok(await run("!!localStorage.getItem('tailfin:recent')"));
  await click('[data-area=recent] button');
  await click('.tf-confirm-clear .tf-link');
  assert.equal(await run("localStorage.getItem('tailfin:recent')"), null);
  assert.equal(await run("document.querySelector('[data-area=recent] strong').innerText"), '0 B');
  await esc();
  await wait(
    "!!document.querySelector('.tf-dialog[open]')&&!document.querySelector('.tf-storage')",
  );
  await switchLanguage('zh-TW');
  assert.equal(await run("document.querySelector('.tf-find input').value"), '大棱镜');
  await run("document.querySelector('.tf-find button[type=button]').click()");
  await tab('flight');
  await switchLanguage('ru');
  assert.equal(
    await run(
      "document.querySelector('[data-destination-tab][aria-selected=true]').dataset.destinationTab",
    ),
    'flight',
  );
  const shortcuts = '.tf-panel button[aria-haspopup=dialog]';
  await run(`document.querySelector('${shortcuts}').focus()`);
  await click(shortcuts);
  await wait("!!document.querySelector('.tf-shortcuts[data-open]')");
  await snap('keyboard-ru');
  await size(320, 640);
  await press('ArrowRight', 'ArrowRight', 39);
  await wait("!!document.querySelector('.tf-shortcuts output')?.offsetWidth");
  assert.ok(
    await run(`[...document.querySelectorAll('.tf-shortcuts .tf-keys')].every(
    list => list.scrollWidth <= list.clientWidth + 1)`),
    'Shortcut labels overflow on mobile',
  );
  await snap('gamepad-ru');
  await size(1440, 700);
  await esc();
  await wait(`document.activeElement.matches('${shortcuts}')`);
  const toggle = "document.querySelector('.tf-toggle [role=switch]')";
  await run(toggle + '.focus()');
  const enabled = await run(toggle + ".getAttribute('aria-checked')");
  await press('Space', ' ', 32);
  assert.notEqual(await run(toggle + ".getAttribute('aria-checked')"), enabled);
  await press('Space', ' ', 32);
  assert.equal(await run(toggle + ".getAttribute('aria-checked')"), enabled);
  const camera = "document.querySelector('.tf-camera-list [data-checked]')";
  await run(camera + '.focus()');
  const startingView = await run(camera + '.innerText');
  await press('ArrowDown', 'ArrowDown', 40);
  assert.notEqual(await run(camera + '.innerText'), startingView);
  await press('ArrowUp', 'ArrowUp', 38);
  assert.equal(await run(camera + '.innerText'), startingView);
  await size(320, 640);
  await snap('flight-ru');
  await switchLanguage('en');
  await tab('atlas');
  await size(390, 844);
  await snap('phone-atlas');
  await size(1440, 700);
  for (const name of ['hangar', 'flight', 'conditions', 'audio', 'graphics', 'album']) {
    await tab(name);
    await snap(name);
  }
  await tab('hangar');
  await size(390, 844);
  await snap('phone');
  await click('[data-airframe="sr22t"] .tf-jet-actions [aria-haspopup=dialog]');
  await wait("!!document.querySelector('.tf-studio[data-open] .tf-primary:enabled')");
  assert.doesNotMatch(await run("document.querySelector('.tf-paint').innerText"), /\d+\s*\/\s*24/);
  await snap('phone-livery');
  await size(1440, 700);
  await click('[data-livery=glacier]');
  await click('.tf-inspect-views button:nth-child(2)');
  await run("document.querySelector('[data-mark=airline] .tf-mark-field input').select()");
  await cdp.send('Input.insertText', { text: 'Western Pacific Airlines!' });
  await wait("document.querySelector('.tf-paint .tf-primary').disabled");
  await run("document.querySelector('[data-mark=airline] .tf-mark-field input').select()");
  await cdp.send('Input.insertText', { text: 'Western Pacific Airlines' });
  await wait("!document.querySelector('.tf-paint .tf-primary').disabled");
  await snap('livery');
  await click('.tf-paint .tf-primary');
  await wait("document.querySelector('[data-airframe=sr22t] img').src.startsWith('data:image/')");
  await click('[data-airframe="c-17"] .tf-jet-actions [aria-haspopup=dialog]');
  await wait("!!document.querySelector('.tf-studio[data-open] .tf-primary:enabled')");
  const marks = () =>
    run(
      "Array.from(document.querySelectorAll('.tf-studio [data-mark] .tf-mark-field input'), input => input.value)",
    );
  const creator = ['FELIX YANG', 'felixpy', 'gofelixpy'];
  assert.deepEqual(await marks(), creator);
  await click('.tf-presets button:first-child');
  assert.deepEqual(await marks(), ['TAILFIN']);
  await click('.tf-presets button:nth-child(2)');
  assert.deepEqual(await marks(), creator);
  await click('.tf-inspect-views button:last-child');
  await snap('tail');
  await esc();
  await wait("!!document.querySelector('.tf-dialog[open]')&&!document.querySelector('.tf-studio')");
  assert.equal(await run("localStorage.getItem('tailfin:finish:v1:c-17')"), null);
  await click('.tf-storage-trigger');
  await wait("document.querySelector('[data-area=photos] h3').innerText.includes('1')");
  await snap('local-storage');
  await click('[data-area=photos] button');
  await wait("!!document.querySelector('.tf-photos button')");
  await click('.tf-photos button');
  assert.ok(await run("!document.querySelector('.tf-share-open')?.getClientRects().length"));
  await click('.tf-photo-actions [aria-haspopup=dialog]');
  await wait("!!document.querySelector('.tf-flyby[data-open]')");
  await snap('share-photo');
  await esc();
  await wait("!!document.querySelector('.tf-photo-data')");
  await tab('atlas');
  await size(1520, 855);
  await esc();
  await wait("!document.querySelector('dialog[open]')");
  await run("s.call('setAircraft','a350-1000')");
  await esc();
  await wait("!!document.querySelector('.tf-dialog[open]')");
  await tab('flight');
  const gearSwitch = '.tf-surfaces [role=switch]';
  await wait(`!!document.querySelector('${gearSwitch}')`);
  await snap('widebody-controls');
  for (const down of [true, false]) {
    await click(gearSwitch);
    assert.equal(await run("s.call('getGearState').down"), down);
    assert.equal(
      await run(`document.querySelector('${gearSwitch}').getAttribute('aria-checked')`),
      String(down),
    );
  }
  await esc();
  await wait("!document.querySelector('dialog[open]')");
  await run("s.call('setQuality','ultra')");
  await run("s.call('setShot',2)");
  await sleep(1400);
  await snap('flight-deck');
  await run("s.call('setShot',4)");
  await sleep(900);
  await snap('chase');
  await run("s.call('overfly','lofoten-islands',7)");
  await run("s.call('setWeather','sky-clear')");
  await sleep(600);
  await run('s.setManualLoop(true)');
  const proof = await lockFlight(cdp, 12400);
  const image = await captureFlightFrame(cdp, proof, 60, {
    width: 1520,
    height: 855,
    format: 'png',
  });
  writeFileSync(resolve(out, 'lofoten.png'), image);
  await run("s.call('endCaptureTake');s.setManualLoop(false)");
  const metrics = await run("s.call('getMetrics')");
  assert.equal(metrics.aircraft, 'a350-1000');
  const transitions = await checkFlightTransitions(cdp, snap);
  await cdp.send('Page.navigate', {
    url: new URL('?flight=tf:version=1;landmark=yellowstone-spring', origin).href,
  });
  await wait(
    `window.__STAGE__?.call('getMetrics')?.cameraMode==='formation' &&
    window.__STAGE__.call('getMetrics').telemetry.locationLabel.includes('Yellowstone')`,
    60000,
  );
  await wait(
    `document.querySelector('.tf-hotspot') && window.__STAGE__.call('getMetrics').tileStats?.detailTilesLoaded > 0`,
  );
  // A moving flight can enqueue a new batch before the last one drains.
  // Verify the shared view at its native zoom without moving past the landmark.
  const sharedProof = await run(`(async () => {
    const stage = window.__STAGE__;
    stage.setManualLoop(true);
    await stage.stepFrame(0);
    return stage.call('prepareCaptureFrame');
  })()`);
  const shared = await run("window.__STAGE__.call('getMetrics')");
  assert.equal(shared.cameraMode, 'formation');
  assert.ok(shared.telemetry.locationLabel.includes('Yellowstone'));
  assert.ok(sharedProof?.imagery && sharedProof.dem && sharedProof.surface);
  assert.equal(shared.tileStats.detailTilesPending, 0);
  assert.equal(shared.tileStats.fallbackActive, false);
  await snap('shared-flyby');
  await run('window.__STAGE__.setManualLoop(false)');
  await esc();
  await wait("!!document.querySelector('.tf-share-open')");
  await run(`Object.defineProperties(navigator, {
    clipboard: {configurable:true,value:{writeText:async value=>{window.sharedValue=value;}}},
    canShare: {configurable:true,value:()=>true},
    share: {configurable:true,value:async payload=>{window.sharedPayload=payload;}}
  });true`);
  await click('.tf-share-open');
  assert.equal(await run("document.querySelectorAll('.tf-flyby-actions button').length"), 2);
  await click('[data-flyby-share]');
  const caption = await run('window.sharedPayload.text');
  const [code, tag] = caption.split('\n');
  assert.match(code, /^tf:version=1;lat=/);
  assert.doesNotMatch(code, /[\s&]/);
  assert.ok(code.includes(';aircraft=' + shared.aircraft + ';'));
  assert.ok(code.includes(';weather=' + shared.weather + ';'));
  assert.equal(tag, '#Tailfin');
  assert.deepEqual(await run('window.sharedPayload'), { text: code + '\n#Tailfin' });
  assert.ok(!code.includes('Western Pacific'));
  assert.equal(await run('typeof window.sharedValue'), 'undefined');
  await run('Object.defineProperty(navigator,"share",{configurable:true,value:undefined});true');
  await click('[data-flyby-share]');
  assert.equal(await run('window.sharedValue'), caption);
  const precise = new URL(origin);
  precise.hash = '';
  precise.search = 'flight=' + code;
  await run('delete navigator.clipboard; delete navigator.share; delete navigator.canShare');
  await click('[data-flyby-import]');
  assert.equal(await run('document.activeElement.id'), 'flight-code');
  await cdp.send('Input.insertText', { text: 'tf:bad' });
  await wait(
    "document.querySelector('[data-flyby-go]').disabled&&document.querySelector('#flight-code').value==='tf:bad'",
  );
  await press('Enter', 'Enter', 13);
  await wait("!!document.querySelector('.tf-flyby [role=alert]')");
  await run(`(() => {
    const field=document.querySelector('#flight-code');
    field.select();
    const clipboardData=new DataTransfer();
    clipboardData.setData('text/plain',window.sharedValue);
    field.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
  })()`);
  await wait("document.activeElement.matches('[data-flyby-go]:enabled')");
  assert.ok(await run("!document.querySelector('#flight-code')"));
  await size(844, 390);
  await wait(
    "innerWidth===844 && document.activeElement.matches('[data-flyby-go]') && document.activeElement.getBoundingClientRect().bottom<=innerHeight",
  );
  await size(1520, 855);
  await snap('import-flyby');
  await click('.tf-flyby-actions .tf-secondary');
  assert.equal(await run('document.activeElement.id'), 'flight-code');
  assert.equal(await run("document.querySelector('#flight-code').value"), caption);
  await click('[data-flyby-go]');
  await wait("!!document.querySelector('.tf-hotspot')");
  const imported = await run("window.__STAGE__.call('getMetrics')");
  assert.equal(imported.cameraMode, shared.cameraMode);
  assert.equal(imported.weather, shared.weather);
  assert.ok(Math.abs(imported.telemetry.lat - shared.telemetry.lat) < 0.02);
  await cdp.send('Page.navigate', { url: precise.href });
  await wait(
    `location.search === ${JSON.stringify(precise.search)} &&
    window.__STAGE__?.call('getMetrics')?.cameraMode === 'formation' &&
    !!document.querySelector('.tf-hotspot')`,
    60000,
  );
  assert.equal(
    await run("document.querySelector('meta[name=referrer]')?.content"),
    'strict-origin',
  );
  assert.equal(await run('location.hash'), '');
  const reopened = await run("window.__STAGE__.call('getMetrics')");
  assert.equal(reopened.aircraft, shared.aircraft);
  assert.equal(reopened.weather, shared.weather);
  assert.ok(Math.abs(reopened.telemetry.lat - shared.telemetry.lat) < 0.02);
  assert.ok(Math.abs(reopened.telemetry.lon - shared.telemetry.lon) < 0.02);
  await esc();
  await tab('hangar');
  await wait("document.querySelector('[data-airframe=sr22t] img').src.startsWith('data:image/')");
  await click('.tf-storage-trigger');
  await wait("!!document.querySelector('[data-area=map] button:enabled')");
  await click('[data-area=map] button');
  await wait("document.querySelector('[data-area=map] strong').innerText==='0 B'");
  assert.match(await run("document.querySelector('[data-area=photos] h3').innerText"), /1/);
  assert.equal(
    await run("JSON.parse(localStorage.getItem('tailfin:finish:v1:sr22t')).livery"),
    'glacier',
  );
  writeFileSync(
    resolve(out, 'report.json'),
    JSON.stringify(
      { readyMs, stats, adapter, checks, errors, proof, sharedProof, metrics, transitions },
      null,
      2,
    ),
  );
  assert.deepEqual(errors, []);
  console.log('All WebGPU checks passed', out);
} finally {
  if (errors.length) console.error(errors.slice(0, 5));
  if (chrome.pid && chrome.exitCode === null && chrome.signalCode === null) {
    const ended = new Promise((resolveExit) => chrome.once('exit', resolveExit));
    chrome.kill('SIGTERM');
    await ended;
  }
  rmSync(profileDir, { recursive: true, force: true, maxRetries: 6 });
}
