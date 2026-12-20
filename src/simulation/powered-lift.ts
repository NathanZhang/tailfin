import { FEET_TO_METERS } from '@/config/constants';
import {
  F35B_GEAR,
  FIGHTER_B_CRUISE,
  STOVL_NOZZLE,
  type FixedWingProfile,
} from '@/config/flight-profiles';
import {
  clamp,
  damp,
  DEG_TO_RAD,
  HARD_TERRAIN_FLOOR_M,
  MANUAL_CEILING_M,
  wrapAngleRad,
} from './flight-atmosphere';
import type { MotionEnvironment, MotionPose, MotionStep } from './flight-model';
import { gearContact } from './gear-contact';
import type { Propulsion } from './propulsion';

export const GEAR_HEIGHT_M = F35B_GEAR.height;
const ROTATION_MPS = 65;
const FORWARD_LIMIT_MPS = 55;
const REVERSE_LIMIT_MPS = 28;
const TRANSLATION_ACCEL_MPS2 = 7.5;
const TRANSLATION_CLIMB_MPS = 1.2;

function approach(current: number, target: number, maxChange: number) {
  return current + clamp(target - current, -maxChange, maxChange);
}

// Retain the independent velocity vector through contact and conversion.
// Separate entry and exit speeds keep the handoff stable near rotation.
export class PoweredLift {
  active = false;
  onGround = false;
  protectionM = 0;
  private coastMps: number | null = null;

  constructor(private readonly sampleElevation: MotionEnvironment['sampleElevation']) {}

  reset(pose: MotionPose, engine: Propulsion, profile: FixedWingProfile, groundY: number) {
    this.coastMps = null;
    this.protectionM = 0;
    // Shared views round altitude to the nearest metre.
    this.active = this.onGround = pose.y <= groundY + GEAR_HEIGHT_M + 0.5;
    if (!this.onGround) return;
    this.touchDown(pose, engine);
    engine.speedMps = pose.vx = pose.vz = 0;
    engine.throttle = profile.throttle.idle;
    engine.jet = { spool: 0, afterburner: 0, axialThrustN: 0, conversion: 0 };
    engine.rpm = profile.rpm.minimum;
  }

  prepare(
    pose: MotionPose,
    engine: Propulsion,
    input: MotionStep,
    autopilot: boolean,
    aglFt: number,
  ) {
    const converting = (input.stovlConversion ?? 0) > 0;
    this.protectionM = 0;
    if (!converting && !this.onGround) {
      // Keep the clearance already gained when retracting below the normal floor.
      if (autopilot) this.protectionM = HARD_TERRAIN_FLOOR_M;
      else if (input.gearActual !== 1)
        this.protectionM = clamp(aglFt * FEET_TO_METERS, 1, HARD_TERRAIN_FLOOR_M);
    }
    if (this.active) return;
    // Decouple attitude from the descent path as we approach the floor.
    if (!converting && engine.speedMps >= 55) {
      if (autopilot || pose.vy > 0 || (pose.vy === 0 && input.pitchAxis >= 0)) return;
      const floor = Math.max(0, this.sampleElevation(pose.x, pose.z)) + GEAR_HEIGHT_M;
      if (pose.y - (floor + this.protectionM) > -pose.vy) return;
    }
    this.active = true;
    engine.speedMps = Math.hypot(pose.vx, pose.vz);
  }

  touchDown(
    pose: MotionPose,
    engine: Propulsion,
    contact = gearContact(pose, this.sampleElevation),
  ) {
    this.active = this.onGround = true;
    this.coastMps = null;
    pose.y = contact.floor;
    pose.pitchRad = contact.pitch;
    pose.bankRightRad = contact.bank;
    pose.vy = 0;
    engine.speedMps = Math.hypot(pose.vx, pose.vz);
  }

  private translate(
    pose: MotionPose,
    input: MotionStep,
    dt: number,
    conversion: number,
    lift: number,
    rolling: boolean,
    yawRad: number,
  ) {
    const { pitchAxis, throttleAxis, rollAxis, level } = input;
    const speed = Math.hypot(pose.vx, pose.vz);
    // Resolve coasting velocity in the previous heading before steering.
    // Otherwise sustained yaw turns the held speed into extra sideslip every frame.
    const from = this.coastMps === null ? yawRad : pose.yawRad;
    const forward = -Math.sin(from) * pose.vx - Math.cos(from) * pose.vz;
    const right = Math.cos(from) * pose.vx - Math.sin(from) * pose.vz;
    const enabled = !rolling && !level && lift > 0.85;
    if (!enabled) this.coastMps = null;
    const accelerating =
      enabled &&
      throttleAxis > 0 &&
      pitchAxis !== 0 &&
      (this.coastMps !== null || speed <= FORWARD_LIMIT_MPS + 1);
    if (accelerating) {
      // A signed command brakes to a full stop before changing direction.
      const current = this.coastMps ?? forward;
      const limit = pitchAxis < 0 ? FORWARD_LIMIT_MPS : -REVERSE_LIMIT_MPS;
      const target = current * limit < 0 ? 0 : limit;
      this.coastMps = approach(
        current,
        target,
        TRANSLATION_ACCEL_MPS2 * dt * throttleAxis * Math.abs(pitchAxis),
      );
    }

    const authority = rolling || level ? 0 : lift * clamp(1 - speed / 40, 0, 1);
    const change = (3 + Math.min(6, speed * 0.09)) * conversion * dt;
    const longitudinal = this.coastMps ?? approach(forward, -pitchAxis * 12 * authority, change);
    const lateral = approach(right, rollAxis * 9 * authority, change);
    pose.vx = lateral * Math.cos(yawRad) - longitudinal * Math.sin(yawRad);
    pose.vz = -lateral * Math.sin(yawRad) - longitudinal * Math.cos(yawRad);
    return accelerating;
  }

  /** Axial thrust drives the ground roll. In powered lift, the fan and
   * swivel nozzle control vertical velocity independently of forward speed. */
  private advance(
    pose: MotionPose,
    engine: Propulsion,
    input: MotionStep,
    dt: number,
    clearance: number,
  ) {
    const { pitchAxis, rollAxis, rudderAxis, throttleAxis } = input;
    const conversion = engine.jet!.conversion;
    const lift = clamp((conversion - STOVL_NOZZLE.start) / (1 - STOVL_NOZZLE.start), 0, 1);
    const speed = Math.hypot(pose.vx, pose.vz);
    const rotate = this.onGround && !conversion && engine.speedMps >= ROTATION_MPS && pitchAxis > 0;
    const liftOff = this.onGround && lift > 0.85 && throttleAxis > 0 && engine.jet!.spool > 0.55;
    const rolling = this.onGround && !rotate && !liftOff;
    const yawRate = this.onGround ? Math.min(25, speed * 5, 240 / Math.max(speed, 1)) : 28 * lift;
    const yawRad = wrapAngleRad(pose.yawRad - rudderAxis * yawRate * DEG_TO_RAD * dt);
    const prevX = pose.vx;
    const prevZ = pose.vz;
    const prevY = pose.vy;
    let accelerating = false;
    if (conversion > 0) {
      accelerating = this.translate(pose, input, dt, conversion, lift, rolling, yawRad);
      engine.speedMps = Math.hypot(pose.vx, pose.vz);
    } else {
      this.coastMps = null;
      const sin = Math.sin(yawRad);
      const cos = Math.cos(yawRad);
      const forward = -sin * prevX - cos * prevZ;
      // Stowing the fan while backing up must not flip the velocity vector.
      const axial =
        forward < 0 ? approach(forward, 0, TRANSLATION_ACCEL_MPS2 * dt) : engine.speedMps;
      engine.speedMps = Math.abs(axial);
      pose.vx = -sin * axial;
      pose.vz = -cos * axial;
    }

    pose.yawRad = yawRad;
    if (rolling) {
      pose.vy = 0;
    } else if (conversion > 0) {
      const descent = clamp(0.85 + clearance * 0.3, 0.85, 35);
      const climb = accelerating ? TRANSLATION_CLIMB_MPS : 12;
      const target = throttleAxis * (throttleAxis < 0 ? descent : climb) * lift;
      pose.vy = approach(prevY, target, (2 + 5 * conversion) * dt);
    } else {
      const lowPower = clamp((FIGHTER_B_CRUISE.throttle.trim - engine.throttle) / 0.3, 0, 1);
      const sink = clamp((ROTATION_MPS - engine.speedMps) * 0.3, 0, 8) * lowPower;
      const target = rotate ? 4 : pitchAxis * engine.speedMps * 0.15 - sink;
      pose.vy = approach(prevY, target, 4 * dt);
    }
    pose.x += (prevX + pose.vx) * 0.5 * dt;
    pose.z += (prevZ + pose.vz) * 0.5 * dt;
    pose.y += (prevY + pose.vy) * 0.5 * dt;
    const pitch = this.coastMps === null || accelerating ? pitchAxis : 0;
    return { rolling, pitch: pitch * 7 * DEG_TO_RAD, bank: rollAxis * 8 * DEG_TO_RAD };
  }

  step(pose: MotionPose, engine: Propulsion, input: MotionStep, dt: number) {
    const ground = Math.max(0, this.sampleElevation(pose.x, pose.z));
    const clearance = Math.max(0, pose.y - ground - GEAR_HEIGHT_M);
    const demand = this.advance(pose, engine, input, dt, clearance);
    const contact = gearContact(pose, this.sampleElevation);
    const atLimit = this.protectionM > 0 && pose.y <= contact.floor + this.protectionM;
    if (atLimit) {
      pose.y = contact.floor + this.protectionM;
      pose.vy = Math.max(0, pose.vy);
    } else if (demand.rolling || pose.y <= contact.floor) {
      this.touchDown(pose, engine, contact);
      return contact.floor - GEAR_HEIGHT_M;
    }

    this.onGround = false;
    // Blend into the wheel plane during the last few metres of descent.
    const airborne = clamp((pose.y - contact.floor) / Math.max(4, -pose.vy), 0, 1);
    const rate = 3 + (1 - airborne) * 9;
    pose.pitchRad = damp(
      pose.pitchRad,
      atLimit ? 0 : contact.pitch + (demand.pitch - contact.pitch) * airborne,
      rate,
      dt,
    );
    pose.bankRightRad = damp(
      pose.bankRightRad,
      contact.bank + (demand.bank - contact.bank) * airborne,
      rate,
      dt,
    );
    if (pose.y > MANUAL_CEILING_M) {
      pose.y = MANUAL_CEILING_M;
      pose.vy = Math.min(0, pose.vy);
    }
    const holdingDescent = atLimit && input.pitchAxis < 0;
    if (
      !engine.jet!.conversion &&
      engine.speedMps >= ROTATION_MPS &&
      pose.vy >= 0 &&
      !holdingDescent
    ) {
      this.active = false;
      engine.speedMps = Math.hypot(engine.speedMps, pose.vy);
    }
    return contact.floor - GEAR_HEIGHT_M;
  }
}
