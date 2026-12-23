import * as THREE from 'three/webgpu';
import type { AircraftId } from '@/contracts';
import { stationFor } from './stations';
import { AIRCRAFT_MODULES } from './registry';
import type { AircraftRigUpdateInput } from './runtime';

export interface AircraftRigHandle {
  readonly pilotEyeLocal: THREE.Vector3;
  readonly soloPortrait: { readonly target: THREE.Vector3; readonly distanceM: number } | undefined;
  attach(root: THREE.Object3D, id: AircraftId): void;
  syncTransform(position: THREE.Vector3, quaternion: THREE.Quaternion): void;
  updateArticulated(input: AircraftRigUpdateInput): void;
  dispose(): void;
}

interface Binding {
  readonly id: AircraftId;
  readonly update: (input: AircraftRigUpdateInput) => void;
}

export function createAircraftRig(): AircraftRigHandle {
  const pilotEyeLocal = new THREE.Vector3();
  let aircraftRoot: THREE.Object3D | undefined;
  let station: ReturnType<typeof stationFor>;
  const portrait = { target: new THREE.Vector3(), distanceM: 0 };
  let soloPortrait: AircraftRigHandle['soloPortrait'];
  let current: Binding | undefined;
  const bindings = new WeakMap<THREE.Object3D, Binding>();

  function attach(root: THREE.Object3D, id: AircraftId) {
    let binding = bindings.get(root);
    if (!binding || binding.id !== id) {
      binding = { id, update: AIRCRAFT_MODULES[id].bindControls(root) };
      bindings.set(root, binding);
    }
    station = stationFor(root);
    soloPortrait = undefined;
    const eye = station?.eye ?? root.getObjectByName('Pilot_Eye_Anchor');
    if (eye) root.worldToLocal(eye.getWorldPosition(pilotEyeLocal));
    else pilotEyeLocal.set(0, 0, 0);
    current = binding;
    aircraftRoot = root;
  }
  function syncTransform(position: THREE.Vector3, quaternion: THREE.Quaternion): void {
    if (aircraftRoot) {
      aircraftRoot.position.copy(position);
      aircraftRoot.quaternion.copy(quaternion);
    }
  }

  return {
    pilotEyeLocal,
    get soloPortrait() {
      return soloPortrait;
    },
    attach,
    syncTransform,
    updateArticulated(input) {
      const motion =
        input.motion && station?.riders ? station.riders.withGesture(input.motion) : input.motion;
      current?.update(motion && motion !== input.motion ? { ...input, motion } : input);
      if (!aircraftRoot || !station) return;
      if (motion) station.riders?.animate(motion);
      const eye =
        input.cameraMode === 'cockpit' ? (station.riders?.eye ?? station.eye) : station.eye;
      if (eye) aircraftRoot.worldToLocal(eye.getWorldPosition(pilotEyeLocal));
      else pilotEyeLocal.set(0, 0, 0);
      const solo = input.cameraMode === 'wing' && !station.riders?.id && station.soloPortrait;
      soloPortrait = undefined;
      if (solo) {
        aircraftRoot.worldToLocal(solo.focus.getWorldPosition(portrait.target));
        portrait.distanceM = solo.distanceM;
        soloPortrait = portrait;
      }
    },
    dispose() {
      station = soloPortrait = undefined;
      current = undefined;
      aircraftRoot = undefined;
    },
  };
}
