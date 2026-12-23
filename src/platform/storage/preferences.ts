import { resolveRider } from '@/config/fleet.catalog';
import { isQualityMode, type QualityMode } from '@engine/core/flight-quality';
import { DEFAULT_FLIGHT_SETTINGS } from '@/config/constants';
import type { AircraftId, FlightSettings, TurnResponse } from '@/contracts';
import { readFinish } from '@/aircraft/finish';
import { findLandmarkById, type GlobalLocationResult } from '@/navigation';
import { asList, isRecord } from '../records';
import { storageCatalog } from './catalog';
import { jsonSlot } from './json-slot';

function placesFrom(raw: unknown): GlobalLocationResult[] {
  const places: GlobalLocationResult[] = [];
  for (const entry of asList(raw)) {
    if (!isRecord(entry)) continue;
    const { id, name, region, lat, lon, headingDeg, recommendedAltM, source, icao, subtitle } =
      entry;
    if (
      typeof id !== 'string' ||
      !id ||
      typeof name !== 'string' ||
      !name ||
      typeof region !== 'string' ||
      typeof lat !== 'number' ||
      Math.abs(lat) > 90 ||
      typeof lon !== 'number' ||
      Math.abs(lon) > 180 ||
      typeof headingDeg !== 'number' ||
      typeof recommendedAltM !== 'number' ||
      ![lat, lon, headingDeg, recommendedAltM].every(Number.isFinite)
    )
      continue;
    const site = findLandmarkById(id);
    places.push({
      id,
      name,
      region,
      lat,
      lon,
      headingDeg,
      recommendedAltM,
      source: site
        ? 'landmark'
        : source === 'photon' || source === 'nominatim'
          ? source
          : 'coordinate',
      ...(site && { category: site.category }),
      ...(typeof icao === 'string' && { icao }),
      ...(typeof subtitle === 'string' && { subtitle }),
    });
  }
  return places;
}

const { settings } = storageCatalog;
export const preferences = {
  language: jsonSlot(settings.language, (value) => (typeof value === 'string' ? value : 'auto')),
  quality: jsonSlot<QualityMode>(settings.quality, (mode) => (isQualityMode(mode) ? mode : 'auto')),
  reduceFlashes: jsonSlot(settings.reduceFlashes, (value) =>
    typeof value === 'boolean'
      ? value
      : (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false),
  ),
  turnResponse: jsonSlot<TurnResponse>(settings.turnResponse, (value) =>
    value === 'gentle' || value === 'standard' || value === 'quick'
      ? value
      : DEFAULT_FLIGHT_SETTINGS.turnResponse,
  ),
  actionCamera: jsonSlot(settings.actionCamera, (value) =>
    typeof value === 'boolean'
      ? value
      : !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  ),
  autoLevel: jsonSlot(settings.autoLevel, (value) =>
    typeof value === 'boolean' ? value : DEFAULT_FLIGHT_SETTINGS.autoLevel,
  ),
  handling: jsonSlot<FlightSettings['handling']>(settings.handling, (value) =>
    value === 'assisted' || value === 'advanced' ? value : DEFAULT_FLIGHT_SETTINGS.handling,
  ),
  saved: jsonSlot(settings.saved, placesFrom),
  recent: jsonSlot(settings.recent, (raw) => placesFrom(raw).slice(0, storageCatalog.recentLimit)),
  rider: (id: AircraftId) =>
    jsonSlot(settings.rider(id), (value) => ({
      rider: resolveRider(id, isRecord(value) ? value['rider'] : undefined),
    })),
  finish: (id: AircraftId) => jsonSlot(settings.finish(id), (raw) => readFinish(id, raw)),
};

export function rememberDestination(place: GlobalLocationResult) {
  return preferences.recent.write([
    place,
    ...preferences.recent.read().filter((p) => p.id !== place.id),
  ]);
}
