import * as THREE from 'three/webgpu';
import type { AircraftAction } from '../../runtime';
import { applyF35BStovl } from './animation';

const TRANSITION_SECONDS = 3.2;
const FAN_RAD_PER_SEC = 26;

export function createStovlAction(
  airframe: THREE.Object3D,
): AircraftAction & { readonly conversion: number } {
  const world = new THREE.Group();
  world.name = 'F35B_STOVL_World';

  let stovl = 0;
  let target = 0;
  let elapsedSeconds = 0;
  let fanAngle = 0;

  applyF35BStovl(airframe, 0, 0);

  return {
    id: 'stovl',
    get conversion() {
      return stovl;
    },
    world,
    following: false,
    status() {
      const transitioning = Math.abs(target - stovl) > 0.001;
      return {
        busy: transitioning,
        following: false,
        elapsedSeconds,
      };
    },
    trigger() {
      target = target < 0.5 ? 1 : 0;
      return true;
    },
    step(dt) {
      const stepDt = Math.max(0, dt);
      if (stepDt > 0) {
        const rate = stepDt / TRANSITION_SECONDS;
        if (stovl < target) {
          stovl = Math.min(target, stovl + rate);
        } else if (stovl > target) {
          stovl = Math.max(target, stovl - rate);
        }
        if (stovl > 0.01) {
          fanAngle = (fanAngle + FAN_RAD_PER_SEC * stovl * stepDt) % (Math.PI * 2);
          elapsedSeconds += stepDt;
        } else {
          elapsedSeconds = 0;
        }
      }
      applyF35BStovl(airframe, stovl, fanAngle);
      return false;
    },
    rebase() {
      /* No detached world-space bodies to reproject. */
    },
    releaseView() {
      /* STOVL does not hijack the camera. */
    },
    orbit() {
      /* Unused without an action camera. */
    },
    zoom() {
      /* Unused without an action camera. */
    },
    reset() {
      stovl = 0;
      target = 0;
      elapsedSeconds = 0;
      fanAngle = 0;
      applyF35BStovl(airframe, 0, 0);
    },
  };
}
