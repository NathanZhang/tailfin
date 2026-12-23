import { DisposableBag } from '@engine/core/disposable';
import * as THREE from 'three/webgpu';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createLaunch } from '@/aircraft/models/an225/launch';
import { RETURN_SHOT } from '@/camera/launch-camera';
import { DEFAULT_FLIGHT_SETTINGS } from '@/config/constants';
import {
  HANDOFF,
  IGNITION,
  PULL_UP,
  RELEASE,
  RESEAT,
  RESTORE_DURATION,
  SPACE_ALTITUDE_M,
  TRAIL_END,
  thrust,
} from '@/gameplay/launch';
import { loadTestModel } from './glb';
import { meshes } from './mesh-clearance';

let model: THREE.Object3D;
const bags: DisposableBag[] = [];
beforeAll(async () => {
  model = await loadTestModel('an-225');
});
afterEach(() => {
  for (const bag of bags.splice(0)) bag.dispose();
});

function flight(aspect = 16 / 9) {
  const aircraft = model.clone();
  const get = (name: string) => aircraft.getObjectByName(name)!;
  const bag = new DisposableBag();
  bags.push(bag);
  const params = { ...DEFAULT_FLIGHT_SETTINGS, aircraft: 'an-225', cameraMode: 'chase' } as const;
  const action = createLaunch(aircraft, get('Airframe'), bag, {
    params,
    sampleElevation: () => 0,
    sampleCloudDensity: () => 0,
    getSatelliteMapSource: () => null,
  });
  const velocity = new THREE.Vector3(0, 0, -222);
  const wind = { x: 3, z: -2 };
  const camera = new THREE.PerspectiveCamera(46, aspect);
  const mount = get('Buran');
  const free = action.world.getObjectByName('FreeOrbiter')!;
  const wake = action.world.getObjectByName('Condensation') as THREE.Mesh;
  const light = action.world.getObjectByProperty('isPointLight', true) as THREE.PointLight;
  const latch = get('LatchBowL');
  aircraft.position.y = 5200;
  const chase = new THREE.Vector3(-46, 27, 116);
  function step(dt: number) {
    aircraft.position.addScaledVector(velocity, dt);
    camera.position.copy(chase).add(aircraft.position);
    camera.fov = 46;
    camera.near = 0.5;
    camera.lookAt(aircraft.position);
    camera.updateProjectionMatrix();
    const cut = action.step(dt, velocity, wind, camera);
    camera.updateMatrixWorld();
    return cut;
  }
  function advance(seconds: number, fps = 24) {
    const n = Math.ceil(seconds * fps);
    for (let i = 0; i < n; i++) step(seconds / n);
  }
  return {
    action,
    step,
    advance,
    aircraft,
    velocity,
    camera,
    mount,
    free,
    wake,
    light,
    latch,
    chase,
  };
}

describe('Carrier flight with a detachable orbiter', () => {
  it('primes the real meshes once and releases from the exact saddle transform', () => {
    const { action, mount, free, wake, light, latch, advance, aircraft, step } = flight();
    const draw = vi.fn<() => void>();
    action.prepare!(draw);
    action.prepare!(draw);
    expect(draw).toHaveBeenCalledOnce();
    expect(action.status()).toEqual({
      busy: false,
      command: 'launch',
      elapsedSeconds: 0,
      following: false,
    });
    expect(free.visible || wake.visible).toBe(false);
    expect(light.intensity).toBe(0);
    expect(action.trigger(true)).toBe(true);
    expect(step(0)).toBe(true);
    aircraft.rotation.set(0.06, 0.39, -0.21, 'YXZ');
    advance(RELEASE - 0.01);
    expect(mount.visible).toBe(true);
    expect(latch.rotation.z).toBeGreaterThan(1);
    step(0.0100001);
    expect(free.position.distanceTo(mount.getWorldPosition(new THREE.Vector3()))).toBeLessThan(
      1e-5,
    );
    expect(free.quaternion.angleTo(aircraft.quaternion)).toBeLessThan(1e-6);
    expect(free.visible).toBe(true);
    expect(mount.visible).toBe(false);
    expect(action.trigger(false)).toBe(false);
    action.reset();
    expect(latch.rotation.z).toBeCloseTo(0);
    expect(mount.visible).toBe(true);
    expect(action.sound).toBeUndefined();
  });

  it('keeps both jets on the live bell positions across ignition, pause and release', () => {
    const { action, advance, step, aircraft, mount, free, latch, light, wake } = flight();
    const jets = action.world.getObjectByName('RocketExhaust')!;
    const p = new THREE.Vector3();
    const q = new THREE.Vector3();
    function checkJets(vehicle: THREE.Object3D) {
      expect(jets.visible).toBe(true);
      expect(light.intensity).toBeGreaterThan(0);
      for (const [i, side] of ['L', 'R'].entries()) {
        vehicle.getObjectByName('Exhaust' + side)!.getWorldPosition(p);
        jets.children.filter((obj) => obj instanceof THREE.Mesh)[i]!.getWorldPosition(q);
        expect(p.distanceTo(q)).toBeLessThan(1e-6);
      }
    }
    action.trigger(true);
    aircraft.rotation.set(0.06, 0.39, -0.21, 'YXZ');
    advance(IGNITION - 0.01);
    expect(light.intensity).toBe(0);
    expect(jets.visible).toBe(false);
    advance(0.67);
    expect(mount.visible && !free.visible).toBe(true);
    expect(Math.abs(latch.rotation.z)).toBe(0);
    checkJets(mount);
    const lit = light.intensity;
    step(0);
    expect(light.intensity).toBe(lit);
    advance(RELEASE - IGNITION - 0.67);
    checkJets(mount);
    step(0.02);
    checkJets(free);
    expect(wake.visible).toBe(false);
    advance(PULL_UP - RELEASE - 0.02);
    expect(free.quaternion.angleTo(aircraft.quaternion)).toBeLessThan(1e-6);
    expect(light.intensity).toBeGreaterThan(lit);
    expect(wake.visible).toBe(true);
    advance(1.45);
    expect(free.quaternion.angleTo(aircraft.quaternion)).toBeGreaterThan(0.1);
    action.reset();
    expect(jets.visible || free.visible || wake.visible).toBe(false);
    expect(light.intensity).toBe(0);
  });

  it('keeps the lower edges of both visible jets above the exported carrier and tail', () => {
    const { action, advance, aircraft, mount, free } = flight();
    const carrier = mount.parent!.children.filter((child) => child !== mount).flatMap(meshes);
    const ray = new THREE.Raycaster();
    const direction = new THREE.Vector3();
    const start = new THREE.Vector3();
    const aim = new THREE.Quaternion();
    const outlets = ['ExhaustL', 'ExhaustR'];
    aircraft.updateMatrixWorld(true);
    for (const key of outlets) {
      mount.getObjectByName(key)!.localToWorld(start.set(0, -0.66, 0));
      ray.set(start, direction.set(0, -1, 0));
      const roof = ray.intersectObjects(carrier, false)[0];
      expect(roof?.distance).toBeGreaterThan(3.5);
    }
    action.trigger(false);
    let previous = 0;
    for (const t of [
      IGNITION + 0.32,
      RELEASE,
      RELEASE + 0.67,
      RELEASE + 1.34,
      PULL_UP,
      PULL_UP + 0.45,
      PULL_UP + 1.03,
      PULL_UP + 1.62,
    ]) {
      advance(t - previous);
      previous = t;
      aircraft.updateMatrixWorld(true);
      const active = mount.visible ? mount : free;
      for (const key of outlets) {
        const bell = active.getObjectByName(key)!;
        bell.getWorldQuaternion(aim);
        bell.localToWorld(start.set(0, -0.66, 0));
        ray.set(start, direction.set(0, -0.14, 1).normalize().applyQuaternion(aim));
        ray.far = 36 * thrust(t) * 1.02;
        expect(ray.intersectObjects(carrier, false).length, key + ' at ' + t).toBe(0);
      }
    }
  });

  it('holds on pause and releases only the camera when the player takes over', () => {
    const { action, step, advance, camera, free, aircraft, chase } = flight();
    action.trigger(true);
    advance(PULL_UP + 0.3);
    expect(action.sound?.kind).toBe('launch');
    const state = action.status(),
      held = free.position.clone(),
      eye = camera.position.clone();
    step(0);
    expect(camera.position.distanceTo(eye)).toBeLessThan(1e-7);
    action.orbit(54, -28);
    action.zoom(-155);
    step(0);
    expect(camera.position.distanceTo(eye)).toBeGreaterThan(1);
    expect(free.position.distanceTo(held)).toBe(0);
    expect(action.status()).toEqual(state);
    action.releaseView();
    step(0.09);
    expect(action.following).toBe(false);
    expect(camera.position.distanceTo(aircraft.position.clone().add(chase))).toBeLessThan(1e-6);
    expect(free.position.y).toBeGreaterThan(held.y);
    expect(action.status().busy).toBe(true);
  });

  it.each([0, -210])('clears an assisted pull-up from %i m/s as the wake forms', (vy) => {
    const { action, aircraft, free, velocity, wake, advance, step } = flight();
    velocity.y = vy;
    action.trigger(true);
    advance(RELEASE + 0.85);
    expect(wake.visible).toBe(true);
    const vertex = () =>
      new THREE.Vector3().fromBufferAttribute(wake.geometry.getAttribute('position'), 0);
    const first = vertex();
    for (let frame = 1; frame <= 72; frame++) {
      velocity.y = 240 + (vy - 240) * Math.exp((-1.65 * frame) / 24);
      step(1 / 24);
      expect(free.position.y - aircraft.position.y).toBeGreaterThan(8);
      expect(
        free.getObjectByName('ExhaustL')!.getWorldPosition(new THREE.Vector3()).y -
          aircraft.position.y,
      ).toBeGreaterThan(8);
    }
    expect(vertex().distanceTo(first)).toBeLessThan(60);
    expect(free.position.y - aircraft.position.y).toBeGreaterThan(60);
  });

  it.each([-8.5, 10.5])(
    'holds the nose and fin in the launch frame from a %i degree pitch',
    (pitch) => {
      const { action, aircraft, velocity, camera, free, mount, step } = flight(1440 / 700);
      aircraft.rotation.x = THREE.MathUtils.degToRad(pitch);
      velocity.y = pitch < 0 ? -210 : 240;
      action.trigger(true);
      const point = new THREE.Vector3();
      for (let frame = 1; frame < RETURN_SHOT * 24; frame++) {
        if (frame > 60) velocity.y += (240 - velocity.y) * (1 - Math.exp(-1.65 / 24));
        step(1 / 24);
        const vehicle = mount.visible ? mount : free;
        for (const [y, z] of [
          [2.25, -18.185],
          [13.72, 15.81],
          [13.72, 18.185],
        ] as const) {
          const at = vehicle.localToWorld(point.set(0, y, z)).project(camera);
          expect(Math.max(Math.abs(at.x), Math.abs(at.y))).toBeLessThan(0.95);
        }
      }
    },
  );

  it('keeps the detached vehicle and smoke fixed to the world through a terrain rebase', () => {
    const { action, step, advance, aircraft, free, wake } = flight();
    action.trigger(false);
    advance(4.47);
    const shift = new THREE.Vector3(-10521, 0, 2734);
    const vertex = () =>
      new THREE.Vector3().fromBufferAttribute(wake.geometry.getAttribute('position'), 82);
    const expected = free.position.clone().add(shift),
      v = vertex().add(shift);
    aircraft.position.add(shift);
    action.rebase((x, z) => ({ x: x + shift.x, z: z + shift.z }));
    step(0);
    expect(free.position.distanceTo(expected)).toBeLessThan(1e-6);
    expect(vertex().distanceTo(v)).toBeLessThan(0.002);
  });

  it('keeps the carrier empty after handoff, reuses the same model, and restores in flight', () => {
    const { action, aircraft, step, advance, free, mount, light, wake, latch } = flight();
    const nodes = action.world.children.slice();
    action.trigger(true);
    advance(HANDOFF + 0.04);
    expect(action.status()).toMatchObject({ busy: false, following: false, command: 'restore' });
    expect(mount.visible).toBe(false);
    expect(free.visible && wake.visible).toBe(true);
    expect(action.sound).toBeUndefined();
    advance(TRAIL_END - HANDOFF, 6);
    expect(wake.visible || mount.visible).toBe(false);
    expect(free.visible).toBe(true);
    const sky = free.position.clone();
    step(0);
    expect(free.position.distanceTo(sky)).toBe(0);
    advance(64, 6);
    expect(free.position.y).toBeGreaterThanOrEqual(SPACE_ALTITUDE_M);
    expect(free.position.y).toBeLessThan(SPACE_ALTITUDE_M + 500);
    expect(free.visible || wake.visible || mount.visible).toBe(false);
    expect(light.intensity).toBe(0);
    expect(action.trigger(true)).toBe(true);
    const start = aircraft.position.z;
    advance(RESEAT - 0.01);
    expect(action.trigger(false)).toBe(false);
    expect(mount.visible).toBe(false);
    step(0.02);
    expect(mount.visible).toBe(true);
    advance(RESTORE_DURATION - RESEAT);
    expect(aircraft.position.z).toBeLessThan(start - 200);
    expect(latch.rotation.z).toBeCloseTo(0);
    expect(action.status()).toMatchObject({ busy: false, command: 'launch' });
    action.trigger(false);
    advance(RELEASE + 0.43);
    expect(free.visible).toBe(true);
    expect(action.world.children).toEqual(nodes);
    action.reset();
    expect(light.intensity).toBe(0);
    expect(free.visible || wake.visible).toBe(false);
    expect(mount.visible).toBe(true);
  });

  it.each([1440 / 700, 16 / 9, 9 / 16, 390 / 844])(
    'keeps both principal subjects readable at the wide edit for aspect %f',
    (aspect) => {
      const { action, advance, camera, aircraft, free, step, mount } = flight(aspect);
      action.trigger(true);
      const edit = RETURN_SHOT + 0.12;
      advance(edit);
      const a = aircraft.position.clone().project(camera),
        b = free.position.clone().project(camera);
      for (const p of [a, b]) {
        expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeLessThan(0.82);
        expect(p.z).toBeLessThan(1);
      }
      expect(b.y).toBeGreaterThan(a.y + 0.36);
      advance(HANDOFF - edit + 0.02);
      expect(action.trigger(true)).toBe(true);
      advance(RESEAT + 0.01);
      step(0);
      expect(mount.visible).toBe(true);
      const forward = mount.localToWorld(new THREE.Vector3(0, 2, -18.185)).project(camera);
      expect(Math.max(Math.abs(forward.x), Math.abs(forward.y))).toBeGreaterThan(1);
      for (const z of [-35.85, -34.28]) {
        const badge = aircraft.localToWorld(new THREE.Vector3(-3.39, -1.19, z)).project(camera);
        expect(Math.max(Math.abs(badge.x), Math.abs(badge.y))).toBeLessThan(0.92);
      }
    },
  );

  it('matches the tracking shot, wake and orbiter at film and high refresh rates', () => {
    function sample(fps: number) {
      const { action, advance, camera, free, wake } = flight();
      action.trigger(true);
      return [3.25, 2.125, 2.25].flatMap((period) => {
        advance(period, fps);
        return [
          ...camera.matrixWorld.toArray(),
          camera.fov,
          ...free.position.toArray(),
          ...free.quaternion.toArray(),
          wake.geometry.getAttribute('position').getY(48),
        ];
      });
    }
    const film = sample(24),
      game = sample(120);
    expect(Math.max(...game.map((v, i) => Math.abs(v - film[i]!)))).toBeLessThan(1e-6);
  });
});
