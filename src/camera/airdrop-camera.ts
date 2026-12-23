import * as THREE from 'three/webgpu';
import { clamp, ease, wrapAngleRad } from '@engine/core/math';
import { FIRST_RELEASE, lineTension } from '@/gameplay/airdrop';
import type { CameraMode } from '@/contracts';

interface LeadLoad {
  readonly pallet: THREE.Object3D;
  readonly canopy: THREE.Object3D;
  readonly facing: THREE.Quaternion;
}

const cutaway = FIRST_RELEASE + 0.14;
const up = new THREE.Vector3(0, 1, 0);

export function createAirdropCamera(
  aircraft: THREE.Object3D,
  ground: (x: number, z: number) => number,
  inCloud: (position: THREE.Vector3) => number,
) {
  const eye = new THREE.Vector3();
  const focus = new THREE.Vector3();
  const local = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const offset = new THREE.Spherical();
  const forward = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  let previous: 'ramp' | 'descent' | undefined;
  let dx = 0,
    dy = 0,
    zoom = 1;
  let lock = false;
  let obscured = false;
  function reset() {
    dx = dy = 0;
    zoom = 1;
    lock = false;
    previous = undefined;
  }
  function frame(
    t: number,
    dt: number,
    camera: THREE.PerspectiveCamera,
    mode: CameraMode,
    { pallet, canopy, facing }: LeadLoad,
  ) {
    const shot = t < cutaway ? 'ramp' : 'descent';
    const cut = shot !== previous;
    const base = aircraft.position;
    const orientation = aircraft.quaternion;
    let fov: number;
    let mix = 1;
    let lead = 0;
    if (cut) {
      dx = dy = 0;
      zoom = 1;
      lock = false;
      previous = shot;
      obscured = shot === 'descent' && inCloud(pallet.position) > 0.34;
    }
    const age = t - FIRST_RELEASE;
    if (shot === 'ramp') {
      const travel = 1 - ease(-0.32, FIRST_RELEASE - 0.08, t);
      const back = travel * (0.42 + 0.58 * travel);
      eye.set(-1.57 - 24.32 * back, -1.21 + 9.88 * back, 15.64 + 48.4 * back);
      focus.set(-0.08 + 0.08 * back, -0.47 + 1.64 * back, 5.52 - 3.56 * travel);
      eye.applyQuaternion(orientation).add(base);
      focus.applyQuaternion(orientation).add(base);
      fov = 43;
      if (
        mode === 'chase' &&
        camera
          .getWorldDirection(direction)
          .dot(forward.set(0, 0, -1).applyQuaternion(orientation)) > 0.5
      )
        mix = ease(0, 1.06, t);
    } else {
      const follow = ease(0.04, 2.68, age);
      const rise = ease(1.35, 5.22, age);
      const azimuth = 0.935 - 0.125 * follow - 0.124 * rise;
      const travel = t - cutaway;
      const coast = Math.max(0, 1 - travel / (obscured ? 2.26 : 4.12));
      const radius = 24.2 + (obscured ? 9.45 : 20.8) * (1 - coast * coast);
      const x = Math.sin(azimuth),
        z = Math.cos(azimuth);
      const reach = 1 - Math.exp(-4.76 * travel);
      const tilt = lineTension(age);
      lead = radius * (0.109 + 0.116 * follow + 0.158 * rise);
      const trailing = reach * (1 - tilt);
      const lift = 1.76 + 2.65 * reach + 3.22 * ease(0.05, 0.83, age) + 2.9 * tilt;
      focus.set(-1.57 * trailing, lift + (obscured ? 0.34 : 3.38) * rise, 11.28 * trailing);
      focus.applyQuaternion(facing).add(pallet.position);
      eye.set(radius * x, radius * (-0.127 - 0.068 * follow + 0.455 * rise), radius * z);
      eye.applyQuaternion(facing).add(focus);
      fov = obscured ? 52 : 47;
    }
    if (mix <= 0) return cut;
    if (lock && dt > 0) {
      const fade = Math.exp(-5 * dt);
      dx *= fade;
      dy *= fade;
      zoom = 1 + (zoom - 1) * fade;
      if (Math.abs(dx) + Math.abs(dy) + Math.abs(zoom - 1) < 0.0001) lock = false;
    }
    if (lock) {
      rotation.copy(orientation).invert();
      const underTail =
        shot === 'ramp' || local.subVectors(pallet.position, base).applyQuaternion(rotation).z < 28;
      const close = shot === 'descent' ? 1 - ease(0.3, 0.8, zoom) : 0;
      const fabric = ease(1.18, 1.57, age);
      if (close > 0) {
        local
          .set(0, 13.68 * canopy.scale.y, 0)
          .applyQuaternion(canopy.quaternion)
          .add(canopy.position);
        direction.copy(pallet.position).addScaledVector(up, 1).lerp(local, fabric);
        focus.lerp(direction, close);
      }
      direction.subVectors(eye, focus);
      if (underTail) direction.applyQuaternion(rotation);
      offset.setFromVector3(direction);
      offset.theta += dx;
      offset.phi = clamp(offset.phi + dy, 0.31, Math.PI - 0.31);
      offset.radius *= zoom;
      if (underTail) {
        const arc = shot === 'ramp' ? 1.48 : 1.18;
        offset.theta = clamp(offset.theta, -arc, arc);
        if (shot === 'descent') offset.phi = Math.max(1.38, offset.phi);
        eye.setFromSpherical(offset);
        const pivot = local.subVectors(focus, base).applyQuaternion(rotation);
        eye.z = Math.max(eye.z, 12.2 - pivot.z);
        if (shot === 'descent') {
          const ceiling = -0.86 + 0.18 * (eye.z + pivot.z - 12.2);
          eye.y = Math.min(eye.y, ceiling - pivot.y);
        } else if (eye.z + pivot.z < 28 && Math.abs(eye.x + pivot.x) < 4.1) {
          eye.y = Math.min(eye.y, 0.47 - pivot.y);
        }
        eye.applyQuaternion(orientation);
      } else {
        offset.radius = Math.max(5.7 + 6.54 * fabric, offset.radius);
        eye.setFromSpherical(offset);
      }
      eye.add(focus);
      if (close * fabric > 0) {
        const axis = local.copy(up).applyQuaternion(canopy.quaternion);
        direction.subVectors(eye, focus).normalize().projectOnPlane(axis);
        focus.addScaledVector(direction, 5.73 * close * fabric);
      }
    }
    if (lead > 0) {
      const right = local.set(eye.z - focus.z, 0, focus.x - eye.x).normalize();
      focus.addScaledVector(right, lead * Math.min(1, zoom * zoom));
    }
    eye.y = Math.max(eye.y, Math.max(0, ground(eye.x, eye.z)) + 2.2);
    rotation.copy(camera.quaternion);
    camera.up.copy(up);
    camera.position.lerp(eye, mix);
    camera.lookAt(focus);
    if (mix < 1) camera.quaternion.slerp(rotation, 1 - mix);
    const aspect = Math.min(1, camera.aspect / 1.56);
    camera.fov = THREE.MathUtils.lerp(
      camera.fov,
      Math.min(82, (Math.atan(Math.tan((fov * Math.PI) / 360) / aspect) * 360) / Math.PI),
      mix,
    );
    camera.near = 0.31;
    camera.updateProjectionMatrix();
    return cut;
  }
  return {
    frame,
    reset,
    get shadowFocus() {
      return previous === 'descent' ? focus : undefined;
    },
    orbit(x: number, y: number) {
      const turn = dx - x * 0.0042;
      dx = previous === 'ramp' ? clamp(turn, -1.64, 1.64) : wrapAngleRad(turn);
      dy = clamp(dy - y * 0.0042, -1.9, 1.9);
      lock = true;
    },
    zoom(delta: number) {
      zoom = clamp(zoom * Math.exp(0.001 * delta), 0.223, 3.5);
      lock = true;
    },
  };
}
