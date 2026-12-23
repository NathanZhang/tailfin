import { readFile } from 'node:fs/promises';
import { afterEach, describe, it, expect, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { DisposableBag } from '@engine/core/disposable';
import { loadCompressedGLB, type LoadedGLB } from '@engine/three/asset-loader';
import { disposeObject3D } from '@engine/three/dispose';
import { ASSET_BASE, DEFAULT_FLIGHT_SETTINGS } from '@/config/constants';
import { FLEET, compatibleRiders, isPaintable, riders, type RiderId } from '@/config/fleet.catalog';
import { createAircraftRig } from '@/aircraft/aircraft-rig';
import { createRiderSlot } from '@/aircraft/riders';
import { AIRCRAFT_MODULES, loadAirframe } from '@/aircraft/registry';
import { createFleet } from '@/aircraft/fleet';
import { createFlightModel } from '@/simulation/flight-model';
import { preferences } from '@/platform/storage/preferences';
import type { Seat, VehiclePose } from '@/plugins/sdk';
import { parseGlb } from '../scripts/parse-glb.mjs';
import { loadTestModel } from './glb';

vi.mock('@engine/three/asset-loader', () => ({
  loadCompressedGLB: vi.fn<typeof loadCompressedGLB>(),
}));

const environment = {
  params: { ...DEFAULT_FLIGHT_SETTINGS, aircraft: 'vesper' as const },
  sampleElevation: () => 0,
  sampleCloudDensity: () => 0,
  getSatelliteMapSource: () => null,
};
function model(scene: THREE.Group): LoadedGLB {
  const byName = new Map<string, THREE.Object3D>();
  scene.traverse((node) => {
    if (node.name) byName.set(node.name, node);
  });
  return {
    scene,
    byName,
    getNode: (name) => byName.get(name),
    animations: [],
    gltf: {} as LoadedGLB['gltf'],
  };
}
async function decode(url: string, bag: DisposableBag) {
  const scene = await parseGlb(await readFile('public' + url));
  bag.add(() => disposeObject3D(scene));
  return model(scene);
}
const live: VehiclePose = {
  dt: 1 / 60,
  elapsed: 4,
  weather: 'golden-cumulus',
  cameraMode: 'chase',
  speedMps: 46,
  verticalSpeedMps: 5,
  pitchRad: 0.1,
  bankRightRad: 0.2,
  throttle: 0.64,
  roll: 0.19,
  pitch: 0.07,
  yaw: 0.09,
  cycle: { phaseRad: 0.65, intensity: 0.93 },
};
function seat(): Seat {
  return {
    anchor: new THREE.Group(),
    leftGrip: new THREE.Group(),
    rightGrip: new THREE.Group(),
    leftStep: new THREE.Group(),
    rightStep: new THREE.Group(),
  };
}

async function mount(bag: DisposableBag, vel = new THREE.Vector3(-43, 5, 1)) {
  vi.mocked(loadCompressedGLB).mockImplementation(decode);
  const { frame } = await loadAirframe('vesper', bag, environment);
  const rig = createAircraftRig();
  rig.attach(frame.root, 'vesper');
  rig.syncTransform(
    new THREE.Vector3(20, 2000, 134),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0.18, 1.55, -0.44)),
  );
  bag.add(() => rig.dispose());
  const action = frame.action!;
  const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 1e6);
  let elapsed = 0;
  function step(dt: number, motionOverride: Partial<VehiclePose> = {}) {
    elapsed += dt;
    const cycle = { phaseRad: elapsed * 3.576, intensity: 0.874 };
    const motion = {
      ...live,
      dt,
      elapsed,
      cycle,
      bankRightRad: 0.785 * Math.sin(elapsed * 4),
      ...motionOverride,
    };
    rig.updateArticulated({
      ...motion,
      motion,
      rpm: 0,
      flapsActual: 0,
      gearActual: 0,
      aileronDeflection: 0,
      elevatorDeflection: 0,
      rudderDeflection: 0,
    });
    return action.step(dt, vel, { x: -4, z: 12 }, camera);
  }
  const part = (name: string) => {
    const node = frame.root.getObjectByName(name);
    if (!node) throw Error('Missing part ' + name);
    return node;
  };
  const position = (name: string) => part(name).getWorldPosition(new THREE.Vector3());
  return { frame, rig, camera, action, step, part, position };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe('aircraft crew stations', () => {
  it.for([30, 60, 120])(
    'times Kite’s wave and the neck turn together at %i Hz',
    async (hz, { onTestFinished }) => {
      const bag = new DisposableBag();
      onTestFinished(() => bag.dispose());
      const { frame, part, step, position } = await mount(bag);
      const slot = frame.riders!;
      expect(slot.canWave).toBe(false);
      expect(slot.wave()).toBe(false);
      await slot.select('robot');
      step(0);
      const contact = (side: string) => position('Palm' + side).distanceTo(position('Grip' + side));
      expect(slot.canWave).toBe(true);
      expect(slot.wave(Number.NaN)).toBe(false);
      expect(slot.wave()).toBe(true);
      expect(slot.wave()).toBe(false);
      for (let i = 0; i < hz * 0.8; i++) step(1 / hz);
      expect(contact('R')).toBeGreaterThan(0.43);
      expect(contact('L')).toBeLessThan(0.001);
      const palm = position('PalmR');
      const turn = part('Skull').quaternion.clone();
      step(0);
      expect(position('PalmR').distanceTo(palm)).toBeLessThan(0.001);
      expect(part('Skull').quaternion.angleTo(turn)).toBeLessThan(1e-5);
      for (let i = 0; i < hz * 1.2; i++) step(1 / hz);
      expect(contact('L')).toBeLessThan(0.001);
      expect(contact('R')).toBeLessThan(0.001);
      expect(part('Skull').quaternion.angleTo(turn)).toBeGreaterThan(0.23);
      expect(slot.wave()).toBe(true);
      step(0.8, { elapsed: 120 });
      expect(contact('R')).toBeGreaterThan(0.43);
      await slot.select('pilot');
      expect(contact('R')).toBeLessThan(0.001);
      expect(slot.wave()).toBe(true);
      await slot.select(null);
      expect(slot.wave()).toBe(false);
    },
  );

  it('mounts a cockpit pilot via the same runtime as a saddle, only when released', async ({
    onTestFinished,
  }) => {
    const bag = new DisposableBag();
    const original = FLEET.sr22t;
    onTestFinished(() => {
      Object.assign(FLEET, { sr22t: original });
      bag.dispose();
    });
    vi.mocked(loadCompressedGLB).mockImplementation(decode);
    const fixture = seat();
    const root = new THREE.Group();
    root.add(fixture.anchor);
    fixture.anchor.add(fixture.leftGrip, fixture.rightGrip, fixture.leftStep, fixture.rightStep);
    fixture.leftGrip.position.set(-0.2, 0.3, -0.46);
    fixture.rightGrip.position.set(0.2, 0.3, -0.46);
    fixture.leftStep.position.set(-0.14, -0.32, -0.6);
    fixture.rightStep.position.set(0.14, -0.32, -0.6);
    const load = vi.spyOn(AIRCRAFT_MODULES.sr22t, 'load').mockResolvedValue({
      assemble: async () => ({ root, exterior: root, seat: fixture }),
    });
    const context = {
      ...environment,
      params: { ...environment.params, aircraft: 'sr22t' as const },
    };
    Object.assign(FLEET, { sr22t: { ...original, seat: { type: 'cockpit', enabled: false } } });
    expect((await loadAirframe('sr22t', bag, context)).frame.riders).toBeUndefined();
    expect(compatibleRiders('sr22t')).toEqual([]);
    Object.assign(FLEET, { sr22t: original });
    expect(isPaintable('sr22t')).toBe(true);
    expect(compatibleRiders('sr22t')).toEqual(['robot', 'pilot']);
    load.mockResolvedValueOnce({ assemble: async () => ({ root, exterior: root }) });
    await expect(loadAirframe('sr22t', bag, context)).rejects.toThrow(/missing seat contacts/i);
    load.mockResolvedValueOnce({
      assemble: async () => ({
        root,
        exterior: root,
        seat: { ...fixture, leftStep: undefined } as unknown as Seat,
      }),
    });
    await expect(loadAirframe('sr22t', bag, context)).rejects.toThrow(/missing seat contacts/i);
    const { frame } = await loadAirframe('sr22t', bag, context);
    const rig = createAircraftRig();
    bag.add(() => rig.dispose());
    rig.attach(frame.root, 'sr22t');
    const slot = frame.riders!;
    await slot.select('pilot');
    const pose = (elapsed: number, rate: number) => {
      const motion: VehiclePose = { ...live, cameraMode: 'cockpit', elapsed, pitchRateRadS: rate };
      rig.updateArticulated({
        ...motion,
        motion,
        rpm: 1800,
        flapsActual: 0,
        gearActual: 1,
        aileronDeflection: 0,
        elevatorDeflection: 0,
        rudderDeflection: 0,
      });
      return rig.pilotEyeLocal.clone();
    };
    const before = pose(0, 0);
    for (let i = 1; i <= 18; i++) pose(i / 60, 0.5);
    expect(slot.eye?.parent).toBe(root.getObjectByName('Helmet'));
    expect(rig.pilotEyeLocal.distanceTo(before)).toBeGreaterThan(0.002);
    expect(
      rig.pilotEyeLocal.distanceTo(slot.eye!.getWorldPosition(new THREE.Vector3())),
    ).toBeLessThan(1e-6);
    expect(
      root
        .getObjectByName('PalmL')!
        .getWorldPosition(new THREE.Vector3())
        .distanceTo(fixture.leftGrip.position),
    ).toBeLessThan(1e-5);
    expect(
      root
        .getObjectByName('PalmR')!
        .getWorldPosition(new THREE.Vector3())
        .distanceTo(fixture.rightGrip.position),
    ).toBeLessThan(1e-5);
    await slot.select(null);
    expect(root.getObjectByName('Helmet')).toBeUndefined();
    expect(pose(1, 0).length()).toBe(0);
  });
});

describe('production creature skeletons', () => {
  it.for([30, 60, 120])(
    'opens the loaded wing and takes up the reins during the pull-out at %i Hz',
    async (hz, { onTestFinished }) => {
      const bag = new DisposableBag();
      onTestFinished(() => bag.dispose());
      const { frame, step, position, part } = await mount(bag);
      await frame.riders!.select('pilot');
      const craft = createFlightModel(FLEET.vesper.motion, environment);
      craft.spawn({ headingDeg: 340, altM: 7000, exactAltitude: true, label: 'Alps' });
      let time = 0;
      const dt = 1 / hz;
      const anchor = part('RiderSeat');
      const checkSail = () => {
        const mesh = part('Sail') as THREE.SkinnedMesh;
        frame.root.updateMatrixWorld(true);
        const local = new THREE.Matrix4()
          .copy(frame.root.matrixWorld)
          .invert()
          .multiply(mesh.matrixWorld);
        const p = new THREE.Vector3();
        const joints = mesh.geometry.getAttribute('skinIndex');
        const bounds = new THREE.Box3();
        let clearance = Infinity;
        for (let i = 0; i < joints.count; i++) {
          const name = mesh.skeleton.bones[joints.getX(i)]!.name;
          if (!name.startsWith('Digit')) continue;
          mesh.getVertexPosition(i, p).applyMatrix4(local);
          bounds.expandByPoint(p);
          clearance = Math.min(clearance, name.endsWith('R') ? p.x : -p.x);
        }
        expect(clearance).toBeGreaterThan(2);
        return bounds.max.x - bounds.min.x;
      };
      const read = () => {
        const local = (key: string) => frame.root.worldToLocal(position(key));
        const grip = anchor.worldToLocal(position('GripR'));
        const wing = local('Digit1CR');
        return {
          span: checkSail(),
          aft: wing.z,
          height: wing.y,
          hand: grip.z,
          head: anchor.worldToLocal(position('Helmet')).z,
          pitch: craft.pose.pitchRad,
          climb: craft.pose.vy,
        };
      };
      const hold = (pitchAxis: number, seconds: number) => {
        for (let i = 0; i < Math.round(seconds * hz); i++) {
          time += dt;
          const last = craft.pose.pitchRad;
          craft.step({
            dt,
            elapsed: time,
            weather: 'sky-clear',
            inCloud: 0,
            turnResponse: 'standard',
            autoLevel: true,
            rollAxis: 0,
            pitchAxis,
            rapidPitch: true,
            rudderAxis: 0,
            throttleAxis: 0,
            level: false,
          });
          const { pitchRad, bankRightRad, vy, vx, vz } = craft.pose;
          step(dt, {
            pitchRad,
            bankRightRad,
            pitchRateRadS: (pitchRad - last) / dt,
            cycle: craft.cycle!,
            throttle: 1,
            gLoad: craft.telemetry.gLoad,
            speedMps: Math.hypot(vx, vz),
            verticalSpeedMps: vy,
            roll: craft.aileron,
            pitch: craft.elevator,
            yaw: craft.rudder,
          });
        }
        return read();
      };
      const spread = hold(0, 0.6);
      const dive = hold(-1, 1.8);
      const catchWing = hold(1, 0.6);
      const push = hold(1, 0.7);
      const climb = hold(1, 0.7);
      expect(dive.span).toBeLessThan(spread.span * 0.7);
      expect(dive.aft - spread.aft).toBeGreaterThan(10);
      expect(dive.head).toBeLessThan(spread.head - 0.035);
      expect(dive.hand).toBeLessThan(spread.hand - 0.015);
      expect(catchWing.pitch).toBeLessThan(0);
      expect(catchWing.climb).toBeLessThan(0);
      expect(catchWing.aft).toBeLessThan(dive.aft - 8);
      expect(catchWing.height).toBeGreaterThan(dive.height + 10);
      expect(push.hand).toBeGreaterThan(dive.hand + 0.055);
      expect(push.span).toBeGreaterThan(dive.span + 12);
      expect(push.height).toBeLessThan(catchWing.height - 8);
      expect(push.pitch).toBeGreaterThan(0);
      expect(climb.climb).toBeGreaterThan(0);
    },
  );

  it('keeps wing paint independent between a flight and its hangar preview', async ({
    onTestFinished,
  }) => {
    const bag = new DisposableBag();
    onTestFinished(() => bag.dispose());
    const { frame } = await mount(bag);
    const wing = (root: THREE.Object3D) => {
      const mesh = root.getObjectByName('Sail');
      if (
        !(mesh instanceof THREE.Mesh) ||
        !(mesh.material instanceof THREE.MeshStandardNodeMaterial)
      )
        throw Error('Missing wing material');
      return mesh.material;
    };
    const paint = frame.bindLivery!(frame.exterior, bag, false);
    paint('cinder');
    const inFlight = wing(frame.exterior);
    const baseline = inFlight.color.clone();
    const preview = frame.exterior.clone();
    const tryOn = frame.bindLivery!(preview, bag, true);
    const swatch = wing(preview);
    tryOn('rime');
    expect(swatch.color).not.toEqual(baseline);
    expect(inFlight.color).toEqual(baseline);
    expect(swatch.setupLightingModel).toBe(inFlight.setupLightingModel);
    paint('verdigris');
    expect(inFlight.color).not.toEqual(swatch.color);
    paint('cinder');
    expect(inFlight.color).toEqual(baseline);
  });

  it('samples paint and baked light inside the covered part of each silhouette pixel', async ({
    onTestFinished,
  }) => {
    const bag = new DisposableBag();
    onTestFinished(() => bag.dispose());
    const { frame, part } = await mount(bag);
    await frame.riders!.select('pilot');
    for (const name of ['Tack', 'Horn', 'Osteoderms', 'Sail', 'Suit', 'Reins']) {
      const { material } = part(name) as THREE.Mesh<
        THREE.BufferGeometry,
        THREE.MeshStandardNodeMaterial
      >;
      const inputs =
        name === 'Reins' || name === 'Sail'
          ? [material.colorNode]
          : [material.colorNode, material.aoNode];
      for (const input of inputs) {
        const sampling: unknown[] = [];
        input?.traverse((node) => {
          if ('interpolationSampling' in node) sampling.push(node.interpolationSampling);
        });
        expect(sampling, name).toContain('centroid');
      }
    }
  });

  it('propagates turns down the tail at the same speed at 30, 60 and 120 Hz', async ({
    onTestFinished,
  }) => {
    const bag = new DisposableBag();
    onTestFinished(() => bag.dispose());
    const travel = async (hz: number) => {
      const { frame, step, position } = await mount(bag);
      const points = [];
      for (let i = 0; i <= hz * 4; i++) {
        const t = i / hz;
        step(i === 0 ? 0 : 1 / hz, {
          speedMps: 251,
          pitch: 0,
          pitchRad: 0,
          roll: 0.96 * Math.sin(3.64 * t),
          bankRightRad: 0.92 * Math.sin(2.04 * t),
          yaw: 0.56 * Math.sin(1.28 * t),
        });
        if (i % (hz / 30) === 0) points.push(frame.root.worldToLocal(position('Tail13')));
      }
      return points;
    };
    const reference = await travel(120);
    const delta = (points: THREE.Vector3[]) =>
      Math.max(...points.map((p, i) => p.distanceTo(reference[i]!)));
    const e30 = delta(await travel(30)),
      e60 = delta(await travel(60));
    expect(e30).toBeLessThan(0.03);
    expect(e60).toBeLessThan(0.01);
  });
  it('matches the declared span in the bind pose and keeps the tack in rider metres', async ({
    onTestFinished,
  }) => {
    const scene = await loadTestModel('vesper');
    onTestFinished(() => disposeObject3D(scene));
    scene.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(scene, true).getSize(new THREE.Vector3());
    expect(bounds.x).toBeCloseTo(FLEET.vesper.span, 2);
    expect(bounds.z).toBeCloseTo(40.935, 2);
    const point = (name: string) =>
      scene.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
    expect(point('GripL').distanceTo(point('GripR'))).toBeCloseTo(0.364, 3);
    expect(point('StepL').distanceTo(point('StepR'))).toBeCloseTo(0.822, 3);
  });

  it('holds all four rider contacts through a wingbeat with the actual decoded GLBs', async ({
    onTestFinished,
  }) => {
    const bag = new DisposableBag();
    onTestFinished(() => bag.dispose());
    const { frame, rig, step, part, position } = await mount(bag);
    step(1 / 60, { cameraMode: 'wing' });
    const solo = rig.soloPortrait!;
    expect(solo.distanceM).toBeGreaterThan(5);
    const skull = frame.root.worldToLocal(position('Skull'));
    expect(solo.target.distanceTo(skull)).toBeLessThan(3);
    expect(frame.rig).toBeUndefined();
    const leather = (
      part('Reins') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardNodeMaterial>
    ).material;
    expect(frame.riders!.id).toBeNull();
    expect(leather.visible).toBe(false);
    expect(await frame.riders!.select('pilot')).toBe(true);
    expect(await frame.riders!.select('pilot')).toBe(true);
    expect(loadCompressedGLB).toHaveBeenCalledTimes(2);
    expect(leather.visible).toBe(true);
    step(1 / 60, { cameraMode: 'wing' });
    expect(rig.soloPortrait).toBeUndefined();
    expect(part('RiderSeat').children.filter((node) => node.name === 'SeatedRider')).toHaveLength(
      1,
    );
    const height = part('RiderSeat').worldToLocal(position('Helmet')).y;
    expect(height).toBeGreaterThan(0.66);
    expect(height).toBeLessThan(0.81);
    const eye = rig.pilotEyeLocal.clone();
    const hose = part('Hose1').quaternion.clone();
    const head = part('Helmet').quaternion.clone();
    const initialTail = position('Tail13');
    const heights = [];
    let headTurn = 0,
      hoseMotion = 0;
    for (let i = 0; i < 120; i++) {
      step(1 / 60);
      for (const side of ['L', 'R']) {
        expect(position('Grip' + side).distanceTo(position('Palm' + side))).toBeLessThan(0.00001);
        expect(position('Step' + side).distanceTo(position('Foot' + side))).toBeLessThan(0.00001);
      }
      const local = frame.root.worldToLocal(position('Digit1CR'));
      headTurn = Math.max(headTurn, head.angleTo(part('Helmet').quaternion));
      hoseMotion = Math.max(hoseMotion, hose.angleTo(part('Hose1').quaternion));
      heights.push(local.y);
    }
    expect(rig.pilotEyeLocal.distanceTo(eye)).toBeGreaterThan(0.01);
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(10);
    expect(hoseMotion).toBeGreaterThan(0.05);
    expect(headTurn).toBeGreaterThan(0.075);
    expect(initialTail.distanceTo(position('Tail13'))).toBeGreaterThan(0.1);
    const old = part('SeatedRider');
    const skinned = old.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh;
    const drop = vi.spyOn(skinned.skeleton, 'dispose');
    await frame.riders!.select(null);
    expect(drop).toHaveBeenCalledTimes(1);
    expect(old.parent).toBeNull();
    expect(leather.visible).toBe(false);
    expect(frame.riders!.id).toBeNull();
    expect(frame.root.getObjectByName('Helmet')).toBeUndefined();
  });

  it('keeps the portrait anchored to the saddle and the first-person view inside the worn helmet', async ({
    onTestFinished,
  }) => {
    const bag = new DisposableBag();
    onTestFinished(() => bag.dispose());
    const { frame, rig, step, part } = await mount(bag);
    const slot = frame.riders!;
    const cameraAt = (cameraMode: VehiclePose['cameraMode']) => {
      step(0, { cameraMode });
      return frame.root.localToWorld(rig.pilotEyeLocal.clone());
    };
    step(1 / 60);
    const saddle = cameraAt('cockpit');
    for (const id of ['pilot', 'astronaut'] as const) {
      await slot.select(id);
      expect(slot.eye?.parent).toBe(part('Helmet'));
      for (let i = 0; i < 24; i++) {
        step(1 / 60, { bankRightRad: Math.sin(i / 6), pitchRad: -0.4 });
        const eye = cameraAt('cockpit');
        expect(eye.distanceTo(slot.eye!.getWorldPosition(new THREE.Vector3()))).toBeLessThan(1e-5);
        expect(cameraAt('wing').distanceTo(eye)).toBeGreaterThan(0.012);
      }
    }
    await slot.select(null);
    expect(slot.eye).toBeUndefined();
    expect(cameraAt('cockpit').distanceTo(cameraAt('wing'))).toBeLessThan(1e-5);
    expect(cameraAt('cockpit').distanceTo(saddle)).toBeGreaterThan(0.01);
  });

  it('takes up slack without stretching the strap or sliding it through the brass rings', async ({
    onTestFinished,
  }) => {
    const bag = new DisposableBag();
    onTestFinished(() => bag.dispose());
    const { frame, part, step, action } = await mount(bag);
    await frame.riders!.select('pilot');
    const reins = part('Reins') as THREE.Mesh;
    const points = reins.geometry.getAttribute('position');
    const uv = reins.geometry.getAttribute('uv');
    let stride = 1;
    while (stride < uv.count && uv.getY(stride) === uv.getY(0)) stride++;
    const around = Array.from({ length: stride }, (_, i) => uv.getX(i));
    const left = around.indexOf(Math.min(...around)),
      right = around.indexOf(Math.max(...around));
    const a = new THREE.Vector3(),
      b = new THREE.Vector3(),
      last = new THREE.Vector3();
    const matrix = new THREE.Matrix4();
    let minLength = Infinity,
      maxLength = 0,
      penetration = 0,
      gap = 0;
    for (let i = 0; i < 360; i++) {
      const t = i / 60,
        turn = Math.sin(t * 2.1);
      if (i === 34) action.trigger(false);
      step(1 / 60, {
        speedMps: 251,
        bankRightRad: turn,
        roll: turn * 0.8,
        yaw: turn * 0.43,
        pitchRad: Math.sin(t * 1.31) * 0.86,
        pitchRateRadS: 1.31 * 0.86 * Math.cos(t * 1.31),
      });
      if (i % 5 !== 0) continue;
      frame.root.updateMatrixWorld(true);
      let length = 0;
      for (let j = 0; j < points.count; j += stride) {
        a.fromBufferAttribute(points, j + left).lerp(b.fromBufferAttribute(points, j + right), 0.5);
        if (j) length += last.distanceTo(a);
        last.copy(a);
      }
      minLength = Math.min(minLength, length);
      maxLength = Math.max(maxLength, length);
      for (const side of [-1, 1]) {
        const ring = part(side > 0 ? 'ReinRingR' : 'ReinRingL');
        matrix.copy(ring.matrixWorld).invert().multiply(reins.matrixWorld);
        let closest = Infinity;
        const x = side * Math.sin(1.162),
          z = Math.cos(1.162);
        for (let j = 0; j < stride * 7; j++) {
          a.fromBufferAttribute(points, side < 0 ? j : points.count - 1 - j).applyMatrix4(matrix);
          const radial = Math.hypot(x * a.x + z * a.z, a.y) - 0.087;
          closest = Math.min(closest, Math.hypot(radial, z * a.x - x * a.z) - 0.013);
        }
        penetration = Math.min(closest, penetration);
        gap = Math.max(closest, gap);
      }
    }
    expect(minLength).toBeCloseTo(16.68, 1);
    expect(maxLength - minLength).toBeLessThan(0.01);
    expect(penetration).toBeGreaterThan(-0.001);
    expect(gap).toBeLessThan(0.001);
  });

  it.for(['pilot', 'astronaut'] as const)(
    'holds the moving reins and stirrups through a dive and hard turns with %s',
    async (id, { onTestFinished }) => {
      const bag = new DisposableBag();
      onTestFinished(() => bag.dispose());
      const { frame, step, part } = await mount(bag);
      await frame.riders!.select(id);
      const gloves = part('Gloves') as THREE.SkinnedMesh;
      const reins = part('Reins') as THREE.Mesh;
      const path = reins.geometry.getAttribute('position');
      const strap = Array.from({ length: path.count }, () => new THREE.Vector3());
      const soles = part('Gasket') as THREE.SkinnedMesh;
      const joint = (name: string) =>
        part('RiderSeat').worldToLocal(part(name).getWorldPosition(new THREE.Vector3()));
      const sample = new THREE.Vector3();
      for (const steer of [-1, 1, 0]) {
        for (let i = 0; i < 60; i++) {
          step(1 / 60, {
            bankRightRad: steer * 1.03,
            roll: steer * 0.47,
            pitchRad: -0.71,
            pitchRateRadS: i < 15 ? -0.79 : i < 30 ? 0 : i < 45 ? 0.79 : 0,
            yaw: steer * 0.52,
          });
          if (i % 15 !== 14) continue;
          frame.root.updateMatrixWorld(true);
          const toSeat = part('RiderSeat').matrixWorld.clone().invert();
          const leather = toSeat.clone().multiply(reins.matrixWorld);
          strap.forEach((p, k) => p.fromBufferAttribute(path, k).applyMatrix4(leather));
          const hand = toSeat.clone().multiply(gloves.matrixWorld);
          const boot = toSeat.clone().multiply(soles.matrixWorld);
          for (const side of ['L', 'R']) {
            const grip = joint('Grip' + side),
              pad = joint('Step' + side);
            const strip = strap.filter((p) => p.distanceToSquared(grip) < 0.057 ** 2);
            const guide = joint('ReinGuide' + side),
              ring = joint('ReinRing' + side);
            expect(strap.some((p) => p.distanceToSquared(guide) < 0.016 ** 2)).toBe(true);
            expect(strap.some((p) => p.distanceToSquared(ring) < 0.078 ** 2)).toBe(true);
            let palm = Infinity,
              sole = Infinity;
            expect(joint('Palm' + side).distanceTo(grip)).toBeLessThan(1e-5);
            expect(joint('Foot' + side).distanceTo(pad)).toBeLessThan(1e-5);
            for (let k = 0; k < gloves.geometry.getAttribute('position').count; k++) {
              gloves.getVertexPosition(k, sample).applyMatrix4(hand);
              if (sample.distanceToSquared(grip) > 0.07 ** 2) continue;
              for (const p of strip) palm = Math.min(palm, sample.distanceToSquared(p));
            }
            for (let k = 0; k < soles.geometry.getAttribute('position').count; k++) {
              soles.getVertexPosition(k, sample).applyMatrix4(boot);
              if (Math.abs(sample.x - pad.x) < 0.064 && Math.abs(sample.z - pad.z) < 0.023)
                sole = Math.min(sole, sample.y - pad.y);
            }
            expect(Math.sqrt(palm)).toBeLessThan(0.006);
            expect(sole).toBeGreaterThan(-0.0031);
            expect(sole).toBeLessThan(0.001);
          }
        }
        const pull = joint('GripR').sub(joint('GripL'));
        expect(pull.z).toBeCloseTo(0.092 * steer, 2);
        expect(pull.y).toBeCloseTo(0.058 * steer, 2);
      }
    },
  );

  it('separates the spent plume from head motion and rebases it while paused', async ({
    onTestFinished,
  }) => {
    const bag = new DisposableBag();
    onTestFinished(() => bag.dispose());
    const { frame, action, step, part } = await mount(bag);
    expect(frame.sound?.kind).toBe('plugin');
    action.trigger(false);
    for (let i = 0; i < 63; i++) step(0.05);
    const spent = action.world.position.clone();
    const direction = action.world.quaternion.clone();
    frame.root.position.z += 4;
    step(0);
    expect(action.world.position.distanceTo(spent)).toBeLessThan(0.00001);
    action.rebase((x, z) => ({ x: x - 83, z: z + 21 }));
    step(0);
    expect(action.world.position.x - spent.x).toBeCloseTo(-83);
    expect(action.world.position.z - spent.z).toBeCloseTo(21);
    step(0.15);
    expect(action.world.position.x - spent.x).toBeLessThan(-88);
    expect(action.world.quaternion.angleTo(direction)).toBeLessThan(0.00001);
    for (let i = 0; i < 17; i++) step(0.05);
    const closed = part('BrowR').quaternion.clone();
    step(0.24);
    expect(part('BrowR').quaternion.angleTo(closed)).toBeGreaterThan(0.54);
  });

  it('keeps the detached flame moving ahead of a full-speed mount until it fades', async ({
    onTestFinished,
  }) => {
    const bag = new DisposableBag();
    onTestFinished(() => bag.dispose());
    const speed = (FLEET.vesper.motion.cruiseKt * 1852) / 3600;
    const velocity = new THREE.Vector3(0, 0, -speed);
    const { action, step, rig } = await mount(bag, velocity);
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3(0, 5000, 0);
    const tick = () => {
      pos.addScaledVector(velocity, 0.05);
      rig.syncTransform(pos, q);
      step(0.05, { speedMps: speed, throttle: 1, pitchRad: 0, bankRightRad: 0 });
    };
    action.trigger(false);
    for (let i = 0; i < 62; i++) tick();
    const detachedZ = action.world.position.z;
    for (let i = 0; i < 12; i++) tick();
    const travel = detachedZ - action.world.position.z;
    expect(travel).toBeGreaterThan(0.9 * speed * 0.6);
    expect(travel).toBeLessThan(speed * 0.6);
  });

  it('keeps jaw, fire, camera and pause on one clock and restores control on release', async ({
    onTestFinished,
  }) => {
    const bag = new DisposableBag();
    onTestFinished(() => bag.dispose());
    const { frame, camera, action, step, part, position } = await mount(bag);
    const jet = action.world.getObjectByName('Fire jet')!;
    const draw = vi.fn<() => void>(() => expect(jet.visible).toBe(true));
    action.prepare!(draw);
    action.prepare!(draw);
    expect(draw).toHaveBeenCalledTimes(1);
    expect(jet.visible).toBe(false);
    expect(action.trigger(true)).toBe(true);
    expect(action.trigger(true)).toBe(false);
    expect(step(0.05)).toBe(true);
    expect(action.fStop).toBeGreaterThan(0);
    expect(camera.focus).toBeGreaterThan(10);
    const closed = part('Mandible').rotation.x;
    expect(jet.visible).toBe(false);
    for (let i = 0; i < 20; i++) step(0.05);
    expect(part('Mandible').rotation.x).toBeLessThan(closed - 0.4);
    expect(jet.visible).toBe(true);
    expect(position('Mouth').distanceTo(action.world.position)).toBeCloseTo(2.65, 2);
    const before = action.status();
    const cameraBefore = camera.position.clone(),
      origin = action.world.position.clone();
    step(0);
    expect(action.status()).toEqual(before);
    expect(camera.position.distanceTo(cameraBefore)).toBeLessThan(0.000001);
    expect(origin.distanceTo(action.world.position)).toBeLessThan(0.000001);
    action.orbit(84, 31);
    action.zoom(-137);
    step(0);
    expect(camera.position.distanceTo(cameraBefore)).toBeGreaterThan(1);
    expect(action.status()).toEqual(before);
    frame.root.position.x += 118;
    action.rebase((x, z) => ({ x: x + 118, z }));
    step(0);
    expect(action.world.position.x - origin.x).toBeCloseTo(118, 6);
    for (let i = 0; i < 17; i++) step(0.05);
    expect(action.following).toBe(true);
    expect(camera.position.distanceTo(action.world.position)).toBeGreaterThan(38);
    expect(action.fStop).toBeUndefined();
    action.releaseView();
    expect(action.status()).toMatchObject({ busy: true, following: false });
    const manual = camera.position.clone();
    for (let i = 0; i < 49; i++) step(0.05);
    expect(camera.position).toEqual(manual);
    expect(jet.visible).toBe(false);
    expect(action.status()).toEqual({ busy: false, following: false, elapsedSeconds: 0 });
    expect(action.trigger(false)).toBe(true);
    step(0.05);
    expect(action.following).toBe(false);
    action.reset();
    expect(action.status().busy).toBe(false);
    action.trigger(true);
    for (let i = 0; i < 84; i++) step(0.05);
    expect(action.following).toBe(false);
    expect(action.status().busy).toBe(false);
  });
});

describe('rider lifetime', () => {
  it('cancels a superseded or late decode, including teardown while waiting', async () => {
    const lifetime = new DisposableBag();
    const dock = seat();
    const slot = createRiderSlot('vesper', dock, lifetime);
    let resolve!: (model: LoadedGLB) => void;
    let start!: (bag: DisposableBag) => void;
    const begin = new Promise<DisposableBag>((accept) => {
      start = accept;
    });
    vi.mocked(loadCompressedGLB).mockImplementationOnce((_url, bag) => {
      start(bag);
      return new Promise<LoadedGLB>((accept) => {
        resolve = accept;
      });
    });
    const slow = slot.select('pilot');
    const staging = await begin;
    expect(await slot.select(null)).toBe(true);
    expect(staging.isDisposed).toBe(true);
    resolve(model(new THREE.Group()));
    expect(await slow).toBe(false);
    expect(dock.anchor.children).toEqual([]);
    await expect(slot.select('other' as RiderId)).rejects.toThrow('Incompatible rider');
    vi.mocked(loadCompressedGLB).mockResolvedValueOnce(model(new THREE.Group()));
    await expect(slot.select('pilot')).rejects.toThrow('missing Pelvis');
    const closed = slot.select('pilot');
    lifetime.dispose();
    expect(await closed).toBe(false);
    expect(await slot.select('pilot')).toBe(false);
    expect(slot.id).toBeNull();
  });

  it('releases an optional rider on dismissal or a stalled network, even before the loader settles', async ({
    onTestFinished,
  }) => {
    const lifetime = new DisposableBag();
    onTestFinished(() => {
      lifetime.dispose();
      vi.useRealTimers();
    });
    vi.useFakeTimers();
    const dock = seat();
    const slot = createRiderSlot('vesper', dock, lifetime);
    const loader = vi
      .mocked(loadCompressedGLB)
      .mockClear()
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockImplementationOnce(() => new Promise(() => {}));
    const controller = new AbortController();
    const interrupted = slot.select('pilot', controller.signal);
    controller.abort();
    expect(await interrupted).toBe(false);
    expect(await slot.select('pilot', controller.signal)).toBe(false);
    expect(loader).toHaveBeenCalledOnce();
    expect(loader.mock.calls[0]![1].isDisposed).toBe(true);
    await Promise.all([
      expect(slot.select('pilot')).rejects.toThrow('Timed out loading rider pilot'),
      vi.advanceTimersByTimeAsync(15_001),
    ]);
    expect(loader.mock.calls[1]![1].isDisposed).toBe(true);
    expect(slot.id).toBeNull();
    expect(dock.anchor.children).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('boots an empty saddle from a shared view without fetching the default rider', async ({
    onTestFinished,
  }) => {
    const lifetime = new DisposableBag();
    onTestFinished(() => lifetime.dispose());
    const fleet = createFleet({
      ...environment,
      initialRider: null,
      disposables: lifetime,
      renderer: {} as THREE.WebGPURenderer,
    });
    const assets = vi.mocked(loadCompressedGLB).mockClear().mockImplementation(decode);
    expect(fleet.hangar.getRider('vesper')).toBeNull();
    await fleet.preload('vesper');
    expect(fleet.hangar.getRider('vesper')).toBeNull();
    expect(assets).toHaveBeenCalledOnce();
    expect(await fleet.hangar.setRider('vesper', 'pilot', { persist: false })).toBe(true);
    expect(fleet.hangar.getRider('vesper')).toBe('pilot');
    expect(assets).toHaveBeenCalledTimes(2);
  });

  it('keeps a mount operable when the default rider fails, allows retry and persists an empty seat', async ({
    onTestFinished,
  }) => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const stored = new Map<string, string>();
    const localStorage = {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => stored.set(k, v),
      removeItem: (k: string) => stored.delete(k),
    };
    vi.stubGlobal('localStorage', localStorage);
    vi.stubGlobal('window', { localStorage });
    const lifetime = new DisposableBag();
    onTestFinished(() => lifetime.dispose());
    const fleet = createFleet({
      ...environment,
      disposables: lifetime,
      renderer: {} as THREE.WebGPURenderer,
    });
    vi.mocked(loadCompressedGLB)
      .mockImplementationOnce(decode)
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(decode);
    await fleet.preload('vesper');
    expect(log).toHaveBeenCalledWith('Unable to load rider', expect.any(Error));
    expect(fleet.hangar.getRider('vesper')).toBeNull();
    expect(fleet.hangar.getRider('sr22t')).toBe('robot');
    expect(await fleet.hangar.setRider('vesper', 'pilot')).toBe(true);
    expect(loadCompressedGLB).toHaveBeenLastCalledWith(
      ASSET_BASE + '/' + riders.pilot.assets.model,
      expect.any(DisposableBag),
    );
    expect(fleet.hangar.getRider('vesper')).toBe('pilot');
    expect(await fleet.hangar.setRider('vesper', null)).toBe(true);
    expect(preferences.rider('vesper').read()).toEqual({ rider: null });
    lifetime.dispose();
    expect(fleet.hangar.getRider('vesper')).toBeNull();
  });
});
