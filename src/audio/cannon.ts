import { SHOT_INTERVAL } from '@/simulation/gun-pod';
import type { AudioGraph } from './engine-synth';

// Reuse a short pressure pulse with a noisy crack, a descending low body
// and a delayed metallic clack. Web Audio spaces pulses between video frames.
export function createCannonSound({ ctx, compressor }: AudioGraph) {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.21), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let rumble = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / ctx.sampleRate;
    const noise = Math.random() * 2 - 1;
    rumble += 0.062 * (noise - rumble);
    const pressure = Math.sin(2 * Math.PI * (81 * t + 1.2 * (1 - Math.exp(-170 * t))));
    const crack = noise * 0.65 * Math.exp(-t * 250);
    const clack = Math.sin(2 * Math.PI * 1327 * t) * 0.08 * Math.exp(-Math.abs(t - 0.012) * 380);
    data[i] =
      (crack + clack + pressure * 0.48 * Math.exp(-t * 64) + rumble * 1.45 * Math.exp(-t * 28)) *
      Math.min(1, t * 5000);
  }
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 0.35;
  const volume = ctx.createGain();
  filter.connect(volume).connect(compressor);
  const active = new Set<AudioBufferSourceNode>();
  let next = 0;
  function stop() {
    for (const source of active) source.stop();
    active.clear();
    next = 0;
  }
  return {
    update(shots: number, cabin: boolean, distanceM: number) {
      if (!shots && !active.size) return;
      const now = ctx.currentTime;
      filter.frequency.setTargetAtTime(cabin ? 1250 : 9800, now, 0.015);
      volume.gain.setTargetAtTime(
        (cabin ? 0.56 : 0.92) / Math.hypot(1, distanceM / 76),
        now,
        0.012,
      );
      // Bound the audio lead even during fast-forward or a stalled frame.
      next = Math.max(next, now);
      for (let i = 0; i < shots && next < now + 0.105; i++) {
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = 0.97 + Math.random() * 0.06;
        source.connect(filter);
        active.add(source);
        source.addEventListener(
          'ended',
          () => {
            active.delete(source);
            source.disconnect();
          },
          { once: true },
        );
        source.start(next);
        next += SHOT_INTERVAL;
      }
    },
    stop,
    dispose() {
      stop();
      filter.disconnect();
      volume.disconnect();
    },
  };
}
