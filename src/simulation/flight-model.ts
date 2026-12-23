import { validateMotion } from '@/config/flight-profiles';
import { createGuidedFlight } from './guided-flight';
import type { MotionPose, MotionStep, MotionCycle } from '@/config/vehicle-motion';
export type { MotionPose, MotionControls, MotionStep } from '@/config/vehicle-motion';
import type { FlightProfile } from '@/config/flight-profiles';
import type { AltitudeState, FlightTelemetry, RegionPreset } from '@/contracts';

export interface MotionEnvironment {
  readonly sampleElevation: (x: number, z: number) => number;
  readonly getMaxElevationNear?: (x: number, z: number, radiusM?: number) => number;
  readonly initialRegion?: RegionPreset;
  readonly initialAutopilot?: boolean;
  readonly initialTargetAltM?: number;
}

export interface MotionSpawn {
  readonly altM: number;
  readonly headingDeg: number;
  readonly label: string;
  readonly immediate?: boolean;
  readonly exactAltitude?: boolean;
}

export interface FlightModel {
  readonly pose: Readonly<MotionPose>;
  readonly telemetry: FlightTelemetry;
  readonly autopilot: boolean;
  readonly requestedAltitudeM: number | null;
  readonly transferYawRad: number;
  readonly cycle?: MotionCycle;
  readonly verticalMode: 'altitude' | 'pitch';
  readonly flapsTarget: number;
  readonly headingHoldRad: number | null;
  readonly aileron: number;
  readonly rudder: number;
  readonly elevator: number;
  step(input: MotionStep): void;
  setRegion(region: RegionPreset, altitude?: 'selected' | 'cruise'): void;
  spawn(options: MotionSpawn): void;
  applyOriginShift(shiftX: number, shiftZ: number): void;
  setAutopilot(enabled: boolean): void;
  setFlaps(flaps: number): void;
  setTargetAltitude(meters: number): number;
  getAltitudeState(): AltitudeState;
}

export type FlightModelFactory = (
  profile: FlightProfile,
  environment: MotionEnvironment,
  previous?: FlightModel,
) => FlightModel;

export const createFlightModel: FlightModelFactory = (profile, environment, previous) => {
  validateMotion(profile);
  return createGuidedFlight(profile, environment, previous);
};
