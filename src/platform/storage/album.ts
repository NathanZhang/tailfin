import { isRecord } from '../records';
import { storageCatalog } from './catalog';

const store = storageCatalog.album;

interface BufferedImage {
  bytes: ArrayBuffer;
  type: string;
}

function isBufferedImage(value: unknown): value is BufferedImage {
  return (
    isRecord(value) &&
    value['bytes'] instanceof ArrayBuffer &&
    (value['type'] === 'image/png' ||
      value['type'] === 'image/webp' ||
      value['type'] === 'image/jpeg')
  );
}

export function albumImage(value: unknown) {
  if (value instanceof Blob) return value;
  if (isBufferedImage(value)) return new Blob([value.bytes], { type: value.type });
  return undefined;
}

export function albumImageSize(value: unknown) {
  if (value instanceof Blob) return value.size;
  if (isBufferedImage(value)) return value.bytes.byteLength;
  return undefined;
}

async function bufferImage(image: Blob): Promise<BufferedImage> {
  return { type: image.type, bytes: await image.arrayBuffer() };
}

export async function storePhoto(photo: { id: string; thumbnail: Blob }, data: Blob) {
  const write = (original: Blob | BufferedImage, thumbnail: Blob | BufferedImage) =>
    albumTransaction(true, (photos, originals) => {
      originals.add(original, photo.id);
      return photos.add({ ...photo, thumbnail });
    });
  try {
    await write(data, photo.thumbnail);
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'UnknownError')) throw error;
    const [original, thumbnail] = await Promise.all([
      bufferImage(data),
      bufferImage(photo.thumbnail),
    ]);
    await write(original, thumbnail);
  }
}

async function openAlbum(): Promise<IDBDatabase> {
  const { legacy, name, version } = store;
  const databases = await indexedDB.databases?.().catch(() => []);
  const album = databases?.some((db) => db.name === legacy) ? legacy : name;
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(album, version);
    req.addEventListener('upgradeneeded', () => {
      req.result.createObjectStore(store.metadata, { keyPath: 'id' });
      req.result.createObjectStore(store.originals);
    });
    let blocked = false;
    req.addEventListener('error', () => reject(req.error ?? new Error('Could not open album')));
    req.addEventListener('blocked', () => {
      blocked = true;
      reject(new Error('Album is busy'));
    });
    req.addEventListener('success', () => (blocked ? req.result.close() : resolve(req.result)));
  });
}

export async function albumTransaction<T>(
  write: boolean,
  run: (photos: IDBObjectStore, originals: IDBObjectStore) => IDBRequest<T>,
) {
  const db = await openAlbum();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(
        [store.metadata, store.originals],
        write ? 'readwrite' : 'readonly',
      );
      tx.addEventListener('abort', () =>
        reject(tx.error ?? new Error('Album transaction aborted')),
      );
      let result: IDBRequest<T>;
      try {
        result = run(tx.objectStore(store.metadata), tx.objectStore(store.originals));
      } catch (error) {
        tx.abort();
        reject(error instanceof Error ? error : new Error('Album write failed', { cause: error }));
        return;
      }
      tx.addEventListener('complete', () => resolve(result.result));
    });
  } finally {
    db.close();
  }
}
