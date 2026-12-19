import { FIGHTER_B_CRUISE, STOVL_NOZZLE, type FixedWingProfile } from '@/config/flight-profiles';
import { clamp, damp, DEG_TO_RAD, MANUAL_CEILING_M, wrapAngleRad } from './flight-atmosphere';
import type { MotionEnvironment, MotionPose, MotionStep } from './flight-model';
import type { Propulsion } from './propulsion';

// Distance from the F-35B model origin to the three extended tire contact patches.
export const GEAR_HEIGHT_M = 2.298;
const ROTATION_MPS = 65;

function approach(current: number, target: number, maxChange: number) {
  return current + clamp(target - current, -maxChange, maxChange);
}

/** Assisted translation. During conversion the engine tracks horizontal speed,
 * while the fan and swivel nozzle control vertical velocity independently. */
function advanceVelocity(
  pose: MotionPose,
  engine: Propulsion,
  input: MotionStep,
  dt: number,
  clearance: number,
  grounded: boolean,
) {
  const { pitchAxis, rollAxis, rudderAxis, throttleAxis } = input;
  const conversion = engine.jet!.conversion;
  const lift = clamp((conversion - STOVL_NOZZLE.start) / (1 - STOVL_NOZZLE.start), 0, 1);
  const speed = Math.hypot(pose.vx, pose.vz);
  const taxi = grounded && conversion === 0;
  const rotate = taxi && engine.speedMps >= ROTATION_MPS && pitchAxis > 0;
  const liftOff = grounded && lift > 0.85 && throttleAxis > 0 && engine.jet!.spool > 0.55;
  const rolling = grounded && !rotate && !liftOff;
  const yawRate = grounded ? Math.min(25, speed * 5, 240 / Math.max(speed, 1)) : 28 * lift;
  pose.yawRad = wrapAngleRad(pose.yawRad - rudderAxis * yawRate * DEG_TO_RAD * dt);
  const sin = Math.sin(pose.yawRad);
  const cos = Math.cos(pose.yawRad);
  const prevX = pose.vx;
  const prevZ = pose.vz;
  const prevY = pose.vy;

  if (conversion > 0) {
    // Arrest forward travel progressively. At low speed the stick commands
    // body-relative translation, with a finite stop and no drift at neutral.
    const authority = rolling ? 0 : lift * clamp(1 - speed / 40, 0, 1);
    const forward = -pitchAxis * 12 * authority;
    const right = rollAxis * 9 * authority;
    const dx = right * cos - forward * sin - prevX;
    const dz = -right * sin - forward * cos - prevZ;
    const error = Math.hypot(dx, dz);
    const decel = (3 + Math.min(6, speed * 0.09)) * conversion;
    const fraction = error > 0 ? Math.min(1, (decel * dt) / error) : 1;
    pose.vx += dx * fraction;
    pose.vz += dz * fraction;
    engine.speedMps = Math.hypot(pose.vx, pose.vz);
  } else {
    pose.vx = -sin * engine.speedMps;
    pose.vz = -cos * engine.speedMps;
  }

  if (rolling) {
    pose.vy = 0;
  } else if (conversion > 0) {
    // Slow the approach near the surface and capture hover on release.
    const descent = clamp(0.85 + clearance * 0.3, 0.85, 35);
    const target = throttleAxis * (throttleAxis < 0 ? descent : 12) * lift;
    pose.vy = approach(prevY, target, (2 + 5 * conversion) * dt);
  } else {
    // Below flying speed, idle power permits a settling descent. A rolling
    // takeoff needs rotation, and stowing the fan hands off to forward thrust.
    const lowPower = clamp((FIGHTER_B_CRUISE.throttle.trim - engine.throttle) / 0.3, 0, 1);
    const sink = clamp((ROTATION_MPS - engine.speedMps) * 0.3, 0, 8) * lowPower;
    const target = rotate ? 4 : pitchAxis * engine.speedMps * 0.15 - sink;
    pose.vy = approach(prevY, target, 4 * dt);
  }
  const tilt = rolling ? 0 : clamp(clearance / Math.max(4, -prevY), 0, 1);
  pose.pitchRad = damp(pose.pitchRad, pitchAxis * 7 * DEG_TO_RAD * tilt, 3, dt);
  pose.bankRightRad = damp(pose.bankRightRad, rollAxis * 8 * DEG_TO_RAD * tilt, 3, dt);
  pose.x += (prevX + pose.vx) * 0.5 * dt;
  pose.z += (prevZ + pose.vz) * 0.5 * dt;
  pose.y += (prevY + pose.vy) * 0.5 * dt;
  return rolling;
}

// Retain the independent velocity vector through contact and conversion.
// Separate entry and exit speeds keep the handoff stable near rotation.
export class PoweredLift {
  active = false;
  onGround = false;

  constructor(private readonly sampleElevation: MotionEnvironment['sampleElevation']) {}

  reset(pose: MotionPose, engine: Propulsion, profile: FixedWingProfile, groundY: number) {
    // Shared views round altitude to the nearest metre.
    this.active = this.onGround = pose.y <= groundY + GEAR_HEIGHT_M + 0.5;
    if (!this.onGround) return;
    pose.y = groundY + GEAR_HEIGHT_M;
    engine.speedMps = pose.vx = pose.vz = 0;
    engine.throttle = profile.throttle.idle;
    engine.jet = { spool: 0, afterburner: 0, axialThrustN: 0, conversion: 0 };
    engine.rpm = profile.rpm.minimum;
  }

  prepare(pose: MotionPose, engine: Propulsion, converting: boolean, autopilot: boolean) {
    if (this.active) return;
    // Decouple the attitude from the descent path for the last second of a rolling landing.
    if (!converting && engine.speedMps >= 55) {
      if (autopilot || pose.vy >= 0) return;
      const floor = Math.max(0, this.sampleElevation(pose.x, pose.z)) + GEAR_HEIGHT_M;
      if (pose.y - floor > -pose.vy) return;
    }
    this.active = true;
    engine.speedMps = Math.hypot(pose.vx, pose.vz);
  }

  touchDown(pose: MotionPose, engine: Propulsion, groundY: number) {
    this.active = this.onGround = true;
    pose.y = groundY + GEAR_HEIGHT_M;
    pose.vy = pose.pitchRad = pose.bankRightRad = 0;
    engine.speedMps = Math.hypot(pose.vx, pose.vz);
  }

  step(pose: MotionPose, engine: Propulsion, input: MotionStep, dt: number) {
    const ground = Math.max(0, this.sampleElevation(pose.x, pose.z));
    const clearance = Math.max(0, pose.y - ground - GEAR_HEIGHT_M);
    const rolling = advanceVelocity(pose, engine, input, dt, clearance, this.onGround);
    const groundY = Math.max(0, this.sampleElevation(pose.x, pose.z));
    if (rolling || pose.y <= groundY + GEAR_HEIGHT_M) {
      this.touchDown(pose, engine, groundY);
      return groundY;
    }

    this.onGround = false;
    if (pose.y > MANUAL_CEILING_M) {
      pose.y = MANUAL_CEILING_M;
      pose.vy = Math.min(0, pose.vy);
    }
    if (!engine.jet!.conversion && engine.speedMps >= ROTATION_MPS && pose.vy >= 0) {
      this.active = false;
      engine.speedMps = Math.hypot(engine.speedMps, pose.vy);
    }
    return groundY;
  }
}
