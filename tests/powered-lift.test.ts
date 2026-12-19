import { describe, expect, it } from 'vitest';
import { FLEET } from '@/config/fleet.catalog';
import { createFlightModel, type MotionStep } from '@/simulation/flight-model';
import { GEAR_HEIGHT_M } from '@/simulation/powered-lift';

function fly(altM: number, dt = 0.1, terrain = () => 320) {
  const model = createFlightModel(FLEET['f-35b'].motion, { sampleElevation: terrain });
  model.spawn({ altM, exactAltitude: true, headingDeg: 0, label: 'Test' });
  const input = {
    dt,
    elapsed: 0,
    weather: 'sky-clear',
    inCloud: 0,
    turnResponse: 'standard',
    autoLevel: true,
    level: false,
    pitchAxis: 0,
    throttleAxis: 0,
    rollAxis: 0,
    rudderAxis: 0,
  } satisfies MotionStep;
  function advance(seconds: number, commands: Partial<MotionStep> = {}) {
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      model.step({ ...input, ...commands });
      input.elapsed += dt;
    }
    return { ...model.telemetry };
  }
  return { model, advance };
}

describe('F-35B powered lift', () => {
  const lift = { stovlConversion: 1 };
  it.each([1 / 60, 0.2])('takes off, holds position, translates and lands at dt=%s', (dt) => {
    const { model, advance } = fly(0, dt);
    expect(model.pose.y).toBeCloseTo(320 + GEAR_HEIGHT_M);
    expect(advance(4, lift)).toMatchObject({ onGround: true, tasKt: 0, aglFt: 0, stall: false });
    const climb = advance(3, { ...lift, throttleAxis: 1 });
    expect(climb.vsiFpm).toBeGreaterThan(0);
    expect(climb.onGround).toBe(false);
    const hover = advance(3, lift);
    expect(hover).toMatchObject({ tasKt: 0, iasKt: 0, posX: 0, posZ: 0, vsiFpm: 0, stall: false });
    expect(advance(8, lift).posY).toBe(hover.posY);
    const right = advance(1, { ...lift, rollAxis: 1 });
    expect(right.posX).toBeGreaterThan(0);
    expect(advance(3, lift).tasKt).toBe(0);
    const yaw = advance(1, { ...lift, rudderAxis: 1 });
    expect(yaw.headingDeg).toBeCloseTo(28);
    expect(yaw.posY).toBe(hover.posY);
    expect(advance(15, { ...lift, throttleAxis: -1 })).toMatchObject({
      onGround: true,
      aglFt: 0,
      vsiFpm: 0,
      tasKt: 0,
      stall: false,
    });
    expect(advance(5)).toMatchObject({ onGround: true, aglFt: 0, tasKt: 0 });
  });

  it('arrests cruise without jumping to the selected altitude or drifting at zero speed', () => {
    const { model, advance } = fly(450);
    const initial = model.telemetry.tasKt;
    expect(advance(0.1, lift).tasKt).toBeGreaterThan(initial - 2);
    expect(model.autopilot).toBe(false);
    const hover = advance(45, lift);
    expect(hover).toMatchObject({ tasKt: 0, posY: 450, vsiFpm: 0, stall: false });
    expect(advance(4, lift).posZ).toBe(hover.posZ);
    expect(advance(0.1, { ...lift, dt: 0, throttleAxis: -1 })).toEqual(hover);
    expect(advance(30, { throttleAxis: 1 }).tasKt).toBeGreaterThan(130);
  });

  it('rolls through a conventional touchdown, brakes to rest and steers on the ground', () => {
    let elevation = 320;
    const { model, advance } = fly(350, 0.1, () => elevation);
    const landing = advance(2, { pitchAxis: -1, throttleAxis: -1 });
    expect(landing.onGround).toBe(true);
    expect(landing.tasKt).toBeGreaterThan(100);
    const stopped = advance(60, { throttleAxis: -1 });
    expect(stopped).toMatchObject({ onGround: true, aglFt: 0, tasKt: 0, stall: false });
    expect(stopped.posZ).toBeLessThan(landing.posZ);
    elevation = 318;
    expect(advance(1).posY).toBeCloseTo(elevation + GEAR_HEIGHT_M);
    const taxi = advance(3, { throttleAxis: 1, rudderAxis: 1 });
    expect(taxi.headingDeg).toBeGreaterThan(0);
    expect(taxi.tasKt).toBeGreaterThan(0);
    expect(taxi.onGround).toBe(true);
    advance(15, { throttleAxis: 1 });
    expect(advance(0.5, { pitchAxis: 1 }).onGround).toBe(false);
    expect(model.pose.vy).toBeGreaterThan(0);
  });
});
