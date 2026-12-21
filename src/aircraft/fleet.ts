import type { DisposableBag } from '@engine/core/disposable';
import * as THREE from 'three/webgpu';
import { FLEET } from '@/config/fleet.catalog';
import type { AircraftFinish } from '@/config/liveries.catalog';
import type { AircraftId, FinishPreview, FlightDynamicsHandle, FlightTelemetry } from '@/contracts';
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
}

export function createFleet({ disposables, renderer, ...environment }: FleetOptions) {
  const group = new THREE.Group();
  group.name = 'AircraftLayer';
  const finishes = new Map<AircraftId, AircraftFinish>();
  const covers = new Map<AircraftId, string>();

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
    const paintBody = bindPaint(frame.exterior, frame.rig, bag);
    function paint(finish: AircraftFinish) {
      paintBody(finish);
      frame.action?.paint?.(finish);
    }
    paint(getFinish(id));
    bag.add(() => covers.delete(id));
    return { ...aircraft, paint };
  });

  function applyFinish(id: AircraftId, value: AircraftFinish) {
    const finish = readFinish(id, value);
    cache.peek(id)?.paint(finish);
    covers.delete(id);
    finishes.set(id, finish);
    return preferences.finish(id).write(finish);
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
      active?.frame.weapons?.reset();
      active?.frame.weapons?.world.removeFromParent();
      active?.frame.action?.reset();
      active?.frame.action?.world.removeFromParent();
      active?.frame.root.removeFromParent();
      group.add(frame.root);
      if (frame.action) group.add(frame.action.world);
      if (frame.weapons) group.add(frame.weapons.world);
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
    return createInspection(renderer, canvas, frame, id, getFinish(id));
  }

  // A long list of customized aircraft should never decode the entire fleet at once.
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
    get exhaustRoot() {
      // Keep detached trails in the cockpit without drawing the jet's own nozzle.
      if (environment.params.cameraMode === 'cockpit')
        return active?.frame.weapons?.exhaustRoot ?? null;
      return active && FLEET[active.id].family === 'fighter' ? group : null;
    },
    get weapons() {
      return active?.frame.weapons;
    },
    get action() {
      return active?.frame.action;
    },
    preload,
    select,
    getFinish,
    applyFinish,
    inspectAircraft,
    getAircraftCover,
    update(f: FlightTelemetry, dt: number, elapsed: number, wetness: number, rain: number) {
      active?.frame.update?.(f, dt, elapsed, wetness, rain);
    },
  };
}
