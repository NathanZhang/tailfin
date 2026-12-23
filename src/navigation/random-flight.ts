import { GLOBAL_LANDMARKS, type GlobalLandmark } from './global-landmarks.catalog';

export interface RandomFlight {
  readonly landmark: GlobalLandmark;
  readonly lat: number;
  readonly lon: number;
  readonly headingDeg: number;
  readonly recommendedAltM: number;
}

const MAX_LAT = 85;
const LAT_JITTER_DEG = 0.015;
const HEADING_JITTER_DEG = 25;

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function wrapHeadingDeg(deg: number): number {
  const wrapped = deg % 360;
  return wrapped < 0 ? wrapped + 360 : wrapped;
}

function wrapLonDeg(lon: number): number {
  let l = lon;
  while (l > 180) l -= 360;
  while (l < -180) l += 360;
  return l;
}

export function pickRandomFlight(
  excludeId?: string,
  rng: () => number = Math.random,
): RandomFlight {
  const candidates = excludeId
    ? GLOBAL_LANDMARKS.filter((entry) => entry.id !== excludeId)
    : GLOBAL_LANDMARKS;
  const pool = candidates.length > 0 ? candidates : GLOBAL_LANDMARKS;

  const index = Math.min(pool.length - 1, Math.floor(clamp(rng(), 0, 0.999999) * pool.length));
  const landmark = pool[index]!;

  const latOffset = (rng() * 2 - 1) * LAT_JITTER_DEG;
  const cosLat = Math.max(0.25, Math.cos((landmark.lat * Math.PI) / 180));
  const lonOffset = ((rng() * 2 - 1) * LAT_JITTER_DEG) / cosLat;
  const headingOffset = (rng() * 2 - 1) * HEADING_JITTER_DEG;

  const lat = clamp(landmark.lat + latOffset, -MAX_LAT, MAX_LAT);
  const lon = wrapLonDeg(landmark.lon + lonOffset);
  const headingDeg = wrapHeadingDeg(landmark.headingDeg + headingOffset);

  return {
    landmark,
    lat,
    lon,
    headingDeg,
    recommendedAltM: landmark.recommendedAltM,
  };
}
