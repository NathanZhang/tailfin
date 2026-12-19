import { describe, expect, it } from 'vitest';
import { exhaustState } from '@/aircraft/models/f35/exhaust';
import { fighterLevels, ignitionDetector } from '@/audio/fighter-engine';
import { listenerMix } from '@/audio/listener-mix';
import { FLEET } from '@/config/fleet.catalog';
import { HEAVY_CRUISE, MILITARY_DETENT } from '@/config/flight-profiles';
import {
  calibratedSpeedKt,
  MPS_TO_KT,
  sampleIsaAtmosphere,
  soundSpeedKt,
  trueSpeedKt,
} from '@/simulation/flight-atmosphere';
import { createFlightModel, type MotionStep } from '@/simulation/flight-model';
import {
  cruisePropulsion,
  stepLongitudinalPropulsion,
  type PropulsionInput,
} from '@/simulation/propulsion';

const level: PropulsionInput = {
  altitudeM: 0,
  stovlConversion: 0,
  dt: 1 / 60,
  throttleAxis: 0,
  autopilot: false,
  flapsActual: 0,
  verticalSpeedMps: 0,
  bankRightRad: 0,
};

function runEngine(id: 'f-35b' | 'f-35c', altitudeM = 0, dt = 1 / 60) {
  const profile = FLEET[id].motion;
  const state = cruisePropulsion(profile, altitudeM);
  function fly(seconds: number, overrides: Partial<PropulsionInput> = {}) {
    const step = { ...level, altitudeM, dt, ...overrides };
    for (let i = 0; i < Math.round(seconds / dt); ++i)
      stepLongitudinalPropulsion(profile, state, step);
    return state.jet!;
  }
  return { state, fly };
}

describe.each([
  ['f-35b', 27000, 41000],
  ['f-35c', 28000, 43000],
] as const)('%s F135 thrust classes', (id, dry, wet) => {
  it('holds trim, spools to military, then adds thrust without overspeeding the shaft', () => {
    const { state, fly } = runEngine(id);
    const trimSpeed = state.speedMps;
    fly(5);
    expect(state.speedMps).toBeCloseTo(trimSpeed, 8);
    state.throttle = MILITARY_DETENT;
    const mil = fly(5);
    expect(mil.afterburner).toBe(0);
    expect(mil.axialThrustN).toBeCloseTo(dry * 4.448221615, 1);
    const rpm = state.rpm;
    state.throttle = 0.91;
    expect(fly(2).afterburner).toBeCloseTo(0.5, 3);
    state.throttle = 1;
    const full = fly(3);
    expect(full.afterburner).toBeCloseTo(1, 5);
    expect(full.axialThrustN).toBeCloseTo(wet * 4.448221615, 1);
    expect(state.rpm).toBeCloseTo(rpm, 3);
    state.throttle = 0.65;
    expect(fly(0.1).afterburner).toBeGreaterThan(0);
    expect(fly(0.6).afterburner).toBe(0);
  });

  it('takes about six seconds from idle and does not light on a brief cold throttle push', () => {
    const { fly, state } = runEngine(id);
    fly(4, { throttleAxis: -1 });
    expect(state.throttle).toBe(0.24);
    expect(fly(4, { throttleAxis: 1 }).afterburner).toBe(0);
    expect(state.throttle).toBe(1);
    expect(fly(1.25).afterburner).toBeGreaterThan(0.25);
    expect(fly(0.75).afterburner).toBeGreaterThan(0.98);
    expect(fly(2, { autopilot: true }).afterburner).toBe(0);
  });

  it('integrates excess thrust into actual speed with lapse, drag and climb', () => {
    function accelerate(
      throttle: number,
      altitude = 0,
      changes: Partial<PropulsionInput> = {},
      dt = 1 / 60,
    ) {
      const { state, fly } = runEngine(id, altitude, dt);
      const start = state.speedMps;
      state.throttle = throttle;
      fly(10, changes);
      return state.speedMps - start;
    }
    const full = accelerate(1);
    expect(full).toBeGreaterThan(accelerate(MILITARY_DETENT) + 15);
    expect(full).toBeLessThan(45);
    expect(accelerate(1, 10000)).toBeLessThan(full);
    expect(accelerate(1, 0, { verticalSpeedMps: 40 })).toBeLessThan(full);
    expect(accelerate(1, 0, { bankRightRad: 1 })).toBeLessThan(full);
    expect(accelerate(1, 0, {}, 0.2)).toBeCloseTo(full, 5);
    expect(accelerate(1, 0, { flapsActual: 1 })).toBeLessThan(0);
  });
});

const environment = {
  sampleElevation: () => 0,
  initialAutopilot: false,
  initialRegion: 'open-ocean' as const,
};
const controls: MotionStep = {
  dt: 1 / 30,
  elapsed: 0,
  weather: 'sky-clear',
  inCloud: 0,
  turnResponse: 'standard',
  autoLevel: true,
  rollAxis: 0,
  pitchAxis: 0,
  rudderAxis: 0,
  throttleAxis: 1,
  level: false,
};
describe('fighter air data', () => {
  it('matches sea level and stays continuous through sonic pitot flow', () => {
    const sea = sampleIsaAtmosphere(0);
    const high = sampleIsaAtmosphere(6096);
    for (const kt of [165, 460, 630, 700]) {
      expect(calibratedSpeedKt(kt, sea)).toBeCloseTo(kt, 3);
    }
    const sound = soundSpeedKt(high.oatC);
    const readings = [sound - 0.01, sound, sound + 0.01].map((tas) => calibratedSpeedKt(tas, high));
    expect(readings[0]).toBeLessThan(readings[1]!);
    expect(readings[1]).toBeLessThan(readings[2]!);
    expect(readings[2]! - readings[0]!).toBeLessThan(0.03);
    for (const cas of [245, 630, 700]) {
      expect(calibratedSpeedKt(trueSpeedKt(cas, high), high)).toBeCloseTo(cas, 3);
    }
  });
});

describe.each([
  ['f-35b', 630, 800.6, 1.303],
  ['f-35c', 700, 892.4, 1.453],
] as const)('%s flight envelope', (id, limit, tasAt20k, machAt20k) => {
  it('limits level flight by KCAS at sea level and 20,000 ft, then Mach at altitude', () => {
    for (const [altitude, tas, cas, mach] of [
      [0, limit, limit, limit / 661.48],
      [6096, tasAt20k, limit, machAt20k],
      [12000, 917.7, 533.9, 1.6],
    ] as const) {
      const { state, fly } = runEngine(id, altitude, 0.2);
      const air = sampleIsaAtmosphere(altitude);
      fly(10);
      expect(state.speedMps * MPS_TO_KT).toBeCloseTo(460, 6);
      fly(1, { throttleAxis: 1 });
      fly(360);
      const actual = state.speedMps * MPS_TO_KT;
      expect(actual).toBeCloseTo(tas, 1);
      expect(calibratedSpeedKt(actual, air)).toBeCloseTo(cas, 1);
      expect(actual / soundSpeedKt(air.oatC)).toBeCloseTo(mach, 3);
    }
  });

  it('keeps dry power subsonic and respects the assisted low-speed and flap limits', () => {
    const { state, fly } = runEngine(id, 6096, 0.2);
    const air = sampleIsaAtmosphere(6096);
    const cas = () => calibratedSpeedKt(state.speedMps * MPS_TO_KT, air);
    state.throttle = MILITARY_DETENT;
    expect(fly(240).afterburner).toBe(0);
    expect(state.speedMps * MPS_TO_KT).toBeLessThan(soundSpeedKt(air.oatC));
    fly(900, { throttleAxis: -1 });
    expect(cas()).toBeCloseTo(id === 'f-35b' ? 0 : 165, 0);
    fly(180, { throttleAxis: 1 });
    const fast = cas();
    fly(0.2, { flapsActual: 1 });
    expect(cas()).toBeLessThan(fast);
    expect(cas()).toBeGreaterThan(fast - 5);
    fly(120, { flapsActual: 1 });
    expect(cas()).toBeCloseTo(245, 2);
    fly(240, { flapsActual: 1, throttleAxis: -1 });
    expect(cas()).toBeCloseTo(id === 'f-35b' ? 0 : 125, 0);
  });

  it('keeps 3D travel at TAS during altitude changes and pitch handovers', () => {
    const model = createFlightModel(FLEET[id].motion, { ...environment, initialTargetAltM: 6000 });
    model.setTargetAltitude(12000);
    const dt = 1 / 60;
    let maxError = 0;
    for (let i = 0; i < 900; i++) {
      if (i === 420) model.setTargetAltitude(4000);
      const { x, y, z } = model.pose;
      const before = model.telemetry.tasKt;
      model.step({
        ...controls,
        dt,
        elapsed: i * dt,
        throttleAxis: 0,
        pitchAxis: i === 360 || i === 800 ? 1 : 0,
      });
      const p = model.pose;
      const distance = Math.hypot(p.x - x, p.y - y, p.z - z);
      const expected = ((before + model.telemetry.tasKt) * 0.5) / MPS_TO_KT;
      maxError = Math.max(maxError, Math.abs(distance / dt - expected));
    }
    expect(maxError).toBeLessThan(0.05);
    expect(model.pose.vy).toBeLessThan(0);
  });

  it('accelerates the aircraft and its cockpit indication together after manual throttle release', () => {
    const model = createFlightModel(FLEET[id].motion, { ...environment, initialTargetAltM: 6000 });
    const f = model.telemetry;
    for (let i = 0; i < 1000; i++) {
      model.step({ ...controls, elapsed: i * 0.2, dt: 0.2, throttleAxis: i < 5 ? 1 : 0 });
    }
    expect(f.iasKt).toBeCloseTo(limit, 1);
    expect(f.tasKt).toBeGreaterThan(790);
    expect(Math.hypot(model.pose.vx, model.pose.vz) * MPS_TO_KT).toBeCloseTo(f.tasKt, 5);
    expect(f.jet?.afterburner).toBeCloseTo(1);
  });
});

describe('delivered engine state', () => {
  it('drives motion, light, shock cells and audio together, inhibits reheat before swivel and restores after stowing', () => {
    const model = createFlightModel(FLEET['f-35b'].motion, environment);
    const f = model.telemetry;
    const start = f.tasKt;
    let elapsed = 0;
    const advance = (conversion = 0, n = 1) => {
      for (let i = 0; i < n; ++i) {
        elapsed += controls.dt;
        model.step({ ...controls, elapsed, stovlConversion: conversion });
      }
      const sound = listenerMix('f-35b', 'chase', f, 0, 0);
      expect(sound.jet).toEqual(f.jet);
      expect(exhaustState(f).burn).toBe(f.jet!.afterburner);
      expect(fighterLevels(sound).reheat).toBeCloseTo(f.jet!.afterburner * 0.235);
      return f.jet!;
    };
    expect(advance(0, 30).afterburner).toBe(0);
    const full = advance(0, 90);
    expect(full.afterburner).toBeGreaterThan(0.99);
    expect(f.tasKt).toBeGreaterThan(start + 5);
    model.step({ ...controls, dt: 0, throttleAxis: -1, stovlConversion: 1 });
    expect(f.jet).toEqual(full);
    expect(advance(0.14).afterburner).toBeCloseTo(0.5);
    const dry = advance(0.35);
    expect(dry.afterburner).toBe(0);
    expect(dry.axialThrustN).toBeLessThan(full.axialThrustN);
    expect(advance(0.7).axialThrustN).toBeLessThan(dry.axialThrustN);
    expect(advance(1, 10)).toMatchObject({ axialThrustN: 0, afterburner: 0 });
    expect(advance(NaN).afterburner).toBe(0);
    expect(advance(0, 60).afterburner).toBeGreaterThan(0.99);
    const swap = createFlightModel(HEAVY_CRUISE, environment, model);
    expect(swap.telemetry.jet).toBeUndefined();
    model.setRegion('swiss-alps');
    expect(f.jet!.afterburner).toBe(0);
  });
  it('ignores lift commands on the C and rejects invalid engine ratings', () => {
    const profile = FLEET['f-35c'].motion;
    const { fly } = runEngine('f-35c');
    expect(fly(5, { throttleAxis: 1, stovlConversion: 1 }).afterburner).toBeGreaterThan(0.99);
    expect(() =>
      createFlightModel({ ...profile, jet: { ...profile.jet, maximumN: 0 } }, environment),
    ).toThrow(/turbofan/);
  });
});

describe('F135 audio', () => {
  const telemetry = createFlightModel(FLEET['f-35c'].motion, environment).telemetry;
  const mix = (afterburner: number, front = 0, cabin = false) =>
    listenerMix(
      'f-35c',
      cabin ? 'cockpit' : 'chase',
      { ...telemetry, jet: { ...telemetry.jet!, afterburner } },
      0,
      front,
    );
  it.each(['f-35b', 'f-35c'] as const)(
    'keeps %s wind responsive past 440 KIAS with steady engine power',
    (id) => {
      const wind = (iasKt: number) =>
        listenerMix(id, 'cockpit', { ...telemetry, iasKt }, 0, 0).speed;
      expect(wind(440)).toBeLessThan(wind(550));
      expect(wind(550)).toBeLessThan(wind(630));
      expect(wind(630)).toBeLessThan(wind(700));
      expect(wind(NaN)).toBe(0);
    },
  );
  it('projects the inlet forward and reheat aft, with a quieter cockpit and a dry fallback', () => {
    const rear = fighterLevels(mix(1));
    const nose = fighterLevels(mix(1, 1));
    expect(nose.intake).toBeGreaterThan(rear.intake);
    expect(rear.exhaust).toBeGreaterThan(nose.exhaust);
    expect(rear.reheat).toBeGreaterThan(nose.reheat);
    expect(rear.shockRate).toBeGreaterThan(nose.shockRate);
    expect(fighterLevels(mix(1, 0, true)).reheat).toBeLessThan(rear.reheat);
    expect(fighterLevels(mix(NaN)).reheat).toBe(0);
    for (const id of ['c-17', 'sr22t', null] as const) {
      expect(listenerMix(id, 'chase', telemetry, 0, 0).jet).toBeUndefined();
    }
  });
  it('fires once on light-off, suppresses chatter and skips stale cues after gaps or camera cuts', () => {
    const light = ignitionDetector();
    const sequence = [1, 0, 0.1, 0.8, 0.04, 0.4, 0, 0.1, 0];
    expect(sequence.map((burn, i) => light(i * 0.06, mix(burn, 0, i === 3)))).toEqual([
      false,
      false,
      true,
      false,
      false,
      false,
      false,
      true,
      false,
    ]);
    expect(light(4, mix(1))).toBe(false);
  });
});
