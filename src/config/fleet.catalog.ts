import { FIGHTER_AUDIO, PISTON_AUDIO, TURBOFAN_AUDIO, type AudioProfile } from './audio-profiles';
import {
  FIGHTER_CAMERA,
  HEAVY_CAMERA,
  LIGHT_CAMERA,
  TRANSPORT_CAMERA,
  resolveCamera,
  type CameraProfile,
} from './camera-profiles';
import { AIRCRAFT_NODES } from './cirrus-nodes';
import {
  FIGHTER_B_CRUISE,
  FIGHTER_CRUISE,
  HEAVY_CRUISE,
  LIGHT_CRUISE,
  TRANSPORT_CRUISE,
  type FlightProfile,
} from './flight-profiles';
import type { LiveryId } from './liveries.catalog';
import type { CameraMode } from '@/contracts';

export type AircraftActionId = 'airdrop' | 'stovl';

export interface AircraftDefinition {
  readonly manufacturer: string;
  readonly model: string;
  readonly tag: string;
  readonly family: 'piston' | 'widebody' | 'transport' | 'fighter' | null;
  readonly action: AircraftActionId | null;
  readonly span: number;
  readonly retractableGear: boolean;
  readonly paintable: boolean;
  readonly liveries: readonly [LiveryId, ...LiveryId[]];
  readonly art: string;
  readonly motion: FlightProfile;
  readonly camera: CameraProfile;
  readonly audio: AudioProfile;
  readonly effects: {
    readonly shadowHalfExtentM: number;
    readonly wingLights: {
      readonly rightM: number;
      readonly upM: number;
      readonly aftM: number;
    } | null;
  };
  readonly assets: {
    readonly model: string;
    readonly textures: Readonly<Record<string, string>>;
    readonly requiredNodes: readonly string[];
  };
}

const SR22T = 'aircraft/sr22t';
const C17 = 'aircraft/c-17';
const A350 = 'aircraft/a350-1000';
const F35 = 'aircraft/f-35c';
const F35B = 'aircraft/f-35b';
const cirrusTexture = <Name extends string>(name: Name) =>
  `${SR22T}/textures/${name}.webp` as const;

export const FLEET = {
  sr22t: {
    manufacturer: 'Cirrus',
    model: 'SR22T G7',
    tag: 'N227SR',
    family: 'piston',
    action: null,
    span: 11.67,
    retractableGear: false,
    paintable: true,
    liveries: ['cobalt', 'glacier', 'meridian'],
    art: SR22T,
    motion: LIGHT_CRUISE,
    camera: LIGHT_CAMERA,
    audio: PISTON_AUDIO,
    effects: { shadowHalfExtentM: 7, wingLights: { rightM: 5.84, upM: 0.15, aftM: 0 } },
    assets: {
      model: `${SR22T}/cirrus-sr22t.glb`,
      textures: {
        fuselageColor: cirrusTexture('fuselage_color'),
        fuselageNormal: cirrusTexture('fuselage_normal'),
        fuselageArm: cirrusTexture('fuselage_arm'),
        propBlur: cirrusTexture('prop_blur'),
        cockpitColor: cirrusTexture('cockpit_color'),
        cockpitNormal: cirrusTexture('cockpit_normal'),
        cockpitArm: cirrusTexture('cockpit_arm'),
      },
      requiredNodes: Object.values(AIRCRAFT_NODES),
    },
  },
  'f-35b': {
    manufacturer: 'Lockheed Martin',
    model: 'F-35B Lightning II',
    tag: 'VM-01',
    family: 'fighter',
    action: 'stovl',
    span: 11.24,
    retractableGear: true,
    paintable: false,
    liveries: ['ash'],
    art: F35B,
    motion: FIGHTER_B_CRUISE,
    camera: FIGHTER_CAMERA,
    audio: FIGHTER_AUDIO,
    effects: { shadowHalfExtentM: 10, wingLights: { rightM: 5.52, upM: 0.22, aftM: 2.85 } },
    assets: {
      model: `${F35B}/f-35b.glb`,
      textures: {},
      requiredNodes: [
        'Airframe',
        'F35B_Airframe',
        'Cockpit',
        'PCD',
        'SFD',
        'Pivot_Stick',
        'Pivot_Throttle',
        'Pivot_GearHandle',
        'Canopy',
        'Pilot_Eye_Anchor',
        'Rotor_LiftFan',
        'Pivot_DoorFanTop',
        'Pivot_DoorFanL',
        'Pivot_DoorFanR',
        'Pivot_DoorAuxL',
        'Pivot_DoorAuxR',
        'Pivot_DoorEngineL',
        'Pivot_DoorEngineR',
        'Pivot_ThrusterL',
        'Pivot_ThrusterR',
        'Pivot_NozzleSwivel',
        'Pivot_FlaperonL',
        'Pivot_FlaperonR',
        'Pivot_Elevators',
        'Pivot_RudderL',
        'Pivot_RudderR',
        'Pivot_SlatL',
        'Pivot_SlatR',
        'Pivot_GearNose',
        'Pivot_GearMainL',
        'Pivot_GearMainR',
      ],
    },
  },
  'f-35c': {
    manufacturer: 'Lockheed Martin',
    model: 'F-35C Lightning II',
    tag: 'F-35C',
    family: 'fighter',
    action: null,
    span: 13.16,
    retractableGear: true,
    paintable: false,
    liveries: ['ash'],
    art: F35,
    motion: FIGHTER_CRUISE,
    camera: FIGHTER_CAMERA,
    audio: FIGHTER_AUDIO,
    effects: { shadowHalfExtentM: 10, wingLights: { rightM: 6.55, upM: 0, aftM: 3.15 } },
    assets: {
      model: `${F35}/f-35c.glb`,
      textures: {},
      requiredNodes: [
        'Airframe',
        'F35_Airframe',
        'Cockpit',
        'PCD',
        'SFD',
        'Pivot_Stick',
        'Pivot_Throttle',
        'Pivot_GearHandle',
        'Canopy',
        'Pilot_Eye_Anchor',
        'GearUp',
        'Pivot_DoorNoseL',
        'Pivot_DoorNoseR',
        'Pivot_DoorNoseAft',
        'Pivot_DoorMain1L',
        'Pivot_DoorMain1R',
        'Pivot_DoorMain2L',
        'Pivot_DoorMain2R',
        'Pivot_GearNose',
        'Pivot_NoseBrace',
        'Pivot_GearMainL',
        'Pivot_GearMainR',
        'LandingLight',
      ],
    },
  },
  // Retained for existing shared flights and photo album entries.
  'a350-1000': {
    manufacturer: 'Airbus',
    model: 'A350-1000',
    tag: 'N350FX',
    family: 'widebody',
    action: null,
    span: 64.75,
    retractableGear: true,
    paintable: true,
    liveries: ['midnight', 'glacier', 'meridian'],
    art: A350,
    motion: HEAVY_CRUISE,
    camera: HEAVY_CAMERA,
    audio: TURBOFAN_AUDIO,
    effects: { shadowHalfExtentM: 42, wingLights: { rightM: 30.405, upM: 3.12, aftM: 6.994 } },
    assets: {
      model: `${A350}/a350-1000.glb`,
      textures: {},
      requiredNodes: [
        'Airframe',
        'FlightDeck',
        'Pilot_Eye_Anchor',
        'Rotor_L',
        'Rotor_R',
        'JetFlapL1',
        'JetFlapL2',
        'JetFlapR1',
        'JetFlapR2',
        'JetRollL3',
        'JetRollL4',
        'JetRollR3',
        'JetRollR4',
        'JetPitchL',
        'JetPitchR',
        'JetYaw',
        'WheelWells',
        'DoorNoseL',
        'DoorNoseR',
        'DoorNoseLegL',
        'DoorNoseLegR',
        'DoorMainL',
        'DoorMainR',
        'DoorMainLegL',
        'DoorMainLegR',
      ],
    },
  },
  'c-17': {
    manufacturer: 'Boeing',
    model: 'C-17 Globemaster III',
    tag: '00171',
    family: 'transport',
    action: 'airdrop',
    span: 51.8,
    retractableGear: true,
    paintable: true,
    liveries: ['ash', 'glacier', 'meridian'],
    art: C17,
    motion: TRANSPORT_CRUISE,
    camera: TRANSPORT_CAMERA,
    audio: {
      ...TURBOFAN_AUDIO,
      turbofans: { stationsM: [-7.61, 7.61, -14.27, 14.27], blades: 34, gain: 1.12 },
      cabinCutoffHz: 1050,
    },
    effects: { shadowHalfExtentM: 33, wingLights: { rightM: 25.058, upM: 0.949, aftM: 0.07 } },
    assets: {
      model: C17 + '/c-17.glb',
      textures: {},
      requiredNodes: [
        'Airframe',
        'FlightDeck',
        'Pilot_Eye_Anchor',
        'ColumnL',
        'ColumnR',
        'ThrustLevers',
        'Rotor_L1',
        'Rotor_L2',
        'Rotor_R1',
        'Rotor_R2',
        'JetFlapL1',
        'JetFlapL2',
        'JetFlapR1',
        'JetFlapR2',
        'JetRollL3',
        'JetRollL4',
        'JetRollR3',
        'JetRollR4',
        'JetPitchL',
        'JetPitchR',
        'JetYaw',
        'WheelWells',
        'DoorNoseL',
        'DoorNoseR',
        'DoorMainInnerL',
        'DoorMainOuterL',
        'DoorMainInnerR',
        'DoorMainOuterR',
        'Gear_MainL',
        'Gear_MainR',
        'Gear_Nose',
        'CargoHold',
        'AftDoor',
        'CargoRamp',
        'RampJackL',
        'RampJackR',
        'JackMountL',
        'JackMountR',
        'ReliefPallet',
        'DeploymentBag',
        'Supplies',
        'DistantSupplies',
      ],
    },
  },
} as const satisfies Record<string, AircraftDefinition>;

export type AircraftId = keyof typeof FLEET;
export const DEFAULT_AIRCRAFT: AircraftId = 'f-35b';
export const HANGAR_AIRCRAFT = [
  'sr22t',
  'f-35b',
  'f-35c',
  'c-17',
] as const satisfies readonly AircraftId[];

export function cockpitView(id: AircraftId | null, mode: CameraMode) {
  return id !== null && mode === 'cockpit' ? FLEET[id].camera.cockpit : null;
}

export function supportsCamera(id: AircraftId, mode: CameraMode): boolean {
  return resolveCamera(FLEET[id].camera, mode) === mode;
}

export function aircraftName(id: AircraftId) {
  const { manufacturer, model } = FLEET[id];
  return manufacturer + ' ' + model;
}
