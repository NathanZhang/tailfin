import { ease } from '@engine/core/math';
import * as THREE from 'three/webgpu';
import type { DisposableBag } from '@engine/core/disposable';
import type { AircraftAction, AircraftEnvironment } from '../../runtime';
import { createAirdropCamera } from '@/camera/airdrop-camera';
import {
  ACTION_DURATION,
  type AirMass,
  distanceToLip,
  doorTravel,
  FallingLoad,
  LAST_RELEASE,
  RAMP_OPEN,
  lineTension,
  LOAD_COUNT,
  rampTravel,
  releaseTime,
  ROLLER_SPEED,
  ROLLER_START,
} from '@/gameplay/airdrop';
import { rollerShadows } from './cargo-finishes';
import { parachutes } from './canopy';

const UP = new THREE.Vector3(0, 1, 0);
const PASS_LIMIT = 24;

function bindSignals(hold: THREE.Object3D) {
  const lamps = new Map<string, THREE.MeshStandardMaterial>();
  hold.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const m: unknown = obj.material;
    if (!(m instanceof THREE.MeshStandardMaterial)) return;
    if (m.name === 'Signal' || m.name === 'HoldRed') {
      m.emissive.set(m.name === 'Signal' ? 0x42ff71 : 0xff250b);
      m.color.multiplyScalar(0.23);
      lamps.set(m.name, m);
    }
  });
  return (t: number) => {
    const rolling =
      ease(RAMP_OPEN - 0.1, ROLLER_START, t) - ease(LAST_RELEASE + 0.16, LAST_RELEASE + 0.32, t);
    for (const [name, lamp] of lamps)
      lamp.emissiveIntensity = (name === 'Signal' ? rolling : 1 - rolling) * 3.52;
  };
}

function makeJacks(body: THREE.Object3D, ramp: THREE.Object3D, bag: DisposableBag) {
  const frame = bag.track(
    new THREE.MeshStandardMaterial({ color: 0x848681, metalness: 0.51, roughness: 0.46 }),
  );
  const chrome = bag.track(
    new THREE.MeshStandardMaterial({ color: 0xbfc5c8, metalness: 0.81, roughness: 0.22 }),
  );
  const rod = bag.track(new THREE.CylinderGeometry(0.048, 0.048, 1, 12).translate(0, 0.5, 0));
  const sleeve = bag.track(
    new THREE.CylinderGeometry(0.079, 0.087, 1.49, 12).translate(0, 0.745, 0),
  );
  const direction = new THREE.Vector3();
  const pair = ['L', 'R'].map((side) => {
    const anchor = body.getObjectByName('JackMount' + side)!;
    const foot = body.getObjectByName('RampJack' + side)!;
    const shaft = new THREE.Mesh(rod, chrome);
    const casing = new THREE.Mesh(sleeve, frame);
    anchor.add(shaft, casing);
    return { anchor, foot, shaft, casing };
  });
  return () => {
    ramp.updateMatrix();
    for (const { anchor, foot, shaft, casing } of pair) {
      direction.copy(foot.position).applyMatrix4(ramp.matrix).sub(anchor.position);
      shaft.scale.y = direction.length();
      shaft.quaternion.setFromUnitVectors(UP, direction.normalize());
      casing.quaternion.copy(shaft.quaternion);
      anchor.visible = ramp.rotation.x > 0;
    }
  };
}

export function createAirdrop(
  aircraft: THREE.Object3D,
  body: THREE.Object3D,
  template: THREE.Object3D,
  bag: DisposableBag,
  { params, sampleElevation, sampleCloudDensity }: AircraftEnvironment,
): AircraftAction {
  const world = new THREE.Group();
  world.name = 'Airdrop';
  const deck = aircraft.getObjectByName('FlightDeck')!;
  const ramp = body.getObjectByName('CargoRamp')!;
  const door = body.getObjectByName('AftDoor')!;
  const hold = body.getObjectByName('CargoHold')!;
  const lip = ramp.position.z + Number(ramp.userData['lip']) + 0.63;
  const updateShadows = rollerShadows(bag, ramp, hold, lip);
  const updateJacks = makeJacks(body, ramp, bag);
  const updateSignals = bindSignals(hold);
  const lamps = [0.86, 5.54, 10.09].map((z) => {
    const lamp = bag.track(new THREE.PointLight(0xffcf9e, 0, 7.2, 2));
    lamp.name = 'HoldLight';
    lamp.position.set(z > 9 ? -0.8 : 0, z > 9 ? 0.498 : 1.624, z);
    body.add(lamp);
    return lamp;
  });
  const sound = {
    kind: 'airdrop' as const,
    time: 0,
    distanceM: 0,
    loads: Array.from({ length: LOAD_COUNT }, () => ({ age: -1, distanceM: 0, pan: 0 })),
  };
  const listenerRight = new THREE.Vector3();
  const density = (p: THREE.Vector3) => sampleCloudDensity(p.x, p.y, p.z, time);
  const lens = createAirdropCamera(aircraft, sampleElevation, density);
  const chutes = parachutes(bag);
  const anchor = new THREE.Vector3();
  const start = new THREE.Vector3();
  const extra = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const angles = new THREE.Euler(0, 0, 0, 'YXZ');

  function createLoad(index: number) {
    const pallet = template.clone();
    const packaged = pallet.getObjectByName('DeploymentBag')!;
    const packedPosition = packaged.position.clone();
    const near = pallet.getObjectByName('Supplies')!;
    const far = pallet.getObjectByName('DistantSupplies')!;
    const turn = (index + Math.floor(index / 4)) % 4;
    near.rotation.y = far.rotation.y = -Math.PI * 0.5 * turn;
    const silk = chutes.create(index);
    pallet.add(silk.webbing);
    pallet.visible = silk.root.visible = false;
    world.add(pallet, silk.root);
    const drift = new FallingLoad(index);
    const launch = new THREE.Quaternion();
    const facing = new THREE.Quaternion();
    const x = drift.side * 1.159;
    function resetLoad() {
      pallet.visible = silk.root.visible = false;
      silk.webbing.visible = false;
      drift.released = false;
      drift.age = 0;
      far.visible = false;
      near.visible = packaged.visible = true;
      packaged.position.copy(packedPosition);
      packaged.quaternion.identity();
      packaged.scale.setScalar(1);
    }
    function slide(t: number, velocity: THREE.Vector3) {
      const age = t - releaseTime(index);
      start
        .set(x, ramp.position.y, lip - distanceToLip(index, t))
        .applyQuaternion(aircraft.quaternion)
        .add(aircraft.position);
      pallet.visible = true;
      if (age < 0) {
        pallet.position.copy(start);
        pallet.quaternion.copy(aircraft.quaternion);
        return;
      }
      launch.copy(aircraft.quaternion);
      angles.setFromQuaternion(launch, 'YXZ');
      facing.setFromAxisAngle(UP, angles.y);
      start.addScaledVector(velocity, -age);
      extra
        .set(drift.side * 0.833, 0, ROLLER_SPEED)
        .applyQuaternion(launch)
        .add(velocity);
      drift.release(start, extra, direction.set(1, 0, 0).applyQuaternion(facing));
    }
    function fly(dt: number, wind: AirMass) {
      drift.step(dt, wind, sampleElevation);
      const t = drift.age;
      const settle = drift.landedAt === null ? 0 : ease(0, 0.53, t - drift.landedAt);
      const p = drift.position;
      pallet.position.set(p.x, p.y, p.z);
      const pitch = 0.328 * Math.sin(3 * t) * Math.exp(-0.57 * t);
      const tension = lineTension(t);
      const oscillation =
        Math.sin((t - 2.13) * 2.1 + index * 0.476) * Math.exp(-Math.max(0, t - 2.17) * 0.536);
      const roll = drift.side * 0.091 * Math.sin(3.1 * t) * Math.exp(-0.381 * t);
      const sweep = Math.sin(1.45 * t + index) * 0.106;
      rotation.setFromEuler(
        angles.set(pitch - 0.13 * oscillation * tension, sweep * tension, roll),
      );
      pallet.quaternion
        .copy(launch)
        .slerp(facing, ease(0.13, 2.74, t))
        .multiply(rotation)
        .slerp(facing, settle);
      const fore = (oscillation * 0.169 + 0.039 * Math.sin(t * 1.87)) * tension;
      const cross = (drift.side * 0.036 + sweep * 0.715) * tension;
      const theta = 1.246 * (1 - tension) - fore;
      extra
        .set(-cross, 0, fore)
        .multiplyScalar(12.14 * (1 - settle))
        .applyQuaternion(facing);
      pallet.position.add(extra);
      direction
        .set(drift.side * 0.182 * (1 - tension) + cross, Math.cos(theta), Math.sin(theta))
        .normalize()
        .applyQuaternion(facing)
        .lerp(UP, settle)
        .normalize();
      silk.root.quaternion.setFromUnitVectors(UP, direction).multiply(facing);
      const extended = ease(0.047, 0.532, t);
      silk.root.position
        .set(0, 1.996, 0)
        .applyQuaternion(pallet.quaternion)
        .add(pallet.position)
        .addScaledVector(direction, 1.993 * extended);
      silk.root.position.y = THREE.MathUtils.lerp(
        silk.root.position.y,
        p.y + 0.374,
        drift.landedAt === null ? 0 : ease(0.177, 3.24, t - drift.landedAt),
      );
      anchor
        .copy(silk.root.position)
        .sub(pallet.position)
        .applyQuaternion(rotation.copy(pallet.quaternion).invert());
      silk.update(t, drift.landedAt, anchor);
      const unfold = ease(0.063, 0.663, t);
      if (unfold < 1) {
        extra.copy(direction).applyQuaternion(rotation);
        packaged.position
          .copy(anchor)
          .addScaledVector(extra, 20.6 * silk.root.scale.y)
          .lerp(packedPosition, 1 - ease(0.035, 0.292, t));
        rotation.setFromUnitVectors(UP, extra);
        packaged.quaternion.identity().slerp(rotation, unfold);
        packaged.scale.set(1 - unfold * 0.947, 1 + unfold * 1.14, 1 - unfold * 0.928);
      }
    }
    resetLoad();
    function detail(camera: THREE.PerspectiveCamera, t: number) {
      if (!pallet.visible) return;
      const distance = pallet.position.distanceTo(camera.position);
      const behind = index >= 4 && !drift.released && t < releaseTime(index - 4);
      const projected = (2 * camera.projectionMatrix.elements[5]) / Math.max(1, distance);
      near.visible = projected > 0.043 && !behind;
      far.visible = !near.visible;
      packaged.visible = drift.age < 0.663 && projected > 0.043;
      silk.webbing.visible = distance < 320 && silk.root.visible;
      silk.detail(distance, projected);
    }
    function primeLoad() {
      slide(RAMP_OPEN, extra);
      far.visible = true;
      anchor.set(0, 4, 0);
      silk.root.position.copy(pallet.position).add(anchor);
      silk.update(2.4, null, anchor);
      if (index >= LOAD_COUNT / 2) silk.detail(2000, 0);
    }
    return {
      pallet,
      canopy: silk.root,
      facing,
      drift,
      slide,
      fly,
      detail,
      prepare: primeLoad,
      reset: resetLoad,
    };
  }
  const loads = () => Array.from({ length: LOAD_COUNT }, (_, i) => createLoad(i));
  let busy = false;
  let following = false;
  let time = 0;
  let current = loads();
  const passes = [current];
  const frustum = new THREE.Frustum();
  const projection = new THREE.Matrix4();
  const bounds = new THREE.Sphere(new THREE.Vector3(), 26);

  function acquirePass() {
    const free = passes.findIndex((pass) => pass.every((load) => !load.drift.released));
    if (free >= 0) return passes.splice(free, 1)[0]!;
    if (passes.length < PASS_LIMIT) return loads();
    const oldest = passes.shift()!;
    for (const load of oldest) load.reset();
    return oldest;
  }

  function updateVisibility(camera: THREE.PerspectiveCamera, dt: number) {
    let tested = false;
    let visible = busy;
    for (const pass of passes) {
      for (const load of pass) {
        const { drift, pallet } = load;
        if (!pallet.visible) continue;
        if (dt > 0 && drift.canRetire(pallet.position.distanceToSquared(aircraft.position))) {
          if (!tested) {
            camera.updateWorldMatrix(true, false);
            projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
            frustum.setFromProjectionMatrix(
              projection,
              camera.coordinateSystem,
              camera.reversedDepth,
            );
            tested = true;
          }
          bounds.center.copy(pallet.position);
          if (!frustum.intersectsSphere(bounds)) {
            load.reset();
            continue;
          }
        }
        load.detail(camera, time);
        visible = true;
      }
    }
    world.visible = visible;
  }
  function mechanism(t: number) {
    const open = rampTravel(t);
    const upper = doorTravel(t);
    ramp.rotation.x = Number(ramp.userData['travel']) * open;
    door.rotation.x = Number(door.userData['travel']) * upper;
    hold.visible = upper + open > 0;
    for (const lamp of lamps) lamp.intensity = upper * (lamp.position.z > 9 ? 11 : 23);
    updateShadows(t);
    updateJacks();
    updateSignals(t);
  }
  function reset() {
    following = busy = false;
    time = 0;
    mechanism(time);
    lens.reset();
    for (const pass of passes) for (const load of pass) load.reset();
    world.visible = false;
  }
  reset();
  let prepared = false;
  function prepare(draw: () => void) {
    if (prepared || busy) return;
    const inside = deck.visible;
    const culled: THREE.Object3D[] = [];
    try {
      body.visible = world.visible = true;
      deck.visible = false;
      mechanism(RAMP_OPEN);
      for (const bundle of current) bundle.prepare();
      for (const group of [body, world])
        group.traverseVisible((obj) => {
          if (obj.frustumCulled) {
            obj.frustumCulled = false;
            culled.push(obj);
          }
        });
      draw();
      prepared = true;
    } finally {
      for (const obj of culled) obj.frustumCulled = true;
      body.visible = !inside;
      deck.visible = inside;
      reset();
    }
  }
  return {
    id: 'airdrop',
    world,
    prepare,
    paint: chutes.paint,
    get sound() {
      return busy ? sound : undefined;
    },
    get shadowFocus() {
      return following ? lens.shadowFocus : undefined;
    },
    get following() {
      return following;
    },
    status: () => ({ busy, following, elapsedSeconds: time }),
    trigger(follow) {
      if (busy) return false;
      current = acquirePass();
      passes.push(current);
      following = follow;
      busy = world.visible = true;
      time = 0;
      lens.reset();
      return true;
    },
    step(dt, velocity, wind, camera) {
      if (!world.visible) return false;
      if (busy) {
        time = time + dt >= ACTION_DURATION - 1e-9 ? ACTION_DURATION : time + dt;
        mechanism(time);
        if (time >= ACTION_DURATION) following = busy = false;
      }
      for (const pass of passes) {
        for (const load of pass) {
          if (load.drift.released) {
            load.fly(dt, wind);
          } else if (pass === current && busy && hold.visible) {
            load.slide(time, velocity);
            if (load.drift.released) load.fly(time - releaseTime(load.drift.index), wind);
          }
        }
      }
      const cut = following && lens.frame(time, dt, camera, params.cameraMode, current[0]!);
      chutes.illuminate(params.sunElevation, density(camera.position));
      if (busy) {
        sound.time = time;
        sound.distanceM = camera.position.distanceTo(aircraft.position);
        listenerRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
        for (const { drift, pallet } of current) {
          const source = sound.loads[drift.index]!;
          source.age = drift.released ? drift.age : -1;
          if (!drift.released) continue;
          extra.subVectors(pallet.position, camera.position);
          source.distanceM = extra.length();
          source.pan = extra.normalize().dot(listenerRight);
        }
      }
      updateVisibility(camera, dt);
      return cut;
    },
    rebase(reproject) {
      if (!world.visible) return;
      for (const pass of passes) {
        for (const { drift } of pass) {
          if (!drift.released) continue;
          const p = drift.position;
          const next = reproject(p.x, p.z);
          p.x = next.x;
          p.z = next.z;
        }
      }
    },
    releaseView() {
      following = false;
    },
    orbit: lens.orbit,
    zoom: lens.zoom,
    reset,
  };
}
