import { createTurbofans } from './turbofans';
import { flightRecordings } from './flight-recordings';
import type { AirframeMix } from './listener-mix';
import type { FlightTelemetry } from '@/contracts';

export function dropletTexture(ctx: AudioContext) {
  const rate = ctx.sampleRate;
  const length = Math.round(rate * 7.37);
  const buffer = ctx.createBuffer(2, length, rate);
  for (let j = 0; j < 1470; j++) {
    const start = Math.floor(Math.random() * length);
    const pan = Math.random() * 1.7 - 0.85;
    const size = Math.random() ** 3;
    const hz = 2750 - 1950 * size;
    const decay = 0.0012 + 0.0048 * size;
    const level = (0.013 + size * 0.24) * (0.45 + Math.random() * 0.7);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);
    for (let i = 0; i < rate * decay * 6; i++) {
      const t = i / rate;
      const f = hz * (1 + 7 * t);
      const strike = Math.sin(t * f * Math.PI * 2) * 0.65 + (Math.random() * 2 - 1);
      const amp = level * strike * Math.exp(-t / decay);
      const index = (start + i) % length;
      left[index] = (left[index] ?? 0) + amp * (1 - pan);
      right[index] = (right[index] ?? 0) + amp * (1 + pan);
    }
  }
  return buffer;
}

export function airframeLayers(
  ctx: AudioContext,
  send: AudioNode,
  inside: AudioNode,
  pink: AudioBuffer,
  brown: AudioBuffer,
  droplets: AudioBuffer,
  sources: AudioScheduledSourceNode[],
) {
  const recordings = flightRecordings(ctx, send, inside, sources);
  const turbofans = createTurbofans(ctx, send, pink, brown, sources);
  const glass = ctx.createBufferSource();
  glass.buffer = droplets;
  glass.loop = true;
  const onGlass = ctx.createGain();
  onGlass.gain.value = 0;
  glass.connect(onGlass).connect(inside);
  glass.start();

  const slipstream = ctx.createBufferSource();
  slipstream.buffer = brown;
  slipstream.loop = true;
  const turbulence = ctx.createBiquadFilter();
  turbulence.type = 'bandpass';
  turbulence.frequency.value = 109;
  turbulence.Q.value = 0.82;
  const airGain = ctx.createGain();
  airGain.gain.value = 0;
  slipstream.connect(turbulence).connect(airGain).connect(send);
  slipstream.start(0, 5.13);
  const chop = ctx.createOscillator();
  chop.frequency.value = 118;
  const depth = ctx.createGain();
  depth.gain.value = 0;
  chop.connect(depth).connect(airGain.gain);
  chop.start();
  const flutter = ctx.createBufferSource();
  flutter.buffer = brown;
  flutter.loop = true;
  const gust = ctx.createBiquadFilter();
  gust.type = 'lowpass';
  gust.frequency.value = 12;
  const gustLevel = ctx.createGain();
  gustLevel.gain.value = 0.31;
  flutter.connect(gust).connect(gustLevel).connect(airGain.gain);
  flutter.start(0, 1.11);
  sources.push(glass, slipstream, chop, flutter);
  return {
    dispose: recordings.dispose,
    update(now: number, mix: AirframeMix, t: FlightTelemetry, selectedFlaps: number) {
      recordings.update(now, mix, selectedFlaps);
      turbofans(now, mix);
      const buffet = Math.min(1, Math.abs(t.rollDeg) / 52) * 0.08 + t.inCloud * 0.12;
      const flow = mix.profile
        ? mix.proximity * (mix.cabin ? 0.44 : 0.76) * (0.46 + mix.speed * 0.53 + buffet)
        : 0;
      gustLevel.gain.setTargetAtTime(mix.profile ? 0.31 * mix.proximity : 0, now, 0.19);
      turbulence.frequency.setTargetAtTime(89 + 52 * mix.speed + 27 * buffet, now, 0.23);
      airGain.gain.setTargetAtTime(flow, now, 0.19);
      chop.frequency.setTargetAtTime(mix.rpm / 20, now, 0.09);
      depth.gain.setTargetAtTime((mix.profile?.pistonGain ?? 0) * flow * 0.48, now, 0.17);
      onGlass.gain.setTargetAtTime(
        mix.profile ? mix.rain * (mix.cabin ? 0.348 : 0.065) : 0,
        now,
        0.33,
      );
    },
  };
}
