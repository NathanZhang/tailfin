import type { FixedWingProfile } from '@/config/flight-profiles';
import type { TurnResponse } from '@/contracts';
import { clamp, damp, DEG_TO_RAD } from './flight-atmosphere';

const RESPONSE = { gentle: 0.7, standard: 1, quick: 1.25 };

export interface AttitudeStep {
  dt: number;
  response: TurnResponse;
  level: boolean;
  rapidPitch?: boolean | undefined;
  autoLevel: boolean;
  gustRad: number;
  tuning: FixedWingProfile['lateral' | 'longitudinal'];
}

export class AttitudeAxis {
  angleRad = 0;
  rateRadS = 0;
  private heldSeconds = 0;
  private direction = 0;
  private holdRad: number | null = null;

  reset(angleRad = 0) {
    this.angleRad = angleRad;
    this.rateRadS = this.heldSeconds = this.direction = 0;
    this.holdRad = null;
  }

  advance(
    h: number,
    input: AttitudeStep,
    manualAxis: number,
    autopilotRad: number | null,
    offsetRad = 0,
  ): number {
    const { tuning, level, autoLevel } = input;
    const axis = autopilotRad === null && !level ? manualAxis : 0;
    const scale = RESPONSE[input.response];
    const rapid = axis !== 0 && input.rapidPitch && 'noseUp' in tuning;
    const rate = tuning.rate * scale * DEG_TO_RAD * (rapid ? 1.55 : 1);
    const acceleration = tuning.acceleration * scale * DEG_TO_RAD * (rapid ? 2.3 : 1);
    const upper = ('bank' in tuning ? tuning.bank : tuning.noseUp) * DEG_TO_RAD;
    const lower = -('bank' in tuning ? tuning.bank : tuning.noseDown) * DEG_TO_RAD;
    const direction = Math.sign(axis);
    if (direction !== this.direction) this.heldSeconds = 0;
    this.direction = direction;

    const p = this.rateRadS;
    if (autopilotRad !== null || axis || autoLevel) this.holdRad = null;
    else if (level) this.holdRad = 0;
    else this.holdRad ??= this.angleRad + (p * Math.abs(p)) / (2 * acceleration);

    let target = autopilotRad ?? (this.holdRad ?? 0) + offsetRad;
    let maxRate = autopilotRad === null ? rate * 0.78 : tuning.autopilot * DEG_TO_RAD;
    if (axis) {
      target = axis * (axis > 0 ? upper : -lower);
      const t = Math.min(1, (this.heldSeconds + 0.5 * h) / (tuning.ramp * (rapid ? 0.38 : 1)));
      const authority = 0.38 + 0.62 * t * t * (3 - 2 * t);
      const recovery = clamp((-axis * this.angleRad) / (8 * DEG_TO_RAD), 0, 1);
      maxRate = rate * Math.max(authority, recovery);
      this.heldSeconds += h;
    }
    const error = clamp(target, lower, upper) + input.gustRad - this.angleRad;
    const desiredRate = clamp(error * tuning.gain * (rapid ? 1.5 : 1), -maxRate, maxRate);
    const change = clamp(
      damp(p, desiredRate, (rapid ? 1.45 : 1) / tuning.lag, h) - p,
      -acceleration * h,
      acceleration * h,
    );
    this.rateRadS += change;
    this.angleRad += (p + this.rateRadS) * 0.5 * h;
    return clamp((0.42 * change) / (acceleration * h) + (0.58 * this.rateRadS) / rate, -1, 1);
  }
}
