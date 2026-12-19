import type { FixedWingProfile } from '@/config/flight-profiles';
import type { TurnResponse } from '@/contracts';
import { clamp, damp, DEG_TO_RAD, wrapAngleRad } from './flight-atmosphere';

const RESPONSE = { gentle: 0.7, standard: 1, quick: 1.25 };

export interface AttitudeStep {
  dt: number;
  response: TurnResponse;
  level: boolean;
  autoLevel: boolean;
  gustRad: number;
  tuning: FixedWingProfile['lateral' | 'longitudinal'];
}

export interface RateStepOptions {
  offsetRad?: number;
  wrapError?: boolean;
  projection?: number;
}

export class AttitudeAxis {
  angleRad = 0;
  rateRadS = 0;
  private heldSeconds = 0;
  private direction = 0;
  private leveling = false;

  reset(angleRad = 0) {
    this.angleRad = angleRad;
    this.rateRadS = this.heldSeconds = this.direction = 0;
    this.leveling = false;
  }

  /**
   * Integrates one positive substep of angular rate response and returns the
   * normalized control-surface demand. Manual input commands body-frame rate
   * directly without an angle limit; autopilot, auto-level and level commands
   * track `currentAngleRad` toward the target angle.
   */
  stepRate(
    h: number,
    input: AttitudeStep,
    manualAxis: number,
    autopilotRad: number | null,
    currentAngleRad: number,
    options: RateStepOptions = {},
  ): number {
    const { tuning, level, autoLevel } = input;
    const { offsetRad = 0, wrapError = false, projection = 1 } = options;
    const axis = autopilotRad === null && !level ? manualAxis : 0;
    const scale = RESPONSE[input.response];
    const rate = tuning.rate * scale * DEG_TO_RAD;
    const acceleration = tuning.acceleration * scale * DEG_TO_RAD;
    const direction = Math.sign(axis);
    // Stick noise within a sustained command must not restart the input ramp.
    if (direction !== this.direction) this.heldSeconds = 0;
    this.direction = direction;

    if (autopilotRad !== null || axis !== 0 || autoLevel) this.leveling = false;
    else if (level) this.leveling = true;

    const p = this.rateRadS;
    let desiredRate = 0;
    if (axis !== 0) {
      const t = Math.min(1, (this.heldSeconds + 0.5 * h) / tuning.ramp);
      const authority = 0.38 + 0.62 * t * t * (3 - 2 * t);
      desiredRate = axis * rate * authority;
      this.heldSeconds += h;
    } else if (autopilotRad !== null || autoLevel || this.leveling) {
      const target = autopilotRad ?? offsetRad;
      const rawError = target + input.gustRad - currentAngleRad;
      const error = wrapError ? wrapAngleRad(rawError) : rawError;
      const maxRate = autopilotRad === null ? rate * 0.78 : tuning.autopilot * DEG_TO_RAD;
      desiredRate = clamp(error * tuning.gain, -maxRate, maxRate) * projection;
    }

    const change = clamp(
      damp(p, desiredRate, 1 / tuning.lag, h) - p,
      -acceleration * h,
      acceleration * h,
    );
    this.rateRadS += change;
    return clamp((0.42 * change) / (acceleration * h) + (0.58 * this.rateRadS) / rate, -1, 1);
  }

  /** Integrates one positive substep and updates `angleRad` directly (wrapped if requested). */
  advance(
    h: number,
    input: AttitudeStep,
    manualAxis: number,
    autopilotRad: number | null,
    offsetRad = 0,
    wrapError = false,
  ): number {
    const previous = this.rateRadS;
    const demand = this.stepRate(h, input, manualAxis, autopilotRad, this.angleRad, {
      offsetRad,
      wrapError,
    });
    const nextAngle = this.angleRad + (previous + this.rateRadS) * 0.5 * h;
    this.angleRad = wrapError ? wrapAngleRad(nextAngle) : nextAngle;
    return demand;
  }
}
