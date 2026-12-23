import { readOriginal, type Photo } from './flight-album';

export function placePhoto(photos: readonly Photo[], index: number, choice: Photo) {
  const next = photos.slice();
  const from = photos.findIndex((photo) => photo.id === choice.id);
  if (from >= 0) next[from] = photos[index]!;
  next[index] = choice;
  return next;
}

export function cropFrame(w: number, h: number) {
  const width = Math.min(w, h * (16 / 9));
  const height = Math.min(h, w * (9 / 16));
  return { x: (w - width) / 2, y: (h - height) / 2, width, height };
}

export async function exportCollage(photos: readonly Photo[], resolution: 4 | 8) {
  if (photos.length !== 4) throw new Error('Choose four photographs');
  const w = resolution * 480;
  const h = resolution * 270;
  const canvas = document.createElement('canvas');
  canvas.width = w * 2;
  canvas.height = h * 2;
  try {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Image export not available');
    ctx.imageSmoothingQuality = 'high';
    for (const [index, photo] of photos.entries()) {
      const bitmap = await createImageBitmap(await readOriginal(photo.id));
      try {
        const { x, y, width, height } = cropFrame(bitmap.width, bitmap.height);
        ctx.drawImage(
          bitmap,
          x,
          y,
          width,
          height,
          (index % 2) * w,
          Math.floor(index / 2) * h,
          w,
          h,
        );
      } finally {
        bitmap.close();
      }
    }
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) =>
          blob?.type === 'image/jpeg' ? resolve(blob) : reject(new Error('Encoder unavailable')),
        'image/jpeg',
        0.95,
      ),
    );
  } finally {
    canvas.width = canvas.height = 1;
  }
}
