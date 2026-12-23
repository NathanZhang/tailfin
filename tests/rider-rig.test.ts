import { readFile } from 'node:fs/promises';
import { it, expect } from 'vitest';
import {
  Group,
  Vector3,
  Quaternion,
  Box3,
  Bone,
  Line3,
  SkinnedMesh,
  type Object3D,
} from 'three/webgpu';
import { DisposableBag } from '@engine/core/disposable';
import type { LoadedGLB } from '@engine/three/asset-loader';
import { disposeObject3D } from '@engine/three/dispose';
import { riders } from '@/config/fleet.catalog';
import type { VehiclePose } from '@/plugins/sdk';
import { biped } from '@/plugins/sdk/articulation';
import { limb } from '@/plugins/sdk/limb';
import { parseGlb } from '../scripts/parse-glb.mjs';

function fixture() {
  const anchor = new Group();
  const pin = (x: number, y: number, z: number) => {
    const p = new Group();
    p.position.set(x, z, -y);
    anchor.add(p);
    return p;
  };
  return {
    anchor,
    motion: { heaveG: 0, pitchRad: 0, bankRightRad: 0, brace: 0 },
    leftGrip: pin(-0.182, 0.548, 0.299),
    rightGrip: pin(0.182, 0.548, 0.299),
    leftStep: pin(-0.411, 0.105, -0.598),
    rightStep: pin(0.411, 0.105, -0.598),
  };
}

async function setup(id: 'pilot' | 'astronaut', bag: DisposableBag) {
  const spec = riders[id];
  const scene: Group = await parseGlb(await readFile('public/assets/' + spec.assets.model));
  bag.add(() => disposeObject3D(scene));
  const byName = new Map<string, Object3D>();
  scene.traverse((node) => {
    if (node.name) byName.set(node.name, node);
  });
  const model = {
    scene,
    byName,
    getNode: (n: string) => byName.get(n),
    animations: [],
    gltf: {} as LoadedGLB['gltf'],
  };
  const rig = biped(model);
  const seat = fixture();
  const module = await spec.load();
  const rider = module.createRider({ id, seat, bag, model });
  seat.anchor.add(rider.root);
  rider.mount?.();
  const at = (name: string) => byName.get(name)!.getWorldPosition(new Vector3());
  return { scene, model, seat, rig, rider, at };
}
function frame(t: number, hz: number): VehiclePose {
  const turn = Math.sin(2.7 * t);
  return {
    dt: 1 / hz,
    elapsed: t,
    weather: 'golden-cumulus',
    cameraMode: 'chase',
    speedMps: 250 + 24 * Math.sin(1.49 * t),
    verticalSpeedMps: 52 * Math.sin(t * 1.62),
    pitchRad: 0.65 * Math.sin(t * 1.62),
    pitchRateRadS: 0.65 * 1.62 * Math.cos(t * 1.62),
    bankRightRad: 1.187 * turn,
    throttle: 1,
    roll: Math.cos(t * 2.7),
    pitch: Math.cos(t * 1.62),
    yaw: 0.71 * turn,
    gLoad: 1 + turn * turn * 1.76,
    cycle: { phaseRad: 3.2 * t, intensity: 0.9 },
  };
}
it.for(['pilot', 'astronaut'] as const)(
  '%s keeps an articulated seat under reversals, dives and pull-ups',
  async (id, { onTestFinished }) => {
    const bag = new DisposableBag();
    onTestFinished(() => bag.dispose());
    const { scene, model, seat, rig, rider, at } = await setup(id, bag);
    const joint = (name: string) => model.getNode(name)!;
    const chains = [
      ['Arm', 'Elbow', 'Wrist'],
      ['Hip', 'Knee', 'Ankle'],
    ] as const;
    rig.stand();
    seat.anchor.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(scene, true);
    expect(bounds.min.y).toBeCloseTo(0, 2);
    expect(bounds.max.y).toBeGreaterThan(1.78);
    expect(bounds.max.y).toBeLessThan(2);
    const lengths = chains.map(
      ([a, b, c]) =>
        [at(a + 'R').distanceTo(at(b + 'R')), at(b + 'R').distanceTo(at(c + 'R'))] as const,
    );
    for (const s of ['L', 'R']) {
      expect(at('Ankle' + s).y).toBeCloseTo(0.107, 3);
      expect(at('Knee' + s).y).toBeCloseTo(0.524, 3);
    }
    rider.mount?.();
    const tracked = [
      'Helmet',
      'Chest',
      ...['L', 'R'].flatMap((s) =>
        ['Arm', 'Elbow', 'Forearm', 'Wrist', 'Hip', 'Knee', 'Ankle'].map((n) => n + s),
      ),
    ];
    const previous = tracked.map(() => new Quaternion());
    let jitter = 0,
      slip = 0,
      stretch = 0,
      peak = 0,
      look = 0,
      headRotation = 0,
      tilt = 0;
    const limit = chains.map(() => ({ min: Infinity, max: -Infinity }));
    const restRotation = new Quaternion();
    const before = new Quaternion();
    const now = new Quaternion();
    for (let i = 0; i < 420; i++) {
      const pose = frame(i / 60, 60);
      rider.animate(pose);
      seat.anchor.updateMatrixWorld(true);
      for (const [name, pin] of [
        ['PalmR', seat.rightGrip],
        ['PalmL', seat.leftGrip],
        ['FootR', seat.rightStep],
        ['FootL', seat.leftStep],
      ] as const)
        slip = Math.max(slip, pin.position.distanceTo(at(name)));
      if (id === 'pilot')
        slip = Math.max(
          slip,
          at('MaskPort').distanceTo(at('Hose0')),
          at('VestPort').distanceTo(at('Hose10')),
        );
      look = Math.max(look, Math.abs(rig.helmet.rotation.z) + Math.abs(rig.nape.rotation.z));
      headRotation = Math.max(
        headRotation,
        rig.nape.quaternion.angleTo(restRotation),
        rig.helmet.quaternion.angleTo(restRotation),
      );
      tilt = Math.max(tilt, Math.abs(rig.chest.rotation.z) + Math.abs(rig.spine.rotation.z));
      for (const s of ['R', 'L']) {
        for (const [k, [a, b, c]] of chains.entries()) {
          const axis = at(b + s).sub(at(a + s)),
            lower = at(c + s).sub(at(b + s));
          const bend = axis.angleTo(lower);
          limit[k]!.min = Math.min(limit[k]!.min, bend);
          limit[k]!.max = Math.max(limit[k]!.max, bend);
          const [upperLength, lowerLength] = lengths[k]!;
          stretch = Math.max(
            stretch,
            Math.abs(axis.length() - upperLength),
            Math.abs(lower.length() - lowerLength),
          );
        }
      }
      for (const [j, name] of tracked.entries()) {
        joint(name).getWorldQuaternion(now).normalize();
        const old = previous[j]!;
        if (i > 0) {
          peak = Math.max(peak, old.angleTo(now));
        }
        old.copy(now);
      }
      rig.helmet.getWorldQuaternion(before);
      rider.animate({ ...pose, dt: 0 });
      jitter = Math.max(
        jitter,
        before.normalize().angleTo(rig.helmet.getWorldQuaternion(now).normalize()),
      );
    }
    expect(jitter).toBeLessThan(1e-6);
    expect(slip).toBeLessThan(1e-5);
    expect(stretch).toBeLessThan(1e-5);
    expect(peak).toBeLessThan(0.055);
    for (const { min, max } of limit) {
      expect(min).toBeGreaterThan(0.18);
      expect(max).toBeLessThan(2.58);
      expect(max - min).toBeGreaterThan(0.025);
    }
    const fixed = id === 'astronaut';
    expect(headRotation).toBeLessThan(fixed ? 1e-6 : 0.9);
    expect(tilt).toBeGreaterThan(fixed ? 0.19 : 0.1);
    expect(look / tilt).toBeGreaterThanOrEqual(fixed ? 0 : 2);
    expect(look / tilt).toBeLessThanOrEqual(fixed ? 0 : 3.7);
  },
);

it.for(['pilot', 'astronaut'] as const)(
  '%s follows the same flight at 30, 60 and 120 Hz',
  async (id, { onTestFinished }) => {
    const bag = new DisposableBag();
    onTestFinished(() => bag.dispose());
    const { rig, rider, at, seat } = await setup(id, bag);
    const playback = (hz: number) => {
      const poses: { head: Quaternion; neck: Vector3; pelvis: Vector3 }[] = [];
      for (let i = 0; i <= hz * 5; i++) {
        const t = i / hz;
        seat.motion.heaveG = 0.49 * Math.cos(t * 3.61);
        seat.motion.bankRightRad = 0.043 * Math.sin(2.7 * t);
        seat.motion.pitchRad = 0.065 * Math.cos(3.83 * t);
        seat.motion.brace = 0.5 - 0.5 * Math.cos(4 * t);
        rider.animate(frame(t, hz));
        if (i % (hz / 30) === 0)
          poses.push({
            head: rig.helmet.getWorldQuaternion(new Quaternion()).normalize(),
            neck: at('Nape'),
            pelvis: at('Pelvis'),
          });
      }
      return poses;
    };
    const reference = playback(120);
    for (const rate of [30, 60]) {
      const check = playback(rate);
      const error = (f: (a: (typeof check)[number], b: (typeof check)[number]) => number) =>
        Math.max(...check.map((a, i) => f(a, reference[i]!)));
      expect(error((a, b) => a.head.angleTo(b.head))).toBeLessThan(0.002);
      expect(error((a, b) => a.neck.distanceTo(b.neck))).toBeLessThan(0.0018);
      expect(error((a, b) => a.pelvis.distanceTo(b.pelvis))).toBeLessThan(0.0005);
    }
  },
);

it('leads a turn with the flight helmet and restores part of the horizon as the bank settles', async ({
  onTestFinished,
}) => {
  const bag = new DisposableBag();
  onTestFinished(() => bag.dispose());
  const { rig, rider } = await setup('pilot', bag);
  const sample = { ...frame(0, 120), cycle: undefined, pitch: 0, roll: 0 };
  const forward = (node: Object3D) => {
    const dir = new Vector3(0, 1, 0).applyQuaternion(node.getWorldQuaternion(new Quaternion()));
    return Math.atan2(dir.x, -dir.z);
  };
  const right = (node: Object3D) =>
    new Vector3(0, 0, 1).applyQuaternion(node.getWorldQuaternion(new Quaternion())).x;
  rider.animate(sample);
  const turns: (readonly [number, number])[] = [];
  for (let i = 1; i <= 120; i++) {
    rider.animate({ ...sample, elapsed: i / 120, roll: 1 });
    turns.push([forward(rig.helmet), forward(rig.chest)] as const);
  }
  const firstHalf = (index: 0 | 1) =>
    turns.findIndex((pair) => pair[index] >= turns.at(-1)![index] / 2);

  expect(turns.at(-1)![0]).toBeGreaterThan(0.2);
  expect(firstHalf(0)).toBeGreaterThan(0);
  expect(firstHalf(1) - firstHalf(0)).toBeGreaterThan(5);
  expect(right(rig.helmet)).toBeGreaterThan(0);
  for (let i = 1; i <= 60; i++)
    rider.animate({ ...sample, elapsed: 1 + i / 120, bankRightRad: 0.84 });

  expect(right(rig.chest)).toBeGreaterThan(0);
  expect(right(rig.helmet)).toBeLessThan(-0.1);
});

it.for(['pilot', 'astronaut'] as const)(
  '%s follows local seat loads without coupling to a particular wing cycle',
  async (id, { onTestFinished }) => {
    const bag = new DisposableBag();
    onTestFinished(() => bag.dispose());
    const { seat, rig, rider, at } = await setup(id, bag);
    const sample = { ...frame(0, 60), cycle: undefined, pitch: 0, roll: 0 };
    rider.animate(sample);
    const upright = rig.pelvis.position.z;
    const hand = at('PalmL');
    const chin = at('Helmet');
    const trunk = () => -rig.chest.rotation.x - rig.spine.rotation.x;
    const start = trunk();
    seat.motion.heaveG = 1;
    let hipAtFive = 0,
      bendAtFive = 0;
    for (let i = 1; i <= 60; i++) {
      rider.animate({ ...sample, elapsed: i / 60 });
      if (i === 5) {
        hipAtFive = upright - rig.pelvis.position.z;
        bendAtFive = trunk() - start;
      }
    }
    const end = trunk();
    expect(hipAtFive / 0.008).toBeGreaterThan(0.4);
    expect(bendAtFive / (end - start)).toBeLessThan(0.12);
    expect(upright - rig.pelvis.position.z).toBeCloseTo(0.008, 5);
    expect(end).toBeGreaterThan(start + 0.04);
    seat.motion.brace = 1;
    for (let i = 61; i <= 90; i++) rider.animate({ ...sample, elapsed: i / 60 });

    expect(trunk()).toBeGreaterThan(end + 0.027);
    expect(at('Helmet').distanceTo(chin)).toBeGreaterThan(0.03);
    expect(at('PalmL').distanceTo(hand)).toBeLessThan(1e-5);
  },
);

it('clamps unreachable grips and keeps a finite bend plane when the pole lies on the arm', () => {
  const space = new Group(),
    arm = new Bone(),
    elbow = new Bone(),
    wrist = new Bone(),
    contact = new Bone();
  space.add(arm);
  arm.add(elbow);
  elbow.add(wrist);
  wrist.add(contact);
  const limits = { minimumBend: 0.1, maximumBend: 2.4, hingeSign: 1 as const };
  expect(() => limb(space, arm, elbow, wrist, contact, limits)).toThrow(/Zero-length/);
  elbow.position.set(0, 0, -0.3);
  wrist.position.copy(elbow.position);
  const solve = limb(space, arm, elbow, wrist, contact, limits);
  const axis = new Vector3(0, -1, 0);
  const far = solve.reach(axis.clone().multiplyScalar(1.5), new Quaternion(), axis);
  const end = () => contact.getWorldPosition(new Vector3());
  expect(far).toBeCloseTo(1.5 - 0.6 * Math.cos(0.05), 6);
  expect(end().length()).toBeCloseTo(1.5 - far, 6);
  const near = solve.reach(new Vector3(), new Quaternion(), new Vector3());
  expect(near).toBeCloseTo(0.6 * Math.cos(1.2), 6);
  expect(end().length()).toBeCloseTo(near, 6);
  expect(solve.reach(axis.clone().multiplyScalar(0.35), new Quaternion(), axis)).toBeCloseTo(0, 6);
  expect(end().distanceTo(axis.multiplyScalar(0.35))).toBeLessThan(1e-5);
  wrist.remove(contact);
  expect(() => limb(space, arm, elbow, wrist, contact, limits)).toThrow(/Disconnected/);
});

it('keeps the pilot hose off the vest and holds the hose length through large changes of gaze', async ({
  onTestFinished,
}) => {
  const bag = new DisposableBag();
  onTestFinished(() => bag.dispose());
  const { model, rider, at, scene, rig } = await setup('pilot', bag);
  const hose = () => Array.from({ length: 11 }, (_, i) => at('Hose' + i));
  const lengths = (p: Vector3[]) => p.slice(1).map((q, i) => q.distanceTo(p[i]!));
  rig.stand();
  const rest = lengths(hose());
  expect(at('MaskPort').distanceTo(at('Hose0'))).toBeLessThan(0.00001);
  expect(rest.reduce((a, b) => a + b, 0)).toBeCloseTo(0.406, 3);
  rider.mount?.();
  let strain = 0,
    maxBend = 0,
    clearance = Infinity;
  const sample = new Vector3(),
    closest = new Vector3();
  const vest = ['Harness', 'Hardware', 'Gloves', 'Suit'].map(
    (id) => model.getNode(id) as SkinnedMesh,
  );
  for (let j = 0; j < 420; j++) {
    rider.animate(frame(j / 60, 60));
    const path = hose();
    for (const [k, len] of lengths(path).entries())
      strain = Math.max(strain, Math.abs(len - rest[k]!));
    for (let i = 1; i < 10; i++) {
      const a = path[i - 1]!.clone().sub(path[i]!),
        b = path[i]!.clone().sub(path[i + 1]!);
      maxBend = Math.max(maxBend, a.angleTo(b));
    }
    if (j % 30 === 0 || j === 186) {
      scene.updateMatrixWorld(true);
      const bounds = new Box3().setFromPoints(path.slice(1, -1)).expandByScalar(0.03);
      const lines = path.slice(1, -2).map((p, i) => new Line3(p, path[i + 2]));
      for (const mesh of vest) {
        const count = mesh.geometry.getAttribute('position').count;
        for (let i = 0; i < count; i++) {
          mesh.getVertexPosition(i, sample).applyMatrix4(mesh.matrixWorld);
          if (!bounds.containsPoint(sample)) continue;
          for (const segment of lines) {
            segment.closestPointToPoint(sample, true, closest);
            clearance = Math.min(clearance, sample.distanceToSquared(closest));
          }
        }
      }
    }
  }
  expect(strain).toBeLessThan(0.0001);
  expect(maxBend).toBeLessThan(0.71);
  expect(Math.sqrt(clearance)).toBeGreaterThan(0.021);
  expect(clearance).toBeLessThan(0.03 ** 2);
});
