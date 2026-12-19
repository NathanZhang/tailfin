import {
  MILITARY_DETENT,
  STOVL_NOZZLE,
  type FixedWingProfile,
  type JetTelemetry,
} from '@/config/flight-profiles';
import {
  clamp,
  computeClimbThrottleOffset,
  damp,
  DEG_TO_RAD,
  GRAVITY,
  KT_TO_MPS,
  sampleIsaAtmosphere,
} from './flight-atmosphere';
import type { Propulsion, PropulsionInput } from './propulsion';

function ramp(value: number, from: number, to: number) {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}

// Normalize the core separately from the augmentor. Adding fuel downstream
// of the turbine does not run the compressor past its military setting.
function coreDemand(lever: number, idle: number) {
  return clamp((lever - idle) / (MILITARY_DETENT - idle), 0, 1);
}

function lapse(altitudeM: number) {
  return sampleIsaAtmosphere(altitudeM).sigma ** 0.7;
}

export function jetRpm(profile: FixedWingProfile, spool: number) {
  const { idle } = profile.throttle;
  return profile.rpm.base + (idle + spool * (1 - idle)) * profile.rpm.throttleGain;
}

export function cruiseJet(profile: FixedWingProfile, altitudeM: number): JetTelemetry {
  return {
    spool: coreDemand(profile.throttle.trim!, profile.throttle.idle),
    afterburner: 0,
    axialThrustN:
      profile.jet!.maximumN * lapse(altitudeM) * (profile.cruiseKt / profile.maximumKt) ** 2,
    conversion: 0,
  };
}

export function stepJet(
  profile: FixedWingProfile,
  state: Propulsion,
  input: PropulsionInput,
  loadFactor: number,
  minKt: number,
  maxKt: number,
) {
  const { militaryN, maximumN, massKg, vectored } = profile.jet!;
  const { idle } = profile.throttle;
  const trim = profile.throttle.trim!;
  const previous = state.jet!;
  const { dt, verticalSpeedMps, flapsActual } = input;
  const axis = Number.isFinite(input.throttleAxis) ? clamp(input.throttleAxis, -1, 1) : 0;
  const requested = input.stovlConversion;
  const conversion = vectored
    ? Number.isFinite(requested)
      ? clamp(requested, 0, 1)
      : previous.conversion
    : 0;
  const angle = STOVL_NOZZLE.travelDeg * DEG_TO_RAD * ramp(conversion, STOVL_NOZZLE.start, 1);
  const axial = Math.max(0, Math.cos(angle));
  const available = lapse(input.altitudeM);
  // Fit effective quadratic drag to the existing assisted envelope. Scale
  // dry thrust through idle, level cruise and military power at the detent.
  const cruiseKt = profile.cruiseKt + flapsActual * (profile.fullFlaps.cruiseKt - profile.cruiseKt);
  const cruiseN = maximumN * (profile.cruiseKt / profile.maximumKt) ** 2;
  const idleN = maximumN * (profile.minimumKt / profile.maximumKt) ** 2;
  const trimSpool = coreDemand(trim, idle);
  // The assisted autothrottle targets cruise without lighting the augmentor.
  const speedError = cruiseKt * KT_TO_MPS - state.speedMps;
  const autoLever = clamp(
    trim + computeClimbThrottleOffset(verticalSpeedMps) + speedError * 0.005 + 0.08 * flapsActual,
    idle,
    MILITARY_DETENT,
  );
  const dragScale = maximumN * available * (1 + 0.08 * (loadFactor ** 2 - 1));
  const maxSpeed = maxKt * KT_TO_MPS;
  const minSpeed = minKt * KT_TO_MPS;
  let { spool, afterburner, axialThrustN } = previous;

  const count = Math.ceil(dt * 120);
  const h = dt / count;
  for (let i = 0; i < count; ++i) {
    if (axis !== 0) state.throttle = clamp(state.throttle + axis * 0.42 * h, idle, 1);
    else if (input.autopilot) state.throttle = damp(state.throttle, autoLever, 2, h);

    // Rate-limited core run-up plus light-off takes about six seconds
    // from flight idle. A hot engine can relight much sooner.
    const demand = coreDemand(state.throttle, idle);
    spool += clamp(damp(spool, demand, 5, h) - spool, -0.42 * h, 0.2 * h);
    const fuel = ramp(state.throttle, MILITARY_DETENT, 1) * ramp(spool, 0.95, 0.998);
    afterburner = damp(afterburner, fuel, fuel > afterburner ? 5 : 13, h);
    // Shut off reheat before the swivel moves. Bound the actual flame,
    // including any residual fuel, so it cannot return during conversion.
    afterburner = Math.min(afterburner, 1 - ramp(conversion, 0, 0.28));
    if (afterburner < 0.001 && fuel === 0) afterburner = 0;

    const dryN =
      spool <= trimSpool
        ? idleN + (cruiseN - idleN) * (spool / trimSpool)
        : cruiseN + (militaryN - cruiseN) * ((spool - trimSpool) / (1 - trimSpool));
    axialThrustN = (dryN + (maximumN - militaryN) * afterburner) * available * axial;
    const dragN = dragScale * (state.speedMps / maxSpeed) ** 2;
    const climb = clamp(verticalSpeedMps / state.speedMps, -1, 1);
    const acceleration = (axialThrustN - dragN) / massKg - GRAVITY * climb;
    // Let flap extension bleed excess speed smoothly, even from full reheat.
    const ceiling = Math.max(maxSpeed, state.speedMps - 9 * h);
    state.speedMps = clamp(state.speedMps + Math.max(-12, acceleration) * h, minSpeed, ceiling);
  }
  state.jet = { spool, afterburner, axialThrustN, conversion };
  state.rpm = jetRpm(profile, spool);
}
