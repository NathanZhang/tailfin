import type { TurbofanLayout } from '@/config/audio-profiles';
import type { AirframeMix } from './listener-mix';

function fanWave(ctx: AudioContext, blades: number) {
  const harmonics = new Float32Array(blades + 12);
  for (const [slot, level] of [
    [1, 0.66],
    [2, 0.44],
    [3, 0.26],
    [4, 0.15],
    [5, 0.12],
    [8, 0.054],
    [13, 0.048],
    [blades - 2, 0.064],
    [blades - 1, 0.091],
    [blades, 0.22],
    [blades + 1, 0.065],
    [blades + 5, 0.027],
    [blades + 11, 0.024],
  ] as const) {
    harmonics[slot] = level;
  }
  return ctx.createPeriodicWave(new Float32Array(harmonics.length), harmonics);
}

function nacelle(
  ctx: AudioContext,
  send: AudioNode,
  stationM: number,
  wave: PeriodicWave,
  noise: AudioBuffer,
  brown: AudioBuffer,
  sources: AudioScheduledSourceNode[],
) {
  const side = Math.sign(stationM);
  const spread = stationM / 9.62;
  const phase = (side < 0 ? 2.83 : 0) + 0.17 * Math.abs(stationM);
  const image = ctx.createStereoPanner();
  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(image).connect(send);
  const launch = (src: AudioScheduledSourceNode, offset = 0) => {
    if (src instanceof AudioBufferSourceNode) src.start(0, offset);
    else src.start();
    sources.push(src);
  };
  function layer(buffer: AudioBuffer, hz: number, q: number, level: number, offset: number) {
    const generator = ctx.createBufferSource();
    generator.buffer = buffer;
    generator.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = hz;
    filter.Q.value = q;
    const volume = ctx.createGain();
    volume.gain.value = level;
    generator.connect(filter).connect(volume).connect(master);
    launch(generator, (offset + phase) % buffer.duration);
    return { frequency: filter.frequency, gain: volume.gain };
  }
  const jet = layer(brown, 94, 0.72, 1.56, 0.27);
  const shear = layer(noise, 705, 0.56, 1.57, 1.34);
  const inlet = layer(noise, 1550, 1.4, 0.75, 2.09);
  const spool = layer(noise, 1360, 24, 1.3, 5.06);
  const fan = ctx.createOscillator();
  const fanLevel = ctx.createGain();
  fan.setPeriodicWave(wave);
  fan.frequency.value = 39;
  fanLevel.gain.value = 0.18;
  fan.connect(fanLevel).connect(master);
  launch(fan);
  const modulation = ctx.createOscillator();
  modulation.frequency.value = 0.27 + spread * 0.035;
  const pitchVariation = ctx.createGain();
  pitchVariation.gain.value = 0.084;
  modulation.connect(pitchVariation).connect(fan.frequency);
  launch(modulation);
  function update(now: number, mix: AirframeMix, gain: number) {
    const { mode, throttle, front, cabin } = mix;
    const power = throttle ** 0.76;
    const fanRate = (13.2 + power * 31.7) * (1 + spread * 0.00224);
    const windowSeat = cabin && mode === 'wing';
    const channel = windowSeat ? (side < 0 ? -0.26 : 0.34) : (0.32 - 0.14 * front) * spread;
    const wide = mode === 'valley' ? 0.71 : 1;
    const local = windowSeat ? (side < 0 ? 0.49 : 0.14) : cabin ? 0.216 : 0.535 * wide;
    image.pan.setTargetAtTime(channel, now, 0.22);
    master.gain.setTargetAtTime(gain * mix.proximity * local * (0.42 + power * 0.6), now, 0.131);
    fan.frequency.setTargetAtTime(fanRate, now, 0.59);
    fanLevel.gain.setTargetAtTime(0.104 + 0.104 * front + 0.044 * power, now, 0.29);
    jet.frequency.setTargetAtTime(57 + power * 45, now, 0.56);
    jet.gain.setTargetAtTime(1.84 - 0.83 * front, now, 0.22);
    shear.frequency.setTargetAtTime(250 + power * 520, now, 0.66);
    shear.gain.setTargetAtTime(1.92 - 0.69 * front, now, 0.3);
    inlet.frequency.setTargetAtTime(980 + power * 1330, now, 0.52);
    inlet.gain.setTargetAtTime(0.4 + front * 1.37, now, 0.29);
    spool.frequency.setTargetAtTime(635 + power * 1070 + spread * 28, now, 0.74);
    spool.gain.setTargetAtTime(0.86 + 1.39 * front, now, 0.34);
  }
  return { update, silence: (now: number) => master.gain.setTargetAtTime(0, now, 0.131) };
}

export function createTurbofans(
  ctx: AudioContext,
  send: AudioNode,
  pink: AudioBuffer,
  brown: AudioBuffer,
  sources: AudioScheduledSourceNode[],
) {
  const layouts = new Map<TurbofanLayout, ReturnType<typeof nacelle>[]>();
  let active: TurbofanLayout | null = null;
  let engines: ReturnType<typeof nacelle>[] = [];
  let gain = 0;
  return (now: number, mix: AirframeMix) => {
    const layout = mix.profile?.turbofans ?? null;
    if (layout !== active) {
      for (const engine of engines) engine.silence(now);
      active = layout;
      if (!layout) {
        engines = [];
        return;
      }
      let bank = layouts.get(layout);
      if (!bank) {
        const wave = fanWave(ctx, layout.blades);
        bank = layout.stationsM.map((x) => nacelle(ctx, send, x, wave, pink, brown, sources));
        layouts.set(layout, bank);
      }
      engines = bank;
      gain = layout.gain * Math.sqrt(2 / engines.length);
    }
    for (const engine of engines) engine.update(now, mix, gain);
  };
}
