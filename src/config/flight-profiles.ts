import type { IntegratedDriver, MotionDriver } from './vehicle-motion';
import { validateFlightOptions, type FlightEnvelope, type FlightOptions } from './flight-envelope';
import { FEET_TO_METERS, MPS_TO_KT } from './units';

export interface SpeedEnvelope {
  readonly minimumKt: number;
  readonly cruiseKt: number;
  readonly maximumKt: number;
}

interface AttitudeResponse {
  readonly rate: number;
  readonly acceleration: number;
  readonly ramp: number;
  readonly gain: number;
  readonly lag: number;
  readonly autopilot: number;
}

export interface FixedWingProfile extends SpeedEnvelope, FlightOptions {
  readonly model: 'fixed-wing';
  readonly fullFlaps: SpeedEnvelope;
  readonly speedResponse: number;
  readonly turbulence: number;
  readonly throttle: {
    readonly idle: number;
    readonly range: number;
    readonly trim?: number;
    readonly reference: 'clean' | 'flap-limited';
  };
  readonly rpm: {
    readonly initial: number;
    readonly base: number;
    readonly throttleGain: number;
    readonly climbGain: number;
    readonly speedGain: number;
    readonly minimum: number;
    readonly maximum: number;
  };
  readonly pitch:
    | { readonly curve: 'path'; readonly trimRad: number }
    | {
        readonly curve: 'assisted';
        readonly climbDeg: number;
        readonly descentDeg: number;
        readonly exponent: number;
      };
  readonly longitudinal: AttitudeResponse & {
    readonly noseUp: number;
    readonly noseDown: number;
  };
  readonly lateral: AttitudeResponse & {
    readonly bank: number;
    readonly pedal: number;
  };
  readonly advanced?: AdvancedResponse;
}

export interface AdvancedResponse {
  readonly glideRatio: number;
  readonly trimAoaDeg: number;
  readonly stallAoaDeg: number;
  readonly rollRate: number;
  readonly rollLag: number;
  readonly pitchResponse: number;
  readonly loadLimit: number;
}

export interface VehicleMotion extends SpeedEnvelope, FlightOptions {
  readonly model: 'custom';
  readonly turbulence: number;
  create(): MotionDriver;
}

export interface IntegratedMotion extends SpeedEnvelope, FlightOptions {
  readonly model: 'integrated';
  readonly envelope: FlightEnvelope;
  readonly turbulence: number;
  create(): IntegratedDriver;
}

export type FlightProfile = FixedWingProfile | VehicleMotion | IntegratedMotion;

export type AdvancedProfile = FixedWingProfile & { readonly advanced: AdvancedResponse };

export function supportsAdvancedHandling(profile: FlightProfile): profile is AdvancedProfile {
  return profile.model === 'fixed-wing' && profile.advanced !== undefined;
}

export function hasFlaps(profile: FlightProfile) {
  return profile.flaps ?? profile.model === 'fixed-wing';
}

function validSpeeds({ minimumKt, cruiseKt, maximumKt }: SpeedEnvelope, allowHover: boolean) {
  return (
    (allowHover ? minimumKt >= 0 : minimumKt > 0) &&
    minimumKt <= cruiseKt &&
    cruiseKt <= maximumKt &&
    maximumKt > 0 &&
    Number.isFinite(maximumKt)
  );
}

function validateFixedWing(profile: FixedWingProfile): void {
  const { lateral, longitudinal, rpm, throttle, pitch, speedResponse } = profile;
  if (
    !validSpeeds(profile.fullFlaps, false) ||
    profile.fullFlaps.minimumKt === profile.fullFlaps.maximumKt
  )
    throw new RangeError('Invalid fixed-wing speed envelope');
  const positive = (n: number) => Number.isFinite(n) && n > 0;
  const a = profile.advanced;
  if (
    a !== undefined &&
    (!a ||
      ![
        a.glideRatio,
        a.trimAoaDeg,
        a.stallAoaDeg,
        a.rollRate,
        a.rollLag,
        a.pitchResponse,
        a.loadLimit,
      ].every(positive) ||
      a.trimAoaDeg >= a.stallAoaDeg ||
      a.stallAoaDeg >= 90 ||
      a.loadLimit <= 1)
  )
    throw new RangeError('Invalid advanced handling response');
  if (!positive(speedResponse)) {
    throw new RangeError('Invalid speed response');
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

export function validateMotion(profile: FlightProfile) {
  if (
    !validSpeeds(profile, profile.model === 'integrated') ||
    !Number.isFinite(profile.turbulence) ||
    profile.turbulence < 0
  ) {
    throw new RangeError('Invalid vehicle speed envelope or turbulence');
  }
  if (profile.model === 'fixed-wing') {
    if (profile.minimumKt === profile.maximumKt)
      throw new RangeError('Invalid fixed-wing speed envelope');
    validateFixedWing(profile);
    if (profile.guidance === 'driver') throw new RangeError('Fixed wings need a guidance driver');
  } else if (
    !['custom', 'integrated'].includes(profile.model) ||
    typeof profile.create !== 'function' ||
    (profile.model === 'integrated' && !profile.envelope)
  ) {
    throw new RangeError('Invalid vehicle motion driver');
  }
  validateFlightOptions(profile);
}

export function speedsFromMps(minimum: number, cruise: number, maximum: number): SpeedEnvelope {
  return {
    minimumKt: minimum * MPS_TO_KT,
    cruiseKt: cruise * MPS_TO_KT,
    maximumKt: maximum * MPS_TO_KT,
  };
}

function airplaneEnvelope(
  levels: Pick<
    FlightEnvelope,
    'minimumM' | 'cruiseM' | 'maximumM' | 'stepM' | 'climbMps' | 'descentMps'
  >,
): FlightEnvelope {
  return {
    ...levels,
    manualCeilingM: levels.maximumM * 1.15,
    terrainClearanceM: 1000,
    minimumAglM: 65,
    captureM: levels.climbMps * 2.5,
  };
}

export const LIGHT_CRUISE = {
  model: 'fixed-wing',
  envelope: airplaneEnvelope({
    minimumM: 8_000 * FEET_TO_METERS,
    cruiseM: 18_000 * FEET_TO_METERS,
    maximumM: 25_000 * FEET_TO_METERS,
    stepM: 500 * FEET_TO_METERS,
    climbMps: 22,
    descentMps: 27,
  }),
  minimumKt: 165,
  cruiseKt: 198,
  maximumKt: 240,
  fullFlaps: { minimumKt: 143, cruiseKt: 181, maximumKt: 202 },
  speedResponse: 0.95,
  turbulence: 1,
  throttle: { idle: 0.32, range: 0.64, reference: 'clean' },
  rpm: {
    initial: 2500,
    base: 1980,
    throttleGain: 540,
    climbGain: 1050,
    speedGain: 0.35,
    minimum: 1820,
    maximum: 2700,
  },
  pitch: { curve: 'assisted', climbDeg: 8.5, descentDeg: 6.2, exponent: 0.55 },
  longitudinal: {
    noseUp: 27,
    noseDown: 21,
    rate: 22,
    acceleration: 76,
    ramp: 0.48,
    gain: 3.4,
    lag: 0.075,
    autopilot: 9,
  },
  lateral: {
    bank: 30,
    rate: 22,
    acceleration: 88,
    ramp: 0.52,
    gain: 3.2,
    lag: 0.068,
    pedal: 2.5,
    autopilot: 7,
  },
  advanced: {
    glideRatio: 10,
    trimAoaDeg: 3,
    stallAoaDeg: 15,
    rollRate: 55,
    rollLag: 0.16,
    pitchResponse: 5,
    loadLimit: 3.8,
  },
} as const satisfies FlightProfile;

export const HEAVY_CRUISE = {
  model: 'fixed-wing',
  envelope: airplaneEnvelope({
    minimumM: 13_000 * FEET_TO_METERS,
    cruiseM: 35_000 * FEET_TO_METERS,
    maximumM: 41_450 * FEET_TO_METERS,
    stepM: 1000 * FEET_TO_METERS,
    climbMps: 43,
    descentMps: 52,
  }),
  minimumKt: 295,
  cruiseKt: 488,
  maximumKt: 522,
  fullFlaps: { minimumKt: 235, cruiseKt: 295, maximumKt: 310 },
  speedResponse: 0.083,
  turbulence: 0.48,
  throttle: { idle: 0.24, range: 0.76, trim: 0.886, reference: 'flap-limited' },
  rpm: {
    initial: 2500,
    base: 708,
    throttleGain: 1810,
    climbGain: 0,
    speedGain: 0,
    minimum: 708,
    maximum: 2518,
  },
  pitch: { curve: 'path', trimRad: 0.024 },
  longitudinal: {
    noseUp: 16,
    noseDown: 12,
    rate: 8,
    acceleration: 24,
    ramp: 0.72,
    gain: 2.3,
    lag: 0.11,
    autopilot: 5,
  },
  lateral: {
    bank: 25,
    rate: 10.5,
    acceleration: 32,
    ramp: 0.7,
    gain: 2.25,
    lag: 0.094,
    pedal: 1.2,
    autopilot: 4.5,
  },
  advanced: {
    glideRatio: 17,
    trimAoaDeg: 2.5,
    stallAoaDeg: 12,
    rollRate: 18,
    rollLag: 0.45,
    pitchResponse: 2.2,
    loadLimit: 2.5,
  },
} as const satisfies FlightProfile;

export const SUPER_HEAVY_CRUISE = {
  ...HEAVY_CRUISE,
  envelope: airplaneEnvelope({
    minimumM: 10_000 * FEET_TO_METERS,
    cruiseM: 29_000 * FEET_TO_METERS,
    maximumM: 9000,
    stepM: 1000 * FEET_TO_METERS,
    climbMps: 36,
    descentMps: 44,
  }),
  minimumKt: 203,
  cruiseKt: 432,
  maximumKt: 459,
  fullFlaps: { minimumKt: 143, cruiseKt: 173, maximumKt: 205 },
  advanced: { ...HEAVY_CRUISE.advanced, rollRate: 15, rollLag: 0.55, pitchResponse: 1.8 },
  speedResponse: 0.072,
  turbulence: 0.39,
  throttle: { ...HEAVY_CRUISE.throttle, trim: 0.904 },
  pitch: { curve: 'path', trimRad: 0.029 },
  longitudinal: {
    ...HEAVY_CRUISE.longitudinal,
    rate: 6.4,
    acceleration: 16,
    noseUp: 14,
    ramp: 0.89,
  },
  lateral: { ...HEAVY_CRUISE.lateral, bank: 23, rate: 8.7, acceleration: 22, ramp: 0.87 },
} as const satisfies FlightProfile;

export const TRANSPORT_CRUISE = {
  ...HEAVY_CRUISE,
  envelope: airplaneEnvelope({
    minimumM: 10_000 * FEET_TO_METERS,
    cruiseM: 28_000 * FEET_TO_METERS,
    maximumM: 45_000 * FEET_TO_METERS,
    stepM: 1000 * FEET_TO_METERS,
    climbMps: 48,
    descentMps: 55,
  }),
  minimumKt: 185,
  cruiseKt: 450,
  maximumKt: 490,
  fullFlaps: { minimumKt: 125, cruiseKt: 175, maximumKt: 212 },
  speedResponse: 0.119,
  turbulence: 0.57,
  throttle: { ...HEAVY_CRUISE.throttle, trim: 0.868 },
  longitudinal: { ...HEAVY_CRUISE.longitudinal, rate: 10.5, acceleration: 29, noseUp: 18 },
  lateral: { ...HEAVY_CRUISE.lateral, bank: 31, rate: 13.5, acceleration: 38 },
  advanced: { ...HEAVY_CRUISE.advanced, glideRatio: 15, stallAoaDeg: 13, rollRate: 24 },
} as const satisfies FlightProfile;
