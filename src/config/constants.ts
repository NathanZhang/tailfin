import { DEFAULT_AIRCRAFT } from './fleet.catalog';
import type { CameraMode, CameraShotSpec, FlightSettings } from '@/contracts';

export const FEET_TO_METERS = 0.3048;
export const METERS_TO_FEET = 1 / FEET_TO_METERS;
export const GROUND_SHADOW_RANGE_M = 32;

/** Fixed stratospheric high-altitude cruise level (12,000 m = 39,370 ft / FL394). */
export const CRUISE_ALTITUDE_METERS = 12000;
export const CRUISE_ALTITUDE_FT = Math.round(CRUISE_ALTITUDE_METERS * METERS_TO_FEET);
export const CRUISE_FLIGHT_LEVEL = 'FL394';
export const CRUISE_ISA_OAT_C = -56.5;

export const ASSET_BASE = '/assets';

/** Dedicated Three.js render layer for cockpit HUD overlays rendered above clouds and post-processing. */
export const HUD_LAYER = 1;
/** Depth-tested heat distortion and emission over the HDR cloud composite. */
export const EXHAUST_LAYER = 2;

export const DEFAULT_FLIGHT_SETTINGS: FlightSettings = {
  turnResponse: 'standard',
  autoLevel: true,
  actionCamera: true,
  aircraft: DEFAULT_AIRCRAFT,
  atlasWeather: true,
  reduceFlashes: false,
  effectsVolume: 0.68,
  weather: 'golden-cumulus',
  sunElevation: 12,
  sunAzimuth: 318,
  cloudCoverage: 0.51,
  cameraMode: 'chase',
  autopilot: true,
  region: 'swiss-alps',
  targetAltitudeMeters: 7_000,
  flaps: 0,
  radioStation: 'off',
  radioVolume: 0.55,
};

export {
  AIRCRAFT_NODES,
  AIRCRAFT_MATERIALS,
  type AircraftNodeName,
  type AircraftMaterialName,
} from './cirrus-nodes';

export const CAMERA_SHOTS: readonly CameraShotSpec[] = [
  { id: 1, mode: 'chase', label: 'Hero Chase' },
  { id: 2, mode: 'cockpit', label: 'Flight deck' },
  { id: 3, mode: 'wing', label: 'Wingtip Vista' },
  { id: 4, mode: 'airToAir', label: 'Air-to-Air' },
  { id: 5, mode: 'valley', label: 'High Vista' },
  { id: 6, mode: 'survey', label: 'Landmark lens' },
  { id: 7, mode: 'formation', label: 'Landmark chase' },
] as const;

export const CAMERA_MODE_BY_SHOT: Record<number, CameraMode> = {
  1: 'chase',
  2: 'cockpit',
  3: 'wing',
  4: 'airToAir',
  5: 'valley',
  6: 'survey',
  7: 'formation',
};
