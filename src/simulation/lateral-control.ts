import type { FixedWingProfile } from '@/config/flight-profiles';
import { AttitudeAxis, type AttitudeStep } from './attitude-axis';
import { damp, DEG_TO_RAD, GRAVITY, wrapAngleRad } from './flight-atmosphere';

export interface LateralStep extends AttitudeStep {
  speedMps: number;
  rollAxis: number;
  rudderAxis: number;
  autopilotBankRad: number | null;
  tuning: FixedWingProfile['lateral'];
}

/** Smoothly bounded lateral turn factor: exact tan(bank) up to 60°, finite at 90°, zero at 180°. */
export function bankTurnFactor(bankRightRad: number): number {
  return Math.sin(bankRightRad) / Math.max(0.5, Math.cos(bankRightRad));
}

/** Right bank and right pedal are positive. Yaw increases to the left. */
export class LateralControl {
  trackYawRad = 0;
  aileron = 0;
  rudder = 0;
  private readonly roll = new AttitudeAxis();
  private pedal = 0;
  private _noseRightRad = 0;

  get yawRad() {
    return wrapAngleRad(this.trackYawRad - this._noseRightRad);
  }

  get noseRightRad() {
    return this._noseRightRad;
  }

  get bankRightRad() {
    return this.roll.angleRad;
  }

  get rollRateRadS() {
    return this.roll.rateRadS;
  }

  setBankAngle(bankRightRad: number) {
    this.roll.angleRad = wrapAngleRad(bankRightRad);
  }

  reset(trackYawRad: number, bankRightRad = 0) {
    this.trackYawRad = wrapAngleRad(trackYawRad);
    this.roll.reset(wrapAngleRad(bankRightRad));
    this.aileron = this.rudder = 0;
    this.pedal = this._noseRightRad = 0;
  }

  /** Advance one substep of lateral rate and control surfaces without integrating track yaw. */
  stepSubstep(
    h: number,
    input: LateralStep,
    currentBankRad: number,
  ): { previousRate: number; rate: number } {
    this.pedal = damp(this.pedal, input.rudderAxis, 8, h);
    this._noseRightRad = damp(
      this._noseRightRad,
      this.pedal * input.tuning.pedal * DEG_TO_RAD,
      5,
      h,
    );
    const previousRate = this.roll.rateRadS;
    const demand = this.roll.stepRate(
      h,
      input,
      input.rollAxis,
      input.autopilotBankRad,
      currentBankRad,
      {
        offsetRad: this._noseRightRad * 1.8,
        wrapError: true,
      },
    );
    this.aileron = damp(this.aileron, demand, 16, h);
    this.rudder = 0.18 * this.aileron + 0.65 * this.pedal;
    return { previousRate, rate: this.roll.rateRadS };
  }

  /** Advance the attitude and return the mean track for this frame's displacement. */
  step(input: LateralStep) {
    const { dt, speedMps } = input;
    if (dt <= 0) return this.trackYawRad;
    const count = Math.ceil(dt * 120);
    const h = dt / count;
    let turn = 0;
    for (let i = 0; i < count; i++) {
      const bank = this.bankRightRad;
      const { previousRate, rate } = this.stepSubstep(h, input, bank);
      this.roll.angleRad = wrapAngleRad(bank + (previousRate + rate) * 0.5 * h);
      const meanTurn = 0.5 * (bankTurnFactor(bank) + bankTurnFactor(this.bankRightRad));
      turn += (GRAVITY * meanTurn * h) / Math.max(45, speedMps);
    }
    this.trackYawRad = wrapAngleRad(this.trackYawRad - turn);
    return this.trackYawRad + turn * 0.5;
  }
}
