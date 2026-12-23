#!/usr/bin/env node
import { mkdirSync, mkdtempSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  CDP_PORT,
  applyFrameDirector,
  connectCDP,
  launchChrome,
  renderWatermarkPng,
  sleep,
  waitForStageReady,
} from './record-showcase/browser-recorder.mjs';
import { lockFlight, captureFlightFrame } from './record-showcase/flight-capture.mjs';
import { parseArgs, printHelp } from './record-showcase/cli.mjs';
import { spawnFfmpegEncoder, writePipe } from './record-showcase/ffmpeg-encode.mjs';
import { buildPlan, compilePlanTracks } from './record-showcase/profiles.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(opts.help ? 0 : 1);
  }

  const plan = buildPlan(opts);
  if (
    !Number.isFinite(opts.fps) ||
    opts.fps <= 0 ||
    !Number.isFinite(plan.duration) ||
    plan.duration <= 0
  )
    throw new Error('Duration and frame rate must be positive numbers');
  if (![opts.width, opts.height].every((n) => Number.isInteger(n) && n > 0 && n % 2 === 0))
    throw new Error('H.264 output requires positive even dimensions');
  const fps = Math.max(15, Math.min(120, Math.round(opts.fps)));
  if (!Number.isSafeInteger(Math.round(plan.duration * fps)))
    throw new Error('Invalid total frame count');
  const { totalFrames, instantByFrame, dragTracks, zoomTracks } = compilePlanTracks(plan, fps);
  const outMp4 = opts.outPath || resolve(rootDir, 'exports', `${opts.slug}-${opts.height}p.mp4`);

  if (opts.width * opts.height > 3840 * 2160)
    throw new Error('The Ultra flight profile supports up to 3840 × 2160 pixels');
  mkdirSync(dirname(outMp4), { recursive: true });
  const tmpDir = mkdtempSync(resolve(tmpdir(), 'tailfin-showcase-'));
  const partial = outMp4 + '.' + process.pid + '.partial.mp4';

  const profileDir = resolve(tmpDir, 'chrome-profile');
  const chromeProc = launchChrome({
    profileDir,
    width: opts.width,
    height: opts.height,
  });

  let ffmpegProc = null;

  try {
    const cdp = await connectCDP(CDP_PORT);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: opts.width,
      height: opts.height,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const watermarkPath = opts.handle ? resolve(tmpDir, 'watermark.png') : null;
    if (watermarkPath) {
      await renderWatermarkPng(
        cdp,
        watermarkPath,
        opts.width,
        opts.height,
        opts.handle,
        opts.watermarkPos,
      );
      console.log(`[watermark] Rendered ${opts.handle} (${opts.watermarkPos})`);
    }

    const url = `${opts.baseUrl}/?clean=1&shot=${plan.initialShot}`;
    console.log(
      `[record] ${opts.slug} -> ${opts.width}x${opts.height} @ ${fps}fps (${plan.duration}s = ${totalFrames} frames)`,
    );
    await cdp.send('Page.navigate', { url });
    await waitForStageReady(cdp, opts.slug, 1, 1);
    for (let n = 0; n < 180; n++) {
      if (await cdp.eval("!!window.__STAGE__.call('getMetrics')?.tileStats")) break;
      if (n === 179) throw new Error('Flight controls unavailable');
      await sleep(250);
    }
    await cdp.eval("window.__STAGE__.call('setQuality','ultra')");
    await cdp.eval(`window.__STAGE__.call('setShot', ${Number(plan.initialShot)})`);
    await waitForStageReady(cdp, opts.slug, opts.width, opts.height);
    await sleep(1400);
    await cdp.eval(`window.__STAGE__.setManualLoop(true)`);
    for (let w = 0; w < 12; w++) {
      await cdp.eval(`window.__STAGE__.stepFrame(${1 / fps})`);
    }

    const captureFormat = opts.fast ? { format: 'jpeg', quality: 98 } : { format: 'png' };
    const { proc, done: ffmpegDone } = spawnFfmpegEncoder({
      fps,
      fast: opts.fast,
      watermarkPath,
      outMp4: partial,
      width: opts.width,
      height: opts.height,
    });
    ffmpegProc = proc;
    void ffmpegDone.catch(() => {});

    const centerX = opts.width * 0.5;
    const centerY = opts.height * 0.5;
    const tStart = Date.now();

    let proof;
    for (let f = 0; f < totalFrames; f++) {
      const cues = instantByFrame.get(f) ?? [];
      const cut =
        f === 0 ||
        cues.some(
          (c) =>
            c.shot !== undefined ||
            c.spanMeters !== undefined ||
            ['overfly', 'teleportToLocation', 'setRegion', 'setAircraft', 'reset'].includes(c.call),
        );
      if (cut) await cdp.eval("window.__STAGE__.call('endCaptureTake')");
      await applyFrameDirector(cdp, {
        frame: f,
        instantByFrame,
        dragTracks,
        zoomTracks,
        centerX,
        centerY,
      });

      if (cut)
        proof = await lockFlight(
          cdp,
          cues.find((c) => c.spanMeters !== undefined)?.spanMeters ?? 24000,
        );
      const picture = await captureFlightFrame(cdp, proof, fps, {
        format: captureFormat.format,
        width: opts.width,
        height: opts.height,
      });
      await writePipe(ffmpegProc.stdin, picture);

      if ((f + 1) % (fps * 3) === 0 || f + 1 === totalFrames) {
        const elapsedSec = ((Date.now() - tStart) / 1000).toFixed(1);
        console.log(`[render] ${f + 1}/${totalFrames} frames (${elapsedSec}s elapsed)`);
      }
    }

    await cdp.eval("window.__STAGE__.call('endCaptureTake')");
    ffmpegProc.stdin.end();
    await ffmpegDone;
    renameSync(partial, outMp4);

    const sizeMb = (statSync(outMp4).size / (1024 * 1024)).toFixed(2);
    console.log(`[done] Saved ${outMp4} (${sizeMb} MB, ${totalFrames} frames @ ${fps}fps)`);
  } finally {
    if (ffmpegProc?.pid && ffmpegProc.exitCode === null && ffmpegProc.signalCode === null) {
      const closed = new Promise((resolveExit) => ffmpegProc.once('close', resolveExit));
      ffmpegProc.kill('SIGKILL');
      await closed;
    }
    if (chromeProc.pid && chromeProc.exitCode === null && chromeProc.signalCode === null) {
      const closed = new Promise((resolveExit) => chromeProc.once('exit', resolveExit));
      chromeProc.kill('SIGKILL');
      await closed;
    }
    rmSync(partial, { force: true });
    rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5 });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
