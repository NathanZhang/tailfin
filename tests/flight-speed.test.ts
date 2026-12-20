import { expect, it } from 'vitest';
import { FLEET } from '@/config/fleet.catalog';
import { FrameClock } from '@engine/core/frame-clock';
import { createFlightModel, type MotionStep } from '@/simulation/flight-model';

const input: MotionStep = {
  dt: 1 / 60,
  elapsed: 0,
  weather: 'sky-clear',
  inCloud: 0,
  turnResponse: 'standard',
  autoLevel: true,
  level: false,
  rollAxis: 0,
  pitchAxis: 0,
  rudderAxis: 0,
  throttleAxis: 0,
};
const mps = 1852 / 3600;

it.each(Object.keys(FLEET) as (keyof typeof FLEET)[])(
  'keeps %s displacement at indicated TAS through climbs, descents and long frames',
  (id) => {
    const flight = createFlightModel(FLEET[id].motion, { sampleElevation: () => 0 });
    flight.spawn({ altM: 6000, headingDeg: 62, label: 'Speed' });
    const clock = new FrameClock();
    let now = 0;
    for (const altitude of [9000, 4000]) {
      flight.setTargetAltitude(altitude);
      for (let i = 0; i < 180; i++) {
        now += i % 15 === 0 ? 167 : 1000 / 60;
        const { dt } = clock.tick(now, 1);
        clock.advance(dt, (h, elapsed) => {
          const { x, y, z } = flight.pose;
          const before = flight.telemetry.tasKt;
          flight.step({ ...input, dt: h, elapsed });
          const p = flight.pose;
          const speed = flight.telemetry.tasKt * mps;
          expect(Math.hypot(p.vx, p.vy, p.vz)).toBeCloseTo(speed, 5);
          const expected = (before * mps + speed) * 0.5 * h;
          expect(Math.abs(Math.hypot(p.x - x, p.y - y, p.z - z) - expected)).toBeLessThan(0.005);
        });
      }
      expect(Math.sign(flight.pose.vy)).toBe(Math.sign(altitude - 6000));
    }
    expect(clock.elapsed).toBeCloseTo(now / 1000, 9);
  },
);

it.each([1 / 60, 0.1])('spends TAS on climbing over a rising shore at dt=%s', (dt) => {
  const flight = createFlightModel(FLEET['f-35b'].motion, {
    initialAutopilot: false,
    sampleElevation: (_, z) => Math.min(160, Math.max(0, (-z - 800) * 0.45)),
  });
  flight.spawn({ altM: 141, exactAltitude: true, headingDeg: 0, label: 'Shore' });
  let climbStart = Infinity;
  let peak = 0;
  let actual = 0;
  let expected = 0;
  for (let i = 0; i < 8 / dt; i++) {
    const { x, y, z } = flight.pose;
    const before = flight.telemetry.tasKt;
    flight.step({ ...input, dt, elapsed: (i + 1) * dt, gearActual: 0 });
    const p = flight.pose;
    const f = flight.telemetry;
    actual += Math.hypot(p.x - x, p.y - y, p.z - z);
    expected += (before + f.tasKt) * 0.5 * mps * dt;
    if (f.vsiFpm > 1000) climbStart = Math.min(climbStart, -p.z);
    peak = Math.max(peak, p.vy);
    expect(f.aglFt * 0.3048).toBeGreaterThanOrEqual(64.999);
    expect((f.vsiFpm * 0.3048) / 60).toBeCloseTo(p.vy, 5);
    expect(Math.hypot(p.vx, p.vy, p.vz)).toBeCloseTo(f.tasKt * mps, 5);
  }
  expect(climbStart).toBeLessThan(800);
  expect(peak).toBeGreaterThan(10);
  expect(peak).toBeLessThan(110);
  expect(Math.abs(actual - expected)).toBeLessThan(0.1);
});
