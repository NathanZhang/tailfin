import {
  vehicles,
  mapVehicles,
  riders as pluginRiders,
  type VehicleSpec,
} from '../plugins/catalog';
import { flightEnvelope } from './flight-envelope';
import { composeRiders } from '../riders/catalog';
import { PISTON_AUDIO, TURBOFAN_AUDIO, type AudioProfile } from './audio-profiles';
import {
  HEAVY_CAMERA,
  SUPER_HEAVY_CAMERA,
  LIGHT_CAMERA,
  TRANSPORT_CAMERA,
  resolveCamera,
  type CameraProfile,
} from './camera-profiles';
import { AIRCRAFT_NODES } from './cirrus-nodes';
import {
  hasFlaps,
  HEAVY_CRUISE,
  SUPER_HEAVY_CRUISE,
  LIGHT_CRUISE,
  TRANSPORT_CRUISE,
  type FlightProfile,
} from './flight-profiles';
import type { LiveryId } from './liveries.catalog';
import type { CameraMode } from '@/contracts';

const riders = composeRiders(pluginRiders);
type RiderId = keyof typeof riders;

export type AircraftActionId = 'airdrop' | 'launch' | 'primary';
export type AircraftCommand = AircraftActionId | 'restore';

export interface AircraftDefinition {
  readonly manufacturer: string;
  readonly model: string;
  readonly tag: string;
  readonly aliases?: readonly string[];
  readonly category: 'general' | 'airliner' | 'transport' | 'mount';
  readonly family: 'piston' | 'widebody' | 'transport' | null;
  readonly action: AircraftActionId | null;
  readonly span: number;
  readonly retractableGear: boolean;
  readonly seat: {
    readonly type: string;
    readonly enabled: boolean;
    readonly defaultRider?: RiderId;
  } | null;
  readonly markings: boolean;
  readonly liveries: readonly string[];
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
const AN225 = 'aircraft/an-225';
const C17 = 'aircraft/c-17';
const A350 = 'aircraft/a350-1000';
const cirrusTexture = <Name extends string>(name: Name) =>
  `${SR22T}/textures/${name}.webp` as const;

const cockpit = { type: 'cockpit', enabled: true, defaultRider: 'robot' } as const;

const aircraft = {
  sr22t: {
    manufacturer: 'Cirrus',
    model: 'SR22T G7',
    tag: 'N227SR',
    aliases: ['西锐', '西銳'],
    category: 'general',
    family: 'piston',
    action: null,
    span: 11.67,
    retractableGear: false,
    seat: cockpit,
    markings: true,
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
  'a350-1000': {
    manufacturer: 'Airbus',
    model: 'A350-1000',
    tag: 'N350FX',
    aliases: ['空客', '空中客车', '空中巴士'],
    category: 'airliner',
    family: 'widebody',
    action: null,
    span: 64.75,
    retractableGear: true,
    seat: cockpit,
    markings: true,
    liveries: ['midnight', 'glacier', 'meridian', 'bourget'],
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
    aliases: ['波音', '环球霸王', '環球霸王', '空投物资', '空投物資', '物资空投', '物資空投'],
    category: 'transport',
    family: 'transport',
    action: 'airdrop',
    span: 51.8,
    retractableGear: true,
    seat: cockpit,
    markings: true,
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
  'an-225': {
    manufacturer: 'Antonov',
    model: 'An-225 Mriya',
    tag: 'CCCP-82060',
    aliases: [
      '安东诺夫',
      '安東諾夫',
      '安225',
      'A225',
      'Антонов',
      '安托諾夫',
      'Ан-225',
      'Мрія',
      '梦想',
      '夢想',
      'Buran',
      '暴风雪号',
      '暴風雪號',
      'Буран',
    ],
    category: 'transport',
    family: 'transport',
    action: 'launch',
    span: 88.4,
    retractableGear: true,
    seat: cockpit,
    markings: true,
    liveries: ['bourget', 'antonov', 'glacier', 'meridian'],
    art: AN225,
    motion: SUPER_HEAVY_CRUISE,
    camera: SUPER_HEAVY_CAMERA,
    audio: {
      ...TURBOFAN_AUDIO,
      turbofans: {
        stationsM: [-10.82, 10.82, -19.12, 19.12, -26.69, 26.69],
        blades: 33,
        gain: 1.09,
      },
      cabinCutoffHz: 875,
    },
    effects: { shadowHalfExtentM: 55, wingLights: { rightM: 44.072, upM: 0.571, aftM: 6.771 } },
    assets: {
      model: AN225 + '/an-225.glb',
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
        'Rotor_L3',
        'Rotor_R1',
        'Rotor_R2',
        'Rotor_R3',
        'JetFlapL1',
        'JetFlapR1',
        'JetRollL5',
        'JetRollR5',
        'JetPitchL1',
        'JetPitchR1',
        'JetYawL3',
        'JetYawR3',
        'MainGearL',
        'MainGearR',
        'NoseGearL',
        'NoseGearR',
        'DoorMainLegL',
        'DoorMainLegR',
        'DoorNoseFrontL',
        'DoorNoseFrontR',
        'DoorNoseLegL',
        'DoorNoseLegR',
        'DoorNoseAftL',
        'DoorNoseAftR',
        'Buran',
        'Orbiter101',
        'ExhaustL',
        'ExhaustR',
        'SaddleFrame',
        'SeatBow',
        'SeatL',
        'SeatR',
      ],
    },
  },
} as const satisfies Record<
  string,
  AircraftDefinition & {
    readonly liveries: readonly [LiveryId, ...LiveryId[]];
  }
>;

const pluginCards = mapVehicles<AircraftDefinition & { readonly markings: false }>((id, spec) => {
  if (Object.hasOwn(aircraft, id)) throw new Error('Vehicle conflicts with aircraft ' + id);
  return {
    manufacturer: spec.manufacturer,
    model: spec.model,
    tag: spec.tag,
    aliases: spec.aliases ?? [],
    span: spec.span,
    art: spec.art,
    category: spec.category ?? 'mount',
    family: null,
    action: spec.primary ? 'primary' : null,
    retractableGear: spec.retractableGear ?? false,
    seat: spec.seat ? { type: spec.seat, enabled: spec.ridersEnabled ?? true } : null,
    markings: false,
    liveries: spec.liveries?.map((livery) => livery.id) ?? [],
    camera: spec.camera,
    motion: spec.motion,
    audio: spec.audio,
    effects: { shadowHalfExtentM: spec.shadowHalfExtentM, wingLights: null },
    assets: { ...spec.assets, textures: {} },
  };
});

export const FLEET = { ...aircraft, ...pluginCards };
export type AircraftId = keyof typeof FLEET;

export function motionFor(id: AircraftId): FlightProfile {
  return FLEET[id].motion;
}

export function flightSystems(id: AircraftId) {
  const { motion, retractableGear } = aircraftDefinition(id);
  return {
    retractableGear,
    flaps: hasFlaps(motion),
    autopilot: motion.guidance !== 'manual',
  };
}
export type FlightSystems = ReturnType<typeof flightSystems>;

export function flightDefaults(id: AircraftId) {
  const motion = motionFor(id);
  return {
    aircraft: id,
    targetAltitudeMeters: flightEnvelope(motion).cruiseM,
    autopilot: motion.guidance !== 'manual',
  };
}
export type MarkableId = {
  [Id in AircraftId]: (typeof FLEET)[Id]['markings'] extends true ? Id : never;
}[AircraftId];
const specs: Partial<Record<AircraftId, VehicleSpec>> = vehicles;

export function isAircraft(value: unknown): value is AircraftId {
  return typeof value === 'string' && Object.hasOwn(FLEET, value);
}
export function aircraftDefinition(id: AircraftId): AircraftDefinition {
  return FLEET[id];
}

export function isPaintable(id: AircraftId) {
  return FLEET[id].liveries.length > 0;
}

export function isLiveryChoice(id: AircraftId, value: unknown): value is string {
  return FLEET[id].liveries.some((key) => key === value);
}

export function supportsMarkings(id: AircraftId): id is MarkableId {
  return FLEET[id].markings;
}

export function supportsRiders(id: AircraftId) {
  return FLEET[id].seat !== null;
}

export function ridersEnabled(id: AircraftId) {
  return aircraftDefinition(id).seat?.enabled === true;
}

export function vehicleSpec(id: AircraftId): VehicleSpec | undefined {
  return specs[id];
}

export function supportsActionCamera(id: AircraftId) {
  const action = aircraftDefinition(id).action;
  return action === 'primary' ? !!vehicleSpec(id)?.primary?.follow : action !== null;
}

export function compatibleRiders(id: AircraftId): RiderId[] {
  const seat = aircraftDefinition(id).seat;
  if (!seat?.enabled) return [];
  const allowed = (Object.keys(riders) as RiderId[]).filter((key) =>
    riders[key].seats.includes(seat.type),
  );
  const preferred = seat.defaultRider;
  if (preferred && allowed.includes(preferred))
    return [preferred, ...allowed.filter((key) => key !== preferred)];
  return allowed;
}

export function isRiderChoice(id: AircraftId, value: unknown): value is RiderId | null {
  return ridersEnabled(id) && (value === null || compatibleRiders(id).some((key) => key === value));
}

export function resolveRider(id: AircraftId, value: unknown): RiderId | null {
  if (value === null) return null;
  const allowed = compatibleRiders(id);
  return allowed.find((key) => key === value) ?? allowed[0] ?? null;
}

export { riders, type RiderId };
export const DEFAULT_AIRCRAFT: AircraftId = 'sr22t';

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
