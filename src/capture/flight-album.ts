import { albumImage, albumTransaction, storePhoto } from '@/platform/storage/album';
import { describeFrame, restoreFrame, type FlightFrame } from '@/navigation/flight-frame';
import { CHASE_PAN_LIMIT } from '@/config/camera-profiles';
import { CAMERA_MODE_BY_SHOT, CAMERA_SHOTS } from '@/config/constants';
import {
  isAircraft,
  isLiveryChoice,
  isRiderChoice,
  resolveRider,
  ridersEnabled,
} from '@/config/fleet.catalog';
import { isPluginIdentifier } from '@/plugins/registry';
import { WEATHER_OPTIONS } from '@/config/weather.presets';
import { isRecord } from '@/platform/records';
import type { FlightSettings, FlightRuntime } from '@/contracts';

export interface Photo extends FlightFrame {
  id: string;
  captured: number;
  width: number;
  height: number;
  thumbnail: Blob;
}

function dimension(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function validView(value: unknown, shotId: unknown) {
  if (value === undefined) return true;
  if (!isRecord(value)) return false;
  const { yaw, pitch, zoom, pan, target } = value;
  if (typeof zoom !== 'number' || zoom <= 0 || ![yaw, pitch, zoom].every(Number.isFinite))
    return false;
  if (
    pan !== undefined &&
    (typeof shotId !== 'number' ||
      CAMERA_MODE_BY_SHOT[shotId] !== 'chase' ||
      !isRecord(pan) ||
      ![pan['x'], pan['y']].every((v) => typeof v === 'number' && Math.abs(v) <= CHASE_PAN_LIMIT))
  )
    return false;
  if (target === undefined) return true;
  if (!isRecord(target)) return false;
  const { x, z, fov, elevation = 0 } = target;
  return (
    typeof fov === 'number' && fov > 0 && fov < 180 && [x, z, elevation].every(Number.isFinite)
  );
}

function isPhoto(value: unknown): value is Photo {
  if (!isRecord(value)) return false;
  const {
    id,
    locationLabel,
    locationTag,
    aircraft,
    weather,
    shotId,
    view,
    thumbnail,
    captured,
    width,
    height,
    lat,
    lon,
    altM,
    headingDeg,
    sunElevation,
    sunAzimuth,
    cloudCoverage,
  } = value;
  return (
    typeof id === 'string' &&
    typeof locationLabel === 'string' &&
    typeof locationTag === 'string' &&
    thumbnail instanceof Blob &&
    isAircraft(aircraft) &&
    (value['livery'] === undefined || isLiveryChoice(aircraft, value['livery'])) &&
    (value['rider'] === undefined || isRiderChoice(aircraft, value['rider'])) &&
    WEATHER_OPTIONS.some((option) => option.id === weather) &&
    CAMERA_SHOTS.some((shot) => shot.id === shotId) &&
    typeof captured === 'number' &&
    Number.isFinite(new Date(captured).getTime()) &&
    dimension(width) &&
    dimension(height) &&
    typeof lat === 'number' &&
    Math.abs(lat) <= 90 &&
    typeof lon === 'number' &&
    Math.abs(lon) <= 180 &&
    [altM, headingDeg, sunElevation, sunAzimuth, cloudCoverage].every(Number.isFinite) &&
    validView(view, shotId)
  );
}

function withAvailableOptions(row: unknown) {
  if (!isRecord(row)) return row;
  const { aircraft, rider, livery } = row;
  if (!isAircraft(aircraft)) return row;
  const result: Record<string, unknown> = { ...row, thumbnail: albumImage(row['thumbnail']) };
  if (isPluginIdentifier(rider) && ridersEnabled(aircraft))
    result['rider'] = resolveRider(aircraft, rider);
  if (isPluginIdentifier(livery) && !isLiveryChoice(aircraft, livery)) delete result['livery'];
  return result;
}

export async function listPhotos(): Promise<Photo[]> {
  const rows = await albumTransaction<unknown[]>(false, (store) => store.getAll());
  return rows
    .map(withAvailableOptions)
    .filter(isPhoto)
    .toSorted((a, b) => b.captured - a.captured);
}
export async function readOriginal(id: string) {
  const image = await albumTransaction<unknown>(false, (_, originals) => originals.get(id));
  const blob = albumImage(image);
  if (!blob) throw new Error('Photograph no longer available');
  return blob;
}
export async function removePhoto(id: string) {
  return albumTransaction(true, (photos, originals) => {
    originals.delete(id);
    return photos.delete(id);
  });
}

export function downloadPhoto(data: Blob, captured: number) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data);
  const suffix = data.type === 'image/jpeg' ? ' Collage.jpg' : '.png';
  a.download = 'Tailfin ' + new Date(captured).toISOString().replace(/[:.]/g, '-') + suffix;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function contactSheetImage(data: Blob) {
  const bitmap = await createImageBitmap(data);
  const { width, height } = bitmap;
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 560 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  try {
    const c = canvas.getContext('2d');
    if (!c) throw new Error('Thumbnail not available');
    c.imageSmoothingQuality = 'high';
    c.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
  const thumbnail = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Encoding failed'))),
      'image/webp',
      0.84,
    ),
  );
  return { width, height, thumbnail };
}

export async function photograph(
  handle: Pick<
    FlightRuntime,
    'getTelemetry' | 'getView' | 'capturePhoto' | 'getRider' | 'getLivery'
  >,
  params: FlightSettings,
) {
  const meta = {
    captured: Date.now(),
    ...describeFrame(
      params,
      handle.getTelemetry(),
      handle.getRider(params.aircraft),
      handle.getLivery(params.aircraft),
    ),
    view: handle.getView(),
  };
  const data = await handle.capturePhoto();
  try {
    const preview = await contactSheetImage(data);
    const random = crypto.getRandomValues(new Uint32Array(2));
    const id = meta.captured + '-' + random.join('-');
    const photo: Photo = { ...meta, ...preview, id };
    await storePhoto(photo, data);
    return photo;
  } catch {
    downloadPhoto(data, meta.captured);
    return null;
  }
}

export const revisitPhoto = restoreFrame;
