import { DisposableBag } from '@engine/core/disposable';
import * as THREE from 'three/webgpu';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createAirdrop } from '@/aircraft/models/c17/airdrop';
import { factoryFinish } from '@/aircraft/finish';
import { DEFAULT_FLIGHT_SETTINGS } from '@/config/constants';
import {
  ACTION_DURATION,
  FIRST_RELEASE,
  LAST_RELEASE,
  LOAD_COUNT,
  releaseTime,
} from '@/gameplay/airdrop';
import { loadTestModel } from './glb';

const clear = vi.fn<() => void>();
const label = vi.fn<(text: string) => void>();
vi.mock('@engine/three/canvas-texture', () => ({
  createPaint: () => ({
    texture: new THREE.Texture(),
    ctx: {
      clearRect: clear,
      save() {},
      restore() {},
      translate() {},
      transform() {},
      scale() {},
      measureText: () => ({
        actualBoundingBoxLeft: 0,
        actualBoundingBoxRight: 100,
        actualBoundingBoxAscent: 80,
        actualBoundingBoxDescent: 20,
        width: 100,
      }),
      fillText: label,
      createLinearGradient: () => ({ addColorStop() {} }),
      fillRect() {},
      beginPath() {},
      moveTo() {},
      quadraticCurveTo() {},
      stroke() {},
    },
  }),
}));

let scene: THREE.Object3D;
beforeAll(async () => {
  scene = await loadTestModel('c-17');
});

function flight(speed = 231, sampleCloudDensity = () => 0) {
  const aircraft = scene.clone();
  const get = (name: string) => aircraft.getObjectByName(name)!;
  const bag = new DisposableBag();
  const action = createAirdrop(aircraft, get('Airframe'), get('ReliefPallet'), bag, {
    params: { ...DEFAULT_FLIGHT_SETTINGS, aircraft: 'c-17', cameraMode: 'chase' },
    sampleElevation: () => 0,
    sampleCloudDensity,
    getSatelliteMapSource: () => null,
  });
  const velocity = new THREE.Vector3(0, 0, -speed);
  const wind = { x: 0, z: 0 };
  const camera = new THREE.PerspectiveCamera(52, 16 / 9);
  aircraft.position.y = 4700;
  function step(dt: number) {
    aircraft.position.addScaledVector(velocity, dt);
    camera.position.copy(aircraft.position).add(new THREE.Vector3(0, 9, 70));
    camera.lookAt(aircraft.position);
    const cut = action.step(dt, velocity, wind, camera);
    action.world.updateMatrixWorld(true);
    return cut;
  }
  function advance(seconds: number) {
    const frames = Math.ceil(seconds * 30);
    for (let i = 0; i < frames; i++) step(seconds / frames);
  }
  const find = (name: string) => action.world.children.filter((x) => x.name === name);
  return { action, step, get, camera, aircraft, advance, find, bag, wind };
}

describe('C-17 action in world space', () => {
  it('repaints the shared print with the tail initials and clears it when hidden', () => {
    const { action, bag } = flight();
    const finish = factoryFinish('c-17');
    clear.mockClear();
    label.mockClear();
    for (const text of ['Western Pacific Airlines', '星河航空'])
      action.paint!({ ...finish, airline: { visible: true, text } });
    action.paint!({ ...finish, airline: { visible: false, text: '星河航空' } });
    expect(label.mock.calls.map(([text]) => text)).toEqual(['WA', '星河']);
    expect(clear).toHaveBeenCalledTimes(3);
    bag.dispose();
  });

  it('prepares offscreen once, rejects re-entry and freezes both detached and attached parts', () => {
    const { action, camera, get, find, step, advance, bag } = flight();
    const draw = vi.fn<() => void>();
    action.prepare!(draw);
    action.prepare!(draw);
    expect(draw).toHaveBeenCalledOnce();
    expect(action.world.visible).toBe(false);
    expect(action.trigger(true)).toBe(true);
    advance(FIRST_RELEASE + 0.9);
    const loads = find('ReliefPallet');
    const canopies = find('Parachute');
    expect(loads).toHaveLength(LOAD_COUNT);
    expect(canopies.filter((x) => x.visible)).toHaveLength(4);
    const before = [camera, get('CargoRamp'), ...loads, ...canopies];
    const position = before.map((x) => x.position.clone());
    const time = action.status();
    expect(action.trigger(false)).toBe(false);
    step(0);
    expect(action.status()).toEqual(time);
    for (const [i, node] of before.entries())
      expect(node.position.distanceTo(position[i]!)).toBeLessThan(1e-7);
    action.orbit(31, -17);
    action.zoom(-26);
    step(0);
    expect(camera.position.distanceTo(position[0]!)).toBeGreaterThan(0.1);
    expect(action.status()).toEqual(time);
    action.releaseView();
    expect(action.following).toBe(false);
    advance(0.12);
    expect(loads[0]!.position.y).toBeLessThan(position[2]!.y);
    action.reset();
    expect(action.world.visible).toBe(false);
    expect(action.sound).toBeUndefined();
    expect(get('CargoRamp').rotation.x).toBe(0);
    expect(get('AftDoor').rotation.x).toBe(0);
    bag.dispose();
  });

  it.each([64, 231])(
    'keeps the airframe clear of the paused extraction view at %i m/s',
    (speed) => {
      const { action, step, advance, find, camera, aircraft, get, bag } = flight(speed);
      aircraft.rotation.x = speed === 64 ? 0.12 : 0.026;
      action.trigger(true);
      advance(FIRST_RELEASE + 0.15);
      action.zoom(-1498);
      action.orbit(-231, 126);
      const ray = new THREE.Raycaster();
      const load = find('ReliefPallet')[0]!;
      for (const rise of [0, 200]) {
        action.orbit(0, rise);
        step(0);
        aircraft.updateMatrixWorld(true);
        const target = load.localToWorld(new THREE.Vector3(0, 1, 0));
        ray.set(camera.position, target.clone().sub(camera.position).normalize());
        ray.far = camera.position.distanceTo(target);
        expect(ray.intersectObject(get('Airframe'))).toHaveLength(0);
      }
      bag.dispose();
    },
  );

  it('keeps a paused close-up on the fabric when orbiting and resumes without unwinding a full turn', () => {
    const { action, camera, step, advance, find, bag } = flight();
    action.trigger(true);
    advance(FIRST_RELEASE + 3.1);
    const held = action.status();
    const position = camera.position.clone();
    action.orbit((2 * Math.PI) / 0.0042, 0);
    step(0);
    expect(camera.position.distanceTo(position)).toBeLessThan(1e-6);
    step(1 / 60);
    expect(camera.position.distanceTo(position)).toBeLessThan(1.5);
    action.zoom(-1600);
    action.orbit(186, 60);
    step(0);
    camera.updateMatrixWorld();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(), camera);
    const [cloth] = ray.intersectObject(find('Parachute')[0]!.children[0]!);
    expect(cloth?.distance).toBeGreaterThan(4);
    expect(cloth?.uv?.y).toBeGreaterThan(0.1);
    expect(cloth?.uv?.y).toBeLessThan(0.6);
    expect(action.status().elapsedSeconds).toBeCloseTo(held.elapsedSeconds + 1 / 60);
    bag.dispose();
  });

  it('matches the release, rigging and tracking shot at 24 and 120 fps in a crosswind', () => {
    function take(fps: number) {
      const { action, step, camera, find, bag, wind } = flight();
      try {
        wind.x = 9.4;
        wind.z = -4.6;
        action.trigger(true);
        for (let n = 0; n < 6.75 * fps; n++) step(1 / fps);
        const canopies = find('Parachute');
        const nodes = [camera, ...find('ReliefPallet'), ...canopies];
        camera.updateMatrixWorld();
        const transforms = nodes.flatMap((node) => node.matrixWorld.toArray());
        const poses = canopies.flatMap((node) => {
          const [cloth, lines] = node.children as THREE.Mesh[];
          expect(lines!.morphTargetInfluences).toEqual(cloth!.morphTargetInfluences);
          return cloth!.morphTargetInfluences!;
        });
        return [...transforms, ...poses, camera.fov];
      } finally {
        bag.dispose();
      }
    }
    const film = take(24);
    const live = take(120);
    expect(live).toHaveLength(film.length);
    const errors = live.map((value, i) => Math.abs(value - film[i]!));
    expect(Math.max(...errors)).toBeLessThan(1e-7);
  });

  it('chooses close views in cloud and retains each composition through changes in visibility', () => {
    let density = 0.92;
    const { action, step, advance, camera, find, bag } = flight(180, () => density);
    action.trigger(true);
    const first = find('ReliefPallet')[0]!;
    advance(FIRST_RELEASE + 0.92);
    expect(camera.position.distanceTo(first.position)).toBeLessThan(40);
    const eye = camera.position.clone();
    density = 0;
    step(0);
    expect(camera.position.distanceTo(eye)).toBeLessThan(1e-7);
    density = 0.92;
    advance(ACTION_DURATION - action.status().elapsedSeconds - 0.28);
    expect(camera.position.distanceTo(first.position)).toBeLessThan(40);
    expect(camera.position.y - first.position.y).toBeGreaterThan(17);
    eye.copy(camera.position);
    density = 0;
    step(0.01);
    expect(camera.position.distanceTo(eye)).toBeLessThan(1);
    bag.dispose();
  });

  it.each([24, 60, 120])(
    'matches the first pallet across one cut and returns directly at %i fps',
    (fps) => {
      const { action, camera, step, aircraft, find, bag } = flight();
      const cargo = find('ReliefPallet')[0]!;
      const center = new THREE.Vector3();
      const before = new THREE.Vector3();
      action.trigger(true);
      step(0);
      const cuts: { time: number; jump: number }[] = [];
      const lenses = new Set<number>();
      const hold: number[] = [];
      for (let i = 0; i < Math.ceil(ACTION_DURATION * fps); i++) {
        const cut = step(1 / fps);
        if (!action.following) break;
        camera.updateMatrixWorld();
        cargo
          .localToWorld(center.set(0, 1, 0))
          .project(camera)
          .setZ(0);
        const time = action.status().elapsedSeconds;
        if (cut) cuts.push({ time, jump: center.distanceTo(before) });
        if (cuts.length) lenses.add(camera.fov);
        if (time > ACTION_DURATION - 0.7) hold.push(camera.position.distanceTo(cargo.position));
        before.copy(center);
      }
      expect(cuts).toHaveLength(1);
      expect(cuts[0]!.time).toBeGreaterThan(FIRST_RELEASE);
      expect(cuts[0]!.jump).toBeLessThan(0.05);
      expect(lenses.size).toBe(1);
      expect(hold.length).toBeGreaterThan(fps / 2);
      expect(Math.max(...hold) - Math.min(...hold)).toBeLessThan(0.6);
      expect(action.status()).toMatchObject({ busy: false, following: false });
      expect(camera.position.clone().sub(aircraft.position).toArray()).toEqual([0, 9, 70]);
      bag.dispose();
    },
  );

  it.each([64, 132, 251])(
    'holds the lead load in view through the last opening at %i m/s',
    (speed) => {
      const { action, camera, advance, aircraft, find, bag } = flight(speed);
      action.trigger(true);
      const crowns = find('Parachute');
      const cargo = find('ReliefPallet')[0]!;
      const center = new THREE.Vector3();
      const screen = new THREE.Vector3();
      advance(FIRST_RELEASE + 0.2);
      while (action.following) {
        camera.updateMatrixWorld();
        screen.copy(cargo.position).project(camera);
        expect(Math.max(Math.abs(screen.x), Math.abs(screen.y))).toBeLessThan(0.8);
        for (const crown of crowns) {
          if (!crown.visible) continue;
          crown.localToWorld(center.set(0, 13.7, 0));
          expect(camera.position.distanceTo(center)).toBeGreaterThan(14);
        }
        crowns[0]!.localToWorld(center.set(0, 13.7, 0)).project(camera);
        expect(Math.max(Math.abs(center.x), Math.abs(center.y))).toBeLessThan(0.8);
        screen.copy(aircraft.position).project(camera);
        expect(screen.x).toBeGreaterThan(center.x);
        advance(0.1);
      }
      expect(action.status().elapsedSeconds - LAST_RELEASE).toBeGreaterThan(2.5);
      bag.dispose();
    },
  );

  it('leaves room for the two expanding sleeves at low airspeed', () => {
    const { action, camera, advance, find, bag } = flight(64);
    camera.aspect = 1.56;
    action.trigger(true);
    const domes = find('Parachute')
      .slice(0, 2)
      .map((c) => c.children[0] as THREE.Mesh);
    const point = new THREE.Vector3();
    advance(FIRST_RELEASE + 0.6);
    let extent = 0;
    for (let i = 0; i < 17; i++) {
      camera.updateMatrixWorld();
      for (const dome of domes) {
        const positions = dome.geometry.getAttribute('position');
        for (let v = 0; v < positions.count; v += 7) {
          dome.getVertexPosition(v, point).applyMatrix4(dome.matrixWorld).project(camera);
          extent = Math.max(extent, Math.abs(point.x), Math.abs(point.y));
        }
      }
      advance(0.1);
    }
    expect(extent).toBeLessThan(0.95);
    bag.dispose();
  });

  it('rebases loads together and reuses a pass only once its last pallet is gone', () => {
    const { action, step, advance, aircraft, find, bag } = flight();
    action.trigger(false);
    advance(ACTION_DURATION);
    expect(action.status().busy).toBe(false);
    const pallet = find('ReliefPallet')[0]!;
    const toPlane = () => pallet.position.clone().sub(aircraft.position);
    const first = toPlane();
    action.rebase((x, z) => ({ x: x - 153, z: z + 1800 }));
    aircraft.position.add(new THREE.Vector3(-153, 0, 1800));
    step(0);
    expect(first.distanceTo(toPlane())).toBeLessThan(1e-7);
    expect(action.trigger(false)).toBe(true);
    const last = pallet.position.y;
    advance(ACTION_DURATION + 0.1);
    expect(pallet.position.y).toBeLessThan(last);
    expect(find('Parachute')).toHaveLength(2 * LOAD_COUNT);
    expect(action.trigger(false)).toBe(true);
    advance(7);
    const active = () => find('Parachute').filter((node) => node.visible);
    expect(active()).toHaveLength(3 * LOAD_COUNT);
    expect(pallet.position.y).toBeLessThan(last);
    advance(36);
    expect(pallet.visible).toBe(false);
    expect(active()).toHaveLength(2 * LOAD_COUNT);
    expect(action.trigger(false)).toBe(true);
    advance(1);
    expect(pallet.visible).toBe(true);
    expect(pallet.position.y).toBeGreaterThan(last);
    expect(active()).toHaveLength(2 * LOAD_COUNT);
    advance(6);
    expect(active().length).toBeGreaterThanOrEqual(2 * LOAD_COUNT);
    expect(find('Parachute')).toHaveLength(3 * LOAD_COUNT);
    advance(65);
    expect(action.world.visible).toBe(false);
    bag.dispose();
  });

  it('retains a distant load in the shot and never retires it while paused', () => {
    const { action, camera, aircraft, find, advance, bag, wind } = flight();
    action.trigger(false);
    advance(ACTION_DURATION);
    const pallet = find('ReliefPallet')[0]!;
    const still = new THREE.Vector3();
    camera.position.z -= 14000;
    action.step(0.01, still, wind, camera);
    expect(pallet.visible).toBe(true);
    aircraft.position.z -= 14000;
    camera.position.copy(pallet.position);
    camera.position.z += 65;
    camera.lookAt(pallet.position);
    action.step(0.01, still, wind, camera);
    expect(pallet.visible).toBe(true);
    camera.rotateY(Math.PI);
    action.step(0, still, wind, camera);
    expect(pallet.visible).toBe(true);
    action.step(0.01, still, wind, camera);
    expect(pallet.visible).toBe(false);
    bag.dispose();
  });

  it('leaves the collapsed chutes in place before clearing a landed pass out of shot', () => {
    const { action, aircraft, find, advance, bag } = flight(64);
    aircraft.position.y = 73;
    action.trigger(false);
    advance(23);
    const pallet = find('ReliefPallet')[0]!;
    const dome = find('Parachute')[0]!.children[0] as THREE.Mesh;
    expect(pallet.position.y).toBeCloseTo(0);
    expect(dome.morphTargetInfluences![4]).toBe(1);
    advance(15);
    expect(pallet.visible).toBe(true);
    advance(14);
    expect(pallet.visible).toBe(false);
    expect(action.world.visible).toBe(false);
    bag.dispose();
  });

  it('bounds the number of retained loads while loitering over the same place', () => {
    const { action, step, find, bag } = flight(0);
    for (let run = 0; run < 26; run++) {
      expect(action.trigger(false)).toBe(true);
      for (let i = 0; i < 9; i++) step(1);
    }
    expect(find('Parachute')).toHaveLength(24 * LOAD_COUNT);
    action.reset();
    expect(find('ReliefPallet').some((load) => load.visible)).toBe(false);
    bag.dispose();
  });
});
it('keeps paired canopies separate through opening at low speed', () => {
  const { action, find, advance, bag } = flight(64);
  action.trigger(false);
  const canopies = find('Parachute');
  const bounds = canopies.map(() => new THREE.Box3());
  const contacts = new Set<number>();
  advance(FIRST_RELEASE);
  for (let sample = 0; sample < 69; sample++) {
    advance(0.1);
    const t = action.status().elapsedSeconds;
    for (let i = 0; i < LOAD_COUNT; i += 2) {
      const age = t - releaseTime(i + 1);
      if (age < 0.23 || age > 3.55) continue;
      for (const j of [i, i + 1]) bounds[j]!.setFromObject(canopies[j]!.children[0]!, true);
      if (bounds[i]!.intersectsBox(bounds[i + 1]!)) contacts.add(i);
    }
  }
  expect([...contacts]).toEqual([]);
  bag.dispose();
});
