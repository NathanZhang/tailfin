import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { assert, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_FLIGHT_SETTINGS } from '@/config/constants';
import { createInitialTelemetry } from '@/simulation/flight-atmosphere';
import {
  listPhotos,
  photograph,
  readOriginal,
  removePhoto,
  revisitPhoto,
} from '@/capture/flight-album';
import { exportCollage } from '@/capture/photo-layout';

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function resultOf<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.addEventListener('success', () => resolve(request.result));
    request.addEventListener('error', () =>
      reject(request.error ?? new Error('Album request failed')),
    );
  });
}

function camera() {
  const close = vi.fn<() => void>();
  const draw = vi.fn<CanvasRenderingContext2D['drawImage']>();
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ drawImage: draw }),
    toBlob: vi.fn<HTMLCanvasElement['toBlob']>((send, type = 'image/png') =>
      send(new Blob(['encoded'], { type })),
    ),
  };
  const link = { href: '', download: '', click: vi.fn<() => void>() };
  vi.stubGlobal('document', { createElement: (tag: string) => (tag === 'a' ? link : canvas) });
  vi.stubGlobal('window', { setTimeout });
  vi.stubGlobal('createImageBitmap', async () => ({ width: 3840, height: 2160, close }));
  const telemetry = createInitialTelemetry('swiss-alps', 0.8);
  const view = { yaw: 0.1, pitch: 0.6, zoom: 0.9, target: { x: 9, z: 10, fov: 42 } };
  const handle = {
    getView: () => view,
    getTelemetry: () => telemetry,
    capturePhoto: async () => new Blob(['raw flight'], { type: 'image/png' }),
  };
  const capture = () => photograph(handle, DEFAULT_FLIGHT_SETTINGS);
  return { close, draw, canvas, link, view, telemetry, capture };
}

describe('Local flight album', () => {
  it('saves the original, a separate thumbnail and the shutter-time position atomically', async () => {
    const { capture, telemetry, canvas, close } = camera();
    const latitude = telemetry.lat;
    vi.spyOn(Date, 'now').mockReturnValue(10_000);
    const pending = capture();
    telemetry.lat = 42;
    const first = await pending;
    expect(first).toMatchObject({
      lat: latitude,
      width: 3840,
      height: 2160,
      aircraft: DEFAULT_FLIGHT_SETTINGS.aircraft,
    });
    expect(first?.thumbnail.type).toBe('image/webp');
    expect(canvas).toMatchObject({ width: 560, height: 315 });
    expect(close).toHaveBeenCalledOnce();
    vi.spyOn(Date, 'now').mockReturnValue(20_000);
    const second = await capture();
    expect((await listPhotos()).map((p) => p.id)).toEqual([second!.id, first!.id]);
    expect(await (await readOriginal(first!.id)).text()).toBe('raw flight');
    await removePhoto(first!.id);
    await expect(readOriginal(first!.id)).rejects.toThrow('Photograph no longer available');
    expect((await listPhotos()).map((p) => p.id)).toEqual([second!.id]);
  });
  it('keeps using an existing legacy album on the same origin', async () => {
    const { capture } = camera();
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('skyborne-atlas-photos', 1);
      request.addEventListener('upgradeneeded', () => {
        const photos = request.result.createObjectStore('photos', { keyPath: 'id' });
        photos.add({ id: 'broken', aircraft: 'unknown', locationLabel: 42 });
        request.result.createObjectStore('originals');
      });
      request.addEventListener('error', () =>
        reject(request.error ?? new Error('Could not open legacy album')),
      );
      request.addEventListener('success', () => {
        request.result.close();
        resolve();
      });
    });
    const photo = await capture();
    expect(photo).toBeTruthy();
    expect((await indexedDB.databases()).map((entry) => entry.name)).toEqual([
      'skyborne-atlas-photos',
    ]);
    expect((await listPhotos()).map((p) => p.id)).toEqual([photo!.id]);
  });
  it('isolates unusable dates, coordinates, image sizes and views without deleting legacy records', async () => {
    const { capture, view } = camera();
    const photo = await capture();
    assert(photo);
    const invalid = [
      { captured: Number.MAX_VALUE },
      { width: 0 },
      { height: 0.5 },
      { lat: -91 },
      { lon: 181 },
      { shotId: -1 },
      { aircraft: 'constructor' },
      { weather: null },
      { thumbnail: null },
      { view: false },
      { view: { ...view, pitch: Infinity } },
      { view: { ...view, zoom: 0 } },
      { view: { ...view, target: 'invalid' } },
      { view: { ...view, target: { ...view.target, fov: 180 } } },
      { view: { ...view, target: { ...view.target, elevation: null } } },
    ];
    const db = await resultOf(indexedDB.open('tailfin-photos'));
    try {
      const tx = db.transaction('photos', 'readwrite');
      const store = tx.objectStore('photos');
      for (const [i, fields] of invalid.entries())
        store.add({ ...photo, ...fields, id: 'invalid-' + i });
      store.add({ ...photo, view: undefined, captured: 1, id: 'legacy' });
      store.add({ ...photo, view: { ...view, target: undefined }, captured: 2, id: 'orbit' });
      await new Promise<void>((resolve, reject) => {
        tx.addEventListener('complete', () => resolve());
        tx.addEventListener('abort', () => reject(tx.error ?? new Error('Insert failed')));
      });
      expect((await listPhotos()).map((p) => p.id)).toEqual([photo.id, 'orbit', 'legacy']);
      const count = db.transaction('photos').objectStore('photos').count();
      expect(await resultOf(count)).toBe(invalid.length + 3);
    } finally {
      db.close();
    }
  });

  it('rolls back an interrupted write and offers a local download when storage is full', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const { capture, link } = camera();
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const write = IDBObjectStore.prototype.add;
    const add = vi.spyOn(IDBObjectStore.prototype, 'add');
    add.mockImplementationOnce(write).mockImplementationOnce(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    await expect(capture()).resolves.toBeNull();
    expect(link.click).toHaveBeenCalledOnce();
    expect(link.download).toMatch(/^Tailfin .*\.png$/);
    expect(link.href).toMatch(/^blob:/);
    expect(await listPhotos()).toEqual([]);
    const storedId = add.mock.calls[0]?.[1];
    assert(typeof storedId === 'string');
    await expect(readOriginal(storedId)).rejects.toThrow('Photograph no longer available');
    vi.advanceTimersByTime(5000);
    expect(revoke).toHaveBeenCalledWith(link.href);
  });
  it('restores the aircraft before applying the saved view, weather and sun angles', async () => {
    const { capture, view, telemetry } = camera();
    const photo = await capture();
    type Controls = Parameters<typeof revisitPhoto>[0];
    let aircraft: Parameters<Controls['setAircraft']>[0] = 'a350-1000';
    const actions = {
      getMetrics: () => ({ aircraft }),
      setAircraft: vi.fn<Controls['setAircraft']>(async (id) => {
        aircraft = id;
      }),
      setShot: vi.fn<Controls['setShot']>(),
      teleportToLocation: vi.fn<Controls['teleportToLocation']>(),
      setCloudCoverage: vi.fn<Controls['setCloudCoverage']>(),
      setWeather: vi.fn<Controls['setWeather']>(),
      setTimeOfDay: vi.fn<Controls['setTimeOfDay']>(),
    };
    await revisitPhoto(actions, photo!);
    expect(actions.setAircraft).toHaveBeenCalledExactlyOnceWith(photo!.aircraft);
    expect(actions.setAircraft).toHaveBeenCalledBefore(actions.setShot);
    expect(actions.setShot).toHaveBeenCalledExactlyOnceWith(1);
    expect(actions.teleportToLocation).toHaveBeenCalledWith(
      expect.objectContaining({
        view,
        lat: telemetry.lat,
        lon: telemetry.lon,
        headingDeg: telemetry.headingDeg,
        label: telemetry.locationLabel,
      }),
    );
    expect(actions.setWeather).toHaveBeenCalledWith(photo!.weather);
    expect(actions.setCloudCoverage).toHaveBeenCalledWith(photo!.cloudCoverage);
    expect(actions.setTimeOfDay).toHaveBeenCalledWith(photo!.sunElevation, photo!.sunAzimuth);
  });
  it('exports four frames in reading order and releases every decoded image on encoder failure', async () => {
    const { capture, draw, close, canvas } = camera();
    for (let i = 0; i < 4; i++) await capture();
    const photos = await listPhotos();
    await expect(exportCollage(photos.slice(0, 3), 4)).rejects.toThrow('Choose four photographs');
    draw.mockClear();
    close.mockClear();
    const grid = await exportCollage(photos, 4);
    expect(grid.type).toBe('image/jpeg');
    expect(draw.mock.calls.map((args) => args.slice(-4))).toEqual([
      [0, 0, 1920, 1080],
      [1920, 0, 1920, 1080],
      [0, 1080, 1920, 1080],
      [1920, 1080, 1920, 1080],
    ]);
    expect(close).toHaveBeenCalledTimes(4);
    expect(canvas).toMatchObject({ width: 1, height: 1 });
    canvas.toBlob.mockImplementationOnce((cb) => cb(null));
    await expect(exportCollage(photos, 8)).rejects.toThrow('Encoder unavailable');
    expect(close).toHaveBeenCalledTimes(8);
    expect(canvas).toMatchObject({ width: 1, height: 1 });
  });
});
