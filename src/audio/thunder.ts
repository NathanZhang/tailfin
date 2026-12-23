import type { AudioGraph } from './engine-synth';

export const SPEED_OF_SOUND_MPS = 343;

export function playThunderBurst(
  graph: AudioGraph,
  proximity: number,
  pan: number,
  cabin: boolean,
) {
  const { ctx, compressor, brownBuffer, pinkBuffer } = graph;
  const now = ctx.currentTime;
  const level = (0.49 + 0.9 * proximity) * (cabin ? 0.78 : 1);
  function peal(
    delay: number,
    duration: number,
    top: number,
    low: number,
    volume: number,
    position: number,
  ) {
    const t = now + delay;
    const wave = ctx.createBufferSource();
    wave.buffer = top < 320 ? brownBuffer : pinkBuffer;
    wave.playbackRate.value = 0.71 + Math.random() * 0.28;
    const color = ctx.createBiquadFilter();
    color.type = 'bandpass';
    color.frequency.setValueAtTime(top, t);
    color.frequency.exponentialRampToValueAtTime(low, t + duration * 0.61);
    color.Q.value = 0.64;
    const env = ctx.createGain();
    const peak = level * volume;
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(peak, t + duration * 0.031);
    env.gain.exponentialRampToValueAtTime(peak * 0.31, t + duration * 0.33);
    env.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    const source = ctx.createStereoPanner();
    source.pan.value = Math.max(-0.78, Math.min(0.78, position));
    wave.connect(color).connect(env).connect(source).connect(compressor);
    wave.addEventListener('ended', () => source.disconnect(), { once: true });
    wave.start(t, 0.4 + Math.random() * 3.48);
    wave.stop(t + duration + 0.024);
  }
  peal(0, 0.59, (cabin ? 820 : 1670) * proximity + 240, 175, 3.6 * proximity, pan);
  peal(0.051, 1.73, 167, 58, 2.4, pan * 0.86);
  peal(0.132, 0.83, 416, 85, 1.79, pan * 0.54);
  for (let i = 0; i < 7; i++) {
    const delay = 0.165 + i * 0.38 + Math.random() * 0.32;
    peal(
      delay,
      2.4 + 1.65 * Math.random(),
      84 + Math.random() * 104,
      36,
      1.86 * Math.exp(-delay * 0.92),
      Math.sin(i * 2.15 + pan) * 0.7,
    );
  }
}
