import type { Object3D } from 'three/webgpu';
import { DisposableBag } from '@engine/core/disposable';
import { loadCompressedGLB } from '@engine/three/asset-loader';
import { ASSET_BASE } from '@/config/constants';
import {
  compatibleRiders,
  FLEET,
  riders,
  type AircraftId,
  type RiderId,
} from '@/config/fleet.catalog';
import type { Rider, Seat, VehiclePose, RiderContext } from '@/plugins/sdk';

const RIDER_LOAD_TIMEOUT_MS = 15_000;

type Change = (root: Object3D | undefined) => void;
export interface RiderSlot {
  watch(onChange: Change): () => void;
  readonly id: RiderId | null;
  readonly eye: Rider['eye'];
  select(id: RiderId | null, signal?: AbortSignal): Promise<boolean>;
  readonly canWave: boolean;
  wave(bearingRad?: number): boolean;
  withGesture(frame: VehiclePose): VehiclePose;
  animate(frame: VehiclePose): void;
}

export function createRiderSlot(
  vehicle: AircraftId,
  seat: Seat,
  lifetime: DisposableBag,
  reflectSky?: RiderContext['reflectSky'],
): RiderSlot {
  const compatible = compatibleRiders(vehicle);
  const seatType = FLEET[vehicle].seat?.type;
  const listeners = new Set<Change>();
  let current: { id: RiderId; instance: Rider; bag: DisposableBag } | undefined;
  let pending: DisposableBag | undefined;
  let lastPose: VehiclePose | undefined;
  let gesture: { start?: number; bearingRad: number } | undefined;
  lifetime.add(() => {
    listeners.clear();
    pending?.dispose();
    current?.bag.dispose();
    pending = current = undefined;
  });
  function replace(next: typeof current) {
    const previous = current;
    current = next;
    gesture = undefined;
    previous?.bag.dispose();
    if (!!previous !== !!next) seat.setOccupied?.(!!next);
    for (const listener of listeners) listener(next?.instance.root);
  }
  async function select(id: RiderId | null, signal?: AbortSignal) {
    if (lifetime.isDisposed || signal?.aborted) return false;
    if (id !== null && !compatible.includes(id)) throw new Error('Incompatible rider ' + id);
    pending?.dispose();
    pending = undefined;
    if (id === null) {
      if (current) replace(undefined);
      return true;
    }
    if (current?.id === id) return true;
    const bag = new DisposableBag();
    pending = bag;
    const cancel = () => bag.dispose();
    signal?.addEventListener('abort', cancel, { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const interrupted = new Promise<undefined>((resolve, reject) => {
      bag.add(() => resolve(undefined));
      timer = setTimeout(
        () => reject(new Error('Timed out loading rider ' + id)),
        RIDER_LOAD_TIMEOUT_MS,
      );
    });
    try {
      const spec = riders[id];
      const prepared = await Promise.race([
        Promise.all([spec.load(), loadCompressedGLB(ASSET_BASE + '/' + spec.assets.model, bag)]),
        interrupted,
      ]);
      if (!prepared || bag.isDisposed) return false;
      const [{ createRider }, model] = prepared;
      for (const name of spec.assets.requiredNodes) {
        if (!model.byName.has(name)) throw new Error(id + ' is missing ' + name);
      }
      const instance = createRider({
        id,
        model,
        seat,
        bag,
        ...(seatType && { seatType }),
        ...(reflectSky && { reflectSky }),
      });
      instance.root.userData['tailfinOccupant'] = true;
      seat.anchor.add(instance.root);
      bag.add(() => instance.root.removeFromParent());
      if (lastPose) {
        const { greeting: _previousGreeting, ...mounted } = lastPose;
        instance.animate({ ...mounted, dt: 0 });
      } else instance.mount?.();
      replace({ id, instance, bag });
      return true;
    } catch (error) {
      if (bag.isDisposed) return false;
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      if (pending === bag) pending = undefined;
      if (current?.bag !== bag) bag.dispose();
    }
  }
  return {
    get eye() {
      return current?.instance.eye;
    },
    get id() {
      return current?.id ?? null;
    },
    select,
    watch(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get canWave() {
      return current?.instance.canWave === true;
    },
    wave(bearingRad = seatType === 'cockpit' ? 0.14 : 1.06) {
      if (
        !current?.instance.canWave ||
        gesture ||
        lifetime.isDisposed ||
        !Number.isFinite(bearingRad)
      )
        return false;
      gesture = {
        bearingRad: Math.max(-1.48, Math.min(1.48, bearingRad)),
      };
      return true;
    },
    withGesture(frame) {
      if (!gesture) return frame;
      gesture.start ??= frame.elapsed - frame.dt;
      const progress = (frame.elapsed - gesture.start) / 1.94;
      if (progress < 0 || progress >= 1) {
        gesture = undefined;
        return frame;
      }
      return { ...frame, greeting: { progress, bearingRad: gesture.bearingRad } };
    },
    animate(frame) {
      lastPose = frame;
      current?.instance.animate(frame);
    },
  };
}
