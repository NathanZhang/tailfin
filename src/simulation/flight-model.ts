import { createFixedWingModel } from './fixed-wing';
import type { FlightProfile } from '@/config/flight-profiles';
import type {
  AltitudeState,
  FlightTelemetry,
  RegionPreset,
  TurnResponse,
  WeatherPreset,
} from '@/contracts';

/** Local metres, metres per second and radians. Y is up, north is -Z, east is +X. */
export interface MotionPose {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yawRad: number;
  pitchRad: number;
  bankRightRad: number;
  qx?: number;
  qy?: number;
  qz?: number;
  qw?: number;
}

export interface MotionEnvironment {
  readonly sampleElevation: (x: number, z: number) => number;
  readonly sampleGearElevation?: (x: number, z: number) => number;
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

export interface MotionControls {
  readonly rollAxis: number;
  /** Positive commands nose up. Release holds attitude or levels according to autoLevel. */
  readonly pitchAxis: number;
  readonly rudderAxis: number;
  readonly throttleAxis: number;
  readonly level: boolean;
}

export interface MotionStep extends MotionControls {
  readonly stovlConversion?: number;
  readonly fireTrigger?: boolean;
  /** Normalized gear travel. Only 1 permits a conventional touchdown. */
  readonly gearActual?: number;
  readonly dt: number;
  readonly elapsed: number;
  readonly weather: WeatherPreset;
  readonly inCloud: number;
  readonly turnResponse: TurnResponse;
  readonly autoLevel: boolean;
}

/** Live values are borrowed until the next command or step. Copy the pose to keep a sample. */
export interface FlightModel {
  readonly pose: Readonly<MotionPose>;
  readonly telemetry: FlightTelemetry;
  readonly autopilot: boolean;
  /** A manual turn can leave altitude guidance engaged. */
  readonly verticalMode: 'altitude' | 'pitch';
  readonly flapsTarget: number;
  /** Null while following the regional tour. */
  readonly headingHoldRad: number | null;
  readonly aileron: number;
  readonly rudder: number;
  readonly elevator: number;
  step(input: MotionStep): void;
  cycleWeapon(): void;
  cancelRelease(): void;
  reloadWeapon(): void;
  setRegion(region: RegionPreset): void;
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
  switch (profile.model) {
    case 'fixed-wing':
      return createFixedWingModel(profile, environment, previous);
  }
};
