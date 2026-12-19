import { HEAVY_CRUISE, LIGHT_CRUISE } from '@/config/flight-profiles';
import { describe, expect, it } from 'vitest';
import { DEG_TO_RAD as degree, GRAVITY, KT_TO_MPS } from '@/simulation/flight-atmosphere';
import { LateralControl } from '@/simulation/lateral-control';

type Frame = Parameters<LateralControl['step']>[0];

function fly(control: LateralControl, seconds: number, input: Partial<Frame> = {}, fps = 60) {
  const frame: Frame = {
    dt: 1 / fps,
    speedMps: 213 * KT_TO_MPS,
    rollAxis: 0,
    rudderAxis: 0,
    gustRad: 0,
    autopilotBankRad: null,
    tuning: LIGHT_CRUISE.lateral,
    response: 'standard',
    autoLevel: true,
    level: false,
    ...input,
  };
  let peak = 0;
  let min = Infinity;
  let rate = 0;
  let acceleration = 0;
  for (let i = 0; i < Math.round(seconds * fps); i++) {
    const previous = control.rollRateRadS;
    control.step(frame);
    peak = Math.max(peak, Math.abs(control.bankRightRad / degree));
    min = Math.min(min, control.bankRightRad / degree);
    rate = Math.max(rate, Math.abs(control.rollRateRadS / degree));
    acceleration = Math.max(
      acceleration,
      (Math.abs(control.rollRateRadS - previous) * fps) / degree,
    );
  }
  return { peak, min, rate, acceleration };
}

describe('keyboard turns', () => {
  it('distinguishes a tap from a sustained command and rolls out without a bounce', () => {
    const c = new LateralControl();
    fly(c, 0.2, { rollAxis: 1 });
    expect(c.bankRightRad / degree).toBeGreaterThan(1);
    const release = fly(c, 3);
    expect(release.peak).toBeLessThan(2.1);
    expect(release.min).toBeGreaterThan(-0.01);
    expect(c.bankRightRad).toBeCloseTo(0, 5);
    fly(c, 5, { rollAxis: 1 });
    expect(c.bankRightRad / degree).toBeGreaterThan(90);
    const reverse = fly(c, 5, { rollAxis: -1 });
    expect(reverse.rate).toBeLessThanOrEqual(22.01);
    expect(reverse.acceleration).toBeLessThanOrEqual(88.01);
    expect(c.bankRightRad / degree).toBeLessThan(20);
  });

  it('rolls freely through 360 degrees and levels via the shortest path', () => {
    const c = new LateralControl();
    let crossedInverted = false;
    let prev = c.bankRightRad;
    for (let i = 0; i < 60 * 18; i++) {
      c.step({
        dt: 1 / 60,
        speedMps: 213 * KT_TO_MPS,
        rollAxis: 1,
        rudderAxis: 0,
        gustRad: 0,
        autopilotBankRad: null,
        tuning: LIGHT_CRUISE.lateral,
        response: 'standard',
        autoLevel: false,
        level: false,
      });
      if (prev > Math.PI * 0.75 && c.bankRightRad < -Math.PI * 0.75) crossedInverted = true;
      expect(Number.isFinite(c.trackYawRad)).toBe(true);
      expect(Number.isFinite(c.bankRightRad)).toBe(true);
      prev = c.bankRightRad;
    }
    expect(crossedInverted).toBe(true);
    // From ~150° right bank, auto-level rolls back to 0° smoothly.
    c.reset(0, 150 * degree);
    fly(c, 10, { autoLevel: true });
    expect(c.bankRightRad).toBeCloseTo(0, 3);
  });

  it('computes coordinated turns from true speed and rolls through north continuously', () => {
    const turn = (speedMps: number) => {
      const c = new LateralControl();
      c.reset(-Math.PI + 0.001, 20 * degree);
      fly(c, 1, { speedMps, autopilotBankRad: 20 * degree });
      const delta = Math.PI + 0.001 - c.trackYawRad;
      expect(delta).toBeCloseTo((GRAVITY * Math.tan(20 * degree)) / speedMps, 9);
      return delta;
    };
    expect(turn(100)).toBeCloseTo(2 * turn(200), 8);
  });

  it('limits pedal yaw relative to the flight path and damps it after release', () => {
    const c = new LateralControl();
    fly(c, 2, { rudderAxis: 1 });
    expect(c.yawRad).toBeLessThan(c.trackYawRad);
    expect(c.trackYawRad).toBeLessThan(0);
    expect((c.trackYawRad - c.yawRad) / degree).toBeCloseTo(2.5, 2);
    fly(c, 5);
    expect(c.yawRad).toBeCloseTo(c.trackYawRad, 6);
    expect(Math.abs(c.trackYawRad / degree)).toBeLessThan(1);
  });

  it('matches the same timed inputs across refresh rates, including a reversal', () => {
    const replay = (fps: number) => {
      const c = new LateralControl();
      const commands = [
        [1, 0.2],
        [0, 0.8],
        [-1, 1.8],
        [1, 2.6],
        [0, 1],
      ] as const;
      return commands.flatMap(([rollAxis, seconds]) => {
        fly(c, seconds, { rollAxis }, fps);
        return [c.bankRightRad / degree, c.trackYawRad / degree];
      });
    };
    const reference = replay(120);
    for (const fps of [15, 30, 45, 60, 90, 240]) {
      replay(fps).forEach((angle, i) => expect(Math.abs(angle - reference[i]!)).toBeLessThan(0.03));
    }
  });

  it('retains inertia on a zero-time redraw and clears it on reset', () => {
    const c = new LateralControl();
    fly(c, 0.4, { rollAxis: 1, rudderAxis: 1 });
    const attitude = () => [
      c.trackYawRad,
      c.yawRad,
      c.rollRateRadS,
      c.bankRightRad,
      c.aileron,
      c.rudder,
    ];
    const before = attitude();
    fly(c, 0.5, { dt: 0, rollAxis: -1 });
    expect(attitude()).toEqual(before);
    c.reset(0.5);
    fly(c, 1);
    expect(c.trackYawRad).toBe(0.5);
    expect(c.yawRad).toBe(0.5);
    expect(c.rollRateRadS).toBe(0);
    expect(c.bankRightRad).toBe(0);
    expect(c.aileron).toBe(0);
  });

  it('gives a widebody a slower roll rate than a light aircraft', () => {
    const c = new LateralControl();
    const widebody = { tuning: HEAVY_CRUISE.lateral, speedMps: 488 * KT_TO_MPS };
    fly(c, 0.2, { ...widebody, rollAxis: 1 });
    expect(fly(c, 2, widebody).peak).toBeLessThan(1);
    const left = fly(c, 6, { ...widebody, rollAxis: -1 });
    expect(left.rate).toBeLessThanOrEqual(10.51);
    expect(c.bankRightRad / degree).toBeLessThan(-50);
    const reversal = fly(c, 7, { ...widebody, rollAxis: 1 });
    expect(reversal.rate).toBeLessThanOrEqual(10.51);
    expect(reversal.acceleration).toBeLessThanOrEqual(32.01);
    expect(c.bankRightRad / degree).toBeGreaterThan(0);
  });

  it('holds a selected bank, levels on command and discards the old turn during autopilot', () => {
    const c = new LateralControl();
    const hold = { autoLevel: false };
    fly(c, 1, { ...hold, rollAxis: 1 });
    fly(c, 3, hold);
    const bank = c.bankRightRad;
    expect(bank / degree).toBeGreaterThan(17);
    fly(c, 5, hold);
    expect(c.bankRightRad).toBeCloseTo(bank, 5);
    fly(c, 1 / 60, { ...hold, level: true });
    fly(c, 4, hold);
    expect(c.bankRightRad).toBeCloseTo(0, 4);
    fly(c, 1, { ...hold, rollAxis: -1 });
    fly(c, 1, hold);
    fly(c, 6, { ...hold, autopilotBankRad: 8 * degree });
    fly(c, 1, hold);
    expect(c.bankRightRad / degree).toBeCloseTo(8, 2);
  });

  it('changes keyboard sensitivity without accelerating the autopilot', () => {
    const rateAt = (response: Frame['response']) => {
      const c = new LateralControl();
      const ap = fly(c, 3, { response, autopilotBankRad: 24 * degree });
      expect(ap.rate).toBeLessThanOrEqual(7.01);
      c.reset(0);
      return fly(c, 1, { response, rollAxis: 1 }).rate;
    };
    const standard = rateAt('standard');
    expect(rateAt('gentle')).toBeLessThan(standard);
    expect(rateAt('quick')).toBeGreaterThan(standard);
  });
});
