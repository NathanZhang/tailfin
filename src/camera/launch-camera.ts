import * as THREE from 'three/webgpu';
import { clamp, ease, wrapAngleRad } from '@engine/core/math';
import type { CameraMode } from '@/contracts';
import { HANDOFF, PULL_UP, RELEASE, RESTORE_DURATION } from '@/gameplay/launch';

const UP = new THREE.Vector3(0, 1, 0);
export const RETURN_SHOT = PULL_UP + 2.4;

export function createLaunchCamera(
  aircraft: THREE.Object3D,
  ground: (x: number, z: number) => number,
) {
  const eye = new THREE.Vector3();
  const focus = new THREE.Vector3();
  const arm = new THREE.Vector3();
  const original = new THREE.Quaternion();
  const inverse = new THREE.Quaternion();
  const offset = new THREE.Spherical();
  const angles = new THREE.Spherical();
  const base = new THREE.Vector3();
  const launchFacing = new THREE.Quaternion();
  const upper = new THREE.Vector3();
  const lower = new THREE.Vector3();
  const target = new THREE.Vector3();
  let returnToView = false;
  let shot: 'release' | 'return' | 'nose' | undefined;
  let dx = 0,
    dy = 0,
    zoom = 1;
  function clearOrbit() {
    dx = dy = 0;
    zoom = 1;
  }
  function frame(
    t: number,
    dt: number,
    camera: THREE.PerspectiveCamera,
    mode: CameraMode,
    restoring: boolean,
    orbiter: THREE.Object3D,
    heading: THREE.Quaternion,
    airborne: boolean,
  ) {
    const next = restoring ? 'nose' : t < RETURN_SHOT ? 'release' : 'return';
    const cut = next !== shot;
    if (cut) clearOrbit();
    shot = next;
    const fade = Math.exp(-dt * 4.2);
    dx *= fade;
    dy *= fade;
    zoom = 1 + (zoom - 1) * fade;
    const facing =
      shot === 'release' && airborne
        ? launchFacing.copy(aircraft.quaternion).slerp(heading, ease(RELEASE, RELEASE + 1.64, t))
        : aircraft.quaternion;
    inverse.copy(facing).invert();
    base.copy(aircraft.position);
    const portrait = 1 - ease(0.5, 1.29, camera.aspect);
    let fov;
    let handoff = 0;
    const external = mode !== 'cockpit' && mode !== 'wing';
    if (shot === 'nose') {
      const f = ease(0, RESTORE_DURATION, t);
      focus
        .set(-1.49, 0.48 - 0.11 * f, -37.55 + 0.51 * f + 2.48 * portrait)
        .applyQuaternion(facing)
        .add(base);
      arm.set(-15.44 + 1.11 * f, 2.36 - 0.16 * f, -0.16 + 4.65 * f);
      fov = 34;
    } else if (shot === 'release') {
      const drift = ease(0, PULL_UP + 0.33, t);
      const rise = ease(RELEASE, PULL_UP + 0.38, t);
      const pull = ease(PULL_UP - 0.39, RETURN_SHOT + 0.46, t);
      const attitude = airborne ? orbiter.quaternion : facing;
      const aft = arm.set(0, 0, 1).applyQuaternion(attitude);
      const steep = ease(0.38, 0.8, -aft.y);
      const radius = 40.6 + 9.8 * drift + 3.2 * pull + 6.3 * portrait + 7.4 * steep;
      const bearing = 0.767 + 0.237 * drift + 0.277 * pull;
      if (airborne) focus.copy(orbiter.position);
      else focus.copy(orbiter.position).applyQuaternion(aircraft.quaternion).add(base);
      focus.y += 4.01 - 2.27 * rise + 0.53 * pull + 2.21 * ease(0, 0.16, aft.y) + 3.2 * steep;
      focus.addScaledVector(aft, 8.61 - 3.63 * drift + 2.13 * pull - 1.47 * portrait);
      arm.set(
        -Math.sin(bearing) * radius,
        10.97 - 3.24 * drift - 5.74 * rise - 14.29 * pull,
        Math.cos(bearing) * radius,
      );
      fov = 37.8 - 3.49 * drift;
    } else {
      const beat = ease(RETURN_SHOT, HANDOFF, t);
      upper.subVectors(orbiter.position, base).applyQuaternion(inverse);
      const angle = Math.atan2(upper.y, 121 - upper.z);
      const down = 23 + 68 * ease(0.83, 1.18, angle);
      const distance = 1 + 0.545 * ease(0.66, 1.35, angle) + 0.064 * portrait;
      eye
        .set(-248 + 91 * beat + 24 * portrait, -down, -146 + 119 * beat - 25 * portrait)
        .multiplyScalar(distance);
      upper.sub(eye).normalize();
      lower.copy(eye).normalize().negate();
      const weight = Math.min(0.51, 0.347 / Math.max(0.01, lower.angleTo(upper)));
      arm
        .lerpVectors(lower, upper, weight * (1 - beat))
        .normalize()
        .multiplyScalar(-eye.length());
      focus.copy(eye).sub(arm).applyQuaternion(facing).add(base);
      fov = 56.4;

      const range = camera.position.distanceTo(base);
      target.set(0, 0, -range).applyQuaternion(camera.quaternion).add(camera.position);
      const end = angles.setFromVector3(
        eye.subVectors(camera.position, target).applyQuaternion(inverse),
      );
      const begin = offset.setFromVector3(arm);
      if (cut)
        returnToView =
          external && range > 52 && Math.abs(wrapAngleRad(end.theta - begin.theta)) < 2.44;
      handoff = ease(RETURN_SHOT + 0.94, HANDOFF - 0.04, t);
      if (!returnToView) {
        end.set(125, 1.38, -0.513);
        target.copy(base);
      }
      begin.theta += wrapAngleRad(end.theta - begin.theta) * handoff;
      begin.phi += (end.phi - begin.phi) * handoff;
      begin.radius += (end.radius - begin.radius) * handoff;
      arm.setFromSpherical(begin);
      focus.lerp(target, handoff);
      if (!returnToView) handoff = 0;
    }
    offset.setFromVector3(arm);
    offset.theta += dx;
    offset.phi = clamp(offset.phi + dy, 0.12, Math.PI - 0.12);
    offset.radius = Math.max(
      shot === 'release' ? 20 : shot === 'nose' ? 10 : 51,
      offset.radius * zoom,
    );
    eye.setFromSpherical(offset).applyQuaternion(facing).add(focus);
    eye.y = Math.max(eye.y, Math.max(0, ground(eye.x, eye.z)) + 2.35);
    const ratio =
      shot === 'nose'
        ? clamp(camera.aspect / (16 / 9), 0.8, 1.062)
        : Math.min(1, camera.aspect / 1.63);
    const fit = Math.min(88, (Math.atan(Math.tan((fov * Math.PI) / 360) / ratio) * 360) / Math.PI);
    original.copy(camera.quaternion);
    camera.position.copy(eye);
    camera.up.copy(UP);
    camera.lookAt(focus);
    if (handoff) camera.quaternion.slerp(original, ease(0.91, 1, handoff));
    camera.fov = THREE.MathUtils.lerp(fit, camera.fov, handoff);
    camera.near = THREE.MathUtils.lerp(0.26, camera.near, handoff);
    camera.updateProjectionMatrix();
    return cut;
  }
  return {
    frame,
    get focus() {
      return shot === 'release' ? focus : undefined;
    },
    reset() {
      shot = undefined;
      clearOrbit();
    },
    orbit(x: number, y: number) {
      dx = wrapAngleRad(dx - x * 0.0042);
      dy = clamp(dy - y * 0.0042, -2.33, 2.33);
    },
    zoom(d: number) {
      zoom = clamp(zoom * Math.exp(d * 0.001), 0.232, 3.7);
    },
  };
}
