import {
  MILITARY_DETENT,
  type FixedWingProfile,
  type JetTelemetry,
} from '@/config/flight-profiles';
import { cruiseJet, stepJet } from './augmented-turbofan';
import { clamp, computeClimbThrottleOffset, damp, KT_TO_MPS, MPS_TO_KT } from './flight-atmosphere';

export function validateFixedWingProfile(profile: FixedWingProfile): void {
  const { lateral, longitudinal, rpm, throttle, pitch, speedResponse, turbulence } = profile;
  for (const envelope of [profile, profile.fullFlaps]) {
    const { minimumKt, cruiseKt, maximumKt } = envelope;
    if (!(
      (minimumKt > 0 || (minimumKt === 0 && profile.jet?.vectored)) &&
      minimumKt < maximumKt &&
      minimumKt <= cruiseKt &&
      cruiseKt <= maximumKt &&
      Number.isFinite(maximumKt)
    )) {
      throw new RangeError('Invalid fixed-wing speed envelope');
    }
  }
  const positive = (n: number) => Number.isFinite(n) && n > 0;
  if (!(positive(speedResponse) && Number.isFinite(turbulence) && turbulence >= 0)) {
    throw new RangeError('Invalid speed response or turbulence scale');
  }
  if (!(Object.values(lateral).every(positive) && lateral.bank < 90)) {
    throw new RangeError('Invalid lateral response');
  }
  if (!(
    Object.values(longitudinal).every(positive) &&
    longitudinal.noseUp < 90 &&
    longitudinal.noseDown < 90
  )) {
    throw new RangeError('Invalid longitudinal response');
  }
  const trim = throttle.trim ?? throttle.idle;
  const jet = profile.jet;
  if (
    jet &&
    !(
      positive(jet.maximumMach) &&
      positive(jet.massKg) &&
      positive(jet.militaryN) &&
      Number.isFinite(jet.maximumN) &&
      jet.maximumN > jet.militaryN &&
      trim > throttle.idle &&
      trim < MILITARY_DETENT
    )
  ) {
    throw new RangeError('Invalid augmented turbofan profile');
  }
  if (!(
    trim >= 0.24 &&
    trim <= 1 &&
    throttle.idle >= 0.24 &&
    throttle.range > 0 &&
    throttle.idle + throttle.range <= 1
  )) {
    throw new RangeError('Invalid throttle range');
  }
  if (!(
    Object.values(rpm).every(Number.isFinite) &&
    rpm.minimum >= 0 &&
    rpm.minimum <= rpm.initial &&
    rpm.initial <= rpm.maximum
  )) {
    throw new RangeError('Invalid RPM range');
  }
  const validPitch =
    pitch.curve === 'path'
      ? Number.isFinite(pitch.trimRad)
      : [pitch.climbDeg, pitch.descentDeg, pitch.exponent].every(positive);
  if (!validPitch) throw new RangeError('Invalid pitch response');
}

export interface Propulsion {
  jet?: JetTelemetry | undefined;
  throttle: number;
  targetSpeedKt: number;
  speedMps: number;
  rpm: number;
}

export interface PropulsionInput {
  onGround?: boolean;
  altitudeM: number;
  stovlConversion: number;
  dt: number;
  autopilot: boolean;
  throttleAxis: number;
  flapsActual: number;
  bankRightRad: number;
  verticalSpeedMps: number;
}

function throttleCurve(
  profile: FixedWingProfile,
  tasKt: number,
  minKt = profile.minimumKt,
  maxKt = profile.maximumKt,
): number {
  const { idle, range } = profile.throttle;
  return idle + (range * (tasKt - minKt)) / (maxKt - minKt);
}

export function computeThrottleForTas(profile: FixedWingProfile, tasKt: number): number {
  return clamp(throttleCurve(profile, tasKt), 0.24, 1);
}

export function bankLoadFactor(bankRightRad: number): number {
  return 1 / Math.max(0.55, Math.abs(Math.cos(bankRightRad)));
}

export function cruisePropulsion(profile: FixedWingProfile, altitudeM = 0): Propulsion {
  if (profile.jet) return cruiseJet(profile, altitudeM);
  return {
    targetSpeedKt: profile.cruiseKt,
    speedMps: profile.cruiseKt * KT_TO_MPS,
    throttle: profile.throttle.trim ?? computeThrottleForTas(profile, profile.cruiseKt),
    rpm: profile.rpm.initial,
  };
}

export function stepLongitudinalPropulsion(
  profile: FixedWingProfile,
  state: Propulsion,
  input: PropulsionInput,
): number {
  const { dt, autopilot, throttleAxis, flapsActual, bankRightRad, verticalSpeedMps } = input;
  const { fullFlaps, rpm } = profile;
  const minKt = profile.minimumKt + flapsActual * (fullFlaps.minimumKt - profile.minimumKt);
  const maxKt = profile.maximumKt + flapsActual * (fullFlaps.maximumKt - profile.maximumKt);
  const loadFactor = bankLoadFactor(bankRightRad);
  if (profile.jet) {
    stepJet(profile, state, input, loadFactor, minKt, maxKt);
    return loadFactor;
  }
  const climb = computeClimbThrottleOffset(verticalSpeedMps);
  const limited = profile.throttle.reference === 'flap-limited';
  if (throttleAxis !== 0) {
    state.throttle = clamp(state.throttle + throttleAxis * 0.42 * dt, 0.24, 1.0);
    state.targetSpeedKt = clamp(
      minKt + ((state.throttle - 0.24) / 0.76) * (maxKt - minKt),
      minKt,
      maxKt,
    );
  } else {
    if (autopilot) {
      const cruiseKt = profile.cruiseKt + flapsActual * (fullFlaps.cruiseKt - profile.cruiseKt);
      state.targetSpeedKt = damp(state.targetSpeedKt, clamp(cruiseKt, minKt, maxKt), 1.2, dt);
    } else {
      state.targetSpeedKt = clamp(state.targetSpeedKt, minKt, maxKt);
    }
    // The flap-limited target can exceed the moving envelope during extension.
    const baseline = limited
      ? throttleCurve(profile, state.targetSpeedKt, minKt, maxKt)
      : computeThrottleForTas(profile, state.targetSpeedKt);
    state.throttle = damp(
      state.throttle,
      clamp(baseline + climb, 0.24, 1),
      autopilot ? 2 : 1.8,
      dt,
    );
  }

  const penaltyKt = (loadFactor - 1) * 10 + flapsActual * 12;
  const equilibriumKt = clamp(
    state.targetSpeedKt - penaltyKt * 0.25,
    minKt,
    limited ? maxKt : profile.maximumKt,
  );
  state.speedMps = damp(state.speedMps, equilibriumKt * KT_TO_MPS, profile.speedResponse, dt);
  const targetRpm =
    rpm.base +
    state.throttle * rpm.throttleGain +
    climb * rpm.climbGain +
    (state.speedMps * MPS_TO_KT - profile.minimumKt) * rpm.speedGain;
  state.rpm = damp(state.rpm, clamp(targetRpm, rpm.minimum, rpm.maximum), 3.8, dt);
  return loadFactor;
}
