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
  soundSpeedKt,
  trueSpeedKt,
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

// The airframe is limited by calibrated airspeed down low and Mach up high.
// Keep the assisted dry-power equilibrium subsonic as the TAS limit rises.
// The dry power transition and drag curve approximate assisted flight.
const DRY_MACH = 0.98;

function jetEnvelope(
  profile: FixedWingProfile,
  altitudeM: number,
  minKt: number,
  maxKt: number,
  flaps: number,
) {
  const { militaryN, maximumN, maximumMach } = profile.jet!;
  const air = sampleIsaAtmosphere(altitudeM);
  const sound = soundSpeedKt(air.oatC);
  const minSpeed = trueSpeedKt(minKt, air) * KT_TO_MPS;
  // Keep full-flap flight subsonic even above the selectable cruise levels.
  const machLimit = maximumMach + flaps * (DRY_MACH - maximumMach);
  const maxSpeed = Math.min(trueSpeedKt(maxKt, air), machLimit * sound) * KT_TO_MPS;
  const drySpeed = Math.min(
    maxSpeed * Math.sqrt(militaryN / maximumN),
    DRY_MACH * sound * KT_TO_MPS,
  );
  const cruiseKt =
    profile.cruiseKt + flaps * (trueSpeedKt(profile.fullFlaps.cruiseKt, air) - profile.cruiseKt);
  const cruiseSpeed = clamp(cruiseKt * KT_TO_MPS, minSpeed, drySpeed);
  const cruiseN = militaryN * (cruiseSpeed / drySpeed) ** 2;
  const idleN = militaryN * (minSpeed / drySpeed) ** 2;
  return { available: air.sigma ** 0.7, minSpeed, maxSpeed, drySpeed, cruiseSpeed, cruiseN, idleN };
}

function jetRpm(profile: FixedWingProfile, spool: number) {
  const { idle } = profile.throttle;
  return profile.rpm.base + (idle + spool * (1 - idle)) * profile.rpm.throttleGain;
}

export function cruiseJet(profile: FixedWingProfile, altitudeM: number): Propulsion {
  const { available, cruiseN, cruiseSpeed } = jetEnvelope(
    profile,
    altitudeM,
    profile.minimumKt,
    profile.maximumKt,
    0,
  );
  const throttle = profile.throttle.trim!;
  const spool = coreDemand(throttle, profile.throttle.idle);
  return {
    jet: { spool, afterburner: 0, axialThrustN: cruiseN * available, conversion: 0 },
    throttle,
    targetSpeedKt: cruiseSpeed / KT_TO_MPS,
    speedMps: cruiseSpeed,
    rpm: jetRpm(profile, spool),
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
  const { available, minSpeed, maxSpeed, drySpeed, cruiseSpeed, cruiseN, idleN } = jetEnvelope(
    profile,
    input.altitudeM,
    minKt,
    maxKt,
    flapsActual,
  );
  const trimSpool = coreDemand(trim, idle);
  // The assisted autothrottle targets cruise without lighting the augmentor.
  const speedError = cruiseSpeed - state.speedMps;
  const autoLever = clamp(
    trim + computeClimbThrottleOffset(verticalSpeedMps) + speedError * 0.005,
    idle,
    MILITARY_DETENT,
  );
  const dragScale = available * (1 + 0.08 * (loadFactor ** 2 - 1));
  // Above the dry equilibrium, leave some excess thrust to reach the
  // airframe limit in finite time with full reheat.
  const highSpeedSlope = (0.7 * (maximumN - militaryN)) / (maxSpeed - drySpeed);
  let { spool, afterburner, axialThrustN } = previous;

  const count = Math.ceil(dt * 120);
  const h = dt / count;
  for (let i = 0; i < count; ++i) {
    if (conversion > 0) {
      // The lift controller returns to hover thrust when the triggers are released.
      const target = input.onGround && axis <= 0 ? idle : trim + axis * 0.15;
      state.throttle = damp(state.throttle, target, 4, h);
    } else if (axis !== 0) state.throttle = clamp(state.throttle + axis * 0.42 * h, idle, 1);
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
    const dragN =
      dragScale *
      (state.speedMps <= drySpeed
        ? militaryN * (state.speedMps / drySpeed) ** 2
        : militaryN + highSpeedSlope * (state.speedMps - drySpeed));
    const climb = state.speedMps > 0 ? clamp(verticalSpeedMps / state.speedMps, -1, 1) : 0;
    // With no minimum speed, quadratic drag alone would coast indefinitely.
    const braking = vectored
      ? ramp(idle + 0.12 - state.throttle, 0, 0.12) * (input.onGround ? 4 : 1.5)
      : 0;
    const acceleration = (axialThrustN - dragN) / massKg - GRAVITY * climb - braking;
    // Let flap extension bleed excess speed smoothly, even from full reheat.
    const ceiling = Math.max(maxSpeed, state.speedMps - 9 * h);
    const floor = Math.min(minSpeed, state.speedMps + 3 * h);
    state.speedMps = clamp(state.speedMps + Math.max(-12, acceleration) * h, floor, ceiling);
  }
  let liftCommand: JetTelemetry['liftCommand'];
  if (conversion > 0) {
    if (axis > 0) liftCommand = 'INC';
    else if (axis < 0) liftCommand = 'DEC';
    else liftCommand = input.onGround ? 'IDLE' : 'HOLD';
  }
  state.jet = { spool, afterburner, axialThrustN, conversion, liftCommand };
  state.rpm = jetRpm(profile, spool);
}
