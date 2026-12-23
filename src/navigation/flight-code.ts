import { CHASE_PAN_LIMIT, CHASE_ZOOM } from '@/config/camera-profiles';
import { CAMERA_MODE_BY_SHOT } from '@/config/constants';
import {
  FLEET,
  isAircraft,
  isLiveryChoice,
  isRiderChoice,
  supportsCamera,
} from '@/config/fleet.catalog';
import { SOLAR_MAX_DEG, SOLAR_MIN_DEG, WEATHER_OPTIONS } from '@/config/weather.presets';
import type { FlightView } from '@/contracts';
import { clamp } from '@engine/core/math';
import { captureRange, flightEnvelope } from '@/config/flight-envelope';
import type { AircraftId } from '@/config/fleet.catalog';
import type { FlightFrame } from './flight-frame';
import {
  coordinatePlace,
  formatLatLon,
  landmarkToLocationResult,
  type GlobalLocationResult,
} from './global-geocoder';
import { findLandmarkById } from './global-landmarks.catalog';

export type Flyby =
  | { kind: 'place'; place: GlobalLocationResult }
  | { kind: 'view'; frame: FlightFrame };

export const MAX_FLIGHT_CODE_LENGTH = 512;
export const FLIGHT_CODE_PREFIX = 'tf:';
const version = '1';
const V1_MIN_M = 4000;
const V1_MAX_M = 12000;
function frameRange(aircraft: AircraftId) {
  return captureRange(flightEnvelope(FLEET[aircraft].motion));
}
const separator = ';';
const pair = /^([a-z][a-zA-Z0-9]*)=([a-zA-Z0-9._-]+(?:,[a-zA-Z0-9._-]+)*)$/;
const decimal = /^-?\d{1,9}(?:\.\d{1,8})?$/;
const fixed = (number: number, digits: number) => Number(number.toFixed(digits));

function angle(degrees: number) {
  const rounded = fixed(degrees, 2) % 360;
  return fixed(rounded < 0 ? rounded + 360 : rounded, 2);
}

function frameFields(frame: FlightFrame) {
  const { view, shotId } = frame;
  const subject = view?.target;
  const includeSubject =
    subject && (shotId === 6 || shotId === 7) && Math.hypot(subject.x, subject.z) <= 250_000;
  const actualAlt = clamp(Math.round(frame.altM), ...frameRange(frame.aircraft));
  const alt = clamp(actualAlt, V1_MIN_M, V1_MAX_M);
  return {
    alt,
    ...(alt !== actualAlt && { actualAlt }),
    hdg: angle(frame.headingDeg),
    aircraft: frame.aircraft,
    ...(isLiveryChoice(frame.aircraft, frame.livery) && { livery: frame.livery }),
    ...(frame.rider !== undefined && { rider: frame.rider ?? '-' }),
    shot: shotId,
    weather: frame.weather,
    cloud: fixed(frame.cloudCoverage, 3),
    sunEl: fixed(frame.sunElevation, 2),
    sunAz: angle(frame.sunAzimuth),
    ...(view && {
      yaw: fixed(view.yaw, 5),
      pitch: fixed(view.pitch, 5),
      zoom: fixed(view.zoom, 5),
    }),
    ...(view?.pan &&
      CAMERA_MODE_BY_SHOT[shotId] === 'chase' && {
        panX: fixed(view.pan.x, 5),
        panY: fixed(view.pan.y, 5),
      }),
    ...(includeSubject && {
      targetX: fixed(subject.x, 1),
      targetZ: fixed(subject.z, 1),
      fov: fixed(subject.fov, 3),
      ...(subject.elevation !== undefined && { elev: fixed(subject.elevation, 1) }),
    }),
  };
}

function publicFields(flight: Flyby) {
  if (flight.kind === 'place' && findLandmarkById(flight.place.id)) {
    return { landmark: flight.place.id };
  }
  const point = flight.kind === 'place' ? flight.place : flight.frame;
  return {
    lat: fixed(point.lat, 5),
    lon: fixed(point.lon, 5),
    ...(flight.kind === 'view' && frameFields(flight.frame)),
  };
}

export function flightCode(flight: Flyby) {
  return (
    FLIGHT_CODE_PREFIX +
    Object.entries({ version, ...publicFields(flight) })
      .map(([key, value]) => key + '=' + value)
      .join(separator)
  );
}

function scalar(field: string | undefined, min: number, max: number) {
  if (!field || !decimal.test(field)) return;
  const value = Number(field);
  return value >= min && value <= max ? value : undefined;
}

const orbitKeys = ['yaw', 'pitch', 'zoom'] as const;
const panKeys = ['panX', 'panY'] as const;
const subjectKeys = ['targetX', 'targetZ', 'fov', 'elev'] as const;
const viewKeys = [
  'alt',
  'actualAlt',
  'hdg',
  'aircraft',
  'rider',
  'livery',
  'shot',
  'weather',
  'cloud',
  'sunEl',
  'sunAz',
  ...orbitKeys,
  ...panKeys,
  ...subjectKeys,
] satisfies (keyof ReturnType<typeof frameFields>)[];

function parseView(
  fields: ReadonlyMap<string, string>,
  shot: number,
): FlightView | null | undefined {
  const hasSubject = subjectKeys.some((key) => fields.has(key));
  const hasPan = panKeys.some((key) => fields.has(key));
  if (!hasSubject && !hasPan && !orbitKeys.some((key) => fields.has(key))) return;
  const yaw = scalar(fields.get('yaw'), -3.142, 3.142);
  const chase = CAMERA_MODE_BY_SHOT[shot] === 'chase';
  const pitch = scalar(fields.get('pitch'), chase ? -3.142 : -1.571, chase ? 3.142 : 1.571);
  const framing = shot === 6 || shot === 7;
  const zoom = chase
    ? scalar(fields.get('zoom'), CHASE_ZOOM.min, CHASE_ZOOM.max)
    : scalar(fields.get('zoom'), framing ? 0.05 : 0.62, framing ? 19 : 2.15);
  if (yaw === undefined || pitch === undefined || zoom === undefined) return null;
  if (hasPan) {
    if (!chase || hasSubject) return null;
    const x = scalar(fields.get('panX'), -CHASE_PAN_LIMIT, CHASE_PAN_LIMIT);
    const y = scalar(fields.get('panY'), -CHASE_PAN_LIMIT, CHASE_PAN_LIMIT);
    return x === undefined || y === undefined ? null : { yaw, pitch, zoom, pan: { x, y } };
  }
  if (!hasSubject) return { yaw, pitch, zoom };
  if (!framing) return null;
  const x = scalar(fields.get('targetX'), -250_000, 250_000);
  const z = scalar(fields.get('targetZ'), -250_000, 250_000);
  const fov = scalar(fields.get('fov'), 3, 64);
  if (x === undefined || z === undefined || fov === undefined || Math.hypot(x, z) > 250_001)
    return null;
  const elevation = scalar(fields.get('elev'), -500, 10_000);
  if (fields.has('elev') && elevation === undefined) return null;
  return { yaw, pitch, zoom, target: { x, z, fov, ...(elevation !== undefined && { elevation }) } };
}

function readAltitude(fields: ReadonlyMap<string, string>, aircraft: AircraftId) {
  const alt = scalar(fields.get('alt'), V1_MIN_M, V1_MAX_M);
  if (!fields.has('actualAlt')) return alt;
  const actual = scalar(fields.get('actualAlt'), ...frameRange(aircraft));
  if (actual === undefined || actual === alt || clamp(actual, V1_MIN_M, V1_MAX_M) !== alt) return;
  return actual;
}

function readFrame(
  fields: ReadonlyMap<string, string>,
  lat: number,
  lon: number,
): FlightFrame | undefined {
  const aircraft = fields.get('aircraft');
  if (!isAircraft(aircraft)) return;
  const altM = readAltitude(fields, aircraft);
  const headingDeg = scalar(fields.get('hdg'), 0, 360);
  const shotId = scalar(fields.get('shot'), 1, 99);
  const mode = shotId && CAMERA_MODE_BY_SHOT[shotId];
  const weatherId = fields.get('weather');
  const weather = WEATHER_OPTIONS.find((option) => option.id === weatherId)?.id;
  const cloudCoverage = scalar(fields.get('cloud'), 0.05, 0.95);
  const sunElevation = scalar(fields.get('sunEl'), SOLAR_MIN_DEG, SOLAR_MAX_DEG);
  const sunAzimuth = scalar(fields.get('sunAz'), 0, 360);
  if (
    altM === undefined ||
    headingDeg === undefined ||
    !shotId ||
    !mode ||
    !supportsCamera(aircraft, mode) ||
    !weather ||
    !cloudCoverage ||
    sunElevation === undefined ||
    sunAzimuth === undefined
  )
    return;
  const livery = fields.get('livery');
  if (livery !== undefined && !isLiveryChoice(aircraft, livery)) return;
  const rider = fields.get('rider') === '-' ? null : fields.get('rider');
  if (rider !== undefined && !isRiderChoice(aircraft, rider)) return;
  const view = parseView(fields, shotId);
  if (view === null) return;
  return {
    lat,
    lon,
    altM,
    headingDeg,
    aircraft,
    ...(rider !== undefined && { rider }),
    ...(livery !== undefined && { livery }),
    shotId,
    weather,
    cloudCoverage,
    sunElevation,
    sunAzimuth,
    locationLabel: formatLatLon(lat, lon, 5),
    locationTag: 'WGS84',
    ...(view && { view }),
  };
}

export function decodeFlightCode(code: string): Flyby | undefined {
  if (!code.startsWith(FLIGHT_CODE_PREFIX) || code.length > MAX_FLIGHT_CODE_LENGTH) return;
  const fields = new Map<string, string>();
  for (const token of code.slice(FLIGHT_CODE_PREFIX.length).split(separator)) {
    const match = pair.exec(token);
    if (!match || fields.has(match[1]!)) return;
    fields.set(match[1]!, match[2]!);
  }
  if (fields.get('version') !== version) return;

  const hasView = viewKeys.some((key) => fields.has(key));
  const id = fields.get('landmark');
  if (id) {
    if (hasView || fields.has('lat') || fields.has('lon')) return;
    const site = findLandmarkById(id);
    return site ? { kind: 'place', place: landmarkToLocationResult(site) } : undefined;
  }
  const lat = scalar(fields.get('lat'), -85, 85);
  const lon = scalar(fields.get('lon'), -180, 180);
  if (lat === undefined || lon === undefined) return;
  if (hasView) {
    const frame = readFrame(fields, lat, lon);
    return frame ? { kind: 'view', frame } : undefined;
  }
  return {
    kind: 'place',
    place: coordinatePlace({ lat, lon, formatted: formatLatLon(lat, lon), polarClamped: false }),
  };
}
