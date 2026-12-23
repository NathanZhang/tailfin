import { flightEnvelope } from '@/config/flight-envelope';
import type { FixedWingProfile } from '@/config/flight-profiles';
import { clamp, computeClimbThrottleOffset, damp, KT_TO_MPS, MPS_TO_KT } from './flight-atmosphere';

export interface Propulsion {
  throttle: number;
  targetSpeedKt: number;
  speedMps: number;
  rpm: number;
}

interface PropulsionInput {
  dt: number;
  autopilot: boolean;
  throttleAxis: number;
  flapsActual: number;
  bankRightRad: number;
  verticalSpeedMps: number;
}

export const THROTTLE_MIN = 0.24;

export function throttleLever(throttle: number): number {
  return clamp((throttle - THROTTLE_MIN) / (1 - THROTTLE_MIN), 0, 1);
}

export function trimThrottle(profile: FixedWingProfile): number {
  return profile.throttle.trim ?? computeThrottleForTas(profile, profile.cruiseKt);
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
  return clamp(throttleCurve(profile, tasKt), THROTTLE_MIN, 1);
}

export function bankLoadFactor(bankRightRad: number): number {
  return 1 / Math.max(0.55, Math.cos(bankRightRad));
}

export function cruisePropulsion(profile: FixedWingProfile): Propulsion {
  return {
    targetSpeedKt: profile.cruiseKt,
    speedMps: profile.cruiseKt * KT_TO_MPS,
    throttle: trimThrottle(profile),
    rpm: profile.rpm.initial,
  };
}

export function stepLongitudinalPropulsion(
  profile: FixedWingProfile,
  state: Propulsion,
  input: PropulsionInput,
): number {
  const { dt, autopilot, throttleAxis, flapsActual, bankRightRad, verticalSpeedMps } = input;
  const { fullFlaps } = profile;
  const minKt = profile.minimumKt + flapsActual * (fullFlaps.minimumKt - profile.minimumKt);
  const maxKt = profile.maximumKt + flapsActual * (fullFlaps.maximumKt - profile.maximumKt);
  const climb = computeClimbThrottleOffset(verticalSpeedMps, flightEnvelope(profile));
  const limited = profile.throttle.reference === 'flap-limited';
  if (throttleAxis !== 0) {
    state.throttle = clamp(state.throttle + throttleAxis * 0.42 * dt, THROTTLE_MIN, 1.0);
    state.targetSpeedKt = clamp(
      minKt + throttleLever(state.throttle) * (maxKt - minKt),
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
    const baseline = limited
      ? throttleCurve(profile, state.targetSpeedKt, minKt, maxKt)
      : computeThrottleForTas(profile, state.targetSpeedKt);
    state.throttle = damp(
      state.throttle,
      clamp(baseline + climb, THROTTLE_MIN, 1),
      autopilot ? 2 : 1.8,
      dt,
    );
  }

  const loadFactor = bankLoadFactor(bankRightRad);
  const penaltyKt = (loadFactor - 1) * 10 + flapsActual * 12;
  const equilibriumKt = clamp(
    state.targetSpeedKt - penaltyKt * 0.25,
    minKt,
    limited ? maxKt : profile.maximumKt,
  );
  state.speedMps = damp(state.speedMps, equilibriumKt * KT_TO_MPS, profile.speedResponse, dt);
  stepEngineRpm(profile, state, climb, dt);
  return loadFactor;
}

export function stepManualThrottle(
  profile: FixedWingProfile,
  state: Propulsion,
  throttleAxis: number,
  verticalSpeedMps: number,
  dt: number,
) {
  state.throttle = clamp(state.throttle + throttleAxis * 0.42 * dt, THROTTLE_MIN, 1.0);
  stepEngineRpm(
    profile,
    state,
    computeClimbThrottleOffset(verticalSpeedMps, flightEnvelope(profile)),
    dt,
  );
}

function stepEngineRpm(profile: FixedWingProfile, state: Propulsion, climb: number, dt: number) {
  const { rpm } = profile;
  const targetRpm =
    rpm.base +
    state.throttle * rpm.throttleGain +
    climb * rpm.climbGain +
    (state.speedMps * MPS_TO_KT - profile.minimumKt) * rpm.speedGain;
  state.rpm = damp(state.rpm, clamp(targetRpm, rpm.minimum, rpm.maximum), 3.8, dt);
}
