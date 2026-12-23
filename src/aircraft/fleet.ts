import { isPaintable, isLiveryChoice, ridersEnabled, type RiderId } from '@/config/fleet.catalog';
import type { DisposableBag } from '@engine/core/disposable';
import * as THREE from 'three/webgpu';
import type { VehicleFinish } from '@/config/liveries.catalog';
import type {
  AircraftId,
  FinishPreview,
  FlightDynamicsHandle,
  FlightTelemetry,
  RiderSelectionOptions,
} from '@/contracts';
import { preferences } from '@/platform/storage/preferences';
import { createAirframeCache } from './airframe-cache';
import { readFinish } from './finish';
import { bindPaint } from './flight-livery';
import { createInspection } from './inspection';
import { loadAirframe } from './registry';
import type { AircraftEnvironment, Airframe } from './runtime';

interface FleetOptions extends AircraftEnvironment {
  readonly disposables: DisposableBag;
  readonly renderer: THREE.WebGPURenderer;
  readonly initialRider?: RiderId | null | undefined;
}

export function createFleet({ disposables, renderer, initialRider, ...environment }: FleetOptions) {
  const group = new THREE.Group();
  group.name = 'AircraftLayer';
  const finishes = new Map<AircraftId, VehicleFinish>();
  const covers = new Map<AircraftId, string>();

  const selections = new Map<AircraftId, RiderId | null>();
  if (initialRider !== undefined) selections.set(environment.params.aircraft, initialRider);

  function selectedRider(id: AircraftId) {
    const selected = selections.get(id);
    return selected === undefined ? preferences.rider(id).read().rider : selected;
  }

  function getFinish(id: AircraftId) {
    let finish = finishes.get(id);
    if (!finish) {
      finish = preferences.finish(id).read();
      finishes.set(id, finish);
    }
    return finish;
  }

  const cache = createAirframeCache(disposables, async (id: AircraftId, bag, progress) => {
    const aircraft = await loadAirframe(id, bag, environment, progress);
    const { frame } = aircraft;
    if (bag.isDisposed) throw new Error('Aircraft released before paint');
    const binding = frame.rig ?? frame.bindLivery;
    const paintBody = binding && bindPaint(frame.exterior, binding, bag);
    function paint(finish: VehicleFinish) {
      paintBody?.(finish);
      if ('airline' in finish) frame.action?.paint?.(finish);
    }
    if (isPaintable(id)) paint(getFinish(id));
    if (frame.riders) {
      try {
        await frame.riders.select(selectedRider(id));
      } catch (error) {
        if (bag.isDisposed) throw error;
        console.warn('Unable to load rider', error);
      }
    }
    bag.add(() => covers.delete(id));
    return { ...aircraft, paint };
  });

  function applyFinish(id: AircraftId, value: VehicleFinish, persist = true) {
    const finish = readFinish(id, value);
    cache.peek(id)?.paint(finish);
    covers.delete(id);
    finishes.set(id, finish);
    return !persist || preferences.finish(id).write(finish);
  }

  function getLivery(id: AircraftId) {
    return isPaintable(id) ? getFinish(id).livery : undefined;
  }

  function setLivery(id: AircraftId, livery: string) {
    if (!isLiveryChoice(id, livery)) throw new Error('Unknown livery for ' + id);
    applyFinish(id, { ...getFinish(id), livery }, false);
  }

  function getRider(id: AircraftId) {
    if (!ridersEnabled(id)) return null;
    const slot = cache.peek(id)?.frame.riders;
    return slot ? slot.id : selectedRider(id);
  }

  async function setRider(
    id: AircraftId,
    rider: RiderId | null,
    { persist = true, signal }: RiderSelectionOptions = {},
  ) {
    if (signal?.aborted) return false;
    if (!ridersEnabled(id)) throw new Error('No rider seat on ' + id);
    const lease = cache.acquire(id);
    try {
      const { frame } = await lease.ready;
      if (!(await frame.riders?.select(rider, signal))) return false;
      selections.set(id, rider);
      covers.delete(id);
      return !persist || preferences.rider(id).write({ rider });
    } finally {
      lease.release();
    }
  }

  type Lease = ReturnType<typeof cache.acquire>;
  let active: { id: AircraftId; frame: Airframe; lease: Lease } | undefined;
  let selecting: Lease | undefined;
  let inspecting: Lease | undefined;
  let preview: FinishPreview | undefined;

  disposables.add(() => {
    preview?.dispose();
    group.clear();
    group.removeFromParent();
    active = selecting = inspecting = undefined;
    covers.clear();
    finishes.clear();
    selections.clear();
  });

  async function preload(id: AircraftId, onProgress?: (ratio: number) => void) {
    const lease = cache.acquire(id, onProgress);
    try {
      await lease.ready;
      if (!disposables.isDisposed) onProgress?.(1);
    } finally {
      lease.release();
    }
  }

  async function select(id: AircraftId, flight: Pick<FlightDynamicsHandle, 'attachAircraft'>) {
    if (disposables.isDisposed) return false;
    const lease = cache.acquire(id);
    selecting?.release();
    selecting = lease;
    try {
      const { frame, id: modelId } = await lease.ready;
      if (selecting !== lease) return false;
      if (active?.id === modelId) return true;
      frame.activate?.();
      flight.attachAircraft(frame.root, modelId);
      active?.frame.action?.reset();
      active?.frame.action?.world.removeFromParent();
      active?.frame.root.removeFromParent();
      group.add(frame.root);
      if (frame.action) group.add(frame.action.world);
      active?.lease.release();
      active = { id: modelId, frame, lease };
      return true;
    } catch (error) {
      if (selecting !== lease) return false;
      throw error;
    } finally {
      if (selecting === lease) selecting = undefined;
      if (active?.lease !== lease) lease.release();
    }
  }

  function inspect(id: AircraftId, frame: Airframe, canvas: HTMLCanvasElement) {
    return createInspection(
      renderer,
      canvas,
      frame,
      id,
      isPaintable(id) ? getFinish(id) : undefined,
    );
  }

  let coversReady = Promise.resolve();
  function getAircraftCover(id: AircraftId, signal: AbortSignal) {
    const task = coversReady.then(async () => {
      if (signal.aborted || disposables.isDisposed) return;
      const cached = covers.get(id);
      if (cached) return cached;
      const lease = cache.acquire(id);
      try {
        const { frame } = await lease.ready;
        if (signal.aborted || disposables.isDisposed) return;
        const canvas = document.createElement('canvas');
        const still = inspect(id, frame, canvas);
        try {
          const url = canvas.toDataURL('image/webp', 0.92);
          covers.set(id, url);
          return url;
        } finally {
          still.dispose();
        }
      } catch (error) {
        if (signal.aborted || disposables.isDisposed) return;
        throw error;
      } finally {
        lease.release();
      }
    });
    coversReady = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  async function inspectAircraft(id: AircraftId, canvas: HTMLCanvasElement, signal: AbortSignal) {
    if (signal.aborted || disposables.isDisposed) return;
    const lease = cache.acquire(id);
    inspecting?.release();
    inspecting = lease;
    signal.addEventListener('abort', lease.release, { once: true });
    try {
      const { frame } = await lease.ready;
      if (inspecting !== lease || signal.aborted) {
        lease.release();
        return;
      }
      preview?.dispose();
      const view = inspect(id, frame, canvas);
      function dispose() {
        if (preview !== handle) return;
        signal.removeEventListener('abort', dispose);
        preview = undefined;
        try {
          view.dispose();
        } finally {
          lease.release();
        }
      }
      const handle: FinishPreview = { ...view, dispose };
      preview = handle;
      signal.addEventListener('abort', dispose, { once: true });
      return handle;
    } catch (error) {
      lease.release();
      if (inspecting !== lease || signal.aborted) return;
      throw error;
    } finally {
      signal.removeEventListener('abort', lease.release);
      if (inspecting === lease) inspecting = undefined;
    }
  }

  return {
    group,
    canWave: () => active?.frame.riders?.canWave ?? false,
    wave: () => active?.frame.riders?.wave() ?? false,
    get sound() {
      return active?.frame.sound ?? active?.frame.action?.sound;
    },
    get action() {
      return active?.frame.action;
    },
    preload,
    select,
    hangar: {
      getRider,
      setRider,
      getFinish,
      applyFinish,
      getLivery,
      setLivery,
      inspectAircraft,
      getAircraftCover,
    },
    update(f: FlightTelemetry, dt: number, elapsed: number, wetness: number, rain: number) {
      active?.frame.update?.(f, dt, elapsed, wetness, rain);
    },
  };
}
