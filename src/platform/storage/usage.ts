import { FLEET } from '@/config/fleet.catalog';
import type { AircraftId } from '@/contracts';
import { isRecord } from '../records';
import { storageCatalog } from './catalog';
import { estimatedBytes, forget } from './json-slot';
import { preferences } from './preferences';
import { albumImageSize, albumTransaction } from './album';
import { mapCache } from './tiles';

export interface Usage {
  bytes: number;
  count: number;
}

export function preferenceUsage() {
  const { recent, finish, rider, ...standard } = storageCatalog.settings;
  const slots = [
    ...Object.values(standard),
    ...(Object.keys(FLEET) as AircraftId[]).flatMap((id) => [finish(id), rider(id)]),
  ];
  return {
    settings: estimatedBytes(slots),
    recent: estimatedBytes([recent]),
    visits: preferences.recent.read().length,
  };
}

async function albumUsage(signal: AbortSignal): Promise<Usage | null> {
  const result = { count: 0, bytes: 0 };
  try {
    await albumTransaction(false, (photos, originals) => {
      function scan(store: IDBObjectStore) {
        const request = store.openCursor();
        request.addEventListener('success', () => {
          const cursor = request.result;
          if (!cursor || signal.aborted) return;
          const value: unknown = cursor.value;
          const size = albumImageSize(value);
          if (size !== undefined) {
            result.bytes += size;
            result.count++;
          } else if (isRecord(value)) {
            result.bytes += albumImageSize(value['thumbnail']) ?? 0;
          }
          cursor.continue();
        });
        return request;
      }
      scan(photos);
      return scan(originals);
    });
    return signal.aborted ? null : result;
  } catch {
    return null;
  }
}

export const deviceStorage = {
  settings: preferenceUsage,
  album: albumUsage,
  tiles: (signal: AbortSignal) => mapCache.usage(signal),
  clearTiles: () => mapCache.clear(),
  clearRecent: () => forget(storageCatalog.settings.recent),
};
