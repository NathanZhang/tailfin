import { DEFAULT_AIRCRAFT, flightDefaults } from './fleet.catalog';
import type { CameraMode, CameraShotSpec, FlightSettings } from '@/contracts';

export { FEET_TO_METERS, METERS_TO_FEET } from './units';

export const ASSET_BASE = '/assets';

export const DEFAULT_FLIGHT_SETTINGS: FlightSettings = {
  turnResponse: 'standard',
  autoLevel: true,
  handling: 'assisted',
  actionCamera: true,
  ...flightDefaults(DEFAULT_AIRCRAFT),
  atlasWeather: true,
  reduceFlashes: false,
  effectsVolume: 0.68,
  weather: 'golden-cumulus',
  sunElevation: 12,
  sunAzimuth: 318,
  cloudCoverage: 0.51,
  cameraMode: 'chase',
  region: 'swiss-alps',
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
