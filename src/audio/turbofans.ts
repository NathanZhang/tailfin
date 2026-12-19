import { FIGHTER_AUDIO, type TurbofanLayout } from '@/config/audio-profiles';
import type { AirframeMix } from './listener-mix';

function fanWave(ctx: AudioContext, blades: number) {
  // Unequal loading along the fan disc spreads the blade-passing tone across shaft harmonics.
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
  augmented: boolean,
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
  // Decorrelation from the mono samples keeps the turbulent wake wide.
  // An asymmetric transfer steepens only the strongest pressure peaks.
  function createWake() {
    const pressure = ctx.createBufferSource();
    pressure.buffer = brown;
    pressure.loop = true;
    const shape = ctx.createWaveShaper();
    const curve = new Float32Array(1025);
    for (let i = 0; i < curve.length; ++i) {
      const x = i / 512 - 1;
      curve[i] = 0.5 * (1 + Math.tanh((x - 0.245) * 46));
    }
    shape.curve = curve;
    shape.oversample = '2x';
    const cut = ctx.createBiquadFilter();
    cut.type = 'highpass';
    cut.frequency.value = 420;
    const crackle = ctx.createGain();
    crackle.gain.value = 0;
    pressure.connect(shape).connect(cut).connect(crackle).connect(master);
    launch(pressure, 6.43);
    const roar = layer(brown, 84, 0.88, 0, 2.73);
    const hiss = layer(noise, 3380, 0.65, 0, 4.36);
    const lift = layer(noise, 490, 6.8, 0, 7.34);
    return (now: number, mix: AirframeMix) => {
      const { cabin } = mix;
      const aft = 1 - mix.front;
      const burn = mix.jet?.afterburner ?? 0;
      const fan = (mix.jet?.conversion ?? 0) * (0.5 + 0.5 * (mix.jet?.spool ?? 0));
      lift.frequency.setTargetAtTime(190 + 530 * fan, now, 0.11);
      lift.gain.setTargetAtTime(4.5 * fan, now, 0.088);
      const direct = cabin ? 0.83 : 0.44 + 0.56 * aft;
      roar.frequency.setTargetAtTime(74 + 32 * burn, now, 0.073);
      roar.gain.setTargetAtTime(4.35 * burn * direct, now, 0.036);
      hiss.frequency.setTargetAtTime(2450 + 1500 * aft + 610 * burn, now, 0.072);
      hiss.gain.setTargetAtTime(1.33 * burn * direct, now, 0.032);
      crackle.gain.setTargetAtTime(0.54 * burn ** 1.6 * direct, now, 0.024);
    };
  }
  const wake = augmented ? createWake() : undefined;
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
    const power = mix.jet?.spool ?? throttle ** 0.76;
    const fanRate = augmented ? 29 + power * 54 : (13.2 + power * 31.7) * (1 + spread * 0.00224);
    const lag = augmented ? 0.053 : 0.59;
    const burn = mix.jet?.afterburner ?? 0;
    wake?.(now, mix);
    const windowSeat = cabin && mode === 'wing';
    const channel = windowSeat ? (side < 0 ? -0.26 : 0.34) : (0.32 - 0.14 * front) * spread;
    const wide = mode === 'valley' ? 0.71 : 1;
    const local = windowSeat ? (side < 0 ? 0.49 : 0.14) : cabin ? 0.216 : 0.535 * wide;
    image.pan.setTargetAtTime(channel, now, 0.22);
    const level = augmented ? 0.24 + power ** 1.55 * 0.53 : 0.42 + power * 0.6;
    master.gain.setTargetAtTime(gain * mix.proximity * local * level, now, 0.131);
    fan.frequency.setTargetAtTime(fanRate, now, lag);
    const tone = 0.104 + 0.104 * front + 0.044 * power;
    fanLevel.gain.setTargetAtTime(augmented ? tone * 0.55 : tone, now, 0.29);
    jet.frequency.setTargetAtTime(57 + power * 45, now, augmented ? lag : 0.56);
    jet.gain.setTargetAtTime(1.84 - 0.83 * front, now, 0.22);
    shear.frequency.setTargetAtTime(250 + power * 520 + burn * 380, now, augmented ? lag : 0.66);
    shear.gain.setTargetAtTime(1.92 - 0.69 * front + 0.8 * burn, now, augmented ? lag : 0.3);
    inlet.frequency.setTargetAtTime(980 + power * 1330, now, augmented ? lag : 0.52);
    inlet.gain.setTargetAtTime(0.4 + front * 1.37, now, 0.29);
    spool.frequency.setTargetAtTime(635 + power * 1070 + spread * 28, now, augmented ? lag : 0.74);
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
        bank = layout.stationsM.map((x) =>
          nacelle(ctx, send, x, wave, pink, brown, sources, mix.profile === FIGHTER_AUDIO),
        );
        layouts.set(layout, bank);
      }
      engines = bank;
      // Hold the acoustic power of the twin as the reference for larger layouts.
      gain = layout.gain * Math.sqrt(2 / engines.length);
    }
    for (const engine of engines) engine.update(now, mix, gain);
  };
}
