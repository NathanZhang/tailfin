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
  KT_TO_MPS,
  MANUAL_CEILING_M,
  wrapAngleRad,
} from './flight-atmosphere';
import type { MotionEnvironment, MotionPose, MotionStep } from './flight-model';
import { constrainTravel } from './terrain-clearance';
import { gearContact } from './gear-contact';
import type { Propulsion } from './propulsion';

export const GEAR_HEIGHT_M = F35B_GEAR.height;
const ROTATION_MPS = 65;
const FORWARD_LIMIT_MPS = 300 * KT_TO_MPS;
const REVERSE_LIMIT_MPS = 28;
const TRANSLATION_ACCEL_MPS2 = 13.5;
const TRANSLATION_CLIMB_MPS = 1.2;
const HOVER_TILT_DEG = 25;
const EXIT_SINK_MPS = 5;
// Assisted braking from 460 kt takes about 8 s including the 3.2 s nozzle travel.
const ENTRY_BRAKE_MPS2 = 39;
const BRAKE_JERK_MPS3 = 50;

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
  private brakeMps2 = 0;
  private transition: 'braking' | 'exiting' | null = null;

  constructor(private readonly sampleElevation: MotionEnvironment['sampleElevation']) {}

  reset(pose: MotionPose, engine: Propulsion, profile: FixedWingProfile, groundY: number) {
    this.coastMps = null;
    this.brakeMps2 = 0;
    this.transition = null;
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
    const conversion = input.stovlConversion ?? 0;
    const converting = conversion > 0;
    // The previous nozzle position is still available before stepJet runs.
    // Keep the handoff active after stow until the wing can carry the aircraft.
    const previous = engine.jet!.conversion;
    if (!this.onGround) {
      if (conversion < previous) this.transition = 'exiting';
      else if (conversion > previous && (!previous || this.transition === 'exiting'))
        this.transition = 'braking';
    }
    this.protectionM = 0;
    if ((!converting || this.transition === 'exiting') && !this.onGround) {
      // Keep the clearance already gained when retracting below the normal floor.
      if (autopilot) this.protectionM = HARD_TERRAIN_FLOOR_M;
      else if (input.gearActual !== 1)
        this.protectionM = clamp(aglFt * FEET_TO_METERS, 1, HARD_TERRAIN_FLOOR_M);
    }
    // Recheck the conventional flare every frame. A pull-up or a receding
    // ridge must restore wing control even while the aircraft is descending.
    const wingSpeed = this.active ? ROTATION_MPS : 55;
    if (
      !converting &&
      !this.onGround &&
      !this.transition &&
      engine.speedMps >= wingSpeed &&
      (autopilot || !this.needsFlare(pose, input))
    ) {
      if (this.active) this.releaseToWing(engine, pose);
      return;
    }
    if (this.active) return;
    this.active = true;
    engine.speedMps = Math.hypot(pose.vx, pose.vz);
  }

  private needsFlare(pose: MotionPose, input: MotionStep) {
    if (input.pitchAxis > 0 || input.level || pose.vy > 0) return false;
    if (pose.vy === 0 && input.pitchAxis === 0) return false;
    const floor = Math.max(0, this.sampleElevation(pose.x, pose.z)) + GEAR_HEIGHT_M;
    return pose.y + pose.vy <= floor + this.protectionM;
  }

  private releaseToWing(engine: Propulsion, pose: MotionPose) {
    this.active = false;
    this.transition = null;
    engine.speedMps = Math.hypot(engine.speedMps, pose.vy);
  }

  touchDown(
    pose: MotionPose,
    engine: Propulsion,
    contact = gearContact(pose, this.sampleElevation),
  ) {
    this.active = this.onGround = true;
    this.coastMps = null;
    this.transition = null;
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
    const exiting = this.transition === 'exiting';
    const authority = rolling || level || exiting ? 0 : lift;
    const enabled = authority > 0.85;
    if (!enabled) this.coastMps = null;
    const accelerating =
      enabled &&
      throttleAxis > 0 &&
      pitchAxis !== 0 &&
      (this.coastMps !== null || speed <= FORWARD_LIMIT_MPS);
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

    // Fade small hover corrections at speed, but retain lateral control
    // while the pilot is accelerating or coasting.
    const fine = authority * clamp(1 - speed / 40, 0, 1);
    let brake = 6 + Math.min(14, speed * 0.16);
    if (this.transition === 'braking') {
      if (speed === 0 || accelerating) this.transition = null;
      else {
        // Ease off before zero speed. A linear ramp down from acceleration a
        // removes a² / (2 * jerk) of speed. Use its mean over this frame.
        const taper = Math.sqrt(2 * BRAKE_JERK_MPS3 * speed) - 0.5 * BRAKE_JERK_MPS3 * dt;
        brake = Math.max(brake, Math.min(ENTRY_BRAKE_MPS2, taper));
      }
    }
    const demand = brake * conversion * (1 + 0.4 * Math.max(0, -throttleAxis));
    this.brakeMps2 = approach(this.brakeMps2, demand, BRAKE_JERK_MPS3 * dt);
    const change = this.brakeMps2 * dt;
    const target = exiting && forward > 0 ? forward : -pitchAxis * 12 * fine;
    const longitudinal = this.coastMps ?? approach(forward, target, change);
    const lateral = approach(
      right,
      rollAxis * 9 * (this.coastMps === null ? fine : authority),
      change,
    );
    pose.vx = lateral * Math.cos(yawRad) - longitudinal * Math.sin(yawRad);
    pose.vz = -lateral * Math.sin(yawRad) - longitudinal * Math.cos(yawRad);
    return accelerating;
  }

  private limitTranslation(pose: MotionPose, engine: Propulsion) {
    // Only cap pilot-controlled translation. Incoming cruise velocity must
    // bleed off progressively and vertical commands retain priority.
    if (this.coastMps === null || this.coastMps <= 0) return;
    const horizontal = Math.sqrt(Math.max(0, FORWARD_LIMIT_MPS ** 2 - pose.vy ** 2));
    if (engine.speedMps <= horizontal) return;
    const scale = horizontal / engine.speedMps;
    this.coastMps *= scale;
    pose.vx *= scale;
    pose.vz *= scale;
    engine.speedMps = horizontal;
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
      this.brakeMps2 = 0;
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
    // Wing support grows with forward dynamic pressure. Sideways and reverse
    // motion cannot replace the lift lost as the fan and nozzle retract.
    const forward = -Math.sin(yawRad) * pose.vx - Math.cos(yawRad) * pose.vz;
    const wingSupport = clamp(forward / ROTATION_MPS, 0, 1) ** 2;
    const exitSink =
      this.transition === 'exiting' ? EXIT_SINK_MPS * (1 - wingSupport) * (1 - lift) : 0;
    if (rolling) {
      pose.vy = 0;
    } else if (conversion > 0) {
      const descent = clamp(0.85 + clearance * 0.3, 0.85, 35);
      const climb = accelerating ? TRANSLATION_CLIMB_MPS : 12;
      const target = throttleAxis * (throttleAxis < 0 ? descent : climb) * lift - exitSink;
      pose.vy = approach(prevY, target, (2 + 5 * conversion) * dt);
      this.limitTranslation(pose, engine);
    } else {
      const lowPower = clamp((FIGHTER_B_CRUISE.throttle.trim - engine.throttle) / 0.3, 0, 1);
      const sink = clamp((ROTATION_MPS - engine.speedMps) * 0.3, 0, 8) * lowPower;
      const target = rotate ? 4 : pitchAxis * engine.speedMps * 0.15 - Math.max(sink, exitSink);
      pose.vy = approach(prevY, target, 4 * dt);
    }
    pose.x += (prevX + pose.vx) * 0.5 * dt;
    pose.z += (prevZ + pose.vz) * 0.5 * dt;
    pose.y += (prevY + pose.vy) * 0.5 * dt;
    // Coasting holds forward speed while the stick still commands attitude.
    return {
      rolling,
      pitch: pitchAxis * (7 + (HOVER_TILT_DEG - 7) * lift) * DEG_TO_RAD,
      bank: rollAxis * (8 + (HOVER_TILT_DEG - 8) * lift) * DEG_TO_RAD,
    };
  }

  step(pose: MotionPose, engine: Propulsion, input: MotionStep, dt: number) {
    const ground = Math.max(0, this.sampleElevation(pose.x, pose.z));
    const clearance = Math.max(0, pose.y - ground - GEAR_HEIGHT_M);
    const { x, y, z } = pose;
    const demand = this.advance(pose, engine, input, dt, clearance);
    let contact = gearContact(pose, this.sampleElevation);
    const atLimit = this.protectionM > 0 && pose.y <= contact.floor + this.protectionM;
    if (atLimit) {
      const floor = contact.floor + this.protectionM;
      if (floor <= y) {
        // Arrest sink without converting a blocked descent into forward thrust.
        pose.y = floor;
        pose.vy = 0;
      } else {
        constrainTravel(pose, x, y, z, dt, this.sampleElevation, GEAR_HEIGHT_M + this.protectionM);
        engine.speedMps = Math.hypot(pose.vx, pose.vz);
        contact = gearContact(pose, this.sampleElevation);
      }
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
      this.releaseToWing(engine, pose);
    }
    return contact.floor - GEAR_HEIGHT_M;
  }
}
