import type { FixedWingProfile } from '@/config/flight-profiles';
import { AttitudeAxis, type AttitudeStep } from './attitude-axis';
import { setQuatFromEulerYXZ, type EulerAttitude, type UnitQuat } from './attitude-quat';
import {
  clamp,
  computeFlightPathPitchRad,
  computeTargetVerticalSpeedMps,
  damp,
  DEG_TO_RAD,
} from './flight-atmosphere';
import type { FlightModel, MotionPose } from './flight-model';

const VERTICAL_SPEED_RESPONSE = 1.65;
const DESCENT_PITCH = -8.5 * DEG_TO_RAD;
const CLIMB_PITCH = 10.5 * DEG_TO_RAD;

export interface LongitudinalStep extends AttitudeStep {
  pitchAxis: number;
  speedMps: number;
  targetAltitudeM: number;
  heaveM: number;
  tuning: FixedWingProfile['longitudinal'];
  pitch: FixedWingProfile['pitch'];
}

export class LongitudinalControl {
  private readonly pitch = new AttitudeAxis();
  private _transferMps = 0;
  private _roundOutRad = 0;
  mode: FlightModel['verticalMode'] = 'altitude';

  get roundOutRad() {
    return this._roundOutRad;
  }

  // Protection has already stopped the descent. Discard the blocked dive
  // and its rate so the next pull acts on the level track immediately.
  // Preserve the airframe attitude at contact and ease the nose up separately.
  arrestDive(track: UnitQuat, angles: Readonly<EulerAttitude>) {
    if (this.mode !== 'pitch' || angles.pitchRad >= 0) return;
    this._roundOutRad = Math.min(this._roundOutRad, angles.pitchRad);
    this._transferMps = 0;
    if (this.pitch.rateRadS * Math.cos(angles.bankRightRad) < 0) this.pitch.reset();
    setQuatFromEulerYXZ(track, angles.yawRad, 0, angles.bankRightRad);
  }

  get transferMps() {
    return this._transferMps;
  }

  reset(
    pose: Readonly<MotionPose>,
    speedMps: number,
    mode: FlightModel['verticalMode'] = 'altitude',
    forwardY = Math.sin(pose.pitchRad),
  ) {
    this.pitch.reset(pose.pitchRad);
    this._roundOutRad = 0;
    if (mode === 'pitch') this.takePitch(pose, speedMps, forwardY);
    else {
      this._transferMps = 0;
      this.mode = 'altitude';
    }
  }

  takePitch(pose: Readonly<MotionPose>, speedMps: number, forwardY = Math.sin(pose.pitchRad)) {
    // Preserve vertical velocity through handover, including trim and terrain corrections.
    this._transferMps = pose.vy - speedMps * forwardY;
    this.mode = 'pitch';
  }

  dampTransfer(h: number) {
    this._transferMps = damp(this._transferMps, 0, VERTICAL_SPEED_RESPONSE, h);
  }

  /** Advance one substep of body-frame pitch rate and altitude-hold vertical speed. */
  stepSubstep(
    h: number,
    pose: MotionPose,
    input: LongitudinalStep,
    currentPitchRad: number,
    currentBankRad: number,
  ): { previousRate: number; rate: number; demand: number } {
    const { pitchAxis, speedMps, targetAltitudeM, heaveM } = input;
    if (this._roundOutRad < 0) {
      const maxRise = 2 * input.tuning.rate * DEG_TO_RAD * h;
      this._roundOutRad = Math.min(this._roundOutRad + maxRise, damp(this._roundOutRad, 0, 4, h));
      if (this._roundOutRad > -1e-6) this._roundOutRad = 0;
    }
    let automaticPitch: number | null = null;
    if (this.mode === 'altitude') {
      let desiredVs = computeTargetVerticalSpeedMps(pose.y, targetAltitudeM, heaveM);
      // Reserve horizontal speed for forward flight. A path profile includes
      // the trim angle, while the light aircraft specifies its own pitch limits.
      const path = input.pitch;
      const climb = path.curve === 'path' ? CLIMB_PITCH - path.trimRad : path.climbDeg * DEG_TO_RAD;
      const descent =
        path.curve === 'path' ? DESCENT_PITCH - path.trimRad : -path.descentDeg * DEG_TO_RAD;
      desiredVs = clamp(desiredVs, speedMps * Math.sin(descent), speedMps * Math.sin(climb));
      pose.vy = damp(pose.vy, desiredVs, VERTICAL_SPEED_RESPONSE, h);
      const horizontal = Math.sqrt(Math.max(0, speedMps ** 2 - pose.vy ** 2));
      automaticPitch = clamp(
        path.curve === 'path'
          ? computeFlightPathPitchRad(pose.vy, horizontal, path)
          : Math.atan2(pose.vy, horizontal),
        DESCENT_PITCH,
        CLIMB_PITCH,
      );
    }
    const previousRate = this.pitch.rateRadS;
    const demand = this.pitch.stepRate(h, input, pitchAxis, automaticPitch, currentPitchRad, {
      projection: Math.cos(currentBankRad),
    });
    return { previousRate, rate: this.pitch.rateRadS, demand };
  }

  step(pose: MotionPose, input: LongitudinalStep): number {
    const { dt, pitchAxis, level, speedMps } = input;
    if (dt <= 0) return 0;
    if (this.mode === 'altitude' && (pitchAxis !== 0 || level)) this.takePitch(pose, speedMps);

    const count = Math.ceil(dt * 120);
    const h = dt / count;
    let demand = 0;
    for (let i = 0; i < count; i++) {
      const previousVy = pose.vy;
      const sub = this.stepSubstep(h, pose, input, this.pitch.angleRad, pose.bankRightRad);
      demand += sub.demand;
      this.pitch.angleRad += (sub.previousRate + sub.rate) * 0.5 * h;
      pose.pitchRad = this.pitch.angleRad;
      if (this.mode === 'pitch') {
        this.dampTransfer(h);
        pose.vy = speedMps * Math.sin(pose.pitchRad) + this._transferMps;
      }
      pose.y += (previousVy + pose.vy) * 0.5 * h;
    }
    return demand / count;
  }
}
