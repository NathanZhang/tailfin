import type { FixedWingProfile } from '@/config/flight-profiles';
import { AttitudeAxis, type AttitudeStep } from './attitude-axis';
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
  conserveAirspeed?: boolean;
  targetAltitudeM: number;
  heaveM: number;
  tuning: FixedWingProfile['longitudinal'];
  pitch: FixedWingProfile['pitch'];
}

export class LongitudinalControl {
  private readonly pitch = new AttitudeAxis();
  private _transferMps = 0;
  mode: FlightModel['verticalMode'] = 'altitude';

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
    if (mode === 'pitch') this.takePitch(pose, speedMps, forwardY);
    else {
      this._transferMps = 0;
      this.mode = 'altitude';
    }
  }

  takePitch(pose: Readonly<MotionPose>, speedMps: number, forwardY = Math.sin(pose.pitchRad)) {
    // Assisted climbs compress the displayed angle. Carry the excess vertical
    // velocity through the handover without pitching the nose to the path angle.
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
    let automaticPitch: number | null = null;
    if (this.mode === 'altitude') {
      let desiredVs = computeTargetVerticalSpeedMps(pose.y, targetAltitudeM, heaveM);
      // For thrust-driven flight the climb must fit both the available TAS
      // and the autopilot attitude limits, including the trimmed angle of attack.
      const trim = input.pitch.curve === 'path' ? input.pitch.trimRad : 0;
      if (input.conserveAirspeed) {
        desiredVs = clamp(
          desiredVs,
          speedMps * Math.sin(DESCENT_PITCH - trim),
          speedMps * Math.sin(CLIMB_PITCH - trim),
        );
      }
      pose.vy = damp(pose.vy, desiredVs, VERTICAL_SPEED_RESPONSE, h);
      const horizontal = input.conserveAirspeed
        ? Math.sqrt(Math.max(0, speedMps ** 2 - pose.vy ** 2))
        : speedMps;
      automaticPitch = clamp(
        computeFlightPathPitchRad(pose.vy, horizontal, input.pitch),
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
