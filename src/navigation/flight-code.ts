import { CAMERA_MODE_BY_SHOT } from '@/config/constants';
import { FLEET, supportsCamera } from '@/config/fleet.catalog';
import { SOLAR_MAX_DEG, SOLAR_MIN_DEG, WEATHER_OPTIONS } from '@/config/weather.presets';
import type { AircraftId, FlightView } from '@/contracts';
import {
  ALTITUDE_MAX_M,
  ALTITUDE_MIN_M,
  HARD_TERRAIN_FLOOR_M,
  MANUAL_CEILING_M,
  clamp,
} from '@/simulation/flight-atmosphere';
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
const separator = ';';
const pair = /^([a-z][a-zA-Z0-9]*)=([a-zA-Z0-9._-]+(?:,[a-zA-Z0-9._-]+)*)$/;
const decimal = /^-?\d{1,9}(?:\.\d{1,8})?$/;
const fixed = (number: number, digits: number) => Number(number.toFixed(digits));

function angle(degrees: number) {
  const rounded = fixed(degrees, 2) % 360;
  return fixed(rounded < 0 ? rounded + 360 : rounded, 2);
}

/** Only public framing data belongs here. Captions, names and picture metadata stay local. */
function frameFields(frame: FlightFrame) {
  const { view, shotId } = frame;
  const subject = view?.target;
  const includeSubject =
    subject && (shotId === 6 || shotId === 7) && Math.hypot(subject.x, subject.z) <= 250_000;
  // Earlier v1 readers only accept alt in the selector's range and ignore unknown fields.
  const minimum = frame.aircraft === 'f-35b' ? 0 : HARD_TERRAIN_FLOOR_M;
  const actualAlt = clamp(Math.round(frame.altM), minimum, MANUAL_CEILING_M);
  const alt = clamp(actualAlt, ALTITUDE_MIN_M, ALTITUDE_MAX_M);
  return {
    alt,
    ...(alt !== actualAlt && { actualAlt }),
    hdg: angle(frame.headingDeg),
    aircraft: frame.aircraft,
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
const subjectKeys = ['targetX', 'targetZ', 'fov', 'elev'] as const;
const viewKeys = [
  'alt',
  'actualAlt',
  'hdg',
  'aircraft',
  'shot',
  'weather',
  'cloud',
  'sunEl',
  'sunAz',
  ...orbitKeys,
  ...subjectKeys,
] satisfies (keyof ReturnType<typeof frameFields>)[];

/** An absent orbit is valid. A partial orbit or subject invalidates the whole view. */
function parseView(
  fields: ReadonlyMap<string, string>,
  shot: number,
): FlightView | null | undefined {
  const hasSubject = subjectKeys.some((key) => fields.has(key));
  if (!hasSubject && !orbitKeys.some((key) => fields.has(key))) return;
  const yaw = scalar(fields.get('yaw'), -3.142, 3.142);
  const pitch = scalar(fields.get('pitch'), -1.571, 1.571);
  const framing = shot === 6 || shot === 7;
  const zoom = scalar(fields.get('zoom'), framing ? 0.05 : 0.62, framing ? 19 : 2.15);
  if (yaw === undefined || pitch === undefined || zoom === undefined) return null;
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

function isAircraft(id: string | undefined): id is AircraftId {
  return !!id && Object.hasOwn(FLEET, id);
}

function readAltitude(fields: ReadonlyMap<string, string>) {
  const alt = scalar(fields.get('alt'), ALTITUDE_MIN_M, ALTITUDE_MAX_M);
  if (!fields.has('actualAlt')) return alt;
  const minimum = fields.get('aircraft') === 'f-35b' ? 0 : HARD_TERRAIN_FLOOR_M;
  const actual = scalar(fields.get('actualAlt'), minimum, MANUAL_CEILING_M);
  if (
    actual === undefined ||
    actual === alt ||
    clamp(actual, ALTITUDE_MIN_M, ALTITUDE_MAX_M) !== alt
  )
    return;
  return actual;
}

function readFrame(
  fields: ReadonlyMap<string, string>,
  lat: number,
  lon: number,
): FlightFrame | undefined {
  const altM = readAltitude(fields);
  const headingDeg = scalar(fields.get('hdg'), 0, 360);
  const aircraft = fields.get('aircraft');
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
    !isAircraft(aircraft) ||
    !shotId ||
    !mode ||
    !supportsCamera(aircraft, mode) ||
    !weather ||
    !cloudCoverage ||
    sunElevation === undefined ||
    sunAzimuth === undefined
  )
    return;
  const view = parseView(fields, shotId);
  if (view === null) return;
  return {
    lat,
    lon,
    altM,
    headingDeg,
    aircraft,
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

  // Never turn an incomplete view into a different flight to the same coordinates.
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
