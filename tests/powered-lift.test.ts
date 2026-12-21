import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { FLEET } from '@/config/fleet.catalog';
import { F35B_GEAR } from '@/config/flight-profiles';
import { createFlightModel, type MotionStep } from '@/simulation/flight-model';
import { GEAR_HEIGHT_M } from '@/simulation/powered-lift';

function fly(altM: number, dt = 0.1, terrain: (x: number, z: number) => number = () => 320) {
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

  it.each([1 / 60, 0.1, 0.2])(
    'brakes from 460 kt to hover in about 8 s including conversion at dt=%s',
    (dt) => {
      const { model, advance } = fly(600, dt);
      const frames = Math.round(3.2 / dt);
      let speed = model.telemetry.tasKt;
      expect(speed).toBeCloseTo(460);
      let convertedKt = speed;
      let elapsed = 0;
      for (let i = 1; speed > 0 && i <= Math.round(9 / dt); i++) {
        const frame = advance(dt, { stovlConversion: Math.min(1, i / frames) });
        expect(frame.tasKt).toBeLessThan(speed);
        expect(speed - frame.tasKt).toBeLessThan(76 * dt);
        expect(frame.posY).toBe(600);
        if (i === frames) convertedKt = frame.tasKt;
        speed = frame.tasKt;
        elapsed = i * dt;
      }
      expect(convertedKt).toBeLessThan(345);
      expect(speed).toBe(0);
      expect(Math.abs(elapsed - 8)).toBeLessThanOrEqual(0.25);
      const stopped = model.telemetry.posZ;
      expect(advance(2, lift)).toMatchObject({ tasKt: 0, posY: 600, posZ: stopped });
    },
  );

  it.each([1 / 60, 0.2])('blends out lift according to forward speed on exit at dt=%s', (dt) => {
    function leave(seconds: number) {
      const { advance } = fly(600, dt);
      advance(20, lift);
      advance(seconds, { ...lift, pitchAxis: -1, throttleAxis: 1 });
      const start = advance(2, lift);
      const frames = Math.round(3.2 / dt);
      for (let i = 1; i < frames; i++) advance(dt, { stovlConversion: 1 - i / frames });
      const stowed = advance(dt);
      const after = advance(1, { throttleAxis: 1 });
      return { drop: start.posY - stowed.posY, vsi: after.vsiFpm, speed: stowed.tasKt };
    }
    const hover = leave(0);
    const slow = leave(3);
    const fast = leave(6);
    expect(hover.drop).toBeGreaterThan(8);
    expect(hover.drop).toBeLessThan(13);
    expect(hover.vsi).toBeLessThan(slow.vsi);
    expect(slow.drop).toBeGreaterThan(0);
    expect(slow.drop).toBeLessThan(hover.drop);
    expect(slow.vsi).toBeLessThan(0);
    expect(fast.drop).toBeCloseTo(0);
    expect(fast.speed).toBeGreaterThan(150);
  });

  it.each([1 / 60, 0.2])(
    'allows ±25° of pitch and bank and limits assisted flight to 300 kt at dt=%s',
    (dt) => {
      const { advance } = fly(600, dt);
      advance(20, lift);
      const hover = advance(3, { ...lift, pitchAxis: 1, rollAxis: -1 });
      expect(hover.pitchDeg).toBeCloseTo(25);
      expect(hover.rollDeg).toBeCloseTo(-25);
      advance(4, lift);
      const forward = { ...lift, pitchAxis: -1, throttleAxis: 1 };
      const tilt = advance(3, { ...forward, rollAxis: 1 });
      expect(tilt.pitchDeg).toBeCloseTo(-25);
      expect(tilt.rollDeg).toBeCloseTo(25);
      expect(tilt.tasKt).toBeGreaterThan(75);
      const max = advance(10, forward);
      expect(max.tasKt).toBeCloseTo(300);
      const slide = advance(2, { ...lift, throttleAxis: -1, rollAxis: 1 });
      expect(slide.tasKt).toBeCloseTo(300);
      expect(slide.posX - max.posX).toBeGreaterThan(14);
      const braking = advance(3.2, { ...forward, pitchAxis: 1, rollAxis: -1 });
      expect(braking.tasKt).toBeLessThan(225);
      expect(braking.pitchDeg).toBeCloseTo(25);
      expect(braking.rollDeg).toBeCloseTo(-25);
    },
  );

  it('reports lift command immediately while throttle settles, and clears it on exit', () => {
    const { advance } = fly(0);
    expect(advance(1, lift).jet?.liftCommand).toBe('IDLE');
    const climb = advance(6, { ...lift, throttleAxis: 1 });
    expect(climb.jet?.liftCommand).toBe('INC');
    expect(climb.throttle).toBeCloseTo(0.81);
    expect(advance(0.1, lift).jet?.liftCommand).toBe('HOLD');
    expect(advance(2, lift).throttle).toBeCloseTo(0.66);
    const descent = advance(1, { ...lift, throttleAxis: -1 });
    expect(descent.jet?.liftCommand).toBe('DEC');
    expect(descent.throttle).toBeCloseTo(0.51);
    expect(advance(0.1).jet?.liftCommand).toBeUndefined();
  });

  it.each([1 / 60, 0.2])('allows pitch while coasting, braking and reversing at dt=%s', (dt) => {
    const { model, advance } = fly(450, dt);
    const hover = advance(45, lift);
    const forward = { ...lift, pitchAxis: -1, throttleAxis: 1 };
    const reverse = { ...forward, pitchAxis: 1 };
    const moving = advance(4, forward);
    expect(moving.posY - hover.posY).toBeGreaterThan(0);
    expect(moving.posY - hover.posY).toBeLessThan(6);
    const speed = -model.pose.vz;
    expect(speed).toBeGreaterThan(20);
    const coast = advance(2, { ...lift, pitchAxis: -1 });
    expect(coast.pitchDeg).toBeCloseTo(-25);
    expect(coast.vsiFpm).toBe(0);
    expect(coast.posZ).toBeCloseTo(moving.posZ - speed * 2);
    const pull = advance(3.2, { ...lift, pitchAxis: 1 });
    expect(pull.pitchDeg).toBeCloseTo(25);
    expect(pull.posY).toBe(coast.posY);
    expect(pull.posZ).toBeCloseTo(coast.posZ - speed * 3.2);
    const glide = advance(3, lift);
    expect(glide.pitchDeg).toBeCloseTo(0);
    expect(glide.posY).toBe(pull.posY);
    expect(glide.posZ).toBeCloseTo(pull.posZ - speed * 3);
    advance(2, reverse);
    expect(model.pose.vz).toBeCloseTo(-speed / 2);
    advance(2, reverse);
    expect(model.pose.vz).toBeCloseTo(0);
    advance(2, reverse);
    const backing = advance(3, { ...lift, pitchAxis: -0.5 });
    expect(backing.pitchDeg).toBeCloseTo(-12.5);
    const reverseSpeed = model.pose.vz;
    expect(reverseSpeed).toBeGreaterThan(10);
    expect(backing.forwardMps).toBeCloseTo(-reverseSpeed);
    const descent = advance(1, { ...lift, throttleAxis: -1 });
    expect(descent.posY).toBeLessThan(backing.posY);
    expect(descent.posZ).toBeCloseTo(backing.posZ + reverseSpeed);
    advance(dt, { ...lift, level: true });
    expect(advance(6, lift).tasKt).toBe(0);
  });

  it('keeps the coast speed through sustained turns and clears it on respawn', () => {
    const { model, advance } = fly(450);
    advance(45, lift);
    advance(12, { ...lift, pitchAxis: -1, throttleAxis: 1 });
    const coast = advance(1, lift);
    const turn = advance(8, { ...lift, rudderAxis: 1 });
    expect(turn.headingDeg).toBeCloseTo(224);
    expect(turn.forwardMps).toBeCloseTo(coast.forwardMps!);
    expect(turn.tasKt).toBeCloseTo(coast.tasKt);
    model.spawn({ altM: 450, headingDeg: 90, label: 'Reset', exactAltitude: true });
    expect(advance(45, lift).tasKt).toBe(0);
  });

  it('stops backward motion before resuming forward thrust when stowing the fan', () => {
    const { model, advance } = fly(450);
    advance(45, lift);
    advance(4, { ...lift, pitchAxis: 1, throttleAxis: 1 });
    const reverse = advance(1, lift);
    expect(reverse.forwardMps).toBeLessThan(-20);
    const leaving = advance(0.1);
    expect(leaving.posZ).toBeGreaterThan(reverse.posZ);
    expect(model.pose.vz).toBeGreaterThan(0);
    expect(leaving.forwardMps).toBeUndefined();
    advance(6, { throttleAxis: 1 });
    expect(model.pose.vz).toBeLessThan(0);
  });

  it('keeps all three tires on the local surface while turning across a slope', () => {
    const ground = (x: number, z: number) => 320 + x * 0.12 - z * 0.08;
    const { model, advance } = fly(0, 0.1, ground);
    function checkWheels() {
      const p = model.pose;
      const rotation = new Quaternion(p.qx, p.qy, p.qz, p.qw);
      const { height, halfTrack, mainAft, noseForward } = F35B_GEAR;
      for (const wheel of [
        new Vector3(0, -height, -noseForward),
        new Vector3(-halfTrack, -height, mainAft),
        new Vector3(halfTrack, -height, mainAft),
      ]) {
        wheel.applyQuaternion(rotation);
        expect(p.y + wheel.y).toBeCloseTo(ground(p.x + wheel.x, p.z + wheel.z), 2);
      }
      expect(model.telemetry).toMatchObject({ aglFt: 0, onGround: true });
    }
    checkWheels();
    const initialPitch = model.pose.pitchRad;
    expect(initialPitch).toBeGreaterThan(0);
    expect(model.pose.bankRightRad).toBeLessThan(0);
    advance(5, { throttleAxis: 1, rudderAxis: 1 });
    expect(model.pose.pitchRad).toBeGreaterThan(initialPitch);
    checkWheels();
    advance(8, { ...lift, throttleAxis: 1 });
    expect(model.telemetry.onGround).toBe(false);
    advance(20, { ...lift, throttleAxis: -1 });
    checkWheels();
  });

  it('updates a parked pose when a finer terrain layer arrives between frames', () => {
    let grade = 0;
    const { model, advance } = fly(0, 0.1, (x, z) => 320 + grade * (x - z));
    grade = 0.1;
    const parked = advance(0.1, { dt: 0 });
    expect(parked).toMatchObject({ aglFt: 0, onGround: true, posX: 0, posZ: 0 });
    expect(model.pose.pitchRad).toBeGreaterThan(0);
    expect(model.pose.bankRightRad).toBeLessThan(0);
  });

  it('protects a slow conventional descent after leaving STOVL below the normal floor', () => {
    const { advance } = fly(335);
    const hover = advance(45, lift);
    const protectedFlight = advance(5, { throttleAxis: -1, gearActual: 0.5 });
    expect(protectedFlight).toMatchObject({ onGround: false, vsiFpm: 0 });
    expect(protectedFlight.aglFt).toBeCloseTo(hover.aglFt);
    expect(advance(5, { throttleAxis: -1, gearActual: 1 }).onGround).toBe(true);
  });

  it('stays airborne when rising terrain crosses a level flight path with gear up', () => {
    let elevation = 320;
    const { model, advance } = fly(420, 0.1, () => elevation);
    model.setAutopilot(false);
    elevation = 425;
    const frame = advance(0.1, { gearActual: 0 });
    expect(frame.onGround).toBe(false);
    expect(frame.aglFt).toBeGreaterThan(0);
    expect(frame.posY).toBeGreaterThan(elevation + GEAR_HEIGHT_M);
  });

  it('rolls through a conventional touchdown, brakes to rest and steers on the ground', () => {
    let elevation = 320;
    const { model, advance } = fly(350, 0.1, () => elevation);
    const landing = advance(2, { pitchAxis: -1, throttleAxis: -1, gearActual: 1 });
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
