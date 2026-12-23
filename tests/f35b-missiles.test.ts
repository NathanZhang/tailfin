import {
  Box3,
  MathUtils,
  type Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PerspectiveCamera,
  Quaternion,
  Raycaster,
  SrcAlphaFactor,
  Vector3,
  ZeroFactor,
} from 'three/webgpu';
import { float, positionWorld } from 'three/tsl';
import { describe, expect, it, vi } from 'vitest';
import { DisposableBag } from '@engine/core/disposable';
import { DEFAULT_FLIGHT_SETTINGS, EXHAUST_LAYER, HUD_LAYER } from '@/config/constants';
import type { AtmosphereCloudsHandle } from '@/contracts';
import { createInitialTelemetry } from '@/simulation/flight-atmosphere';
import { installWeapons } from '@/aircraft/models/f35b/weapon-effects';
import {
  createWeaponBay,
  IGNITION_DELAY,
  STATIONS,
  type WeaponTelemetry,
} from '@/simulation/weapon-bay';
import { createMissiles, SMOKE_LIFE } from '@/aircraft/models/f35b/missiles';
import { installBays, stationPosition, TAIL } from '@/aircraft/models/f35b/weapon-models';
import { isMesh } from '@/aircraft/mesh';
import { loadTestModel } from './glb';

describe('internal weapon bays', () => {
  it.each([5, 24, 60, 144])('cycles once for a held trigger at %i Hz, alternating sides', (hz) => {
    const bay = createWeaponBay();
    expect(bay.reset()).toMatchObject({ selected: 'gun', remaining: 4 });
    bay.cycle();
    for (const [station, side] of STATIONS.entries()) {
      const shots = [];
      for (let i = 0; i < 3 * hz; i++) {
        const s = bay.step(1 / hz, true, false);
        expect(s.rack > 0 && s.door < 0.999999).toBe(false);
        if (s.releaseAge !== null) shots.push({ s, time: (i + 1) / hz - s.releaseAge });
      }
      expect(shots).toHaveLength(1);
      expect(shots[0]!.time).toBeCloseTo(0.86);
      expect(shots[0]!.s).toMatchObject({ station, rack: 1, door: 1, remaining: 3 - station });
      expect(STATIONS[shots[0]!.s.station]).toBe(side);
      expect(bay.step(1 / hz, false, false)).toMatchObject({ phase: 'idle', door: 0, rack: 0 });
    }
    expect(bay.step(0.1, true, false)).toMatchObject({ remaining: 0, phase: 'idle' });
    expect(bay.reload().remaining).toBe(4);
    expect(bay.step(0.1, true, false).phase).toBe('idle');
  });

  it('aborts before release on unsafe gear, deselection or loss of control and freezes on pause', () => {
    const bay = createWeaponBay();
    for (const reason of ['unsafe', 'cycle', 'lost']) {
      bay.reset();
      bay.cycle();
      bay.step(0.2, true, false);
      const mid = bay.step(0.2, true, false);
      expect(bay.step(0, false, false)).toEqual(mid);
      if (reason === 'cycle') bay.cycle();
      if (reason === 'lost') bay.cancel();
      const abort = bay.step(0.1, true, reason === 'unsafe');
      expect(abort.phase).toBe('closing');
      expect(abort.door).toBeLessThan(mid.door);
      for (let i = 0; i < 20; i++) bay.step(0.1, true, false);
      expect(bay.step(0.1, false, false)).toMatchObject({
        phase: 'idle',
        remaining: 4,
        door: 0,
        rack: 0,
      });
    }
  });

  it('opens a hole in the original skin on the correct side and carries the store to the exact ejection pose', async () => {
    const root = await loadTestModel('f-35b');
    const body = root.getObjectByName('Airframe')!;
    const skin = body.getObjectByName('F35B_Airframe')!;
    const ray = new Raycaster(new Vector3(-0.8, -3, -0.3), new Vector3(0, 1, 0));
    const before = ray.intersectObject(skin)[0]!;
    const bays = installBays(body);
    const panels = body.children.filter((n) => n.name === 'BayDoor');
    expect(panels).toHaveLength(4);
    const outer = panels.map((p) => p.children[0]!);
    const shell = [skin, ...outer];
    const bay = createWeaponBay();
    const closed = bay.cycle();
    root.updateMatrixWorld(true);
    const after = ray.intersectObjects(shell, false)[0]!;
    expect(after.point.distanceTo(before.point)).toBeLessThan(0.0001);
    expect(after.uv!.distanceTo(before.uv!)).toBeLessThan(0.0001);
    const size = new Box3().setFromObject(bays.store, true).getSize(new Vector3());
    expect(size.z).toBeCloseTo(3.66, 3);
    for (const [station, side] of STATIONS.entries()) {
      bays.update({ ...closed, station, door: 1, rack: 1, remaining: 4 - station });
      root.updateMatrixWorld(true);
      ray.ray.origin.x = 0.8 * side;
      expect(ray.intersectObjects(shell, false).some((h) => h.point.y < -0.7)).toBe(false);
      ray.ray.origin.x *= -1;
      expect(ray.intersectObjects(shell, false)[0]!.point.y).toBeCloseTo(before.point.y, 2);
      const stores: Mesh[] = [];
      body.traverseVisible((n) => {
        if (isMesh(n) && n.name === 'AIM-120') stores.push(n);
      });
      const store = stores.find((m) => m.getWorldPosition(new Vector3()).y < -1)!;
      expect(
        store.getWorldPosition(new Vector3()).distanceTo(stationPosition(station, 1)),
      ).toBeLessThan(1e-6);
      for (const rack of [0, 0.25, 0.5, 0.75, 1]) {
        bays.update({ ...closed, station, door: 1, rack, remaining: 4 - station });
        root.updateMatrixWorld(true);
        const box = new Box3().setFromObject(store, true);
        for (const door of panels) {
          const bounds = new Box3().setFromObject(door, true);
          expect(box.intersectsBox(bounds), JSON.stringify({ station, rack, box, bounds })).toBe(
            false,
          );
        }
      }
    }
    bays.update();
    root.updateMatrixWorld(true);
    expect(ray.intersectObjects(shell, false)[0]!.point.y).toBeCloseTo(before.point.y, 2);
  });
});

function flight(height: number, altitude = 2000) {
  const missiles = createMissiles(() => height);
  const p = new Vector3(0, altitude, 0);
  const q = new Quaternion();
  const v = new Vector3(0, 0, -200);
  const state: WeaponTelemetry = {
    ...createWeaponBay().cycle(),
    remaining: 3,
    phase: 'eject',
    door: 1,
    rack: 1,
  };
  const step = (dt: number, releaseAge: number | null = null) => {
    p.addScaledVector(v, dt);
    missiles.step(dt, { ...state, releaseAge }, p, q, v, { x: 5, z: 0 });
  };
  step(0);
  step(0.1, 0.08);
  return { missiles, step };
}

describe('missile fly-out', () => {
  it('attenuates smoke and flashes in the depth-tested cloud pass and leaves the HUD separate', async () => {
    const root = await loadTestModel('f-35b');
    const bays = installBays(root.getObjectByName('Airframe')!);
    const bag = new DisposableBag();
    const cloudTransmission = vi.fn<AtmosphereCloudsHandle['cloudTransmission']>(() => float(0.5));
    const ctx = new Proxy({}, { get: () => () => {} });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
    try {
      const params = { ...DEFAULT_FLIGHT_SETTINGS, cameraMode: 'cockpit' as const };
      const effects = installWeapons(
        { bag, params, cloudTransmission, sampleElevation: () => 0 },
        root,
        bays,
      );
      expect(effects.exhaustRoot).toBeNull();
      const camera = new PerspectiveCamera();
      const v = new Vector3(0, 0, -237);
      const f = createInitialTelemetry('open-ocean', 0.7);
      f.cannon = { rounds: 220, firstShot: 0, shots: 0, safe: false };
      const bay = createWeaponBay();
      bay.cycle();
      root.position.y = 7000;
      for (let i = 0; i < 25; i++) {
        root.position.addScaledVector(v, 0.1);
        camera.position.copy(root.position);
        f.weapons = bay.step(0.1, true, false);
        effects.step(0.1, v, { x: 0, z: 0 }, camera, f);
      }
      expect(effects.exhaustRoot).toBe(effects.world);
      expect(cloudTransmission).toHaveBeenCalledTimes(2);
      expect(cloudTransmission).toHaveBeenCalledWith(positionWorld);
      for (const name of ['WeaponSmoke', 'WeaponFlash']) {
        const mesh = effects.world.getObjectByName(name)!;
        expect(mesh.visible).toBe(true);
        expect(mesh.layers.mask).toBe(1 << EXHAUST_LAYER);
        expect(mesh).toMatchObject({
          material: {
            depthWrite: false,
            depthTest: true,
            opacityNode: { isNode: true },
            blendSrc: SrcAlphaFactor,
            blendDst: name === 'WeaponSmoke' ? OneMinusSrcAlphaFactor : OneFactor,
            blendSrcAlpha: ZeroFactor,
            blendDstAlpha: OneFactor,
          },
        });
      }
      expect(effects.world.getObjectByName('GunBoresight')!.layers.mask).toBe(1 << HUD_LAYER);
      expect(effects.world.getObjectByName('AIM-120')!.layers.mask).toBe(1);
      effects.reset();
      expect(effects.exhaustRoot).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      bag.dispose();
    }
  });

  it('clears the nose after separation and stays in the pilot’s forward view', async () => {
    const root = await loadTestModel('f-35b');
    root.updateMatrixWorld();
    const eye = root.getObjectByName('Pilot_Eye_Anchor')!.getWorldPosition(new Vector3());
    const q = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), MathUtils.degToRad(1.4));
    const inverse = q.clone().invert();
    const v = new Vector3(0, 0, -237);
    const forward = new Vector3(0, 0, -1);
    for (const [station, hz] of [10, 30, 60, 144].entries()) {
      const missiles = createMissiles(() => 0);
      const bay = createWeaponBay();
      bay.cycle();
      const p = new Vector3(0, 7000, 0);
      const dt = 1 / hz;
      let frame = 0;
      function advanceTo(seconds: number) {
        for (; frame < seconds * hz; frame++) {
          p.addScaledVector(v, dt);
          missiles.step(dt, { ...bay.step(dt, true, false), station }, p, q, v, { x: 0, z: 0 });
        }
        return missiles.flights[0]!;
      }
      expect(advanceTo(1.5).velocity.y).toBeLessThan(0);
      for (let time = 2.5; time <= 5; time += 0.5) {
        const m = advanceTo(time);
        const tail = new Vector3(0, 0, TAIL).applyQuaternion(m.attitude).add(m.position);
        const sight = tail.sub(p).applyQuaternion(inverse).sub(eye).normalize();
        expect(sight.angleTo(forward)).toBeLessThan(MathUtils.degToRad(5));
        const hits = new Raycaster(eye, sight).intersectObject(root);
        expect(hits[0]?.object.name).toBe('Canopy');
      }
    }
  });

  it('inherits aircraft velocity, separates before ignition and rebases the entire drifting wake', () => {
    const { missiles, step } = flight(Number.NaN);
    const m = missiles.flights[0]!;
    expect(m.velocity.z).toBeCloseTo(-200, 0);
    expect(m.position.z).toBeCloseTo(-20.1, 1);
    expect(m.position.y).toBeLessThan(1998);
    step(IGNITION_DELAY - 0.09);
    expect(m.power).toBe(0);
    expect(missiles.smoke).toHaveLength(0);
    step(0.12);
    expect(m.power).toBeGreaterThan(0);
    expect(m.velocity.z).toBeLessThan(-210);
    const trail = missiles.smoke[0]!;
    const position = m.position.clone();
    const puff = trail.position.clone();
    step(0);
    expect(m.position).toEqual(position);
    missiles.rebase((x, z) => ({ x: x - 132, z: z + 3200 }));
    expect(m.position.z).toBeCloseTo(position.z + 3200);
    expect(trail.position.x).toBeCloseTo(puff.x - 132);
    step(0.1);
    expect(trail.position.x).toBeGreaterThan(puff.x - 132);
    for (let i = 0; i < 100; i++) step(0.1);
    expect(m.power).toBe(0);
    expect(missiles.smoke).toHaveLength(0);
    for (let i = 0; i < 130; i++) step(0.1);
    expect(missiles.flights).toHaveLength(0);
  });

  it('diffuses smoke gradually and symmetrically around the trajectory without net upward rise', () => {
    const missiles = createMissiles(() => Number.NaN);
    const p = new Vector3(0, 2000, 0);
    const q = new Quaternion();
    const v = new Vector3(0, 0, -237);
    const state: WeaponTelemetry = {
      ...createWeaponBay().cycle(),
      remaining: 3,
      phase: 'eject',
      door: 1,
      rack: 1,
    };
    const dt = 1 / 60;
    const origins = new Map<(typeof missiles.smoke)[number], Vector3>();
    missiles.step(0, { ...state, releaseAge: null }, p, q, v, { x: 0, z: 0 });
    p.addScaledVector(v, dt);
    missiles.step(dt, { ...state, releaseAge: dt }, p, q, v, { x: 0, z: 0 });
    for (let f = 0; f < 160; f++) {
      p.addScaledVector(v, dt);
      missiles.step(dt, { ...state, releaseAge: null }, p, q, v, { x: 0, z: 0 });
      for (const s of missiles.smoke) {
        if (!origins.has(s)) origins.set(s, s.position.clone());
      }
    }
    const young = missiles.smoke.filter((s) => s.age < 0.15);
    const old = missiles.smoke.filter((s) => s.age > 1.4);
    expect(young.length).toBeGreaterThan(5);
    expect(old.length).toBeGreaterThan(40);
    const rms = (list: typeof missiles.smoke, axis: 'x' | 'y' | 'z') =>
      Math.sqrt(
        list.reduce((sum, s) => sum + (s.position[axis] - origins.get(s)![axis]) ** 2, 0) /
          list.length,
      );
    expect(rms(young, 'y')).toBeLessThan(0.05);
    const oldDy = old.map((s) => s.position.y - origins.get(s)!.y);
    const meanDy = oldDy.reduce((sum, d) => sum + d, 0) / oldDy.length;
    expect(Math.abs(meanDy)).toBeLessThan(0.2);
    expect(oldDy.some((d) => d > 0.7)).toBe(true);
    expect(oldDy.some((d) => d < -0.7)).toBe(true);
    for (const axis of ['x', 'y', 'z'] as const) {
      expect(rms(old, axis)).toBeGreaterThan(0.6);
      expect(rms(old, axis)).toBeLessThan(2.0);
    }
  });

  it.each([0, 50])('terminates at the first surface crossing at %i m', (height) => {
    const { missiles, step } = flight(height, height + 9);
    for (let i = 0; i < 10; i++) step(0.1);
    const m = missiles.flights[0]!;
    expect(m.impactAge).toBeGreaterThan(0);
    expect(m.position.y).toBe(height);
    expect(m.power).toBe(0);
    for (let i = 0; i < SMOKE_LIFE * 10; i++) step(0.1);
    expect(missiles.smoke).toHaveLength(0);
    missiles.reset();
    expect(missiles.flights).toHaveLength(0);
    expect(missiles.smoke).toHaveLength(0);
  });
});
