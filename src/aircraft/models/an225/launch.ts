import * as THREE from 'three/webgpu';
import type { DisposableBag } from '@engine/core/disposable';
import { createLaunchCamera } from '@/camera/launch-camera';
import { LaunchCycle, RELEASE, HANDOFF } from '@/gameplay/launch';
import type { AircraftAction, AircraftEnvironment } from '../../runtime';
import { AscentTrack } from './trajectory';
import { createExhaust } from './exhaust';
import { createWake } from './wake';

export function createLaunch(
  aircraft: THREE.Object3D,
  body: THREE.Object3D,
  bag: DisposableBag,
  { params, sampleElevation, sampleCloudDensity }: AircraftEnvironment,
): AircraftAction {
  const mount = body.getObjectByName('Buran')!;
  const world = new THREE.Group();
  world.name = 'OrbitalFlight';
  const exhaust = createExhaust(world, mount, bag);
  const orbiter = mount.clone();
  orbiter.name = 'FreeOrbiter';
  world.add(orbiter);
  const latches: { joint: THREE.Object3D; side: number }[] = [];
  body.traverse((joint) => {
    const side: unknown = joint.userData['releaseSide'];
    if (typeof side === 'number') latches.push({ joint, side });
  });
  const sequence = new LaunchCycle();
  const track = new AscentTrack();
  const lens = createLaunchCamera(aircraft, sampleElevation);
  const wake = createWake(world, track, bag);
  const right = new THREE.Vector3();
  const ray = new THREE.Vector3();
  const sound = {
    kind: 'launch' as const,
    time: 0,
    distanceM: 0,
    rangeM: 0,
    pan: 0,
    restoring: false,
  };
  let following = false;
  let prepared = false;
  function mechanism() {
    mount.visible = sequence.attached;
    const angle = sequence.latch * 1.044;
    for (const { joint, side } of latches) joint.rotation.z = -angle * side;
  }
  function reset() {
    sequence.reset();
    mechanism();
    orbiter.visible = false;
    following = false;
    lens.reset();
    wake.hide();
    exhaust.hide();
  }
  reset();
  return {
    id: 'launch',
    world,
    reset,
    get following() {
      return following;
    },
    get climbM() {
      return sequence.climbM;
    },
    get shadowFocus() {
      return following ? lens.focus : undefined;
    },
    get sound() {
      return sequence.busy ? sound : undefined;
    },
    status: () => ({
      busy: sequence.busy,
      following,
      command: sequence.command,
      elapsedSeconds: Math.min(sequence.time, HANDOFF),
    }),
    prepare(draw) {
      if (prepared || sequence.phase !== 'carried') return;
      const culled: THREE.Object3D[] = [];
      try {
        orbiter.visible = true;
        exhaust.prepare();
        wake.prepare();
        world.traverseVisible((obj) => {
          if (obj.frustumCulled) {
            obj.frustumCulled = false;
            culled.push(obj);
          }
        });
        draw();
        prepared = true;
      } finally {
        for (const obj of culled) obj.frustumCulled = true;
        reset();
      }
    },
    trigger(follow) {
      if (!sequence.trigger()) return false;
      following = follow;
      lens.reset();
      return true;
    },
    step(dt, velocity, wind, camera) {
      if (sequence.phase === 'carried' || sequence.phase === 'away') return false;
      const attached = mount.visible;
      sequence.advance(dt);
      const t = sequence.time;
      mechanism();
      const returning = sequence.phase === 'restore';
      if (sequence.airborne) {
        if (attached) track.release(aircraft, mount, velocity, t - RELEASE);
        track.separate(t, aircraft.position.y, velocity.y);
        track.sample(t, orbiter.position, orbiter.quaternion);
        sequence.observeAltitude(orbiter.position.y);
      }
      const flying = sequence.airborne;
      orbiter.visible = flying;
      if (!sequence.busy) following = false;
      const vehicle = flying ? orbiter : mount;
      const cut =
        following &&
        lens.frame(t, dt, camera, params.cameraMode, returning, vehicle, track.heading, flying);
      const source = exhaust.align(vehicle);
      const inside = !following && params.cameraMode === 'cockpit';
      if (flying || (sequence.phase === 'launch' && !inside)) {
        const cloud = sampleCloudDensity(source.x, source.y, source.z, t);
        exhaust.update(t, params.reduceFlashes, cloud);
        if (flying) wake.update(t, camera, params.sunElevation, wind, cloud);
      } else {
        exhaust.hide();
        wake.hide();
      }
      if (sequence.busy) {
        sound.time = t;
        sound.restoring = returning;
        sound.distanceM = camera.position.distanceTo(aircraft.position);
        right.set(1, 0, 0).applyQuaternion(camera.quaternion);
        ray.subVectors(returning ? aircraft.position : source, camera.position);
        sound.rangeM = ray.length();
        sound.pan = right.dot(ray.normalize());
      }
      return cut;
    },
    rebase(project) {
      if (sequence.airborne) track.rebase(project);
    },
    releaseView() {
      following = false;
    },
    orbit: lens.orbit,
    zoom: lens.zoom,
  };
}
