import { clamp, damp, wrapAngleRad } from '@engine/core/math';
import { METERS_TO_FEET, MPS_TO_KT, MPS_TO_FPM } from '@/config/units';
import { altitudeScale, type FlightEnvelope } from '@/config/flight-envelope';
import { LIGHT_CRUISE, type FixedWingProfile } from '@/config/flight-profiles';
import { GRAND_TOUR_WAYPOINTS, REAL_EARTH_REGIONS, REGION_SPAWNS } from '@/config/regions.catalog';
import type {
  AltitudeMode,
  AltitudeState,
  FlightTelemetry,
  RegionPreset,
  WeatherPreset,
} from '@/contracts';

export const GRAVITY = 9.80665;
const GAS_CONSTANT_AIR = 287.05;
export { KT_TO_MPS, MPS_TO_KT, MPS_TO_FPM } from '@/config/units';
export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;

const ISA_SEA_LEVEL_TEMP_K = 288.15;
const ISA_TROPOPAUSE_M = 11000;
const ISA_TROPOPAUSE_TEMP_K = 216.65;
const ISA_LAPSE_K_PER_M = 0.0065;
const ISA_DENSITY_EXP = 4.25588;
const ISA_TROPOPAUSE_SIGMA = Math.pow(
  ISA_TROPOPAUSE_TEMP_K / ISA_SEA_LEVEL_TEMP_K,
  ISA_DENSITY_EXP,
);
export const STD_BARO_INHG = 29.92;
export type { AltitudeMode, AltitudeState };

export interface AltitudeTargetResult {
  readonly selectedAltM: number;
  readonly msaFloorM: number;
  readonly effectiveTargetAltM: number;
  readonly msaActive: boolean;
}

export { clamp, damp, wrapAngleRad };

export function flightTimeStep(seconds: number) {
  return Number.isFinite(seconds) ? clamp(seconds, 0, 0.2) : 0;
}

export function headingDegFromYaw(y: number): number {
  const deg = (-y * RAD_TO_DEG) % 360;
  return deg < 0 ? deg + 360 : deg;
}

export function yawRadFromHeadingDeg(headingDeg: number): number {
  return wrapAngleRad(-headingDeg * DEG_TO_RAD);
}

export function snapTargetAltitudeM(meters: number, envelope: FlightEnvelope): number {
  const scale = altitudeScale(envelope);
  return scale.at(scale.nearest(meters));
}

export function computeMsaFloorM(terrainPeakM: number, envelope: FlightEnvelope): number {
  const peak = Number.isFinite(terrainPeakM) ? Math.max(0, terrainPeakM) : 0;
  const required = peak + envelope.terrainClearanceM;
  if (required >= envelope.maximumM) return required;
  const scale = altitudeScale(envelope);
  return scale.at(scale.above(required));
}

export function computeEffectiveAltitudeTarget(
  selectedAltM: number,
  terrainPeakM: number,
  envelope: FlightEnvelope,
): AltitudeTargetResult {
  const snapped = snapTargetAltitudeM(selectedAltM, envelope);
  const msaFloorM = computeMsaFloorM(terrainPeakM, envelope);
  const effectiveTargetAltM = Math.max(snapped, msaFloorM);
  return {
    selectedAltM: snapped,
    msaFloorM,
    effectiveTargetAltM,
    msaActive: msaFloorM > snapped,
  };
}

export function computeAltitudeMode(
  currentAltM: number,
  effectiveTargetAltM: number,
  verticalSpeedMps: number,
): AltitudeMode {
  const delta = effectiveTargetAltM - currentAltM;
  if (delta > 35 || (delta > 12 && verticalSpeedMps > 2.5)) return 'CLB';
  if (delta < -35 || (delta < -12 && verticalSpeedMps < -2.5)) return 'DES';
  return 'ALT';
}

export function computeTargetVerticalSpeedMps(
  currentAltM: number,
  effectiveTargetAltM: number,
  envelope: FlightEnvelope,
  altWaveHeave = 0,
): number {
  const err = effectiveTargetAltM + altWaveHeave - currentAltM;
  const limit = err >= 0 ? envelope.climbMps : envelope.descentMps;
  return limit * clamp(err / envelope.captureM, -1, 1);
}

export function computeFlightPathPitchRad(
  verticalSpeedMps: number,
  speedMps: number,
  pitch: FixedWingProfile['pitch'],
  envelope: FlightEnvelope,
): number {
  if (pitch.curve === 'path') return Math.atan2(verticalSpeedMps, speedMps) + pitch.trimRad;
  const rising = verticalSpeedMps >= 0;
  const limit = rising ? envelope.climbMps : envelope.descentMps;
  const angle = rising ? pitch.climbDeg : -pitch.descentDeg;
  return (
    angle * Math.pow(Math.min(1, Math.abs(verticalSpeedMps) / limit), pitch.exponent) * DEG_TO_RAD
  );
}

export function computeClimbThrottleOffset(
  verticalSpeedMps: number,
  envelope: FlightEnvelope,
): number {
  if (verticalSpeedMps >= 0) return 0.12 * clamp(verticalSpeedMps / envelope.climbMps, 0, 1);
  return -0.15 * clamp(-verticalSpeedMps / envelope.descentMps, 0, 1);
}

export function sampleIsaAtmosphere(altitudeMeters: number): { sigma: number; oatC: number } {
  const h = clamp(altitudeMeters, 0, 20000);
  if (h <= ISA_TROPOPAUSE_M) {
    const tempRatio = Math.max(0.5, 1 - (ISA_LAPSE_K_PER_M * h) / ISA_SEA_LEVEL_TEMP_K);
    const sigma = Math.pow(tempRatio, ISA_DENSITY_EXP);
    const oatC = 15 - h * ISA_LAPSE_K_PER_M;
    return { sigma, oatC };
  }
  const dh = h - ISA_TROPOPAUSE_M;
  const sigma =
    ISA_TROPOPAUSE_SIGMA * Math.exp((-GRAVITY * dh) / (GAS_CONSTANT_AIR * ISA_TROPOPAUSE_TEMP_K));
  return { sigma, oatC: ISA_TROPOPAUSE_TEMP_K - 273.15 };
}

export function getWeatherTurbulenceScale(weather: WeatherPreset): number {
  switch (weather) {
    case 'sky-clear':
      return 0.08;
    case 'clear-alpine':
      return 0.16;
    case 'golden-cumulus':
      return 0.32;
    case 'overcast-rain':
      return 0.68;
    case 'thunderstorm':
      return 1.18;
    case 'imc-storm':
      return 1.52;
  }
}

export function sampleTurbulence(t: number, phase: number): number {
  return (
    Math.sin(t * 1.13 + phase) * 0.46 +
    Math.sin(t * 2.47 + phase * 1.71) * 0.31 +
    Math.sin(t * 4.91 + phase * 2.39) * 0.16 +
    Math.sin(t * 9.17 + phase * 0.63) * 0.07
  );
}

export function detectRegionAtPosition(x: number, z: number): RegionPreset {
  const landRegions = [
    REAL_EARTH_REGIONS['swiss-alps'],
    REAL_EARTH_REGIONS['norwegian-fjords'],
    REAL_EARTH_REGIONS['sf-bay'],
  ];

  let bestRegion: RegionPreset = 'open-ocean';
  let bestDist = Number.POSITIVE_INFINITY;

  for (let i = 0; i < landRegions.length; i += 1) {
    const reg = landRegions[i];
    if (!reg) continue;
    const half = reg.sizeMeters * 0.54;
    const dx = x - reg.worldCenter.x;
    const dz = z - reg.worldCenter.z;
    if (Math.abs(dx) <= half && Math.abs(dz) <= half) {
      const dist = Math.hypot(dx, dz);
      if (dist < bestDist) {
        bestDist = dist;
        bestRegion = reg.id;
      }
    }
  }

  return bestRegion;
}

export function waypointIndexForRegion(region: RegionPreset): number {
  switch (region) {
    case 'swiss-alps':
      return 0;
    case 'norwegian-fjords':
      return 2;
    case 'sf-bay':
      return 4;
    case 'open-ocean':
      return 4;
  }
}

export function selectNearestTourWaypoint(posX: number, posZ: number, yawRad: number): number {
  let bestIdx = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  const fx = -Math.sin(yawRad);
  const fz = -Math.cos(yawRad);

  for (let i = 0; i < GRAND_TOUR_WAYPOINTS.length; i += 1) {
    const wp = GRAND_TOUR_WAYPOINTS[i];
    if (!wp) continue;
    const dx = wp.x - posX;
    const dz = wp.z - posZ;
    const dist = Math.hypot(dx, dz);
    if (dist < 1800) continue;
    const dot = (dx * fx + dz * fz) / Math.max(1, dist);
    const score = dist * (1.48 - dot * 0.68);
    if (score < bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function createInitialTelemetry(
  initialRegion: RegionPreset,
  initialThrottle: number,
  cruiseKt: number = LIGHT_CRUISE.cruiseKt,
  envelope: FlightEnvelope = LIGHT_CRUISE.envelope,
): FlightTelemetry {
  const initialIsa = sampleIsaAtmosphere(envelope.cruiseM);
  const spawn = REGION_SPAWNS[initialRegion];
  const geoCenter =
    initialRegion !== 'open-ocean'
      ? REAL_EARTH_REGIONS[initialRegion].geoCenter
      : { lat: -16.5004, lon: -151.7415 };
  return {
    iasKt: cruiseKt * Math.sqrt(initialIsa.sigma),
    tasKt: cruiseKt,
    altFt: envelope.cruiseM * METERS_TO_FEET,
    aglFt: envelope.cruiseM * METERS_TO_FEET,
    vsiFpm: 0,
    headingDeg: 340,
    pitchDeg: 0,
    rollDeg: 0,
    throttle: initialThrottle,
    rpm: 2500,
    aoaDeg: 2.2,
    gLoad: 1.0,
    flaps: 0,
    stall: false,
    onGround: false,
    weather: 'golden-cumulus',
    inCloud: 0,
    posX: spawn.x,
    posY: envelope.cruiseM,
    posZ: spawn.z,
    region: initialRegion,
    oatC: initialIsa.oatC,
    baroInHg: STD_BARO_INHG,
    activeWaypoint: spawn.waypointName,
    tourWaypointIndex: waypointIndexForRegion(initialRegion),
    lat: geoCenter.lat,
    lon: geoCenter.lon,
    locationLabel: spawn.label,
    locationTag: `${spawn.icao} · ${spawn.shortLabel.toUpperCase()}`,
    selectedAltM: envelope.cruiseM,
    msaFloorM: envelope.minimumM,
    msaActive: false,
    altMode: 'ALT',
  };
}

export function sampleSurroundingTerrainPeak(
  sampleElevation: (x: number, z: number) => number,
  getMaxElevationNear: ((x: number, z: number, radiusM?: number) => number) | undefined,
  x: number,
  z: number,
  fwdX: number,
  fwdZ: number,
  rightX: number,
  rightZ: number,
): number {
  let peak = Math.max(
    0,
    sampleElevation(x, z),
    sampleElevation(x + fwdX * 600, z + fwdZ * 600),
    sampleElevation(x + fwdX * 1600, z + fwdZ * 1600),
    sampleElevation(x + fwdX * 900 - rightX * 300, z + fwdZ * 900 - rightZ * 300),
    sampleElevation(x + fwdX * 900 + rightX * 300, z + fwdZ * 900 + rightZ * 300),
    sampleElevation(x - rightX * 1200, z - rightZ * 1200),
    sampleElevation(x + rightX * 1200, z + rightZ * 1200),
  );
  if (getMaxElevationNear) {
    const regionalPeak = getMaxElevationNear(x, z, 2500);
    if (Number.isFinite(regionalPeak)) peak = Math.max(peak, regionalPeak);
  }
  return peak;
}

export interface TelemetryWriteInput {
  posX: number;
  posY: number;
  posZ: number;
  groundY: number;
  speedMps: number;
  verticalSpeedMps: number;
  yawRad: number;
  pitchRad: number;
  bankRightRad: number;
  throttle: number;
  rpm: number;
  loadFactorBase: number;
  gLoadSmoothed: number;
  flapsActual: number;
  weather: WeatherPreset;
  inCloud: number;
  region: RegionPreset;
  activeWaypoint: string;
  tourWaypointIndex: number | null;
  aero?: { readonly aoaDeg: number; readonly stall: boolean } | undefined;
}

export function writeFlightTelemetry(
  telemetry: FlightTelemetry,
  input: TelemetryWriteInput,
): FlightTelemetry {
  const { sigma, oatC } = sampleIsaAtmosphere(input.posY);
  const tasKt = input.speedMps * MPS_TO_KT;
  const iasKt = tasKt * Math.sqrt(sigma);
  const speedRatio = clamp(120 / Math.max(70, iasKt), 0.72, 2.2);
  const aoaDeg =
    input.aero?.aoaDeg ??
    clamp(1.8 * speedRatio * input.loadFactorBase - input.flapsActual * 1.4, 0.5, 11.5);

  telemetry.iasKt = iasKt;
  telemetry.tasKt = tasKt;
  telemetry.altFt = input.posY * METERS_TO_FEET;
  telemetry.aglFt = Math.max(0, (input.posY - input.groundY) * METERS_TO_FEET);
  telemetry.vsiFpm = input.verticalSpeedMps * MPS_TO_FPM;
  telemetry.headingDeg = headingDegFromYaw(input.yawRad);
  telemetry.pitchDeg = input.pitchRad * RAD_TO_DEG;
  telemetry.rollDeg = input.bankRightRad * RAD_TO_DEG;
  telemetry.throttle = input.throttle;
  telemetry.rpm = input.rpm;
  telemetry.aoaDeg = aoaDeg;
  telemetry.gLoad = input.gLoadSmoothed;
  telemetry.flaps = input.flapsActual;
  telemetry.stall = input.aero?.stall ?? iasKt < 64 - input.flapsActual * 8;
  telemetry.onGround = false;
  telemetry.weather = input.weather;
  telemetry.inCloud = input.inCloud;
  telemetry.posX = input.posX;
  telemetry.posY = input.posY;
  telemetry.posZ = input.posZ;
  telemetry.region = input.region;
  telemetry.oatC = oatC;
  telemetry.baroInHg = STD_BARO_INHG;
  telemetry.activeWaypoint = input.activeWaypoint;
  telemetry.tourWaypointIndex = input.tourWaypointIndex;
  return telemetry;
}
