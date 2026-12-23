import { MathUtils, Quaternion, Vector3, type PerspectiveCamera } from 'three/webgpu';
import { joint } from '@/plugins/sdk/model';
import type { VehicleContext } from '@/plugins/sdk';
import { ADULT_SCALE } from './proportions';

const { clamp, smoothstep } = MathUtils;

export function createBreathCamera({ model, sampleElevation }: VehicleContext) {
  const heading = new Quaternion();
  const target = new Vector3(),
    arm = new Vector3(),
    mouth = new Vector3();
  const socket = joint(model, 'Mouth');
  let previous: 'face' | 'wide' | undefined;
  let yaw = 0,
    pitch = 0,
    zoom = 1;
  function reset() {
    yaw = pitch = 0;
    zoom = 1;
    previous = undefined;
  }
  return {
    reset,
    get fStop() {
      return previous === 'face' ? 1.46 : undefined;
    },
    orbit(dx: number, dy: number) {
      yaw -= dx * 0.0042;
      pitch = clamp(pitch + dy * 0.0042, -1.57, 1.57);
    },
    zoom(delta: number) {
      zoom = clamp(zoom * Math.exp(0.001 * delta), 0.28, 3.4);
    },
    frame(t: number, camera: PerspectiveCamera) {
      const shot = t < 1.59 ? 'face' : 'wide';
      const cut = shot !== previous;
      if (cut) reset();
      previous = shot;
      const base = model.scene;
      base.getWorldQuaternion(heading);
      socket.getWorldPosition(mouth);
      let angle: number, height: number, distance: number;
      if (shot === 'face') {
        const push = smoothstep(t, 0, 1.724);
        const launch = smoothstep(t, 0.372, 1.653);
        angle = 0.719 - 0.452 * push;
        height = 0.091 - 0.124 * push;
        distance = 11.78 + 3.61 * launch;
        target
          .set(0, 0.121 - 0.351 * launch, 2.58 - 1.554 * launch)
          .multiplyScalar(ADULT_SCALE)
          .applyQuaternion(heading)
          .add(mouth);
      } else {
        const coast = smoothstep(t, 1.384, 4.216);
        const recover = smoothstep(t, 2.731, 4.063);
        angle = 0.416 + 0.514 * coast;
        height = 0.163 + 0.19 * coast;
        distance = 62.94 - 12.02 * coast - 10.12 * recover;
        target.set(0, -3.51 + recover * 3.47, -16.36 + 5.23 * coast + 9.045 * recover);
        base.localToWorld(target.multiplyScalar(ADULT_SCALE));
      }
      angle += yaw;
      height = clamp(height + pitch, -1.444, 1.444);
      arm
        .set(
          Math.cos(angle) * Math.cos(height),
          Math.sin(height),
          -Math.sin(angle) * Math.cos(height),
        )
        .multiplyScalar(distance * ADULT_SCALE * zoom * Math.max(1, 1.76 / camera.aspect))
        .applyQuaternion(heading);
      camera.position.copy(target).add(arm);
      const eye = camera.position;
      eye.y = Math.max(eye.y, Math.max(0, sampleElevation(eye.x, eye.z)) + 1.35);
      camera.up.set(0, 1, 0);
      camera.lookAt(target);
      camera.focus = eye.distanceTo(target);
      camera.fov = shot === 'face' ? 31.4 : 36.8;
      camera.near = clamp(distance * ADULT_SCALE * zoom * 0.164, 0.175, 3.2);
      camera.updateProjectionMatrix();
      return cut;
    },
  };
}
