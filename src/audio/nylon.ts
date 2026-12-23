import type { Note } from './score';

function pluck(ctx: AudioContext, midi: number) {
  const rate = ctx.sampleRate;
  const hz = 440 * 2 ** ((midi - 69) / 12);
  const buffer = ctx.createBuffer(1, Math.ceil(3.95 * rate), rate);
  const data = buffer.getChannelData(0);
  const delay = rate / hz - 0.5;
  const period = Math.floor(delay);
  const f = delay - period;
  const decay = Math.exp(-1.64 / hz);
  const pick = 0.138 + 0.019 * Math.sin(midi);
  let seed = (midi + 23) * 123477;
  let mean = 0;
  for (let i = 0; i <= period + 2; i++) {
    const x = i / (period + 2);
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const pressure = x < pick ? x / pick : (1 - x) / (1 - pick);
    const value = pressure - 0.5 + ((seed >>> 9) / 4194304 - 1) * 0.109;
    data[i] = value;
    mean += value;
  }
  for (let i = 0; i <= period + 2; i++) data[i] = data[i]! - mean / (period + 3);
  let previous = 0;
  for (let i = period + 3; i < data.length; i++) {
    const n = i - period;
    const delayed = data[n]! * (1 - f) + data[n - 1]! * f;
    data[i] = (previous + delayed) * 0.5 * decay;
    previous = delayed;
  }
  return buffer;
}
export function createGuitar(ctx: AudioContext) {
  const strings = new Map<number, AudioBuffer>();
  return (note: Note, voice: GainNode, when: number, hold: number) => {
    let wave = strings.get(note.pitch);
    if (!wave) {
      wave = pluck(ctx, note.pitch);
      strings.set(note.pitch, wave);
    }
    const src = ctx.createBufferSource();
    src.buffer = wave;
    const body = ctx.createBiquadFilter();
    body.type = 'peaking';
    body.frequency.value = 198;
    body.Q.value = 1.33;
    body.gain.value = 2.3;
    const attack = ctx.createBiquadFilter();
    attack.type = 'lowpass';
    attack.Q.value = -1;
    attack.frequency.value = 2210 + note.velocity * 3900;
    src.connect(body).connect(attack).connect(voice);
    voice.gain.setValueAtTime(0, when);
    voice.gain.linearRampToValueAtTime(0.805 * note.velocity, when + 0.006);
    voice.gain.setTargetAtTime(0, when + hold, 0.107);
    src.start(when);
    src.stop(when + hold + 0.83);
  };
}
