import type { FlightEnvelope } from '@/config/flight-envelope';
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

function pitchVelocity(angleRad: number, speedMps: number) {
  const limit = 45 * DEG_TO_RAD;
  return speedMps * Math.tan(clamp(angleRad, -limit, limit));
}

interface LongitudinalStep extends AttitudeStep {
  pitchAxis: number;
  speedMps: number;
  targetAltitudeM: number;
  heaveM: number;
  envelope: FlightEnvelope;
  tuning: FixedWingProfile['longitudinal'];
  pitch: FixedWingProfile['pitch'];
}

export class LongitudinalControl {
  private readonly pitch = new AttitudeAxis();
  private transferMps = 0;
  mode: FlightModel['verticalMode'] = 'altitude';

  reset(
    pose: Readonly<Pick<MotionPose, 'vy' | 'pitchRad'>>,
    speedMps: number,
    mode: FlightModel['verticalMode'] = 'altitude',
  ) {
    this.pitch.reset(pose.pitchRad);
    if (mode === 'pitch') this.takePitch(pose, speedMps);
    else this.mode = 'altitude';
  }

  private takePitch(pose: Readonly<Pick<MotionPose, 'vy' | 'pitchRad'>>, speedMps: number) {
    this.transferMps = pose.vy - pitchVelocity(pose.pitchRad, speedMps);
    this.mode = 'pitch';
  }

  step(pose: Pick<MotionPose, 'vy' | 'pitchRad' | 'y'>, input: LongitudinalStep): number {
    const { dt, pitchAxis, level, speedMps, targetAltitudeM, heaveM } = input;
    if (dt <= 0) return 0;
    if (this.mode === 'altitude' && (pitchAxis !== 0 || level)) this.takePitch(pose, speedMps);

    const count = Math.ceil(dt * 120);
    const h = dt / count;
    let demand = 0;
    for (let i = 0; i < count; i++) {
      const previousVy = pose.vy;
      let automaticPitch = null;
      if (this.mode === 'altitude') {
        const desiredVs = computeTargetVerticalSpeedMps(
          pose.y,
          targetAltitudeM,
          input.envelope,
          heaveM,
        );
        pose.vy = damp(pose.vy, desiredVs, VERTICAL_SPEED_RESPONSE, h);
        automaticPitch = clamp(
          computeFlightPathPitchRad(pose.vy, speedMps, input.pitch, input.envelope),
          -8.5 * DEG_TO_RAD,
          10.5 * DEG_TO_RAD,
        );
      }
      demand += this.pitch.advance(h, input, pitchAxis, automaticPitch);
      pose.pitchRad = this.pitch.angleRad;
      if (this.mode === 'pitch') {
        this.transferMps = damp(this.transferMps, 0, VERTICAL_SPEED_RESPONSE, h);
        pose.vy = pitchVelocity(pose.pitchRad, speedMps) + this.transferMps;
      }
      pose.y += (previousVy + pose.vy) * 0.5 * h;
    }
    return demand / count;
  }
}
