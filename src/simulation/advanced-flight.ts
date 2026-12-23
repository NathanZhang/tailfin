import type { AdvancedProfile, FixedWingProfile } from '@/config/flight-profiles';
import type { TurnResponse } from '@/contracts';
import {
  clamp,
  damp,
  DEG_TO_RAD,
  GRAVITY,
  KT_TO_MPS,
  sampleIsaAtmosphere,
} from './flight-atmosphere';
import type { MotionPose } from './flight-model';
import { THROTTLE_MIN, trimThrottle, type Propulsion } from './propulsion';

export const ADVANCED_REFERENCE_ALTITUDE_M = 7000;
const REFERENCE_SIGMA = sampleIsaAtmosphere(ADVANCED_REFERENCE_ALTITUDE_M).sigma;
const RESPONSE = { gentle: 0.7, standard: 1, quick: 1.25 };
const PARASITE_SHARE = 0.75;
const IDLE_THRUST = 0.05;
export const MAX_FLIGHT_PATH_RAD = 80 * DEG_TO_RAD;
const AFT_AUTHORITY_RAD = 4 * DEG_TO_RAD;
const NEGATIVE_STALL_RATIO = 0.7;
const FLAP_LIFT_GAIN = 0.4;
const FLAP_DRAG_GAIN = 1.5;

export function liftShape(alphaRad: number, stallRad: number): number {
  const negativeStall = -stallRad * NEGATIVE_STALL_RATIO;
  if (alphaRad > stallRad) {
    const excess = (alphaRad - stallRad) / (stallRad * 0.8);
    return stallRad * Math.max(0.6, 1 - excess);
  }
  if (alphaRad < negativeStall) {
    const excess = (negativeStall - alphaRad) / (stallRad * 0.8);
    return negativeStall * Math.max(0.6, 1 - excess);
  }
  return alphaRad;
}

export function thrustRatio(profile: FixedWingProfile, throttle: number): number {
  const trim = clamp(trimThrottle(profile), THROTTLE_MIN + 0.01, 0.99);
  const v = profile.maximumKt / profile.cruiseKt;
  const full = PARASITE_SHARE * v * v + (1 - PARASITE_SHARE) / (v * v);
  if (throttle <= trim) {
    const t = (throttle - THROTTLE_MIN) / (trim - THROTTLE_MIN);
    return IDLE_THRUST + (1 - IDLE_THRUST) * clamp(t, 0, 1);
  }
  return 1 + (full - 1) * clamp((throttle - trim) / (1 - trim), 0, 1);
}

export function dynamicPressureRatio(
  profile: FixedWingProfile,
  speedMps: number,
  altitudeM: number,
) {
  const cruiseMps = profile.cruiseKt * KT_TO_MPS;
  const { sigma } = sampleIsaAtmosphere(altitudeM);
  return (sigma * speedMps * speedMps) / (REFERENCE_SIGMA * cruiseMps * cruiseMps);
}

export interface AdvancedLongitudinalStep {
  h: number;
  pitchAxis: number;
  rapidPitch?: boolean | undefined;
  flaps: number;
  bankRightRad: number;
  response: TurnResponse;
  gustAoaRad: number;
}

export class AdvancedLongitudinal {
  alphaRad = 0;
  gammaRad = 0;
  loadFactor = 1;
  stall = false;
  get aoaDeg() {
    return this.alphaRad / DEG_TO_RAD;
  }
  elevator = 0;

  begin(pose: Readonly<MotionPose>, speedMps: number, profile: AdvancedProfile) {
    const r = profile.advanced;
    const trim = r.trimAoaDeg * DEG_TO_RAD;
    const stall = r.stallAoaDeg * DEG_TO_RAD;
    this.gammaRad = clamp(
      Math.asin(clamp(pose.vy / Math.max(1, speedMps), -1, 1)),
      -MAX_FLIGHT_PATH_RAD,
      MAX_FLIGHT_PATH_RAD,
    );
    const q = Math.max(0.05, dynamicPressureRatio(profile, speedMps, pose.y));
    this.alphaRad = clamp((trim * Math.cos(this.gammaRad)) / q, -stall, stall);
    this.loadFactor = (q * liftShape(this.alphaRad, stall)) / trim;
    this.stall = false;
    this.elevator = 0;
  }

  step(
    pose: MotionPose,
    engine: Propulsion,
    profile: AdvancedProfile,
    input: AdvancedLongitudinalStep,
  ) {
    const { h, pitchAxis, flaps, bankRightRad } = input;
    const r = profile.advanced;
    const trim = r.trimAoaDeg * DEG_TO_RAD;
    const stall = r.stallAoaDeg * DEG_TO_RAD;
    const cruiseMps = profile.cruiseKt * KT_TO_MPS;
    const speed = engine.speedMps;
    const { sigma } = sampleIsaAtmosphere(pose.y);
    const q = Math.max(0.02, (sigma * speed * speed) / (REFERENCE_SIGMA * cruiseMps * cruiseMps));
    const flapLift = 1 + FLAP_LIFT_GAIN * flaps;

    const aft = stall + AFT_AUTHORITY_RAD;
    const forward = -stall * NEGATIVE_STALL_RATIO - AFT_AUTHORITY_RAD;
    let command =
      pitchAxis >= 0 ? trim + pitchAxis * (aft - trim) : trim + pitchAxis * (trim - forward);
    const loadPerRad = (q * flapLift) / trim;
    command = clamp(
      command,
      Math.min(trim, (-0.4 * r.loadLimit) / loadPerRad),
      Math.max(trim, r.loadLimit / loadPerRad),
    );
    this.elevator = clamp(
      command >= trim ? (command - trim) / (aft - trim) : (command - trim) / (trim - forward),
      -1,
      1,
    );

    const shortPeriod =
      r.pitchResponse *
      (input.rapidPitch && pitchAxis ? 1.55 : 1) *
      RESPONSE[input.response] *
      clamp(Math.sqrt(q), 0.35, 1.4);
    this.alphaRad = damp(this.alphaRad, command, shortPeriod, h);
    const alpha = this.alphaRad + input.gustAoaRad;
    this.stall = alpha > stall || alpha < -stall * NEGATIVE_STALL_RATIO;
    this.loadFactor = loadPerRad * liftShape(alpha, stall);

    const cosGamma = Math.cos(this.gammaRad);
    const gammaRate =
      (GRAVITY / Math.max(1, speed)) * (this.loadFactor * Math.cos(bankRightRad) - cosGamma);
    this.gammaRad = clamp(this.gammaRad + gammaRate * h, -MAX_FLIGHT_PATH_RAD, MAX_FLIGHT_PATH_RAD);

    const perDrag = GRAVITY / r.glideRatio;
    const thrust = thrustRatio(profile, engine.throttle) * Math.pow(sigma / REFERENCE_SIGMA, 0.75);
    const parasite = PARASITE_SHARE * q * (1 + FLAP_DRAG_GAIN * flaps);
    const induced = ((1 - PARASITE_SHARE) * this.loadFactor * this.loadFactor) / q;
    const separated = this.stall ? 3 * ((Math.abs(alpha) - stall * 0.85) / stall) * q : 0;
    const acceleration =
      perDrag * (thrust - parasite - induced - Math.max(0, separated)) -
      GRAVITY * Math.sin(this.gammaRad);
    engine.speedMps = clamp(
      speed + acceleration * h,
      0.2 * cruiseMps,
      1.25 * profile.maximumKt * KT_TO_MPS,
    );

    const previousVy = pose.vy;
    pose.vy = engine.speedMps * Math.sin(this.gammaRad);
    pose.y += (previousVy + pose.vy) * 0.5 * h;
    const pitch = this.gammaRad + this.alphaRad * Math.cos(bankRightRad);
    pose.pitchRad = damp(
      pose.pitchRad,
      clamp(pitch, -MAX_FLIGHT_PATH_RAD, MAX_FLIGHT_PATH_RAD),
      6,
      h,
    );
  }
}
