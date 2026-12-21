// Speeds are KTAS except for augmented jets, whose limits and full-flap
// targets are KCAS. Clean cruise is always KTAS.
interface SpeedEnvelope {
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

/** Delivered engine state. Spool runs from flight idle to military power. */
export interface JetTelemetry {
  readonly spool: number;
  readonly afterburner: number;
  readonly axialThrustN: number;
  readonly conversion: number;
  /** Pilot demand, separate from the lagged throttle and axial thrust. */
  readonly liftCommand?: 'INC' | 'DEC' | 'HOLD' | 'IDLE' | undefined;
}

export interface AugmentedTurbofan {
  readonly maximumMach: number;
  readonly militaryN: number;
  readonly maximumN: number;
  readonly massKg: number;
  readonly vectored: boolean;
}

/** Assisted flying parameters. Angles are in degrees and time constants in seconds. */
export interface FixedWingProfile extends SpeedEnvelope {
  readonly model: 'fixed-wing';
  readonly jet?: AugmentedTurbofan;
  readonly weapons?: { readonly gunPod: 'GAU-22/A'; readonly missile: 'AIM-120' };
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
}

export type FlightProfile = FixedWingProfile;

export const LIGHT_CRUISE = {
  model: 'fixed-wing',
  minimumKt: 165,
  cruiseKt: 213,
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
} as const satisfies FlightProfile;

export const HEAVY_CRUISE = {
  model: 'fixed-wing',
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
} as const satisfies FlightProfile;

export const TRANSPORT_CRUISE = {
  ...HEAVY_CRUISE,
  minimumKt: 185,
  cruiseKt: 450,
  maximumKt: 490,
  fullFlaps: { minimumKt: 125, cruiseKt: 175, maximumKt: 212 },
  speedResponse: 0.119,
  turbulence: 0.57,
  throttle: { ...HEAVY_CRUISE.throttle, trim: 0.868 },
  longitudinal: { ...HEAVY_CRUISE.longitudinal, rate: 10.5, acceleration: 29, noseUp: 18 },
  lateral: { ...HEAVY_CRUISE.lateral, bank: 31, rate: 13.5, acceleration: 38 },
} as const satisfies FlightProfile;

// Pratt & Whitney F135 Engine Fast Facts, p. 2. These are reference thrust
// classes. Masses are fixed representative loads for the assisted model.
const LBF_TO_N = 4.448221615;
export const MILITARY_DETENT = 0.82;
export const STOVL_NOZZLE = { start: 0.35, travelDeg: 95 } as const;
// Extended tire contact patches measured in metres from the F-35B model origin.
export const F35B_GEAR = {
  height: 2.298,
  halfTrack: 2.07,
  noseForward: 3.85,
  mainAft: 1.71,
} as const;

// Lockheed Martin F-35 Fast Facts (May 2020), p. 2, and FlightGlobal's
// Feb 2013 interview with Billie Flynn (700 KCAS for C, 630 for B).
export const FIGHTER_CRUISE = {
  ...HEAVY_CRUISE,
  jet: {
    maximumMach: 1.6,
    militaryN: 28000 * LBF_TO_N,
    maximumN: 43000 * LBF_TO_N,
    massKg: 22000,
    vectored: false,
  },
  minimumKt: 165,
  cruiseKt: 460,
  maximumKt: 700,
  fullFlaps: { minimumKt: 125, cruiseKt: 190, maximumKt: 245 },
  speedResponse: 0.55,
  turbulence: 0.7,
  throttle: { ...HEAVY_CRUISE.throttle, trim: 0.66 },
  longitudinal: {
    ...LIGHT_CRUISE.longitudinal,
    noseUp: 35,
    noseDown: 30,
    rate: 33,
    acceleration: 105,
  },
  lateral: { ...LIGHT_CRUISE.lateral, bank: 60, rate: 65, acceleration: 220, pedal: 2 },
} as const satisfies FlightProfile;

export const FIGHTER_B_CRUISE = {
  ...FIGHTER_CRUISE,
  weapons: { gunPod: 'GAU-22/A', missile: 'AIM-120' },
  minimumKt: 0,
  fullFlaps: { ...FIGHTER_CRUISE.fullFlaps, minimumKt: 0 },
  maximumKt: 630,
  jet: {
    ...FIGHTER_CRUISE.jet,
    militaryN: 27000 * LBF_TO_N,
    maximumN: 41000 * LBF_TO_N,
    massKg: 20000,
    vectored: true,
  },
} as const satisfies FlightProfile;
