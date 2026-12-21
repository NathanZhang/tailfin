import { DisposableBag } from '@engine/core/disposable';
import { Group, type WebGPURenderer } from 'three/webgpu';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_FLIGHT_SETTINGS } from '@/config/constants';
import type { AircraftId, FinishPreview, FlightDynamicsHandle, FlightTelemetry } from '@/contracts';
import type { Airframe, AircraftWeapons } from '@/aircraft/runtime';
import { createFleet } from '@/aircraft/fleet';
import { bindPaint } from '@/aircraft/flight-livery';
import { createInspection } from '@/aircraft/inspection';
import { loadAirframe } from '@/aircraft/registry';
import { factoryFinish } from '@/aircraft/finish';

vi.mock('@/aircraft/registry', () => ({ loadAirframe: vi.fn<typeof loadAirframe>() }));
vi.mock('@/aircraft/flight-livery', () => ({ bindPaint: vi.fn<typeof bindPaint>() }));
vi.mock('@/aircraft/inspection', () => ({ createInspection: vi.fn<typeof createInspection>() }));

const canvas = {
  toDataURL: () => 'data:image/webp;base64,AAAA',
} as unknown as HTMLCanvasElement;
const paint = vi.fn<ReturnType<typeof bindPaint>>();
const disposePreview = vi.fn<FinishPreview['dispose']>();
beforeEach(() => {
  vi.stubGlobal('document', { createElement: () => canvas });
  vi.mocked(bindPaint).mockReturnValue(paint);
  vi.mocked(createInspection).mockImplementation(() => ({
    dispose: disposePreview,
    paint: vi.fn<FinishPreview['paint']>(),
    orbit: vi.fn<FinishPreview['orbit']>(),
    zoom: vi.fn<FinishPreview['zoom']>(),
    pose: vi.fn<FinishPreview['pose']>(),
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

function makeFrame() {
  const root = new Group();
  return {
    root,
    exterior: root,
    rig: { surfaces: new Map() },
    activate: vi.fn<() => void>(),
    update: vi.fn<NonNullable<Airframe['update']>>(),
  };
}

function setup() {
  const disposables = new DisposableBag();
  const frames = new Map<AircraftId, ReturnType<typeof makeFrame>>();
  function frameFor(id: AircraftId) {
    const frame = frames.get(id) ?? makeFrame();
    frames.set(id, frame);
    return frame;
  }
  const disposed = vi.fn<(id: AircraftId) => void>();
  vi.mocked(loadAirframe).mockImplementation(async (id, bag, _env, progress) => {
    bag.add(() => disposed(id));
    progress?.(0.4);
    return { id, frame: frameFor(id) };
  });
  const params = { ...DEFAULT_FLIGHT_SETTINGS };
  const fleet = createFleet({
    disposables,
    renderer: {} as WebGPURenderer,
    params,
    sampleElevation: () => 0,
    sampleCloudDensity: () => 0,
    getSatelliteMapSource: () => null,
  });
  const flight = { attachAircraft: vi.fn<FlightDynamicsHandle['attachAircraft']>() };
  return {
    fleet,
    params,
    frames: { sr22t: frameFor('sr22t'), 'a350-1000': frameFor('a350-1000') },
    disposables,
    disposed,
    flight,
  };
}

function delay(id: AircraftId) {
  let resolve!: (value: Awaited<ReturnType<typeof loadAirframe>>) => void;
  let reject!: (error: Error) => void;
  vi.mocked(loadAirframe).mockImplementationOnce(
    () =>
      new Promise((accept, fail) => {
        resolve = accept;
        reject = fail;
      }),
  );
  return {
    complete: () => resolve({ id, frame: makeFrame() }),
    fail: () => reject(new Error('late failure')),
  };
}

describe('fleet selection', () => {
  it('renders the engine exhaust only for an active fighter in an exterior view', async () => {
    const { fleet, flight, params, disposables } = setup();
    try {
      expect(fleet.exhaustRoot).toBeNull();
      for (const id of ['f-35c', 'f-35b'] as const) {
        await fleet.select(id, flight);
        expect(fleet.exhaustRoot).toBe(fleet.group);
        params.cameraMode = 'cockpit';
        expect(fleet.exhaustRoot).toBeNull();
        params.cameraMode = 'chase';
      }
      await fleet.select('sr22t', flight);
      expect(fleet.exhaustRoot).toBeNull();
    } finally {
      disposables.dispose();
    }
  });

  it('keeps only active weapon trails in the cockpit cloud pass and clears them on swap', async () => {
    const { fleet, flight, params, disposables } = setup();
    const world = new Group();
    const weapons = {
      world,
      exhaustRoot: world,
      sound: { motor: 0, pan: 0, impact: 0 },
      prepare: vi.fn<AircraftWeapons['prepare']>(),
      step: vi.fn<AircraftWeapons['step']>(),
      reset: vi.fn<AircraftWeapons['reset']>(),
      rebase: vi.fn<AircraftWeapons['rebase']>(),
    };
    vi.mocked(loadAirframe).mockResolvedValueOnce({
      id: 'f-35b',
      frame: { ...makeFrame(), weapons },
    });
    try {
      await fleet.select('f-35b', flight);
      expect(fleet.exhaustRoot).toBe(fleet.group);
      expect(world.parent).toBe(fleet.group);
      params.cameraMode = 'cockpit';
      expect(fleet.exhaustRoot).toBe(world);
      await fleet.select('f-35c', flight);
      expect(fleet.exhaustRoot).toBeNull();
      expect(world.parent).toBeNull();
      expect(weapons.reset).toHaveBeenCalledOnce();
    } finally {
      disposables.dispose();
    }
  });

  it('does not report a cached completion to a disposed loading screen', async () => {
    const { fleet, disposables } = setup();
    const progress = vi.fn<(ratio: number) => void>();
    await fleet.preload('sr22t');
    const reused = fleet.preload('sr22t', progress);
    disposables.dispose();
    await reused;
    expect(progress).not.toHaveBeenCalled();
  });

  it('releases a failed initial model and accepts an explicit fallback', async () => {
    const { fleet, flight, disposables } = setup();
    const disposePartial = vi.fn<() => void>();
    vi.mocked(loadAirframe).mockImplementationOnce(async (_id, bag) => {
      bag.add(disposePartial);
      throw new Error('missing airframe');
    });
    await expect(fleet.preload('a350-1000')).rejects.toThrow('missing airframe');
    expect(disposePartial).toHaveBeenCalledOnce();
    expect(fleet.group.children).toHaveLength(0);
    await fleet.preload('sr22t');
    expect(await fleet.select('sr22t', flight)).toBe(true);
    expect(fleet.group.children).toHaveLength(1);
    disposables.dispose();
  });

  it('starts with only the requested model, attaches on commit and updates only the active frame', async () => {
    const { fleet, frames, flight, disposables, disposed } = setup();
    const progress = vi.fn<(ratio: number) => void>();
    const id = 'a350-1000';
    await fleet.preload(id, progress);
    const reports = progress.mock.calls.map(([ratio]) => ratio);
    expect(reports.length).toBeGreaterThanOrEqual(1);
    expect(reports.at(-1)).toBe(1);
    for (let i = 1; i < reports.length; i++) {
      expect(reports[i]!).toBeGreaterThanOrEqual(reports[i - 1]!);
    }
    expect(fleet.group.children).toHaveLength(0);
    expect(await fleet.select(id, flight)).toBe(true);
    expect(flight.attachAircraft).toHaveBeenCalledExactlyOnceWith(frames[id].root, id);
    expect(frames[id].activate).toHaveBeenCalledOnce();
    expect(fleet.group.children).toEqual([frames[id].root]);
    await fleet.select(id, flight);
    expect(flight.attachAircraft).toHaveBeenCalledOnce();
    expect(loadAirframe).toHaveBeenCalledOnce();

    const telemetry = {} as FlightTelemetry;
    fleet.update(telemetry, 0.016, 1, 0.3, 0.2);
    expect(frames[id].update).toHaveBeenCalledExactlyOnceWith(telemetry, 0.016, 1, 0.3, 0.2);
    expect(frames.sr22t.update).not.toHaveBeenCalled();
    await fleet.select('sr22t', flight);
    expect(fleet.group.children).toEqual([frames.sr22t.root]);
    expect(frames[id].root.parent).toBeNull();
    await fleet.select(id, flight);
    expect(frames[id].activate).toHaveBeenCalledTimes(2);
    expect(loadAirframe).toHaveBeenCalledTimes(2);
    disposables.dispose();
    expect(disposed).toHaveBeenCalledTimes(2);
    expect(fleet.group.children).toHaveLength(0);
    expect(await fleet.select(id, flight)).toBe(false);
  });

  it.each(['complete', 'fail'] as const)(
    'ignores stale requests that %s after a reselection',
    async (outcome) => {
      const { fleet, frames, flight, disposables } = setup();
      await fleet.select('sr22t', flight);
      const request = delay('a350-1000');
      const pending = fleet.select('a350-1000', flight);
      expect(await fleet.select('sr22t', flight)).toBe(true);
      request[outcome]();
      expect(await pending).toBe(false);
      expect(flight.attachAircraft).toHaveBeenCalledOnce();
      expect(fleet.group.children).toEqual([frames.sr22t.root]);
      disposables.dispose();
    },
  );

  it('coalesces repeated selection, keeps the old aircraft on failure and supports a retry', async () => {
    const { fleet, frames, flight, disposables } = setup();
    await fleet.select('sr22t', flight);
    vi.mocked(loadAirframe).mockRejectedValueOnce(new Error('missing model'));
    await expect(fleet.select('a350-1000', flight)).rejects.toThrow('missing model');
    expect(fleet.group.children).toEqual([frames.sr22t.root]);
    const first = fleet.select('a350-1000', flight);
    const second = fleet.select('a350-1000', flight);
    expect(await Promise.all([first, second])).toEqual([false, true]);
    expect(loadAirframe).toHaveBeenCalledTimes(3);
    expect(fleet.group.children).toEqual([frames['a350-1000'].root]);
    disposables.dispose();
  });

  it('never paints or attaches a model that finishes after teardown', async () => {
    const { fleet, flight, disposables } = setup();
    const request = delay('sr22t');
    const pending = fleet.select('sr22t', flight);
    disposables.dispose();
    request.complete();
    expect(await pending).toBe(false);
    expect(bindPaint).not.toHaveBeenCalled();
    expect(flight.attachAircraft).not.toHaveBeenCalled();
  });
});

describe('hangar resources', () => {
  it.each(['complete', 'fail'] as const)(
    'ignores an aborted cover whose request goes on to %s',
    async (outcome) => {
      const { fleet, disposables } = setup();
      const controller = new AbortController();
      const request = delay('sr22t');
      const cover = fleet.getAircraftCover('sr22t', controller.signal);
      await Promise.resolve();
      controller.abort();
      request[outcome]();
      expect(await cover).toBeUndefined();
      expect(createInspection).not.toHaveBeenCalled();
      disposables.dispose();
    },
  );

  it('borrows the active frame, cleans up replaced previews and releases an aborted one exactly once', async () => {
    const { fleet, flight, disposables } = setup();
    const a = new AbortController();
    const b = new AbortController();
    await fleet.select('sr22t', flight);
    const first = await fleet.inspectAircraft('sr22t', canvas, a.signal);
    const second = await fleet.inspectAircraft('sr22t', canvas, b.signal);
    expect(loadAirframe).toHaveBeenCalledOnce();
    expect(disposePreview).toHaveBeenCalledOnce();
    first?.dispose();
    a.abort();
    expect(disposePreview).toHaveBeenCalledOnce();
    b.abort();
    second?.dispose();
    expect(disposePreview).toHaveBeenCalledTimes(2);
    expect(await fleet.inspectAircraft('sr22t', canvas, b.signal)).toBeUndefined();
    expect(fleet.group.children).toHaveLength(1);
    disposables.dispose();
    expect(disposePreview).toHaveBeenCalledTimes(2);
  });

  it('prevents late previews from replacing a newer inspection and releases the visible one on teardown', async () => {
    const { fleet, disposables } = setup();
    const request = delay('sr22t');
    const { signal } = new AbortController();
    const old = fleet.inspectAircraft('sr22t', canvas, signal);
    const latest = await fleet.inspectAircraft('a350-1000', canvas, signal);
    request.complete();
    expect(await old).toBeUndefined();
    expect(latest).toBeDefined();
    expect(createInspection).toHaveBeenCalledOnce();
    disposables.dispose();
    expect(disposePreview).toHaveBeenCalledOnce();
  });

  it('handles abort while loading and propagates genuine preview errors', async () => {
    const { fleet, disposables } = setup();
    const controller = new AbortController();
    const request = delay('a350-1000');
    const preview = fleet.inspectAircraft('a350-1000', canvas, controller.signal);
    controller.abort();
    request.fail();
    expect(await preview).toBeUndefined();
    vi.mocked(createInspection).mockImplementationOnce(() => {
      throw new Error('render failed');
    });
    await expect(
      fleet.inspectAircraft('sr22t', canvas, new AbortController().signal),
    ).rejects.toThrow('render failed');
    disposables.dispose();
  });

  it('caches a single cover per finish and invalidates it after repainting', async () => {
    const { fleet, disposables } = setup();
    const { signal } = new AbortController();
    const urls = await Promise.all([
      fleet.getAircraftCover('sr22t', signal),
      fleet.getAircraftCover('sr22t', signal),
    ]);
    expect(urls[0]).toContain('image/webp');
    expect(urls[0]).toBe(urls[1]);
    expect(disposePreview).toHaveBeenCalledOnce();
    const finish = factoryFinish('sr22t');
    fleet.applyFinish('sr22t', { ...finish, livery: 'glacier' });
    expect(fleet.getFinish('sr22t').livery).toBe('glacier');
    expect(paint).toHaveBeenLastCalledWith(fleet.getFinish('sr22t'));
    await fleet.getAircraftCover('sr22t', signal);
    expect(createInspection).toHaveBeenCalledTimes(2);
    expect(disposePreview).toHaveBeenCalledTimes(2);
    expect(loadAirframe).toHaveBeenCalledOnce();
    disposables.dispose();
  });

  it('skips cancelled covers and recovers the queue after failed rendering', async () => {
    const { fleet, disposables } = setup();
    const controller = new AbortController();
    controller.abort();
    expect(await fleet.getAircraftCover('sr22t', controller.signal)).toBeUndefined();
    expect(loadAirframe).not.toHaveBeenCalled();
    const { signal } = new AbortController();
    vi.mocked(createInspection).mockImplementationOnce(() => {
      throw new Error('render failed');
    });
    await expect(fleet.getAircraftCover('sr22t', signal)).rejects.toThrow('render failed');
    await expect(fleet.getAircraftCover('sr22t', signal)).resolves.toContain('image/webp');
    disposables.dispose();
  });
});
