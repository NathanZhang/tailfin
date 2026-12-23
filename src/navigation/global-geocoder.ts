import { asList, isRecord } from '@/platform/records';
import { countryName, searchLocalLandmarks } from './landmark-search';
import {
  GLOBAL_LANDMARKS,
  type GlobalLandmark,
  type LandmarkCategory,
} from './global-landmarks.catalog';

export interface ParsedCoordinate {
  readonly lat: number;
  readonly lon: number;
  readonly polarClamped: boolean;
  readonly formatted: string;
}

export type GlobalLocationSource = 'coordinate' | 'landmark' | 'photon' | 'nominatim';

export interface GlobalLocationResult {
  readonly id: string;
  readonly name: string;
  readonly region: string;
  readonly icao?: string;
  readonly category?: LandmarkCategory;
  readonly lat: number;
  readonly lon: number;
  readonly headingDeg: number;
  readonly recommendedAltM: number;
  readonly source: GlobalLocationSource;
  readonly subtitle?: string;
}

const EARTH_RADIUS_KM = 6371.0088;
const MAX_WEB_MERCATOR_LAT = 85;
const DEDUP_PROXIMITY_KM = 5;
const REMOTE_TIMEOUT_MS = 4500;
const DEFAULT_GEOCODED_ALT_M = 6000;
const DEFAULT_GEOCODED_HEADING_DEG = 335;

export function formatLatLon(lat: number, lon: number, decimals = 3): string {
  const latHem = lat >= 0 ? 'N' : 'S';
  const lonHem = lon >= 0 ? 'E' : 'W';
  const absLat = Math.abs(lat)
    .toFixed(decimals)
    .padStart(decimals + 3, '0');
  const absLon = Math.abs(lon)
    .toFixed(decimals)
    .padStart(decimals + 4, '0');
  return `${absLat}°${latHem} ${absLon}°${lonHem}`;
}

export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const rLat1 = lat1 * toRad;
  const rLat2 = lat2 * toRad;
  const sinLat = Math.sin(dLat * 0.5);
  const sinLon = Math.sin(dLon * 0.5);
  const a = sinLat * sinLat + Math.cos(rLat1) * Math.cos(rLat2) * sinLon * sinLon;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

function finalizeCoordinate(rawLat: number, rawLon: number): ParsedCoordinate | null {
  if (!Number.isFinite(rawLat) || !Number.isFinite(rawLon)) return null;
  if (Math.abs(rawLat) > 90 || Math.abs(rawLon) > 180) return null;
  const polarClamped = Math.abs(rawLat) > MAX_WEB_MERCATOR_LAT;
  const lat = polarClamped ? Math.sign(rawLat) * MAX_WEB_MERCATOR_LAT : rawLat;
  const lon = rawLon;
  return {
    lat,
    lon,
    polarClamped,
    formatted: formatLatLon(lat, lon),
  };
}

interface ParsedAxis {
  readonly value: number;
  readonly hemisphere: 'N' | 'S' | 'E' | 'W' | null;
}

const DMS_AXIS_RE =
  /^([NSEW])?\s*([+-]?\d{1,3})\s*[°º]\s*(\d{1,2}(?:\.\d+)?)\s*(?:['’′]\s*(?:(\d{1,2}(?:\.\d+)?)\s*["”″]?)?)?\s*([NSEW])?$/i;

const DEC_AXIS_RE = /^([NSEW])?\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*[°º]?\s*([NSEW])?$/i;

function parseSingleAxis(rawToken: string): ParsedAxis | null {
  const token = rawToken.trim();
  if (!token) return null;

  const dms = DMS_AXIS_RE.exec(token);
  if (dms) {
    const prefix = dms[1]?.toUpperCase() ?? null;
    const suffix = dms[5]?.toUpperCase() ?? null;
    if (prefix && suffix) return null;
    const hemisphere = (prefix ?? suffix) as ParsedAxis['hemisphere'];

    const degRaw = Number(dms[2]);
    const min = Number(dms[3]);
    const sec = dms[4] !== undefined ? Number(dms[4]) : 0;
    if (!Number.isFinite(degRaw) || !Number.isFinite(min) || !Number.isFinite(sec)) return null;
    if (min < 0 || min >= 60 || sec < 0 || sec >= 60) return null;

    const sign = dms[2]!.startsWith('-') ? -1 : 1;
    let value = sign * (Math.abs(degRaw) + min / 60 + sec / 3600);
    if (hemisphere === 'S' || hemisphere === 'W') value = -Math.abs(value);
    if (hemisphere === 'N' || hemisphere === 'E') value = Math.abs(value);
    return { value, hemisphere };
  }

  const dec = DEC_AXIS_RE.exec(token);
  if (!dec) return null;
  const prefix = dec[1]?.toUpperCase() ?? null;
  const suffix = dec[3]?.toUpperCase() ?? null;
  if (prefix && suffix) return null;
  const hemisphere = (prefix ?? suffix) as ParsedAxis['hemisphere'];

  const num = Number(dec[2]);
  if (!Number.isFinite(num)) return null;
  let value = num;
  if (hemisphere === 'S' || hemisphere === 'W') value = -Math.abs(value);
  if (hemisphere === 'N' || hemisphere === 'E') value = Math.abs(value);
  return { value, hemisphere };
}

function splitCoordinatePair(normalized: string): [string, string] | null {
  const byDelim = normalized
    .split(/\s*[,;/]\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (byDelim.length === 2) return [byDelim[0]!, byDelim[1]!];
  if (byDelim.length > 2) return null;

  const hemSplit = normalized.match(/^(.+?[NSEW])\s+(.+)$/i);
  if (hemSplit && hemSplit[1] && hemSplit[2]) {
    const first = hemSplit[1].trim();
    const second = hemSplit[2].trim();
    if (first.length > 1) return [first, second];
  }

  const leadHemSplit = normalized.match(/^([NSEW]\s*[^NSEW]+?)\s+([NSEW]\s*.+)$/i);
  if (leadHemSplit && leadHemSplit[1] && leadHemSplit[2]) {
    return [leadHemSplit[1].trim(), leadHemSplit[2].trim()];
  }

  const tokens = normalized.split(/\s+/).filter(Boolean);
  if (tokens.length === 2) return [tokens[0]!, tokens[1]!];
  return null;
}

export function parseCoordinates(input: string): ParsedCoordinate | null {
  const trimmed = input.trim().replace(/[！-～]/gu, (char) => char.normalize('NFKC'));
  if (trimmed.length < 3 || trimmed.length > 80) return null;

  const pair = splitCoordinatePair(trimmed);
  if (!pair) return null;

  const first = parseSingleAxis(pair[0]);
  const second = parseSingleAxis(pair[1]);
  if (!first || !second) return null;

  const h1 = first.hemisphere;
  const h2 = second.hemisphere;

  const isLatHem = (h: ParsedAxis['hemisphere']) => h === 'N' || h === 'S';
  const isLonHem = (h: ParsedAxis['hemisphere']) => h === 'E' || h === 'W';

  if (h1 && h2) {
    if (isLatHem(h1) && isLonHem(h2)) return finalizeCoordinate(first.value, second.value);
    if (isLonHem(h1) && isLatHem(h2)) return finalizeCoordinate(second.value, first.value);
    return null;
  }

  if (h1 && isLonHem(h1)) return null;
  if (h2 && isLatHem(h2)) return null;

  return finalizeCoordinate(first.value, second.value);
}

export function landmarkToLocationResult(landmark: GlobalLandmark): GlobalLocationResult {
  return {
    id: landmark.id,
    name: landmark.name,
    region: landmark.region,
    ...(landmark.icao && { icao: landmark.icao }),
    category: landmark.category,
    lat: landmark.lat,
    lon: landmark.lon,
    headingDeg: landmark.headingDeg,
    recommendedAltM: landmark.recommendedAltM,
    source: 'landmark',
    subtitle: [landmark.icao, countryName(landmark.region)].filter(Boolean).join(' · '),
  };
}

function createFetchSignal(callerSignal?: AbortSignal): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REMOTE_TIMEOUT_MS);

  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort();
    } else {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timeoutId);
      callerSignal?.removeEventListener('abort', onCallerAbort);
    },
  };
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function numeric(value: unknown): number {
  if (typeof value === 'number') return value;
  return text(value) ? Number(value) : Number.NaN;
}

function providerId(value: unknown, index: number) {
  const id = numeric(value);
  return Number.isSafeInteger(id) ? id : index;
}

async function fetchPhotonPlaces(
  query: string,
  callerSignal?: AbortSignal,
): Promise<GlobalLocationResult[]> {
  if (typeof fetch !== 'function' || callerSignal?.aborted) return [];
  const { signal, cleanup } = createFetchSignal(callerSignal);
  try {
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=6`;
    const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
    if (!res.ok) return [];
    const data: unknown = await res.json();
    if (!isRecord(data)) return [];
    const results: GlobalLocationResult[] = [];
    for (const [i, feature] of asList(data['features']).entries()) {
      if (!isRecord(feature)) continue;
      const geometry = feature['geometry'];
      const props = feature['properties'];
      if (!isRecord(geometry) || !isRecord(props)) continue;
      const [lon, lat] = asList(geometry['coordinates']);
      const name = text(props['name']);
      const parsed = finalizeCoordinate(numeric(lat), numeric(lon));
      if (!name || !parsed) continue;
      const country = text(props['country']);
      const region = (text(props['countrycode']) || country || 'INTL').toUpperCase().slice(0, 4);
      const subtitleParts = [text(props['city']), text(props['state']), country].filter(
        (v) => v && v !== name,
      );
      results.push({
        id: `photon-${providerId(props['osm_id'], i)}-${parsed.lat.toFixed(3)}-${parsed.lon.toFixed(3)}`,
        name,
        region,
        lat: parsed.lat,
        lon: parsed.lon,
        headingDeg: DEFAULT_GEOCODED_HEADING_DEG,
        recommendedAltM: DEFAULT_GEOCODED_ALT_M,
        source: 'photon',
        subtitle: subtitleParts.slice(0, 2).join(', ') || region,
      });
    }
    return results;
  } catch {
    return [];
  } finally {
    cleanup();
  }
}

async function fetchNominatimPlaces(
  query: string,
  callerSignal?: AbortSignal,
): Promise<GlobalLocationResult[]> {
  if (typeof fetch !== 'function' || callerSignal?.aborted) return [];
  const { signal, cleanup } = createFetchSignal(callerSignal);
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(query)}`;
    const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
    if (!res.ok) return [];
    const items: unknown = await res.json();
    const results: GlobalLocationResult[] = [];
    for (const [i, item] of asList(items).entries()) {
      if (!isRecord(item)) continue;
      const parsed = finalizeCoordinate(numeric(item['lat']), numeric(item['lon']));
      if (!parsed) continue;
      const parts = text(item['display_name'])
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      const name = text(item['name']) || parts[0] || parsed.formatted;
      const country = parts[parts.length - 1] ?? 'INTL';
      results.push({
        id: `nominatim-${providerId(item['place_id'], i)}-${parsed.lat.toFixed(3)}-${parsed.lon.toFixed(3)}`,
        name,
        region: country.slice(0, 12),
        lat: parsed.lat,
        lon: parsed.lon,
        headingDeg: DEFAULT_GEOCODED_HEADING_DEG,
        recommendedAltM: DEFAULT_GEOCODED_ALT_M,
        source: 'nominatim',
        subtitle: parts.slice(1, 3).join(', ') || country,
      });
    }
    return results;
  } catch {
    return [];
  } finally {
    cleanup();
  }
}

function appendDeduplicated(
  target: GlobalLocationResult[],
  incoming: readonly GlobalLocationResult[],
  limit: number,
): void {
  for (const candidate of incoming) {
    if (target.length >= limit) break;
    const isDuplicate = target.some(
      (existing) =>
        haversineDistanceKm(existing.lat, existing.lon, candidate.lat, candidate.lon) <
        DEDUP_PROXIMITY_KM,
    );
    if (!isDuplicate) target.push(candidate);
  }
}

const placeCache = new Map<string, GlobalLocationResult[]>();
let nextFallbackAt = 0;

export function coordinatePlace(parsedCoord: ParsedCoordinate): GlobalLocationResult {
  return {
    id: `coord-${parsedCoord.lat.toFixed(4)}-${parsedCoord.lon.toFixed(4)}`,
    name: parsedCoord.formatted,
    region: parsedCoord.polarClamped ? 'POLAR' : 'WGS84',
    lat: parsedCoord.lat,
    lon: parsedCoord.lon,
    headingDeg: DEFAULT_GEOCODED_HEADING_DEG,
    recommendedAltM: DEFAULT_GEOCODED_ALT_M,
    source: 'coordinate',
    subtitle: parsedCoord.polarClamped ? 'Clamped to ±85° Web Mercator' : 'Direct WGS-84 fix',
  };
}

export function isSharedInput(input: string) {
  const trimmed = input.trim();
  if (trimmed.startsWith('?')) return new URLSearchParams(trimmed).has('flight');
  return /^(?:tf\d*:|https?:\/\/|#flight=|#tailfin(?:\s|$))/i.test(trimmed);
}

export async function searchGlobalPlaces(
  query: string,
  signal?: AbortSignal,
  local = searchLocalLandmarks,
): Promise<GlobalLocationResult[]> {
  const trimmed = query.trim();
  if (isSharedInput(trimmed)) return [];
  if (!trimmed) {
    return GLOBAL_LANDMARKS.slice(0, 8).map(landmarkToLocationResult);
  }

  const results: GlobalLocationResult[] = [];
  const parsedCoord = parseCoordinates(trimmed);
  if (parsedCoord) {
    results.push(coordinatePlace(parsedCoord));
  }

  const localMatches = local(trimmed, 6).map(landmarkToLocationResult);
  appendDeduplicated(results, localMatches, 10);

  if (parsedCoord || trimmed.length < 2 || signal?.aborted) {
    return results;
  }

  const key = trimmed.toLowerCase();
  let remote = placeCache.get(key);
  if (!remote) {
    remote = await fetchPhotonPlaces(trimmed, signal);
    if (
      !remote.length &&
      !localMatches.length &&
      !signal?.aborted &&
      Date.now() >= nextFallbackAt
    ) {
      nextFallbackAt = Date.now() + 1000;
      remote = await fetchNominatimPlaces(trimmed, signal);
    }
    if (remote.length && !signal?.aborted) {
      if (placeCache.size >= 32) placeCache.delete(placeCache.keys().next().value!);
      placeCache.set(key, remote);
    }
  }
  appendDeduplicated(results, remote, 10);
  return results;
}
