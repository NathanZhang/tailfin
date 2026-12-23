import { airframeLayers, dropletTexture } from './airframe';
import type { AirframeMix } from './listener-mix';
import type { FlightTelemetry } from '@/contracts';

export const MASTER_VOLUME = 0.66;
export const PARAM_UPDATE_INTERVAL_SEC = 0.045;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function createSeamlessNoiseBuffer(
  ctx: AudioContext,
  durationSeconds: number,
  color: 'white' | 'pink' | 'brown',
): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSeconds));
  const fadeSamples = Math.min(Math.floor(sampleRate * 0.55), Math.floor(length * 0.15));
  const rawLength = length + fadeSamples;
  const buffer = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch += 1) {
    const raw = new Float32Array(rawLength);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    let lastBrown = 0;

    for (let i = 0; i < rawLength; i += 1) {
      const white = Math.random() * 2 - 1;
      if (color === 'white') {
        raw[i] = white * 0.5;
      } else if (color === 'pink') {
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.969 * b2 + white * 0.153852;
        b3 = 0.8665 * b3 + white * 0.3104856;
        b4 = 0.55 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.075;
        b6 = white * 0.115926;
      } else {
        lastBrown = (lastBrown + 0.02 * white) / 1.02;
        raw[i] = lastBrown * 2.5;
      }
    }

    const out = buffer.getChannelData(ch);
    for (let i = 0; i < length; i += 1) {
      if (i < fadeSamples) {
        const t = i / fadeSamples;
        const fadeIn = Math.sin(t * Math.PI * 0.5);
        const fadeOut = Math.cos(t * Math.PI * 0.5);
        out[i] = (raw[i] ?? 0) * fadeIn + (raw[length + i] ?? 0) * fadeOut;
      } else {
        out[i] = raw[i] ?? 0;
      }
    }
  }

  return buffer;
}

function createSoftClipCurve(drive = 2.2): Float32Array<ArrayBuffer> {
  const samples = 512;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i += 1) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(x * drive);
  }
  return curve;
}

export interface AudioGraph {
  readonly ctx: AudioContext;
  readonly output: DynamicsCompressorNode;
  readonly airframe: ReturnType<typeof airframeLayers>;
  readonly masterGain: GainNode;
  readonly compressor: DynamicsCompressorNode;
  readonly isolationFilter: BiquadFilterNode;
  readonly cabinResonance: BiquadFilterNode;
  readonly crankOsc: OscillatorNode;
  readonly firingOsc: OscillatorNode;
  readonly harmonicOsc: OscillatorNode;
  readonly propLfo: OscillatorNode;
  readonly propPulseGain: GainNode;
  readonly engineToneFilter: BiquadFilterNode;
  readonly engineGain: GainNode;
  readonly turboFilter: BiquadFilterNode;
  readonly turboGain: GainNode;
  readonly windFilter: BiquadFilterNode;
  readonly windGain: GainNode;
  readonly cloudFilter: BiquadFilterNode;
  readonly cloudGain: GainNode;
  readonly rainFilter: BiquadFilterNode;
  readonly rainGain: GainNode;
  readonly stallOsc1: OscillatorNode;
  readonly stallOsc2: OscillatorNode;
  readonly stallGain: GainNode;
  readonly avionicsFanOsc: OscillatorNode;
  readonly avionicsFanGain: GainNode;
  readonly brownBuffer: AudioBuffer;
  readonly pinkBuffer: AudioBuffer;
  readonly whiteBuffer: AudioBuffer;
  readonly softClipCurve: Float32Array<ArrayBuffer>;
  readonly sources: AudioScheduledSourceNode[];
}

export function prepareEngineAudio() {
  const AudioCtor = getAudioContextCtor();
  if (!AudioCtor) return null;
  let ctx: AudioContext | undefined;
  try {
    ctx = new AudioCtor();
    if (ctx.state === 'running') void ctx.suspend().catch(() => {});
    return {
      ctx,
      pinkBuffer: createSeamlessNoiseBuffer(ctx, 10, 'pink'),
      brownBuffer: createSeamlessNoiseBuffer(ctx, 10, 'brown'),
      whiteBuffer: createSeamlessNoiseBuffer(ctx, 8, 'white'),
      droplets: dropletTexture(ctx),
    };
  } catch {
    void ctx?.close().catch(() => {});
    return null;
  }
}

export function createAudioGraph(
  prepared: ReturnType<typeof prepareEngineAudio>,
): AudioGraph | null {
  if (!prepared) return null;
  const { ctx, pinkBuffer, brownBuffer, whiteBuffer, droplets } = prepared;
  try {
    const now = ctx.currentTime;
    const softClipCurve = createSoftClipCurve(2.2);
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -13;
    compressor.knee.value = 18;
    compressor.ratio.value = 3.2;
    compressor.attack.value = 0.008;
    compressor.release.value = 0.22;

    const airShelf = ctx.createBiquadFilter();
    airShelf.type = 'highshelf';
    airShelf.frequency.value = 5800;
    airShelf.gain.value = -4.2;

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);

    const output = ctx.createDynamicsCompressor();
    output.threshold.value = -4;
    output.knee.value = 4;
    output.ratio.value = 18;
    output.attack.value = 0.003;
    output.release.value = 0.16;
    compressor.connect(airShelf).connect(masterGain).connect(output).connect(ctx.destination);

    const isolationFilter = ctx.createBiquadFilter();
    isolationFilter.type = 'lowpass';
    isolationFilter.frequency.setValueAtTime(3600, now);
    isolationFilter.Q.value = 0.72;

    const cabinResonance = ctx.createBiquadFilter();
    cabinResonance.type = 'peaking';
    cabinResonance.frequency.value = 108;
    cabinResonance.Q.value = 1.4;
    cabinResonance.gain.setValueAtTime(0, now);

    isolationFilter.connect(cabinResonance).connect(compressor);

    const sources: AudioScheduledSourceNode[] = [];

    const engineSummer = ctx.createGain();
    engineSummer.gain.value = 0.7;

    const crankOsc = ctx.createOscillator();
    crankOsc.type = 'triangle';
    crankOsc.frequency.setValueAtTime(41.6, now);
    const crankGain = ctx.createGain();
    crankGain.gain.value = 0.42;
    crankOsc.connect(crankGain).connect(engineSummer);

    const firingOsc = ctx.createOscillator();
    firingOsc.setPeriodicWave(
      ctx.createPeriodicWave(
        new Float32Array(12),
        new Float32Array([0, 1, 0.29, 0.34, 0.26, 0.18, 0.083, 0.13, 0.046, 0.027, 0.04, 0.02]),
      ),
    );
    firingOsc.frequency.setValueAtTime(125, now);
    const firingGain = ctx.createGain();
    firingGain.gain.value = 0.38;
    firingOsc.connect(firingGain).connect(engineSummer);

    const harmonicOsc = ctx.createOscillator();
    harmonicOsc.type = 'triangle';
    harmonicOsc.frequency.setValueAtTime(251.5, now);
    const harmonicGain = ctx.createGain();
    harmonicGain.gain.value = 0.16;
    harmonicOsc.connect(harmonicGain).connect(engineSummer);

    const propPulseGain = ctx.createGain();
    propPulseGain.gain.setValueAtTime(0.84, now);
    const propLfo = ctx.createOscillator();
    propLfo.type = 'sine';
    propLfo.frequency.setValueAtTime(41.6, now);
    const propLfoDepth = ctx.createGain();
    propLfoDepth.gain.value = 0.16;
    propLfo.connect(propLfoDepth).connect(propPulseGain.gain);

    const engineShaper = ctx.createWaveShaper();
    engineShaper.curve = softClipCurve;

    const engineToneFilter = ctx.createBiquadFilter();
    engineToneFilter.type = 'lowpass';
    engineToneFilter.frequency.setValueAtTime(920, now);
    engineToneFilter.Q.value = 1.1;

    const engineGain = ctx.createGain();
    engineGain.gain.setValueAtTime(0.0, now);

    engineSummer
      .connect(propPulseGain)
      .connect(engineShaper)
      .connect(engineToneFilter)
      .connect(engineGain)
      .connect(isolationFilter);

    const turboSrc = ctx.createBufferSource();
    turboSrc.buffer = pinkBuffer;
    turboSrc.loop = true;
    const turboFilter = ctx.createBiquadFilter();
    turboFilter.type = 'bandpass';
    turboFilter.frequency.setValueAtTime(2100, now);
    turboFilter.Q.value = 9.0;
    const turboGain = ctx.createGain();
    turboGain.gain.setValueAtTime(0.01, now);
    turboSrc.connect(turboFilter).connect(turboGain).connect(isolationFilter);

    const windSrc = ctx.createBufferSource();
    windSrc.buffer = pinkBuffer;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.setValueAtTime(680, now);
    windFilter.Q.value = 0.78;
    const windGain = ctx.createGain();
    windGain.gain.setValueAtTime(0.12, now);
    windSrc.connect(windFilter).connect(windGain).connect(isolationFilter);

    const cloudSrc = ctx.createBufferSource();
    cloudSrc.buffer = brownBuffer;
    cloudSrc.loop = true;
    const cloudFilter = ctx.createBiquadFilter();
    cloudFilter.type = 'bandpass';
    cloudFilter.frequency.setValueAtTime(460, now);
    cloudFilter.Q.value = 0.65;
    const cloudGain = ctx.createGain();
    cloudGain.gain.setValueAtTime(0.0001, now);
    cloudSrc.connect(cloudFilter).connect(cloudGain).connect(isolationFilter);

    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = whiteBuffer;
    rainSrc.loop = true;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.setValueAtTime(1450, now);
    rainFilter.Q.value = 1.1;
    const rainGain = ctx.createGain();
    rainGain.gain.setValueAtTime(0.0001, now);
    rainSrc.connect(rainFilter).connect(rainGain).connect(compressor);

    const stallOsc1 = ctx.createOscillator();
    stallOsc1.type = 'square';
    stallOsc1.frequency.setValueAtTime(2140, now);
    const stallOsc2 = ctx.createOscillator();
    stallOsc2.type = 'sine';
    stallOsc2.frequency.setValueAtTime(4280, now);
    const stallFilter = ctx.createBiquadFilter();
    stallFilter.type = 'bandpass';
    stallFilter.frequency.value = 2350;
    stallFilter.Q.value = 2.6;
    const stallGain = ctx.createGain();
    stallGain.gain.setValueAtTime(0.0001, now);
    stallOsc1.connect(stallFilter);
    stallOsc2.connect(stallFilter);
    stallFilter.connect(stallGain).connect(compressor);

    const avionicsFanOsc = ctx.createOscillator();
    avionicsFanOsc.type = 'sine';
    avionicsFanOsc.frequency.setValueAtTime(242, now);
    const avionicsFanGain = ctx.createGain();
    avionicsFanGain.gain.setValueAtTime(0.0001, now);
    avionicsFanOsc.connect(avionicsFanGain).connect(compressor);

    crankOsc.start(now);
    firingOsc.start(now);
    harmonicOsc.start(now);
    propLfo.start(now);
    turboSrc.start(now, 0.3);
    windSrc.start(now, 1.7);
    cloudSrc.start(now, 3.1);
    rainSrc.start(now, 0.9);
    stallOsc1.start(now);
    stallOsc2.start(now);
    avionicsFanOsc.start(now);

    sources.push(
      crankOsc,
      firingOsc,
      harmonicOsc,
      propLfo,
      turboSrc,
      windSrc,
      cloudSrc,
      rainSrc,
      stallOsc1,
      stallOsc2,
      avionicsFanOsc,
    );

    const airframe = airframeLayers(
      ctx,
      isolationFilter,
      compressor,
      pinkBuffer,
      brownBuffer,
      droplets,
      sources,
    );
    return {
      ctx,
      output,
      airframe,
      masterGain,
      compressor,
      isolationFilter,
      cabinResonance,
      crankOsc,
      firingOsc,
      harmonicOsc,
      propLfo,
      propPulseGain,
      engineToneFilter,
      engineGain,
      turboFilter,
      turboGain,
      windFilter,
      windGain,
      cloudFilter,
      cloudGain,
      rainFilter,
      rainGain,
      stallOsc1,
      stallOsc2,
      stallGain,
      avionicsFanOsc,
      avionicsFanGain,
      brownBuffer,
      pinkBuffer,
      whiteBuffer,
      softClipCurve,
      sources,
    };
  } catch {
    void ctx.close().catch(() => {});
    return null;
  }
}

export function updateAudioGraphParams(
  g: AudioGraph,
  telemetry: FlightTelemetry,
  mix: AirframeMix,
  stallPhase: number,
  selectedFlaps: number,
): void {
  const now = g.ctx.currentTime;
  const { profile, cabin, mode: cameraMode, speed: speedNorm, rain: rainNorm, throttle: thr } = mix;
  const piston = profile?.pistonGain ?? 0;
  const isImcStorm = telemetry.weather === 'imc-storm';
  const isHeavyStorm = isImcStorm || telemetry.weather === 'thunderstorm';

  const targetCutoff = cabin && profile ? profile.cabinCutoffHz : 5500;
  g.isolationFilter.frequency.setTargetAtTime(targetCutoff, now, 0.07);
  g.cabinResonance.gain.setTargetAtTime(
    cabin && profile ? profile.cabinResonanceDb : 0.0,
    now,
    0.08,
  );
  g.avionicsFanGain.gain.setTargetAtTime(
    cabin ? (isImcStorm ? 0.011 : 0.006) : profile ? 0.0001 : 0,
    now,
    0.12,
  );

  const shaftHz = clamp(mix.rpm / 60, 14, 46);
  const fireHz = shaftHz * 3;
  g.crankOsc.frequency.setTargetAtTime(shaftHz, now, 0.05);
  g.firingOsc.frequency.setTargetAtTime(fireHz, now, 0.05);
  g.harmonicOsc.frequency.setTargetAtTime(fireHz * 2.008, now, 0.05);
  g.propLfo.frequency.setTargetAtTime(shaftHz, now, 0.05);

  g.engineToneFilter.frequency.setTargetAtTime(480 + thr * 980, now, 0.06);
  const engineVol =
    (0.14 + thr * 0.16) * piston * (cabin ? 0.39 : cameraMode === 'valley' ? 0.51 : 0.697);
  g.engineGain.gain.setTargetAtTime(engineVol, now, 0.06);

  const highAltNorm = clamp((telemetry.altFt - 14000) / 11000, 0, 1);
  g.turboFilter.frequency.setTargetAtTime(1850 + thr * 720 + highAltNorm * 580, now, 0.08);
  g.turboGain.gain.setTargetAtTime(
    (0.005 + thr * thr * 0.018 + highAltNorm * 0.016) * piston * (cabin ? 0.82 : 1.0),
    now,
    0.08,
  );
  const stormWindBoost = isImcStorm ? 1.55 : isHeavyStorm ? 1.18 : 1.0;
  g.windFilter.frequency.setTargetAtTime(
    (360 + speedNorm * 680) * (isImcStorm ? 1.18 : 1.0),
    now,
    0.07,
  );
  const windVol =
    (0.089 + speedNorm * speedNorm * mix.windGain) * stormWindBoost * (cabin ? 0.88 : 1.0);
  g.windGain.gain.setTargetAtTime(windVol, now, 0.07);

  const cloudNorm = clamp(Math.max(telemetry.inCloud, isImcStorm ? 0.92 : 0), 0, 1);
  g.cloudFilter.frequency.setTargetAtTime(
    380 + cloudNorm * 360 + (isImcStorm ? 140 : 0),
    now,
    0.09,
  );
  g.cloudGain.gain.setTargetAtTime(0.0001 + cloudNorm * (isImcStorm ? 0.28 : 0.19), now, 0.1);

  g.rainFilter.frequency.setTargetAtTime(
    cabin ? (isImcStorm ? 2260 : 1980) : isImcStorm ? 1360 : 1180,
    now,
    0.08,
  );
  g.rainFilter.Q.setTargetAtTime(cabin ? 1.55 : 0.85, now, 0.08);
  g.rainGain.gain.setTargetAtTime(
    0.0001 + rainNorm * (cabin ? (isImcStorm ? 0.3 : 0.22) : isImcStorm ? 0.2 : 0.14),
    now,
    0.09,
  );

  g.airframe.update(now, mix, telemetry, selectedFlaps);
  const stallBeep =
    mix.stall && Math.sin(stallPhase * Math.PI * 2) > 0 ? 0.14 : profile ? 0.0001 : 0;
  g.stallGain.gain.setTargetAtTime(stallBeep, now, 0.015);
}

export function disposeAudioGraph(g: AudioGraph): void {
  g.airframe.dispose();
  for (const src of g.sources) {
    try {
      src.stop();
    } catch {}
    try {
      src.disconnect();
    } catch {}
  }
  try {
    g.output.disconnect();
    g.masterGain.disconnect();
    g.compressor.disconnect();
    g.isolationFilter.disconnect();
    g.cabinResonance.disconnect();
  } catch {}
  void g.ctx.close().catch(() => {});
}
