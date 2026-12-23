import { Euler, MathUtils, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import type { VehiclePose } from './index';

const { smoothstep } = MathUtils;
const sweep = (t: number, on: number, up: number, down: number, off: number) =>
  smoothstep(t, on, up) * (1 - smoothstep(t, down, off));

export function waveTarget(root: Object3D, grip: Object3D, cockpit: boolean) {
  const free = new Object3D();
  root.add(free);
  const orientation = new Quaternion();
  const rotation = new Quaternion();
  const raised = new Vector3();
  const angles = new Euler(0, 0, 0, 'YXZ');
  const state = { target: grip, open: 0, turn: 0, lift: 0 };
  return (greeting: VehiclePose['greeting']) => {
    const t = greeting?.progress ?? 0;
    const bearing = greeting?.bearingRad ?? 0;
    const lift = sweep(t, 0.061, 0.307, 0.711, 0.956);
    state.open = sweep(t, 0, 0.147, 0.865, 1);
    state.turn = bearing * sweep(t, 0, 0.21, 0.716, 1);
    state.lift = lift;
    state.target = grip;
    if (!lift) return state;
    root.worldToLocal(grip.getWorldPosition(free.position));
    root
      .getWorldQuaternion(free.quaternion)
      .invert()
      .multiply(grip.getWorldQuaternion(orientation));
    const phase = (t - 0.322) * Math.PI * 7.56;
    const amount = sweep(t, 0.19, 0.346, 0.667, 0.828);
    const rock = Math.sin(phase) * amount;
    const tilt = Math.sin(phase - 0.57) * amount;
    const out = Math.sin(bearing * 0.75);
    raised.set(
      (cockpit ? 0.172 : 0.234) + (cockpit ? 0.15 : 0.223) * out + 0.051 * rock,
      (cockpit ? 0.898 : 0.964) + 0.023 * Math.cos(phase) * amount,
      -(cockpit ? 0.418 : 0.349) * Math.cos(bearing * 0.74) - 0.016 * tilt,
    );
    free.position.lerp(raised, lift);
    free.position.x += 0.071 * Math.sin(lift * Math.PI);
    free.position.z += 0.081 * Math.sin(lift * Math.PI);
    angles.set(1.49 - 0.056 * rock, -Math.PI / 2 - bearing * 0.85, 0, 'YXZ');
    orientation.setFromEuler(angles);
    angles.set(-0.127 - tilt * 0.276, 0, 0);
    free.quaternion.slerp(
      orientation.multiply(rotation.setFromEuler(angles)),
      sweep(t, 0.079, 0.293, 0.731, 0.945),
    );
    state.target = free;
    return state;
  };
}
