import { clamp, damp, wrapAngleRad } from '@engine/core/math';
import {
  CRUISE_ALTITUDE_FT,
  CRUISE_ALTITUDE_METERS,
  CRUISE_ISA_OAT_C,
  METERS_TO_FEET,
} from '@/config/constants';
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
export const MPS_TO_KT = 1.94384449;
export const KT_TO_MPS = 1 / MPS_TO_KT;
export const MPS_TO_FPM = 196.850394;
export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;

const ISA_SEA_LEVEL_TEMP_K = 288.15;
const ISA_TROPOPAUSE_M = 11000;
const ISA_TROPOPAUSE_TEMP_K = CRUISE_ISA_OAT_C + 273.15;
const ISA_LAPSE_K_PER_M = 0.0065;
const ISA_DENSITY_EXP = 4.25588;
const ISA_TROPOPAUSE_SIGMA = Math.pow(
  ISA_TROPOPAUSE_TEMP_K / ISA_SEA_LEVEL_TEMP_K,
  ISA_DENSITY_EXP,
);
export const STD_BARO_INHG = 29.92;
export const ALTITUDE_MIN_M = 4000;
export const ALTITUDE_MAX_M = 12000;
export const ALTITUDE_STEP_M = 1000;
export const HARD_TERRAIN_FLOOR_M = 65;
export const MANUAL_CEILING_M = 20000;
export const MSA_CLEARANCE_BUFFER_M = 1000;
export const MAX_CLIMB_MPS = 240;
export const MAX_DESCENT_MPS = 220;
export const ALTITUDE_CAPTURE_RADIUS_M = 500;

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

export function snapTargetAltitudeM(meters: number): number {
  if (!Number.isFinite(meters)) return CRUISE_ALTITUDE_METERS;
  const snapped = Math.round(meters / ALTITUDE_STEP_M) * ALTITUDE_STEP_M;
  return clamp(snapped, ALTITUDE_MIN_M, ALTITUDE_MAX_M);
}

export function computeMsaFloorM(terrainPeakM: number): number {
  const peak = Number.isFinite(terrainPeakM) ? Math.max(0, terrainPeakM) : 0;
  const ceilingStep =
    Math.ceil((peak + MSA_CLEARANCE_BUFFER_M) / ALTITUDE_STEP_M) * ALTITUDE_STEP_M;
  return clamp(ceilingStep, ALTITUDE_MIN_M, ALTITUDE_MAX_M);
}

export function computeEffectiveAltitudeTarget(
  selectedAltM: number,
  terrainPeakM: number,
): AltitudeTargetResult {
  const snapped = snapTargetAltitudeM(selectedAltM);
  const msaFloorM = computeMsaFloorM(terrainPeakM);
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
  altWaveHeave = 0,
): number {
  const err = effectiveTargetAltM + altWaveHeave - currentAltM;
  const absErr = Math.abs(err);
  if (absErr <= ALTITUDE_CAPTURE_RADIUS_M) {
    const gain = (err >= 0 ? MAX_CLIMB_MPS : MAX_DESCENT_MPS) / ALTITUDE_CAPTURE_RADIUS_M;
    return clamp(err * gain, -MAX_DESCENT_MPS, MAX_CLIMB_MPS);
  }
  return err > 0 ? MAX_CLIMB_MPS : -MAX_DESCENT_MPS;
}

export function computeFlightPathPitchRad(
  verticalSpeedMps: number,
  speedMps = 0,
  pitch: FixedWingProfile['pitch'] = LIGHT_CRUISE.pitch,
): number {
  if (pitch.curve === 'path') return Math.atan2(verticalSpeedMps, speedMps) + pitch.trimRad;
  if (verticalSpeedMps >= 0) {
    const frac = clamp(verticalSpeedMps / MAX_CLIMB_MPS, 0, 1);
    return pitch.climbDeg * Math.pow(frac, pitch.exponent) * DEG_TO_RAD;
  }
  const frac = clamp(-verticalSpeedMps / MAX_DESCENT_MPS, 0, 1);
  return -pitch.descentDeg * Math.pow(frac, pitch.exponent) * DEG_TO_RAD;
}

export function computeClimbThrottleOffset(verticalSpeedMps: number): number {
  if (verticalSpeedMps >= 0) {
    return 0.12 * clamp(verticalSpeedMps / MAX_CLIMB_MPS, 0, 1);
  }
  return -0.15 * clamp(-verticalSpeedMps / MAX_DESCENT_MPS, 0, 1);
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
  return { sigma, oatC: CRUISE_ISA_OAT_C };
}

export function soundSpeedKt(oatC: number): number {
  return Math.sqrt(1.4 * GAS_CONSTANT_AIR * (oatC + 273.15)) * MPS_TO_KT;
}

const SEA_LEVEL_SOUND_KT = soundSpeedKt(15);

// SFTE Flight Test Engineering Reference Handbook §§4.1, 4.4. Impact
// pressure / static pressure, including the normal shock above Mach 1.
function impactRatio(mach: number): number {
  const m2 = mach * mach;
  if (mach <= 1) return (1 + 0.2 * m2) ** 3.5 - 1;
  return (1.2 * m2) ** 3.5 / ((7 * m2 - 1) / 6) ** 2.5 - 1;
}

function machFromImpact(ratio: number): number {
  if (ratio <= impactRatio(1)) return Math.sqrt(5 * ((1 + ratio) ** (2 / 7) - 1));
  // The supersonic branch is monotonic. Converge to better than 0.001 kt.
  let lo = 1;
  let hi = Math.sqrt(1 + ratio);
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (impactRatio(mid) < ratio) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

type Atmosphere = ReturnType<typeof sampleIsaAtmosphere>;

function pressureRatio(air: Atmosphere) {
  return air.sigma * ((air.oatC + 273.15) / ISA_SEA_LEVEL_TEMP_K);
}

export function calibratedSpeedKt(tasKt: number, air: Atmosphere): number {
  const impact = impactRatio(tasKt / soundSpeedKt(air.oatC)) * pressureRatio(air);
  return SEA_LEVEL_SOUND_KT * machFromImpact(impact);
}

export function trueSpeedKt(casKt: number, air: Atmosphere): number {
  const impact = impactRatio(casKt / SEA_LEVEL_SOUND_KT) / pressureRatio(air);
  return soundSpeedKt(air.oatC) * machFromImpact(impact);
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
): FlightTelemetry {
  const initialIsa = sampleIsaAtmosphere(CRUISE_ALTITUDE_METERS);
  const spawn = REGION_SPAWNS[initialRegion];
  const geoCenter =
    initialRegion !== 'open-ocean'
      ? REAL_EARTH_REGIONS[initialRegion].geoCenter
      : { lat: -16.5004, lon: -151.7415 };
  return {
    iasKt: cruiseKt * Math.sqrt(initialIsa.sigma),
    tasKt: cruiseKt,
    altFt: CRUISE_ALTITUDE_FT,
    aglFt: CRUISE_ALTITUDE_FT - 2600,
    vsiFpm: 0,
    headingDeg: 340,
    pitchDeg: 0,
    rollDeg: 0,
    throttle: initialThrottle,
    rpm: 2500,
    aoaDeg: 2.2,
    gLoad: 1.0,
    flaps: 0,
    gearActual: 0,
    stall: false,
    onGround: false,
    weather: 'golden-cumulus',
    inCloud: 0,
    posX: spawn.x,
    posY: CRUISE_ALTITUDE_METERS,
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
    selectedAltM: CRUISE_ALTITUDE_METERS,
    msaFloorM: ALTITUDE_MIN_M,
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
  onGround?: boolean;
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
}

export function writeFlightTelemetry(
  telemetry: FlightTelemetry,
  input: TelemetryWriteInput,
): FlightTelemetry {
  const air = sampleIsaAtmosphere(input.posY);
  const tasKt = input.speedMps * MPS_TO_KT;
  // Ideal pitot system for fighters. Slower aircraft retain the EAS approximation.
  const iasKt = telemetry.jet ? calibratedSpeedKt(tasKt, air) : tasKt * Math.sqrt(air.sigma);
  const speedRatio = clamp(120 / Math.max(70, iasKt), 0.72, 2.2);
  const aoaDeg = clamp(
    1.8 * speedRatio * input.loadFactorBase - input.flapsActual * 1.4,
    0.5,
    11.5,
  );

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
  telemetry.onGround = input.onGround ?? false;
  telemetry.stall =
    !telemetry.onGround && !telemetry.jet?.conversion && iasKt < 64 - input.flapsActual * 8;
  telemetry.weather = input.weather;
  telemetry.inCloud = input.inCloud;
  telemetry.posX = input.posX;
  telemetry.posY = input.posY;
  telemetry.posZ = input.posZ;
  telemetry.region = input.region;
  telemetry.oatC = air.oatC;
  telemetry.baroInHg = STD_BARO_INHG;
  telemetry.activeWaypoint = input.activeWaypoint;
  telemetry.tourWaypointIndex = input.tourWaypointIndex;
  return telemetry;
}
