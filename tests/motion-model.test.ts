import { describe, expect, it } from 'vitest';
import { LIGHT_CRUISE, HEAVY_CRUISE, type FixedWingProfile } from '@/config/flight-profiles';
import { KT_TO_MPS, HARD_TERRAIN_FLOOR_M, MANUAL_CEILING_M } from '@/simulation/flight-atmosphere';
import { createFlightModel, type FlightModel, type MotionStep } from '@/simulation/flight-model';

const environment = { sampleElevation: () => 0 };
const spawn = { label: 'Example', headingDeg: 126, altM: 5432, exactAltitude: true };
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
};

function advance(model: FlightModel, frames: number, input: Partial<MotionStep> = {}, offset = 0) {
  const step = { ...neutral, ...input };
  for (let i = 1; i <= frames; i++) {
    model.step({ ...step, elapsed: (i + offset) * step.dt });
  }
}

const testProfile: FixedWingProfile = {
  ...LIGHT_CRUISE,
  minimumKt: 90,
  cruiseKt: 115,
  maximumKt: 136,
  fullFlaps: { minimumKt: 82, cruiseKt: 100, maximumKt: 108 },
  speedResponse: 2,
  turbulence: 0,
  pitch: { curve: 'path', trimRad: 0.05 },
  longitudinal: { ...HEAVY_CRUISE.longitudinal, noseUp: 13, noseDown: 10 },
  lateral: { ...HEAVY_CRUISE.lateral, bank: 13 },
  rpm: {
    initial: 900,
    base: 900,
    throttleGain: 200,
    climbGain: 0,
    speedGain: 0,
    minimum: 850,
    maximum: 1100,
  },
};

describe('numerical flight model', () => {
  it('supports an independent speed envelope, engine, pitch, bank and gust response', () => {
    const aircraft = createFlightModel(testProfile, environment);
    const calm = createFlightModel(testProfile, environment);
    for (const model of [aircraft, calm]) {
      model.spawn(spawn);
      expect(model.telemetry.tasKt).toBeCloseTo(115);
      expect(model.telemetry.rpm).toBe(900);
      expect(model.getAltitudeState()).toMatchObject({ selectedAltM: 5000, currentAltM: 5432 });
    }
    for (let i = 1; i <= 420; i++) {
      const step = { ...neutral, elapsed: i * neutral.dt, rollAxis: 1, throttleAxis: 1 };
      aircraft.step({ ...step, inCloud: 1, weather: 'thunderstorm' });
      calm.step(step);
    }
    expect(aircraft.pose).toEqual(calm.pose);
    expect(aircraft.telemetry.rollDeg).toBeGreaterThan(60);
    expect(aircraft.telemetry.tasKt).toBeGreaterThan(133);
    expect(aircraft.telemetry.tasKt).toBeLessThan(136);
    expect(aircraft.telemetry.rpm).toBeCloseTo(1100, 2);
    expect(aircraft.autopilot).toBe(false);
    aircraft.setFlaps(2);
    expect(aircraft.flapsTarget).toBe(1);
    for (let i = 0; i < 500; i++)
      aircraft.step({ ...neutral, elapsed: 7 + i * neutral.dt, throttleAxis: -1 });
    expect(aircraft.telemetry.tasKt).toBeCloseTo(82, 2);
    expect(aircraft.telemetry.throttle).toBeCloseTo(0.24, 7);
  });

  it('transfers the selected altitude, route, climb, attitude and flaps without aliasing the old state', () => {
    const before = createFlightModel(LIGHT_CRUISE, environment);
    before.spawn(spawn);
    before.setTargetAltitude(7000);
    before.setFlaps(0.5);
    for (let i = 0; i < 40; i++) before.step({ ...neutral, rollAxis: -1, rudderAxis: -1 });
    const pose = { ...before.pose };
    const telemetry = { ...before.telemetry };
    const after = createFlightModel(HEAVY_CRUISE, environment, before);
    expect(after.getAltitudeState()).toEqual(before.getAltitudeState());
    expect(after.flapsTarget).toBe(0.5);
    expect(after.autopilot).toBe(false);
    expect(after.headingHoldRad).toBe(before.headingHoldRad);
    expect(after.pose).toMatchObject({
      x: pose.x,
      y: pose.y,
      z: pose.z,
      vy: pose.vy,
    });
    expect(after.pose.pitchRad).toBeCloseTo(pose.pitchRad, 12);
    expect(after.pose.bankRightRad).toBeCloseTo(pose.bankRightRad, 12);
    expect(after.pose.yawRad).toBeCloseTo(Math.atan2(-pose.vx, -pose.vz), 12);
    expect(Math.hypot(after.pose.vx, after.pose.vy, after.pose.vz)).toBeCloseTo(
      488 * KT_TO_MPS,
      10,
    );
    expect(after.telemetry).toMatchObject({
      activeWaypoint: 'EXAMPLE',
      flaps: telemetry.flaps,
      tourWaypointIndex: null,
    });
    after.applyOriginShift(10, -30);
    after.step(neutral);
    expect(before.telemetry).toEqual(telemetry);
    expect(before.pose).toEqual(pose);
  });

  it('advances along the tour on autopilot and retains the active leg through an aircraft change', () => {
    const model = createFlightModel(HEAVY_CRUISE, environment);
    const first = model.telemetry.activeWaypoint;
    for (let i = 0; i < 600 && model.telemetry.activeWaypoint === first; i++) {
      model.step({ ...neutral, dt: 0.2, elapsed: i * 0.2 });
    }
    expect(model.telemetry.activeWaypoint).not.toBe(first);
    expect(model.telemetry.tourWaypointIndex).toBe(1);
    const replacement = createFlightModel(LIGHT_CRUISE, environment, model);
    expect(replacement.telemetry.activeWaypoint).toBe(model.telemetry.activeWaypoint);
    expect(replacement.headingHoldRad).toBeNull();
    expect(replacement.autopilot).toBe(true);
  });

  it('does not integrate, consume manual input or advance a waypoint during a redraw', () => {
    const model = createFlightModel(HEAVY_CRUISE, environment);
    const pose = { ...model.pose };
    const index = model.telemetry.tourWaypointIndex;
    for (const dt of [0, -1, 0]) {
      model.step({
        ...neutral,
        dt,
        rollAxis: 1,
        pitchAxis: 1,
        throttleAxis: 1,
        rudderAxis: 1,
        level: true,
      });
      expect(model.autopilot).toBe(true);
      expect(model.pose).toEqual(pose);
      expect(model.telemetry.tourWaypointIndex).toBe(index);
    }
  });

  it.each([LIGHT_CRUISE, HEAVY_CRUISE])(
    'hands a climb to the pilot and back without a jump at $cruiseKt kt',
    (profile) => {
      const model = createFlightModel(profile, environment);
      model.spawn({ ...spawn, altM: 7000 });
      model.setTargetAltitude(12000);
      advance(model, 120);
      const before = { ...model.telemetry };
      expect(before.pitchDeg).toBeGreaterThan(0);
      advance(model, 1, { pitchAxis: -1 }, 120);
      expect(model.autopilot).toBe(false);
      expect(Math.abs(model.telemetry.pitchDeg - before.pitchDeg)).toBeLessThan(1);
      expect(Math.abs(model.telemetry.vsiFpm / before.vsiFpm - 1)).toBeLessThan(0.05);
      advance(model, 299, { pitchAxis: -1 }, 121);
      expect(model.pose.vy).toBeLessThan(0);
      expect(model.getAltitudeState().mode).toBe('DES');
      const pitch = model.telemetry.pitchDeg;
      model.setAutopilot(true);
      advance(model, 1, {}, 420);
      expect(Math.abs(model.telemetry.pitchDeg - pitch)).toBeLessThan(1);
      advance(model, 239, {}, 421);
      expect(model.telemetry.altMode).toBe('CLB');
      expect(model.pose.vy).toBeGreaterThan(0);
    },
  );

  it('preserves the magnitude of an analog pitch command up to full deflection', () => {
    const pitchFor = (pitchAxis: number) => {
      const model = createFlightModel(testProfile, environment);
      advance(model, 180, { pitchAxis });
      return model.telemetry.pitchDeg;
    };
    const fullUp = pitchFor(1);
    const halfUp = pitchFor(0.5);
    const tinyUp = pitchFor(0.001);
    const halfDown = pitchFor(-0.5);
    const fullDown = pitchFor(-1);
    expect(tinyUp).toBeGreaterThan(0);
    expect(halfUp).toBeCloseTo(fullUp * 0.5, 1);
    expect(halfDown).toBeCloseTo(fullDown * 0.5, 1);
    expect(fullDown).toBeCloseTo(-fullUp, 1);
  });

  it('supports 360-degree free roll and holds inverted attitude when auto-level is off', () => {
    const model = createFlightModel(LIGHT_CRUISE, environment);
    model.spawn({ ...spawn, headingDeg: 0, altM: 8000 });
    const hold = { autoLevel: false };
    // Roll right past 180 degrees (inverted) and complete a full 360-degree roll.
    let sawInverted = false;
    let prevRoll = model.telemetry.rollDeg;
    let wrapped = false;
    for (let i = 1; i <= 60 * 18; i++) {
      model.step({ ...neutral, ...hold, elapsed: i * neutral.dt, rollAxis: 1 });
      if (Math.abs(model.telemetry.rollDeg) > 150) sawInverted = true;
      if (prevRoll > 120 && model.telemetry.rollDeg < -120) wrapped = true;
      prevRoll = model.telemetry.rollDeg;
    }
    expect(sawInverted).toBe(true);
    expect(wrapped).toBe(true);
    expect(Number.isFinite(model.pose.x)).toBe(true);
    expect(Number.isFinite(model.pose.y)).toBe(true);
    expect(Number.isFinite(model.pose.z)).toBe(true);
  });

  it('pitches relative to aircraft attitude when banked 90 degrees and when inverted', () => {
    const hold = { autoLevel: false };

    // 1. Banked ~90 degrees right: pulling pitch (+1) turns the nose right horizontally,
    // rather than pitching up vertically into the sky.
    const banked = createFlightModel(LIGHT_CRUISE, environment);
    banked.spawn({ ...spawn, headingDeg: 0, altM: 8000 });
    // Roll right until close to 90° bank.
    let frame = 0;
    while (banked.telemetry.rollDeg < 88 && frame < 600) {
      frame += 1;
      banked.step({ ...neutral, ...hold, elapsed: frame * neutral.dt, rollAxis: 1 });
    }
    // Settle roll rate to 0 at ~90° bank.
    advance(banked, 40, hold, frame);
    frame += 40;
    const hdgBeforePull = banked.telemetry.headingDeg;
    const pitchBeforePull = banked.telemetry.pitchDeg;
    const altBeforePull = banked.pose.y;
    // Pull stick back for 1 second while knife-edge right.
    advance(banked, 60, { ...hold, pitchAxis: 1 }, frame);
    const headingDelta = (banked.telemetry.headingDeg - hdgBeforePull + 360) % 360;
    // Pulling back at 90° right bank should strongly turn right (heading increases),
    // with minimal vertical climb compared to upright pull.
    expect(headingDelta).toBeGreaterThan(15);
    expect(headingDelta).toBeLessThan(90);
    expect(Math.abs(banked.telemetry.pitchDeg - pitchBeforePull)).toBeLessThan(6);
    expect(Math.abs(banked.pose.y - altBeforePull)).toBeLessThan(35);

    // 2. Inverted (~180 degrees bank): pulling pitch (+1) dives toward the ground,
    // and pushing pitch (-1) climbs toward the sky.
    const inverted = createFlightModel(LIGHT_CRUISE, environment);
    inverted.spawn({ ...spawn, headingDeg: 0, altM: 8000 });
    frame = 0;
    while (Math.abs(inverted.telemetry.rollDeg) < 175 && frame < 1200) {
      frame += 1;
      inverted.step({ ...neutral, ...hold, elapsed: frame * neutral.dt, rollAxis: 1 });
    }
    advance(inverted, 40, hold, frame);
    frame += 40;
    const altBeforeInvertedPull = inverted.pose.y;
    advance(inverted, 90, { ...hold, pitchAxis: 1 }, frame);
    frame += 90;
    expect(inverted.pose.pitchRad).toBeLessThan(-0.2);
    expect(inverted.pose.vy).toBeLessThan(0);
    expect(inverted.pose.y).toBeLessThan(altBeforeInvertedPull - 10);

    // Now push stick (-1) while inverted: nose pitches up toward the sky and climbs.
    advance(inverted, 180, { ...hold, pitchAxis: -1 }, frame);
    expect(inverted.pose.pitchRad).toBeGreaterThan(0.15);
    expect(inverted.pose.vy).toBeGreaterThan(0);
  });

  it('completes a continuous vertical loop without gimbal lock', () => {
    const model = createFlightModel(LIGHT_CRUISE, environment);
    model.spawn({ ...spawn, headingDeg: 0, altM: 9000 });
    const hold = { autoLevel: false };
    let sawSteepClimb = false;
    let sawInvertedTop = false;
    let sawSteepDive = false;
    for (let i = 1; i <= 60 * 18; i++) {
      model.step({ ...neutral, ...hold, elapsed: i * neutral.dt, pitchAxis: 1 });
      if (model.telemetry.pitchDeg > 70) sawSteepClimb = true;
      if (Math.abs(model.telemetry.rollDeg) > 150) sawInvertedTop = true;
      if (model.telemetry.pitchDeg < -70) sawSteepDive = true;
      expect(Number.isFinite(model.pose.qx)).toBe(true);
      expect(Number.isFinite(model.pose.qw)).toBe(true);
      expect(Number.isFinite(model.pose.y)).toBe(true);
    }
    expect(sawSteepClimb).toBe(true);
    expect(sawInvertedTop).toBe(true);
    expect(sawSteepDive).toBe(true);
  });

  it('sustains a pitch command as the stick fluctuates', () => {
    const steady = createFlightModel(testProfile, environment);
    const varying = createFlightModel(testProfile, environment);
    advance(steady, 60, { pitchAxis: 1 });
    for (let i = 0; i < 60; i++) {
      advance(varying, 1, { pitchAxis: i % 2 ? 0.99 : 1 }, i);
    }
    expect(varying.telemetry.pitchDeg).toBeCloseTo(steady.telemetry.pitchDeg, 1);
  });

  it('keeps manual guidance and actual climb indications through an aircraft change', () => {
    const model = createFlightModel(HEAVY_CRUISE, environment);
    model.spawn({ ...spawn, altM: 7000 });
    advance(model, 300, { pitchAxis: 1 });
    expect(model.pose.vy).toBeGreaterThan(0);
    expect(model.telemetry.altMode).toBe('CLB');
    expect(model.getAltitudeState().mode).toBe('CLB');
    const climbing = createFlightModel(LIGHT_CRUISE, environment, model);
    advance(climbing, 1, { autoLevel: false }, 300);
    expect(climbing.telemetry.pitchDeg).toBeCloseTo(model.telemetry.pitchDeg, 1);
    const limit = LIGHT_CRUISE.cruiseKt * KT_TO_MPS;
    expect(model.pose.vy).toBeGreaterThan(limit);
    expect(climbing.pose.vy).toBeGreaterThan(limit * 0.95);
    expect(Math.hypot(climbing.pose.vx, climbing.pose.vy, climbing.pose.vz)).toBeCloseTo(limit, 4);
    advance(model, 600, {}, 300);
    expect(model.telemetry.altMode).toBe('ALT');
    expect(Math.abs(model.pose.vy)).toBeLessThan(1);
    const next = createFlightModel(LIGHT_CRUISE, environment, model);
    advance(next, 120, {}, 900);
    expect(next.autopilot).toBe(false);
    expect(Math.abs(next.pose.y - model.pose.y)).toBeLessThan(5);
    expect(next.telemetry.altMode).toBe('ALT');
  });

  it('levels both axes on one command even when automatic leveling is disabled', () => {
    const model = createFlightModel(testProfile, environment);
    const hold = { autoLevel: false };
    advance(model, 120, { ...hold, pitchAxis: 1, rollAxis: -1 });
    advance(model, 60, hold, 120);
    expect(model.pose.pitchRad).toBeGreaterThan(0.1);
    expect(model.pose.bankRightRad).toBeLessThan(-0.1);
    advance(model, 1, { ...hold, level: true }, 180);
    advance(model, 360, hold, 181);
    expect(model.pose.pitchRad).toBeCloseTo(0, 4);
    expect(model.pose.bankRightRad).toBeCloseTo(0, 4);
  });

  it('replays a pitch reversal and release at different refresh rates', () => {
    const fly = (fps: number) => {
      const model = createFlightModel(testProfile, environment);
      const dt = 1 / fps;
      advance(model, fps, { pitchAxis: 0.75, dt });
      advance(model, fps * 2, { pitchAxis: -1, dt }, fps);
      advance(model, fps, { dt }, fps * 3);
      return model.pose;
    };
    const reference = fly(120);
    for (const fps of [15, 30, 60, 90, 240]) {
      const result = fly(fps);
      expect(Math.abs(result.y - reference.y)).toBeLessThan(0.1);
      expect(Math.abs(result.pitchRad - reference.pitchRad)).toBeLessThan(0.001);
    }
  });

  it('smoothly pitches to climb and descend and holds attitude when auto-level is off', () => {
    const model = createFlightModel(testProfile, environment);
    model.spawn(spawn);
    const hold = { autoLevel: false };
    advance(model, 1, { ...hold, pitchAxis: 1 });
    expect(model.pose.pitchRad).toBeLessThan(0.01);
    advance(model, 119, { ...hold, pitchAxis: 1 }, 1);
    expect(model.autopilot).toBe(false);
    expect(model.pose.pitchRad).toBeGreaterThan(0.15);
    expect(model.pose.pitchRad).toBeLessThan(0.25);
    expect(model.pose.vy).toBeGreaterThan(0);
    const climbed = model.pose.y;
    expect(climbed).toBeGreaterThan(spawn.altM + 1);
    advance(model, 240, hold, 120);
    expect(model.pose.pitchRad).toBeGreaterThan(0.15);
    expect(model.pose.vy).toBeGreaterThan(0);
    expect(model.pose.y).toBeGreaterThan(climbed + 10);
    advance(model, 300, { ...hold, pitchAxis: -1 }, 360);
    expect(model.pose.pitchRad).toBeLessThan(-0.1);
    expect(model.pose.vy).toBeLessThan(0);
    const released = model.pose.y;
    advance(model, 300, hold, 660);
    expect(model.pose.pitchRad).toBeLessThan(-0.05);
    expect(model.pose.vy).toBeLessThan(0);
    expect(model.pose.y).toBeLessThan(released - 10);
  });

  it('levels the nose without chasing the selected altitude when auto-level is on', () => {
    const model = createFlightModel(testProfile, environment);
    model.spawn(spawn);
    model.setTargetAltitude(6000);
    advance(model, 240, { pitchAxis: -1 });
    expect(model.pose.y).toBeLessThan(6000);
    expect(model.pose.pitchRad).toBeLessThan(-0.1);
    advance(model, 600, {}, 240);
    expect(Math.abs(model.pose.pitchRad)).toBeLessThan(0.02);
    expect(Math.abs(model.pose.vy)).toBeLessThan(1);
    expect(model.pose.y).toBeLessThan(5900);
    const settled = model.pose.y;
    advance(model, 120, {}, 840);
    expect(Math.abs(model.pose.y - settled)).toBeLessThan(1);
    model.setTargetAltitude(7000);
    advance(model, 1, {}, 960);
    expect(model.telemetry.altMode).toBe('CLB');
  });

  it.each([
    { ground: -20, limit: HARD_TERRAIN_FLOOR_M, direction: -1 },
    { ground: 2000, limit: 2000 + HARD_TERRAIN_FLOOR_M, direction: -1 },
    { ground: 0, limit: MANUAL_CEILING_M, direction: 1 },
  ])('stops at $limit m and responds to a reversal', ({ ground, limit, direction }) => {
    const model = createFlightModel(LIGHT_CRUISE, { sampleElevation: () => ground });
    model.spawn({ ...spawn, altM: limit - direction * 10 });
    advance(model, 180, { pitchAxis: direction });
    expect(model.pose.y).toBe(limit);
    expect(model.pose.vy).toBe(0);
    advance(model, 240, { pitchAxis: -direction }, 180);
    expect((model.pose.y - limit) * direction).toBeLessThan(0);
  });

  it('refreshes terrain and altitude readouts when paused without changing position', () => {
    let ground = 0;
    const model = createFlightModel(LIGHT_CRUISE, { sampleElevation: () => ground });
    model.spawn(spawn);
    const before = { ...model.pose };
    model.setTargetAltitude(4000);
    expect(model.telemetry.selectedAltM).toBe(4000);
    expect(model.telemetry.altMode).toBe('DES');
    ground = 4850;
    model.step({ ...neutral, dt: 0 });
    expect(model.pose).toEqual(before);
    expect(model.telemetry).toMatchObject({ msaFloorM: 6000, msaActive: true, altMode: 'CLB' });
  });

  const malformed: readonly Partial<FixedWingProfile>[] = [
    { minimumKt: 0 },
    { minimumKt: LIGHT_CRUISE.maximumKt },
    { cruiseKt: 300 },
    { maximumKt: Infinity },
    { fullFlaps: { ...LIGHT_CRUISE.fullFlaps, cruiseKt: 0 } },
    { speedResponse: 0 },
    { turbulence: -1 },
    { lateral: { ...LIGHT_CRUISE.lateral, lag: 0 } },
    { lateral: { ...LIGHT_CRUISE.lateral, bank: 90 } },
    { longitudinal: { ...LIGHT_CRUISE.longitudinal, noseUp: 90 } },
    { longitudinal: { ...LIGHT_CRUISE.longitudinal, noseDown: 0 } },
    { longitudinal: { ...LIGHT_CRUISE.longitudinal, ramp: NaN } },
    { throttle: { ...LIGHT_CRUISE.throttle, trim: 1.1 } },
    { rpm: { ...LIGHT_CRUISE.rpm, initial: 6000 } },
    { pitch: { ...LIGHT_CRUISE.pitch, exponent: 0 } },
    { pitch: { ...HEAVY_CRUISE.pitch, trimRad: NaN } },
  ];
  it.each(malformed)('rejects invalid tuning before the first step (%j)', (patch) => {
    expect(() => createFlightModel({ ...LIGHT_CRUISE, ...patch }, environment)).toThrow(RangeError);
  });
});
