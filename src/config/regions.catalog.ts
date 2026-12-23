import type {
  GrandTourWaypoint,
  RealEarthLandRegionId,
  RealEarthRegionSpec,
  RegionPreset,
  RegionSpawnSpec,
} from '@/contracts';

export const REAL_EARTH_REGIONS: Record<RealEarthLandRegionId, RealEarthRegionSpec> = {
  'swiss-alps': {
    id: 'swiss-alps',
    label: 'Swiss Alps',
    icao: 'LSZS',
    waypointName: 'JUNGFRAU',
    worldCenter: { x: 0, z: -12000 },
    sizeMeters: 42000,
    geoCenter: { lat: 46.58, lon: 7.98 },
    description: 'Jungfrau / Eiger / Interlaken / Lake Brienz (4,158 m peaks)',
  },
  'norwegian-fjords': {
    id: 'norwegian-fjords',
    label: 'Norway Fjords',
    icao: 'ENAL',
    waypointName: 'GEIRANGER',
    worldCenter: { x: -36000, z: -12000 },
    sizeMeters: 42000,
    geoCenter: { lat: 62.12, lon: 7.05 },
    description: 'Geirangerfjord / Sunnmøre Alps plunging into deep fjords',
  },
  'sf-bay': {
    id: 'sf-bay',
    label: 'SF Bay',
    icao: 'KSFO',
    waypointName: 'GOLDENGATE',
    worldCenter: { x: 12000, z: 36000 },
    sizeMeters: 42000,
    geoCenter: { lat: 37.82, lon: -122.46 },
    description: 'San Francisco Bay / Marin Headlands / Golden Gate Coast',
  },
} as const;

export const ALPINE_FJORD_BLEND_X = {
  min: -19000,
  max: -15000,
} as const;

export const WORLD_ATLAS_BOUNDS = {
  minX: -66000,
  maxX: 46000,
  minZ: -44000,
  maxZ: 68000,
  sizeMeters: 112000,
  centerX: -10000,
  centerZ: 12000,
  oceanRadiusMeters: 320000,
} as const;

export const REGION_SPAWNS: Record<RegionPreset, RegionSpawnSpec> = {
  'swiss-alps': {
    id: 'swiss-alps',
    label: 'Swiss Alps',
    shortLabel: 'Alps',
    icao: 'LSZS',
    waypointName: 'JUNGFRAU',
    x: 4200,
    z: 1800,
    yaw: 0.34,
    flaps: 0,
  },
  'norwegian-fjords': {
    id: 'norwegian-fjords',
    label: 'Norway Fjords',
    shortLabel: 'Fjords',
    icao: 'ENAL',
    waypointName: 'GEIRANGER',
    x: -29500,
    z: -5500,
    yaw: 0.72,
    flaps: 0,
  },
  'sf-bay': {
    id: 'sf-bay',
    label: 'SF Bay',
    shortLabel: 'SF Bay',
    icao: 'KSFO',
    waypointName: 'GOLDENGATE',
    x: 2500,
    z: 45500,
    yaw: -0.76,
    flaps: 0,
  },
  'open-ocean': {
    id: 'open-ocean',
    label: 'Open Ocean',
    shortLabel: 'Ocean',
    icao: 'KOCN',
    waypointName: 'PACIFIC',
    x: -44000,
    z: 38000,
    yaw: -0.45,
    flaps: 0,
  },
} as const;

export const GRAND_TOUR_WAYPOINTS: readonly GrandTourWaypoint[] = [
  { name: 'BRIENZ', icao: 'LSMI', region: 'swiss-alps', x: 0, z: -13500 },
  { name: 'INTERLAKEN', icao: 'LSMI', region: 'swiss-alps', x: -15100, z: -14200 },
  { name: 'KIENTAL', icao: 'LSMI', region: 'swiss-alps', x: -20400, z: 800 },
  { name: 'LOETSCHENTAL', icao: 'LSMI', region: 'swiss-alps', x: -13000, z: 17500 },
  { name: 'BELLALP', icao: 'LSMI', region: 'swiss-alps', x: 1500, z: 23100 },
  { name: 'ALETSCH', icao: 'LSMI', region: 'swiss-alps', x: 14100, z: 15600 },
  { name: 'FINSTERAAR', icao: 'LSMI', region: 'swiss-alps', x: 20700, z: 500 },
  { name: 'ROSENLAUI', icao: 'LSMI', region: 'swiss-alps', x: 14900, z: -13200 },
] as const;

export const SCENIC_TOUR_WAYPOINTS = GRAND_TOUR_WAYPOINTS;
