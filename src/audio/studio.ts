import { withBaseUrl } from '@engine/core/asset-url';
import { RECORDINGS } from '@/config/audio-profiles';
import { ASSET_BASE } from '@/config/constants';
import type { MusicProgram } from '@/contracts';
import { createGuitar } from './nylon';
import { arrange, type Note } from './score';

export interface StudioPlayer {
  start: (program: MusicProgram) => Promise<void>;
  volume: (value: number) => void;
  stop: () => void;
  dispose: () => void;
}

function hall(ctx: AudioContext) {
  const room = ctx.createConvolver();
  const length = Math.round(3.96 * ctx.sampleRate);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let side = 0; side < 2; side++) {
    const channel = impulse.getChannelData(side);
    let early = 0;
    for (let i = 0; i < length; i++) {
      const age = i / ctx.sampleRate - (0.019 + side * 0.007);
      if (age < 0) continue;
      const diffusion = 1 - Math.exp(-age * 36);
      const noise = Math.random() * 2 - 1;
      early += (noise - early) * (0.6 - 0.57 * diffusion);
      channel[i] = early * diffusion * Math.exp(-1.39 * age);
    }
    for (const delay of [0.021, 0.033, 0.047, 0.064, 0.113]) {
      channel[Math.floor(ctx.sampleRate * (delay + side * 0.004))] = 0.62;
    }
  }
  room.buffer = impulse;
  return room;
}

function sample(
  ctx: AudioContext,
  bank: AudioBuffer,
  voice: GainNode,
  note: Note,
  when: number,
  hold: number,
) {
  const index = Math.min(17, Math.max(0, Math.round((note.pitch - 33) / 3)));
  const rate = 2 ** ((note.pitch - 33 - index * 3) / 12);
  const key = ctx.createBufferSource();
  key.buffer = bank;
  key.playbackRate.value = rate;
  const felt = ctx.createBiquadFilter();
  felt.type = 'lowpass';
  felt.frequency.value = 1110 + note.velocity * 4700;
  felt.Q.value = -2;
  key.connect(felt).connect(voice);
  const release = Math.min(hold, 3.64 / rate);
  voice.gain.setValueAtTime(note.velocity * 1.43, when);
  voice.gain.setTargetAtTime(0, when + release, 0.139);
  key.start(when, index * 5);
  key.stop(when + Math.min(4.94 / rate, release + 1.23));
}

function synth(
  ctx: AudioContext,
  voice: GainNode,
  note: Note,
  when: number,
  hold: number,
  strings: PeriodicWave,
  electric: PeriodicWave,
) {
  const pad = note.instrument === 'ensemble';
  const bass = note.instrument === 'pulse';
  const pitch = 440 * 2 ** ((note.pitch - 69) / 12);
  const peak = note.velocity * (pad ? 0.365 : bass ? 0.73 : 0.52);
  const env = voice.gain;
  env.setValueAtTime(0, when);
  env.linearRampToValueAtTime(peak, when + (pad ? 0.91 : bass ? 0.006 : 0.009));
  if (pad) {
    env.linearRampToValueAtTime(0.84 * peak, when + hold * 0.8);
    env.setTargetAtTime(0, when + hold - 0.37, 0.65);
  } else {
    env.exponentialRampToValueAtTime(
      peak * (bass ? 0.001 : 0.45),
      when + (bass ? 0.33 : Math.min(hold, 0.74)),
    );
    env.setTargetAtTime(0, when + hold, bass ? 0.01 : 0.14);
  }
  for (const cents of pad ? [-5, 5] : [0]) {
    const osc = ctx.createOscillator();
    if (!bass) osc.setPeriodicWave(pad ? strings : electric);
    osc.detune.value = cents;
    osc.frequency.setValueAtTime(bass ? 122 : pitch, when);
    if (bass) osc.frequency.exponentialRampToValueAtTime(45, when + 0.108);
    else if (pad) osc.detune.linearRampToValueAtTime(-cents * 0.35, when + hold * 1.37);
    osc.connect(voice);
    osc.start(when);
    osc.stop(when + hold + (pad ? 3.59 : 1.2));
  }
}

function play(
  ctx: AudioContext,
  destination: AudioNode,
  bank: AudioBuffer | null,
  noise: AudioBuffer,
  program: MusicProgram,
) {
  const bus = ctx.createGain();
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowshelf';
  tone.frequency.value = 132;
  tone.gain.value = -2.2;
  const output = ctx.createGain();
  bus.connect(tone).connect(output).connect(destination);
  const hallSend = ctx.createGain();
  hallSend.gain.value =
    program === 'nocturne'
      ? 0.65
      : program === 'first-light'
        ? 0.46
        : program === 'driftwood'
          ? 0.38
          : 0.23;
  bus.connect(hallSend).connect(hall(ctx)).connect(output);
  const strings = ctx.createPeriodicWave(
    new Float32Array(9),
    new Float32Array([0, 1, 0.35, 0.19, 0.08, 0.066, 0.041, 0.038, 0.016]),
  );
  const electric = ctx.createPeriodicWave(
    new Float32Array(7),
    new Float32Array([0, 1, 0.12, 0.16, 0.034, 0.036, 0.027]),
  );

  const guitar = createGuitar(ctx);
  function perform(note: Note, when: number, beat: number) {
    const voice = ctx.createGain();
    const pan = ctx.createStereoPanner();
    pan.pan.value = note.pan;
    voice.connect(pan).connect(bus);
    const hold = beat * note.hold;
    if (note.instrument === 'nylon') guitar(note, voice, when, hold);
    else if (note.instrument === 'brush') {
      const brush = ctx.createBufferSource();
      brush.buffer = noise;
      const air = ctx.createBiquadFilter();
      air.type = 'bandpass';
      air.Q.value = 0.73;
      air.frequency.value = note.pitch === 60 ? 1950 : 7300;
      brush.connect(air).connect(voice);
      voice.gain.setValueAtTime(0, when);
      voice.gain.linearRampToValueAtTime(0.8 * note.velocity, when + 0.016);
      voice.gain.exponentialRampToValueAtTime(0.0001, when + hold);
      brush.start(when, Math.random() * 4, hold);
    } else if (note.instrument === 'piano' && bank) sample(ctx, bank, voice, note, when, hold);
    else synth(ctx, voice, note, when, hold, strings, electric);
  }
  let bar = 0;
  let next = ctx.currentTime + 0.055;
  output.gain.setValueAtTime(0, ctx.currentTime);
  output.gain.linearRampToValueAtTime(1, next + 0.22);
  const schedule = () => {
    if (next < ctx.currentTime) next = ctx.currentTime + 0.04;
    while (next < ctx.currentTime + 1.42) {
      const { beatSeconds, notes } = arrange(program, bar);
      for (const note of notes) perform(note, next + note.beat * beatSeconds, beatSeconds);
      bar += 1;
      next += 4 * beatSeconds;
    }
  };
  schedule();
  const timer = window.setInterval(schedule, 240);
  return (immediate: boolean) => {
    window.clearInterval(timer);
    if (immediate) {
      output.disconnect();
      return;
    }
    output.gain.cancelAndHoldAtTime(ctx.currentTime);
    output.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.41);
    window.setTimeout(() => output.disconnect(), 470);
  };
}

export function createStudio(
  ctx: AudioContext,
  destination: AudioNode,
  noise: AudioBuffer,
): StudioPlayer {
  const music = ctx.createGain();
  const control = ctx.createDynamicsCompressor();
  control.threshold.value = -16;
  control.ratio.value = 2.2;
  control.attack.value = 0.016;
  control.release.value = 0.41;
  music.gain.value = 0;
  control.connect(music).connect(destination);
  let bank: Promise<AudioBuffer | null> | null = null;
  let generation = 0;
  let end: ((immediate: boolean) => void) | undefined;
  const abort = new AbortController();
  function stop(immediate = false) {
    generation++;
    end?.(immediate);
    end = undefined;
  }
  async function start(program: MusicProgram) {
    stop();
    const ticket = generation;
    if (ctx.state === 'suspended') await ctx.resume();
    if (ctx.state === 'closed' || ticket !== generation) return;
    if (program === 'driftwood') {
      end = play(ctx, control, null, noise, program);
      return;
    }
    bank ??= fetch(withBaseUrl(ASSET_BASE + '/' + RECORDINGS.piano), { signal: abort.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Piano sample bank unavailable');
        return ctx.decodeAudioData(await response.arrayBuffer());
      })
      .catch(() => null);
    const keys = await bank;
    if (ticket === generation) end = play(ctx, control, keys, noise, program);
  }
  return {
    start,
    stop,
    volume(value) {
      music.gain.setTargetAtTime(value * 0.82, ctx.currentTime, 0.067);
    },
    dispose() {
      stop(true);
      abort.abort();
      music.disconnect();
      control.disconnect();
      bank = null;
    },
  };
}
