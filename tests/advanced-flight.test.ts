import { describe, expect, it } from 'vitest';
import {
  HEAVY_CRUISE,
  LIGHT_CRUISE,
  SUPER_HEAVY_CRUISE,
  TRANSPORT_CRUISE,
  supportsAdvancedHandling,
  type FixedWingProfile,
} from '@/config/flight-profiles';
import { createFlightModel, type FlightModel, type MotionStep } from '@/simulation/flight-model';
import {
  liftShape,
  ADVANCED_REFERENCE_ALTITUDE_M,
  thrustRatio,
} from '@/simulation/advanced-flight';
import { DEG_TO_RAD, KT_TO_MPS, clamp } from '@/simulation/flight-atmosphere';
import { cruisePropulsion, THROTTLE_MIN, throttleLever } from '@/simulation/propulsion';
import { preferences } from '@/platform/storage/preferences';

const aircraft = [LIGHT_CRUISE, HEAVY_CRUISE, TRANSPORT_CRUISE, SUPER_HEAVY_CRUISE];
const neutral: MotionStep = {
  dt: 1 / 60,
  elapsed: 0,
  weather: 'sky-clear',
  inCloud: 0,
  turnResponse: 'standard',
  autoLevel: true,
  rollAxis: 0,
  pitchAxis: 0,
  rudderAxis: 0,
  throttleAxis: 0,
  level: false,
  handling: 'advanced',
};

function fly(
  profile: FixedWingProfile = LIGHT_CRUISE,
  { altM = ADVANCED_REFERENCE_ALTITUDE_M, fps = 60, terrain = 0 } = {},
) {
  const model = createFlightModel(profile, {
    sampleElevation: () => terrain,
    initialAutopilot: false,
  });
  model.spawn({
    label: 'Test',
    headingDeg: 90,
    altM,
    exactAltitude: true,
  });
  const dt = 1 / fps;
  let elapsed = 0;
  const run = (
    seconds: number,
    input: Partial<MotionStep> | ((m: FlightModel) => Partial<MotionStep>) = {},
  ) => {
    for (let i = 0; i < Math.round(seconds * fps); i++) {
      elapsed += dt;
      const extra = typeof input === 'function' ? input(model) : input;
      model.step({ ...neutral, ...extra, dt, elapsed });
    }
  };
  return { model, run };
}

function enterStall(model: FlightModel, run: ReturnType<typeof fly>['run']) {
  let trim = 0;
  for (let t = 0; t < 300 && !model.telemetry.stall; t += neutral.dt) {
    const { vsiFpm, posY } = model.telemetry;
    const error = (ADVANCED_REFERENCE_ALTITUDE_M - posY) / 30 - vsiFpm / 600;
    trim = clamp(trim + error * 0.002, -1, 1);
    run(neutral.dt, { throttleAxis: -1, pitchAxis: clamp(trim + error * 0.1, -1, 1) });
  }
  return model.telemetry.stall;
}

function stallIasKt(profile: FixedWingProfile, flaps = 0) {
  const { model, run } = fly(profile);
  model.setFlaps(flaps);
  run(8);
  if (!enterStall(model, run)) throw new Error(`No stall at ${profile.cruiseKt} kt cruise`);
  return model.telemetry.iasKt;
}

describe('advanced handling', () => {
  it.each(aircraft)('holds trimmed cruise at $cruiseKt kt with the stick released', (profile) => {
    expect(supportsAdvancedHandling(profile)).toBe(true);
    const { model, run } = fly(profile);
    run(60);
    expect(Math.abs(model.pose.y - ADVANCED_REFERENCE_ALTITUDE_M)).toBeLessThan(30);
    expect(model.telemetry.tasKt).toBeCloseTo(profile.cruiseKt, 0);
    expect(model.telemetry.stall).toBe(false);
  });

  it('flies an untuned fixed-wing profile with assisted controls', () => {
    const { advanced: _advanced, ...legacy } = LIGHT_CRUISE;
    expect(supportsAdvancedHandling(legacy)).toBe(false);
    const selected = fly(legacy);
    const assisted = fly(legacy);
    const input = { rollAxis: 1, pitchAxis: 0.25, throttleAxis: -1 };
    selected.run(2, input);
    assisted.run(2, { ...input, handling: 'assisted' });
    expect(selected.model.pose).toEqual(assisted.model.pose);
    expect(selected.model.telemetry).toEqual(assisted.model.telemetry);
  });

  it.each([{ rollLag: 0 }, { glideRatio: NaN }, { stallAoaDeg: LIGHT_CRUISE.advanced.trimAoaDeg }])(
    'rejects invalid advanced tuning (%j)',
    (patch) => {
      const advanced = { ...LIGHT_CRUISE.advanced, ...patch };
      expect(() => fly({ ...LIGHT_CRUISE, advanced })).toThrow(RangeError);
    },
  );

  it('holds bank after the pilot releases the stick', () => {
    const advanced = fly();
    advanced.run(0.5, { rollAxis: 1 });
    advanced.run(3);
    const assisted = fly();
    assisted.run(0.5, { rollAxis: 1, handling: 'assisted' });
    assisted.run(3, { handling: 'assisted' });
    expect(Math.abs(advanced.model.telemetry.rollDeg)).toBeGreaterThan(20);
    expect(Math.abs(assisted.model.telemetry.rollDeg)).toBeLessThan(5);
  });

  it('banks under rudder and levels on command', () => {
    const { model, run } = fly();
    run(1, { rudderAxis: 1 });
    expect(model.rudder).toBeGreaterThan(0);
    expect(model.telemetry.rollDeg).toBeGreaterThan(5);
    run(3, { level: true });
    expect(Math.abs(model.telemetry.rollDeg)).toBeLessThan(1);
  });

  it('rolls past the assisted bank limit and through inverted', () => {
    const { model, run } = fly();
    let steepest = 0;
    run(5, (m) => {
      steepest = Math.max(steepest, Math.abs(m.telemetry.rollDeg));
      return { rollAxis: 1 };
    });
    expect(steepest).toBeGreaterThan(170);
    expect(Number.isFinite(model.pose.yawRad)).toBe(true);
  });

  it('rolls faster in a light aircraft than in a widebody', () => {
    const rollAfter = (profile: FixedWingProfile) => {
      const { model, run } = fly(profile);
      run(1, { rollAxis: 1 });
      return model.telemetry.rollDeg;
    };
    expect(rollAfter(LIGHT_CRUISE)).toBeGreaterThan(rollAfter(HEAVY_CRUISE) * 2);
  });

  it('responds faster to rapid pitch commands within the same load limit', () => {
    const normal = fly();
    const rapid = fly();
    normal.run(0.25, { pitchAxis: 1 });
    rapid.run(0.25, { pitchAxis: 1, rapidPitch: true });
    expect(rapid.model.pose.vy).toBeGreaterThan(normal.model.pose.vy);
    expect(rapid.model.telemetry.gLoad).toBeLessThanOrEqual(LIGHT_CRUISE.advanced.loadLimit);
  });

  it('trades airspeed for height in a climb', () => {
    const { model, run } = fly();
    run(2, { pitchAxis: 0.3 });
    run(4);
    expect(model.pose.y).toBeGreaterThan(ADVANCED_REFERENCE_ALTITUDE_M + 50);
    expect(model.telemetry.tasKt).toBeLessThan(LIGHT_CRUISE.cruiseKt - 15);
    const { vx, vy, vz } = model.pose;
    expect(model.telemetry.groundSpeedKt).toBeCloseTo(Math.hypot(vx, vz) / KT_TO_MPS, 5);
    expect(Math.hypot(vx, vy, vz)).toBeCloseTo(model.telemetry.tasKt * KT_TO_MPS, 5);
  });

  it('leaves the throttle where the pilot set it and lets speed respond to thrust', () => {
    const idle = fly();
    const full = fly();
    idle.run(2, { throttleAxis: -1 });
    full.run(2, { throttleAxis: 1 });
    idle.run(4);
    full.run(4);
    expect(throttleLever(idle.model.telemetry.throttle)).toBe(0);
    expect(throttleLever(full.model.telemetry.throttle)).toBe(1);
    expect(idle.model.telemetry.tasKt).toBeLessThan(LIGHT_CRUISE.cruiseKt);
    expect(full.model.telemetry.tasKt).toBeGreaterThan(LIGHT_CRUISE.cruiseKt);
    expect(full.model.telemetry.rpm).toBeGreaterThan(idle.model.telemetry.rpm);
  });

  it('replays a climbing turn at different refresh rates', () => {
    const maneuver = (fps: number) => {
      const { model, run } = fly(LIGHT_CRUISE, { fps });
      run(1, { rollAxis: 0.5, pitchAxis: 0.2, throttleAxis: 1 });
      run(2, { pitchAxis: 0.1 });
      run(1, { rollAxis: -0.5 });
      return model.telemetry;
    };
    const reference = maneuver(120);
    for (const fps of [15, 30, 60, 90, 240]) {
      const result = maneuver(fps);
      expect(Math.abs(result.posY - reference.posY)).toBeLessThan(0.5);
      expect(Math.abs(result.tasKt - reference.tasKt)).toBeLessThan(0.1);
      expect(Math.abs(result.headingDeg - reference.headingDeg)).toBeLessThan(0.1);
      expect(Math.abs(result.rollDeg - reference.rollDeg)).toBeLessThan(0.1);
    }
  });

  it('turns with bank and pulls more than one g in a level turn', () => {
    const { model, run } = fly();
    const heading = model.telemetry.headingDeg;
    run(0.8, { rollAxis: 1 });
    run(8, (m) => ({ pitchAxis: m.telemetry.vsiFpm < 0 ? 0.15 : 0.05 }));
    expect(Math.abs(model.telemetry.headingDeg - heading)).toBeGreaterThan(20);
    expect(model.telemetry.gLoad).toBeGreaterThan(1.1);
  });

  it('stalls at a different indicated airspeed for each aircraft, lower with flaps', () => {
    const light = stallIasKt(LIGHT_CRUISE);
    const heavy = stallIasKt(HEAVY_CRUISE);
    const transport = stallIasKt(TRANSPORT_CRUISE);
    expect(light).toBeGreaterThan(55);
    expect(light).toBeLessThan(80);
    expect(heavy).toBeGreaterThan(transport);
    expect(transport).toBeGreaterThan(light * 1.5);
    expect(stallIasKt(SUPER_HEAVY_CRUISE)).toBeGreaterThan(light * 1.5);
    expect(stallIasKt(LIGHT_CRUISE, 1)).toBeLessThan(light * 0.92);
  });

  it('drops a wing on a sustained stall and recovers when the pilot lowers the nose', () => {
    const { model, run } = fly();
    expect(enterStall(model, run)).toBe(true);
    expect(model.telemetry.aoaDeg).toBeGreaterThan(LIGHT_CRUISE.advanced.stallAoaDeg - 0.1);
    run(1, { pitchAxis: 1 });
    expect(Math.abs(model.telemetry.rollDeg)).toBeGreaterThan(5);
    run(3, { pitchAxis: -0.3, throttleAxis: 1, level: true });
    expect(Math.abs(model.telemetry.rollDeg)).toBeLessThan(2);
    expect(model.telemetry.stall).toBe(false);
    expect(model.telemetry.aoaDeg).toBeLessThan(LIGHT_CRUISE.advanced.stallAoaDeg);
  });

  it.each([
    { limit: LIGHT_CRUISE.envelope.manualCeilingM, direction: 1 },
    { limit: LIGHT_CRUISE.envelope.minimumAglM, direction: -1 },
  ])('stops at $limit m and responds to a reversal', ({ limit, direction }) => {
    const { model, run } = fly(LIGHT_CRUISE, { altM: limit - direction * 10 });
    for (let i = 0; i < 120; i++) {
      run(neutral.dt, { pitchAxis: direction });
      expect((model.pose.y - limit) * direction).toBeLessThanOrEqual(0);
    }
    expect(model.pose.y).toBe(limit);
    expect(model.pose.vy).toBe(0);
    run(1, { pitchAxis: -direction });
    expect((model.pose.y - limit) * direction).toBeLessThan(0);
  });

  it.each(aircraft)('takes over an autopilot climb smoothly at $cruiseKt kt', (profile) => {
    const { model, run } = fly(profile);
    model.setAutopilot(true);
    model.setTargetAltitude(profile.envelope.maximumM);
    run(2);
    const { pitchDeg, vsiFpm, tasKt } = model.telemetry;
    const groundSpeedKt = Math.hypot(model.pose.vx, model.pose.vz) / KT_TO_MPS;
    expect(vsiFpm).toBeGreaterThan(0);
    run(neutral.dt, { pitchAxis: -1 });
    expect(model.autopilot).toBe(false);
    expect(model.verticalMode).toBe('pitch');
    expect(Math.abs(model.telemetry.pitchDeg - pitchDeg)).toBeLessThan(1);
    expect(Math.abs(model.telemetry.vsiFpm / vsiFpm - 1)).toBeLessThan(0.05);
    expect(Math.abs(model.telemetry.tasKt - tasKt)).toBeLessThan(1);
    expect(model.telemetry.groundSpeedKt).toBeCloseTo(groundSpeedKt, 0);
  });

  it('preserves motion when switching to assisted flight in a steep climb', () => {
    const { model, run } = fly(LIGHT_CRUISE, { altM: 4000 });
    run(5, { pitchAxis: 1 });
    const { y, vy, vx, vz } = model.pose;
    const { tasKt } = model.telemetry;
    expect(model.telemetry.groundSpeedKt).toBeCloseTo(Math.hypot(vx, vz) / KT_TO_MPS, 5);
    expect(y).toBeGreaterThan(4100);
    expect(vy).toBeGreaterThan(0);
    run(neutral.dt, { handling: 'assisted' });
    expect(Math.abs(model.pose.y - y - vy * neutral.dt)).toBeLessThan(0.1);
    expect(Math.abs(model.pose.vy - vy)).toBeLessThan(5);
    const horizontal = Math.hypot(model.pose.vx, model.pose.vz);
    expect(Math.abs(horizontal - Math.hypot(vx, vz))).toBeLessThan(2);
    expect(model.telemetry.groundSpeedKt).toBeCloseTo(horizontal / KT_TO_MPS, 5);
    expect(Math.abs(model.telemetry.tasKt - tasKt)).toBeLessThan(1);
    run(1, { handling: 'assisted' });
    expect(model.pose.y - y).toBeGreaterThan(0);
    expect(model.pose.y - y).toBeLessThan(LIGHT_CRUISE.cruiseKt * KT_TO_MPS);
  });

  it('keeps the new bank on return to assisted flight with auto-level off', () => {
    const { model, run } = fly();
    const hold = { handling: 'assisted', autoLevel: false } as const;
    run(1, { ...hold, rollAxis: 1 });
    run(1, hold);
    expect(model.telemetry.rollDeg).toBeGreaterThan(10);
    run(0.6, { autoLevel: false, rollAxis: -1 });
    run(1, { autoLevel: false });
    const bank = model.telemetry.rollDeg;
    expect(bank).toBeLessThan(-5);
    run(3, hold);
    expect(Math.abs(model.telemetry.rollDeg - bank)).toBeLessThan(1);
  });

  it('keeps indicating descent when a pilot selects a higher altitude in manual flight', () => {
    const { model, run } = fly();
    run(2, { pitchAxis: -0.3 });
    expect(model.pose.vy).toBeLessThan(-1);
    const selected = model.setTargetAltitude(LIGHT_CRUISE.envelope.maximumM);
    expect(selected).toBeGreaterThan(model.pose.y);
    expect(model.getAltitudeState()).toMatchObject({ mode: 'DES', selectedAltM: selected });
    expect(model.telemetry.altMode).toBe('DES');
    model.step({ ...neutral, dt: 0 });
    for (let i = 0; i < 60; i++) {
      expect(model.telemetry.altMode).toBe('DES');
      run(neutral.dt);
    }
    expect(model.pose.vy).toBeLessThan(-1);
    expect(model.verticalMode).toBe('pitch');
    expect(model.telemetry.altMode).toBe('DES');
    model.setAutopilot(true);
    run(4);
    expect(model.telemetry.altMode).toBe('CLB');
    expect(model.pose.vy).toBeGreaterThan(0);
  });

  it('activates terrain clearance guidance when the autopilot takes over', () => {
    const { model, run } = fly(LIGHT_CRUISE, { altM: 4000, terrain: 3500 });
    run(1, { pitchAxis: -0.3 });
    expect(model.telemetry.msaFloorM).toBeGreaterThan(model.telemetry.selectedAltM);
    expect(model.telemetry.msaActive).toBe(false);
    expect(model.getAltitudeState().msaActive).toBe(false);
    model.setAutopilot(true);
    expect(model.telemetry.msaActive).toBe(true);
    expect(model.getAltitudeState().msaActive).toBe(true);
    run(2);
    expect(model.pose.vy).toBeGreaterThan(0);
  });

  it('reacquires altitude hold after a manually banked climb', () => {
    const { model, run } = fly();
    run(1, { rollAxis: 1 });
    run(1, { pitchAxis: 0.4 });
    model.setAutopilot(true);
    run(30);
    expect(model.autopilot).toBe(true);
    expect(model.verticalMode).toBe('altitude');
    expect(Math.abs(model.pose.y - model.telemetry.selectedAltM)).toBeLessThan(1);
    expect(Math.abs(model.telemetry.rollDeg)).toBeLessThanOrEqual(LIGHT_CRUISE.lateral.bank + 1);
    for (const value of Object.values(model.pose)) expect(Number.isFinite(value)).toBe(true);
  });

  it('is ignored while the autopilot flies', () => {
    const model = createFlightModel(LIGHT_CRUISE, { sampleElevation: () => 0 });
    const twin = createFlightModel(LIGHT_CRUISE, { sampleElevation: () => 0 });
    for (let i = 1; i <= 120; i++) {
      model.step({ ...neutral, elapsed: i / 60 });
      twin.step({ ...neutral, handling: 'assisted', elapsed: i / 60 });
    }
    expect(model.pose).toEqual(twin.pose);
  });

  it('shapes lift and thrust around the trim point', () => {
    const stall = LIGHT_CRUISE.advanced.stallAoaDeg * DEG_TO_RAD;
    expect(liftShape(stall / 2, stall)).toBe(stall / 2);
    expect(liftShape(stall * 1.5, stall)).toBeLessThan(stall);
    expect(liftShape(-stall * 1.5, stall)).toBeGreaterThan(-stall);
    for (const profile of aircraft) {
      const trim = cruisePropulsion(profile).throttle;
      expect(thrustRatio(profile, trim)).toBeCloseTo(1);
      expect(thrustRatio(profile, 1)).toBeGreaterThan(1);
      expect(thrustRatio(profile, THROTTLE_MIN)).toBeLessThan(0.1);
    }
  });

  it('remembers the handling preference', () => {
    expect(preferences.handling.read()).toBe('assisted');
    preferences.handling.write('advanced');
    expect(preferences.handling.read()).toBe('advanced');
    preferences.handling.write('assisted');
  });
});
