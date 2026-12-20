import { describe, expect, it } from 'vitest';
import { FLEET, type AircraftId } from '@/config/fleet.catalog';
import { createFlightModel } from '@/simulation/flight-model';

// The plateau ends 270 m ahead and drops away towards the lake.
const ridge = (_: number, z: number) => Math.max(0, Math.min(390, 390 + (z + 270) * 2));

function approach(
  dt: number,
  sampleElevation: (x: number, z: number) => number = () => 390,
  id: AircraftId = 'f-35b',
) {
  const model = createFlightModel(FLEET[id].motion, { initialAutopilot: false, sampleElevation });
  model.spawn({ altM: 510, exactAltitude: true, headingDeg: 0, label: 'Ridge' });
  let elapsed = 0;
  function fly(seconds: number, pitchAxis: number, rollAxis = 0, throttleAxis = 0) {
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      elapsed += dt;
      const before = model.telemetry.tasKt;
      const horizontal = Math.hypot(model.pose.vx, model.pose.vz);
      model.step({
        dt,
        elapsed,
        pitchAxis,
        gearActual: 0,
        stovlConversion: 0,
        weather: 'sky-clear',
        inCloud: 0,
        turnResponse: 'standard',
        autoLevel: true,
        level: false,
        rollAxis,
        rudderAxis: 0,
        throttleAxis,
      });
      const f = model.telemetry;
      expect(f.aglFt * 0.3048).toBeGreaterThanOrEqual(64.999);
      // In powered lift at the hard floor the sink is arrested without adding forward thrust.
      const expected = id === 'f-35b' && f.vsiFpm === 0 ? (horizontal * 3600) / 1852 : before;
      expect(Math.abs(f.tasKt - expected)).toBeLessThan(24 * dt);
      const { vx, vy, vz } = model.pose;
      expect(Math.hypot(vx, vy, vz)).toBeCloseTo((f.tasKt * 1852) / 3600, 5);
    }
    return { ...model.telemetry };
  }
  return fly;
}

it.each([1 / 60, 0.1])(
  'restores wing control while approaching the protected floor at dt=%s',
  (dt) => {
    const fly = approach(dt);
    const diving = fly(1, -1);
    expect(diving.vsiFpm).toBeLessThan(-6000);
    expect(diving.aglFt * 0.3048).toBeLessThan(100);
    const rising = fly(0.8, 1);
    expect(rising.pitchDeg).toBeGreaterThan(5);
    expect(rising.vsiFpm).toBeGreaterThan(0);
    expect(rising.aglFt * 0.3048).toBeGreaterThan(66);
  },
);

it.each([1 / 60, 0.1])('releases the flare as terrain falls away before pull-up at dt=%s', (dt) => {
  const fly = approach(dt, ridge);
  fly(1, -1);
  const clear = fly(0.6, 0, 1);
  expect(clear.aglFt * 0.3048).toBeGreaterThan(200);
  expect(clear.vsiFpm).toBeLessThan(0);
  expect(clear.rollDeg).toBeGreaterThan(2);
  const rising = fly(1, 1);
  expect(rising.pitchDeg).toBeGreaterThan(7);
  expect(rising.vsiFpm).toBeGreaterThan(0);
});

it.each([1 / 60, 0.1])('recovers from a sustained dive over the ridge at dt=%s', (dt) => {
  const fly = approach(dt, ridge);
  const diving = fly(1.6, -1);
  expect(diving.vsiFpm).toBeLessThan(-6000);
  const rising = fly(1.4, 1);
  expect(rising.pitchDeg).toBeGreaterThan(7);
  expect(rising.vsiFpm).toBeGreaterThan(0);
});

describe.each(Object.keys(FLEET) as AircraftId[])('%s at high speed', (id) => {
  it.each([1 / 60, 0.1])(
    'responds immediately after sustained pressure against the floor at dt=%s',
    (dt) => {
      const fly = approach(dt, () => 390, id);
      const level = fly(4, -1, 0, 1);
      expect(level.tasKt).toBeGreaterThanOrEqual(FLEET[id].motion.cruiseKt);
      expect(level.aglFt * 0.3048).toBeCloseTo(65, 3);
      expect(level.vsiFpm).toBe(0);
      expect(Math.abs(level.pitchDeg)).toBeLessThan(1);
      const pulling = fly(dt, 1);
      expect(pulling.pitchDeg).toBeGreaterThan(level.pitchDeg);
      expect(pulling.vsiFpm).toBeGreaterThan(0);
      const climbing = fly(0.6, 1);
      expect(climbing.aglFt).toBeGreaterThan(level.aglFt);
      expect(climbing.pitchDeg).toBeGreaterThan(1);
    },
  );

  it('keeps pitch control when the look-ahead climb clears a ridge', () => {
    const dt = 1 / 60;
    const fly = approach(dt, (_, z) => (-z >= 180 && -z <= 210 ? 470 : 390), id);
    const avoiding = fly(0.6, -1);
    expect(avoiding.vsiFpm).toBeGreaterThan(0);
    expect(avoiding.aglFt * 0.3048).toBeGreaterThan(100);
    const pulling = fly(dt, 1);
    expect(pulling.pitchDeg).toBeGreaterThan(avoiding.pitchDeg);
    const clear = fly(2, 1);
    expect(clear.pitchDeg).toBeGreaterThan(5);
    expect(clear.vsiFpm).toBeGreaterThan(0);
  });

  it('rounds out smoothly and can pull up as the terrain falls away', () => {
    const dt = 1 / 60;
    let ground = 390;
    const fly = approach(dt, () => ground, id);
    let before = fly(dt, -1);
    for (let i = 0; i < 240; i++) {
      const next = fly(dt, -1, 0, 1);
      expect(Math.abs(next.pitchDeg - before.pitchDeg)).toBeLessThan(1.5);
      before = next;
      if (next.aglFt * 0.3048 <= 65.001) break;
    }
    expect(before.aglFt * 0.3048).toBeCloseTo(65, 2);
    ground = 0;
    const pulling = fly(dt, 1);
    expect(pulling.pitchDeg).toBeGreaterThan(before.pitchDeg);
    expect(pulling.pitchDeg - before.pitchDeg).toBeLessThan(1.5);
    expect(pulling.vsiFpm).toBeGreaterThan(0);
    expect(fly(1, 1).posY).toBeGreaterThan(before.posY);
  });
});
