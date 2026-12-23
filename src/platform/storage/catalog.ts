import type { AircraftId } from '@/contracts';

function setting(key: string) {
  return ['tailfin:' + key, 'skyborne-atlas:' + key] as const;
}

export const storageCatalog = {
  settings: {
    language: setting('language'),
    quality: setting('quality'),
    reduceFlashes: setting('reduce-flashes'),
    turnResponse: setting('turn-response'),
    autoLevel: setting('auto-level'),
    handling: setting('handling'),
    actionCamera: setting('action-camera'),
    saved: setting('saved'),
    recent: setting('recent'),
    rider: (id: AircraftId) => ['tailfin:rider:v1:' + id] as const,
    finish: (id: AircraftId) => ['tailfin:finish:v1:' + id] as const,
  },
  recentLimit: 24,
  album: {
    name: 'tailfin-photos',
    legacy: 'skyborne-atlas-photos',
    version: 1,
    metadata: 'photos',
    originals: 'originals',
  },
  tiles: {
    name: 'tailfin-earth-tiles-v1',
    maxEntries: 2400,
    pruneInterval: 64,
    retainFraction: 0.85,
    origin: 'https://tailfin-earth-cache.local',
  },
} as const;
