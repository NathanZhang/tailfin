import * as THREE from 'three/webgpu';
import type { VehicleContext, VehiclePose } from '@/plugins/sdk';
import { joint } from '@/plugins/sdk/model';
import { primaryAction } from '@/plugins/sdk/primary-action';
import { createBreathCamera } from './breath-camera';
import { createPlume } from './plume';
import { createSound, type WingAndBreath } from './sound';
import { dress } from './scales';
import { ADULT_SCALE } from './proportions';

const swell = (t: number, start: number, end: number) => THREE.MathUtils.smoothstep(t, start, end);
const duration = 4.16;

export function createBreath(context: VehicleContext) {
  const { model, bag } = context;
  const world = new THREE.Group();
  world.name = 'Breath';
  const throat = joint(model, 'Mouth');
  const plume = createPlume(bag);
  const { light, animate } = dress(context);
  plume.jet.scale.setScalar(ADULT_SCALE);
  world.add(plume.jet);
  const aim = new THREE.Vector3();
  const nozzle = new THREE.Vector3();
  const drift = new THREE.Vector3();
  const flamePoint = new THREE.Vector3();
  const direction = new THREE.Quaternion();
  const relativeWind = new THREE.Vector3();
  const trail = new THREE.Vector3();
  const audio: WingAndBreath = { age: 0, distanceM: 0, phase: 0, power: 0, inhale: 0, fire: 0 };
  let drag = 0;
  let active = false,
    time = 0,
    detached = false,
    prepared = false;
  function reset() {
    active = detached = false;
    plume.jet.visible = false;
    trail.setScalar(0);
    time = audio.inhale = audio.fire = 0;
    light(world.position, 0);
  }
  const action = primaryAction(
    {
      world,
      status: () => ({ busy: active, elapsedSeconds: time }),
      trigger() {
        if (active) return false;
        time = 0;
        active = true;
        return true;
      },
      prepare(draw) {
        if (prepared) return;
        const visible = plume.jet.visible;
        try {
          plume.jet.visible = true;
          draw();
          prepared = true;
        } finally {
          plume.jet.visible = visible;
        }
      },
      step(dt, velocity, wind, camera) {
        throat.getWorldQuaternion(direction);
        throat.getWorldPosition(nozzle);
        nozzle.add(
          aim.set(0, -1.763, -0.119).multiplyScalar(ADULT_SCALE).applyQuaternion(direction),
        );
        aim.set(0, 1, -0.224).normalize().applyQuaternion(direction);
        audio.distanceM = nozzle.distanceTo(camera.position);
        if (detached) {
          const decay = Math.exp(-drag * dt);
          world.position.addScaledVector(drift, (1 - decay) / drag);
          drift.multiplyScalar(decay);
          drift.x += wind.x * (1 - decay);
          drift.z += wind.z * (1 - decay);
        } else {
          world.position.copy(nozzle);
          world.lookAt(flamePoint.copy(nozzle).add(aim));
          relativeWind
            .set(wind.x, 0, wind.z)
            .sub(velocity)
            .applyQuaternion(direction.copy(world.quaternion).invert());
          if (trail.lengthSq() === 0) trail.copy(aim);
          trail.lerp(aim, 1 - Math.exp(-4.5 * dt));
          relativeWind.addScaledVector(
            flamePoint.subVectors(trail, aim).applyQuaternion(direction),
            127,
          );
          plume.wind.value
            .set(relativeWind.x, relativeWind.y)
            .multiplyScalar(0.045 / Math.max(1, velocity.length() / 81))
            .clampLength(0, 1.39);
          if (time >= 3.04) {
            drift.copy(velocity);
            drag = Math.min(1.06, 58 / Math.max(1, drift.length()));
            detached = true;
          }
        }
        plume.time.value = time;
        plume.front.value = swell(time, 0.501, 1.174) * 51;
        plume.tail.value = swell(time, 2.963, 3.822) * 52;
        const reduced = context.reduceFlashes();
        plume.power.value =
          swell(time, 0.481, 0.723) * (1 - swell(time, 3.291, 3.813)) * (reduced ? 0.672 : 1);
        plume.jet.visible = active && plume.power.value > 0.001;
        light(
          flamePoint.copy(nozzle).addScaledVector(aim, 1.52 * ADULT_SCALE),
          (audio.inhale * 0.314 + audio.fire * (1.311 + 0.121 * Math.sin(21 * time))) *
            (reduced ? 0.35 : 1),
        );
      },
      rebase(reproject) {
        if (!detached) return;
        const point = reproject(world.position.x, world.position.z);
        world.position.set(point.x, world.position.y, point.z);
      },
      reset,
    },
    createBreathCamera(context),
  );
  function advance(frame: VehiclePose) {
    animate(frame);
    if (active) {
      time += frame.dt;
      if (time >= duration) reset();
    }
    audio.age = time;
    audio.power = frame.cycle?.intensity ?? 0;
    audio.phase = frame.cycle?.phaseRad ?? 0;
    audio.inhale = swell(time, 0, 0.321) * (1 - swell(time, 0.377, 0.79));
    audio.fire = swell(time, 0.486, 0.681) * (1 - swell(time, 2.853, 3.473));
    return {
      inhale: audio.inhale,
      open: swell(time, 0.283, 0.584) * (1 - swell(time, 2.892, 3.518)),
    };
  }
  return { advance, action, sound: createSound(audio) };
}
