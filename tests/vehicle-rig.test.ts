import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { createAircraftRig } from '@/aircraft/aircraft-rig';
import {
  createAirbusLandingGear,
  LANDING_GEAR_NAMES,
  LANDING_GEAR_RETRACT_RAD,
} from '@/aircraft/models/a350/gear';
import type { AircraftRigUpdateInput } from '@/aircraft/runtime';
import { ASSET_BASE } from '@/config/constants';
import { FLEET } from '@/config/fleet.catalog';
import { DisposableBag } from '@engine/core/disposable';
import { glbMetadata, loadTestModel } from './glb';

const input: AircraftRigUpdateInput = {
  dt: 0.01,
  elapsed: 0,
  weather: 'golden-cumulus',
  cameraMode: 'chase',
  rpm: 2100,
  throttle: 0.8,
  flapsActual: 1,
  aileronDeflection: 0.4,
  elevatorDeflection: 0.2,
  rudderDeflection: -0.13,
  gearActual: 1,
};
function part(name: string) {
  const node = new THREE.Group();
  node.name = name;
  return node;
}

describe('visual aircraft rig', () => {
  it('keeps the imported F-35C at full scale and shows one landing gear pose at a time', async () => {
    const root = await loadTestModel('f-35c');
    const hull = root.getObjectByName('F35_Airframe')!;
    const size = new THREE.Box3().setFromObject(hull, true).getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(FLEET['f-35c'].span, 2);
    expect(size.z).toBeCloseTo(15.73, 2);
    const rig = createAircraftRig();
    rig.attach(root, 'f-35c');
    expect(rig.pilotEyeLocal.z).toBeLessThan(-4);
    const gearUp = root.getObjectByName('GearUp')!;
    const gearDown = root.getObjectByName('GearDown')!;
    const landingLight = root.getObjectByName('LandingLight')!;
    for (const gearActual of [0, 0.3, 0.8, 1, 0.4, 0]) {
      rig.updateArticulated({ ...input, gearActual });
      expect(gearUp.visible).toBe(gearActual < 0.5);
      expect(gearDown.visible).toBe(gearActual >= 0.5);
      expect(landingLight.visible).toBe(gearDown.visible);
    }
    rig.dispose();
  });

  it('selects controls by aircraft ID, even if both model conventions appear in one scene', () => {
    const rig = createAircraftRig();
    const root = new THREE.Group();
    const jetFlap = part('JetFlapL1');
    jetFlap.userData['hinge'] = [-1, 0, 0];
    const rotor = part('Rotor_L');
    const prop = part('Prop_Hub');
    const flap = part('Flap_L');
    root.add(rotor, jetFlap, prop, flap);
    rig.attach(root, 'a350-1000');
    rig.updateArticulated(input);
    expect(rotor.rotation.z).not.toBe(0);
    expect(jetFlap.rotation.x).toBeCloseTo(0.48);
    expect(prop.rotation.z).toBe(0);
    expect(flap.rotation.x).toBe(0);
    const angle = rotor.rotation.z;
    rig.attach(root, 'sr22t');
    rig.updateArticulated(input);
    expect(rotor.rotation.z).toBe(angle);
    expect(prop.rotation.z).not.toBe(0);
    expect(flap.rotation.x).toBeCloseTo(-0.56);
    rig.dispose();
  });

  it('restores the original neutral pose and light intensity across cached reselections', () => {
    const rig = createAircraftRig();
    const root = part('Cirrus');
    const aileron = part('Aileron_L');
    aileron.rotation.x = 0.06;
    const lamp = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshStandardMaterial({ name: 'Mat_NavWhite', emissiveIntensity: 1 }),
    );
    root.add(aileron, lamp);
    for (let n = 0; n < 5; n++) {
      rig.attach(root, 'sr22t');
      rig.updateArticulated(input);
      expect(aileron.rotation.x).toBeCloseTo(0.06 - 0.4 * 0.34);
      expect(lamp.material.emissiveIntensity).toBeCloseTo(4.8);
      rig.attach(new THREE.Group(), 'a350-1000');
    }
    rig.dispose();
    lamp.geometry.dispose();
    lamp.material.dispose();
  });

  it('resolves pilot anchors in aircraft-local space, clears missing anchors and stops on dispose', () => {
    const rig = createAircraftRig();
    const root = part('model');
    const cockpit = part('cockpit');
    const eye = part('Pilot_Eye_Anchor');
    root.position.set(30, 100, 200);
    root.rotation.y = 0.4;
    cockpit.position.set(-1, 0, 1);
    eye.position.set(0.5, 2, -4);
    cockpit.add(eye);
    root.add(cockpit);
    rig.attach(root, 'sr22t');
    expect(rig.pilotEyeLocal.distanceTo(new THREE.Vector3(-0.5, 2, -3))).toBeLessThan(1e-10);
    const position = new THREE.Vector3(10, 20, -10);
    const orientation = new THREE.Quaternion();
    rig.syncTransform(position, orientation);
    expect(root.position.equals(position)).toBe(true);
    expect(root.quaternion.equals(orientation)).toBe(true);
    const external = new THREE.Group();
    rig.attach(external, 'a350-1000');
    expect(rig.pilotEyeLocal.length()).toBe(0);
    rig.dispose();
    rig.syncTransform(position, orientation);
    rig.updateArticulated(input);
    expect(external.position.length()).toBe(0);
  });

  it('sets the A350-1000 twin nose wheels and both six-wheel bogies on one contact plane', () => {
    const bag = new DisposableBag();
    const gear = createAirbusLandingGear(bag);
    const rig = createAircraftRig();
    rig.attach(gear, 'a350-1000');
    rig.updateArticulated(input);
    gear.updateMatrixWorld();
    const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
    function contact(x: number, z: number) {
      ray.ray.origin.set(x, -10, z);
      return ray.intersectObject(gear)[0]?.point.y;
    }
    const noseZ = gear.getObjectByName(LANDING_GEAR_NAMES.nose)!.position.z;
    const plane = contact(-0.375, noseZ)!;
    expect(plane).toBeLessThan(-5);
    expect(contact(0.375, noseZ)).toBeCloseTo(plane);
    for (const centerX of [-10.73 / 2, 10.73 / 2]) {
      for (const offset of [-1.55, 0, 1.55]) {
        const axleZ = noseZ + 32.48 + offset;
        expect(contact(centerX - 0.7, axleZ)).toBeCloseTo(plane);
        expect(contact(centerX + 0.7, axleZ)).toBeCloseTo(plane);
      }
    }
    rig.dispose();
    bag.dispose();
  });

  it('opens the shipped A350 doors before moving the legs and closes only the clear bays', () => {
    const bag = new DisposableBag();
    const gear = createAirbusLandingGear(bag);
    const root = part('Airframe');
    root.add(gear);
    const { model, requiredNodes } = FLEET['a350-1000'].assets;
    const { nodes } = glbMetadata(readFileSync(`public${ASSET_BASE}/${model}`));
    const doors = requiredNodes
      .filter((name) => name.startsWith('Door'))
      .map((name) => {
        const { extras, translation } = nodes.find((n) => n.name === name)!;
        const { doorAxis, doorSwing, legDoor } = extras ?? {};
        if (
          !Array.isArray(doorAxis) ||
          doorAxis.length !== 3 ||
          !doorAxis.every(Number.isFinite) ||
          typeof doorSwing !== 'number'
        )
          throw new Error(`Missing hinge for ${name}`);
        expect(legDoor, name).toBe(name.includes('Leg'));
        const door = part(name);
        door.position.fromArray(translation!);
        door.userData = extras!;
        root.add(door);
        const axis = new THREE.Vector3().fromArray(doorAxis).normalize();
        const opened = new THREE.Quaternion().setFromAxisAngle(axis, doorSwing);
        const side = Math.sign(door.position.x);
        // Only the long main doors hinge on the keel. All free edges must swing down.
        const onKeel = name.startsWith('DoorMain') && !legDoor;
        const edge = new THREE.Vector3(onKeel ? side : -side, 0, 0);
        expect(edge.applyQuaternion(opened).y, name).toBeLessThan(-0.9);
        return { door, opened, legDoor };
      });
    expect(doors).toHaveLength(8);

    const rig = createAircraftRig();
    rig.attach(root, 'a350-1000');
    const closed = new THREE.Quaternion();
    function pose(gearActual: number) {
      rig.updateArticulated({ ...input, gearActual });
      const angles = gear.children.map((leg) => leg.quaternion.angleTo(closed));
      const up = angles.every((v) => Math.abs(v - LANDING_GEAR_RETRACT_RAD) < 1e-6);
      const down = angles.every((v) => v < 1e-6);
      const clear = doors.filter(({ legDoor }) => !up && (!down || legDoor));
      const sealed = doors.filter(
        ({ legDoor }) => gearActual === 0 || (gearActual === 1 && !legDoor),
      );
      for (const { door, opened } of clear)
        expect(door.quaternion.angleTo(opened), door.name).toBeLessThan(1e-6);
      for (const { door } of sealed)
        expect(door.quaternion.angleTo(closed), door.name).toBeLessThan(1e-6);
      return doors.map(({ door }) => door.quaternion.toArray());
    }
    const steps = 20;
    const forward = Array.from({ length: steps + 1 }, (_, i) => pose(i / steps));
    for (let i = steps - 1; i >= 0; i--) expect(pose(i / steps)).toEqual(forward[i]);
    rig.dispose();
    bag.dispose();
  });

  it('keeps the A350 hydraulic jacks pinned to the airframe and moving struts on reversal', () => {
    const bag = new DisposableBag();
    const gear = createAirbusLandingGear(bag);
    const rig = createAircraftRig();
    rig.attach(gear, 'a350-1000');
    const mounts = gear.children.map((leg) => {
      const jack = leg.getObjectByName('Jack')!;
      const ram = jack.getObjectByName('Ram')!;
      const fixed = () => jack.getWorldPosition(new THREE.Vector3());
      const moving = () => leg.worldToLocal(ram.getWorldPosition(new THREE.Vector3()));
      return { fixed, moving, pin: fixed(), lug: moving() };
    });
    for (const gearActual of [0.35, 0.7, 0.35, 1, 0]) {
      rig.updateArticulated({ ...input, gearActual });
      for (const { fixed, moving, pin, lug } of mounts) {
        expect(fixed().distanceTo(pin)).toBeLessThan(1e-6);
        expect(moving().distanceTo(lug)).toBeLessThan(1e-6);
      }
    }
    rig.dispose();
    bag.dispose();
  });

  it('retracts the A350 legs inward and retraces the same pose after reversing', () => {
    const bag = new DisposableBag();
    const gear = createAirbusLandingGear(bag);
    expect(gear.children).toHaveLength(3);
    for (const name of Object.values(LANDING_GEAR_NAMES))
      expect(gear.getObjectByName(name)).toBeDefined();

    const rig = createAircraftRig();
    rig.attach(gear, 'a350-1000');
    rig.updateArticulated({ ...input, gearActual: 0 });
    const nose = gear.getObjectByName(LANDING_GEAR_NAMES.nose)!;
    const left = gear.getObjectByName(LANDING_GEAR_NAMES.left)!;
    const right = gear.getObjectByName(LANDING_GEAR_NAMES.right)!;
    expect(nose.rotation.x).toBeCloseTo(LANDING_GEAR_RETRACT_RAD);
    expect(left.rotation.z).toBeCloseTo(LANDING_GEAR_RETRACT_RAD);
    expect(right.rotation.z).toBeCloseTo(-LANDING_GEAR_RETRACT_RAD);
    expect(nose.visible).toBe(false);
    const axle = nose.getObjectByName('Truck')!;
    const compressed = axle.position.length();
    const bounds = new THREE.Box3();
    for (const leg of [left, right, nose])
      expect(bounds.setFromObject(leg, true).min.y).toBeGreaterThan(-3);

    rig.updateArticulated({ ...input, gearActual: 0.5 });
    const midway = left.rotation.z;
    const partial = axle.position.length();
    expect(partial).toBeGreaterThan(compressed);
    expect(midway).toBeGreaterThan(0);
    expect(midway).toBeLessThan(LANDING_GEAR_RETRACT_RAD);
    expect(right.rotation.z).toBeCloseTo(-midway);
    expect(left.visible && right.visible && nose.visible).toBe(true);
    rig.updateArticulated({ ...input, gearActual: 0.6 });
    expect(left.rotation.z).toBeLessThan(midway);
    rig.updateArticulated({ ...input, gearActual: 0.5 });
    expect(left.rotation.z).toBeCloseTo(midway);

    rig.updateArticulated({ ...input, gearActual: 1 });
    expect(nose.rotation.x).toBeCloseTo(0);
    expect(left.rotation.z).toBeCloseTo(0);
    expect(right.rotation.z).toBeCloseTo(0);
    expect(nose.visible).toBe(true);
    expect(axle.position.length()).toBeGreaterThan(partial);
    rig.dispose();
    bag.dispose();
  });

  it('releases shared landing gear buffers once and detaches them before airframe cleanup', () => {
    const bag = new DisposableBag();
    const gear = createAirbusLandingGear(bag);
    part('Airframe').add(gear);
    const buffers = new Set<THREE.BufferGeometry>();
    let meshes = 0;
    gear.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        meshes++;
        buffers.add(node.geometry as THREE.BufferGeometry);
      }
    });
    expect(buffers.size).toBeLessThan(meshes);
    const disposed: THREE.BufferGeometry[] = [];
    for (const geometry of buffers)
      geometry.addEventListener('dispose', () => disposed.push(geometry));
    bag.dispose();
    expect(gear.parent).toBeNull();
    expect(disposed).toHaveLength(buffers.size);
    expect(new Set(disposed)).toEqual(buffers);
  });

  it('deflects elevator trailing edge upward on pull-up for every animated aircraft', async () => {
    const trailingEdgeY = (node: THREE.Object3D) => {
      node.updateWorldMatrix(true, true);
      const hinge = Array.isArray(node.userData['hinge'])
        ? (node.userData['hinge'] as [number, number, number])
        : null;
      const slope = hinge && Math.abs(hinge[0]) > 1e-6 ? hinge[2] / hinge[0] : 0;
      const pivot = new THREE.Vector3();
      node.getWorldPosition(pivot);
      let maxAft = -Infinity;
      let yAtMaxAft = 0;
      const v = new THREE.Vector3();
      node.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        const pos = child.geometry.attributes['position'] as THREE.BufferAttribute | undefined;
        if (!pos) return;
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(child.matrixWorld);
          const aft = v.z - pivot.z - slope * (v.x - pivot.x);
          if (aft > maxAft) {
            maxAft = aft;
            yAtMaxAft = v.y;
          }
        }
      });
      return yAtMaxAft;
    };

    const cases: readonly (readonly [
      'sr22t' | 'a350-1000' | 'c-17' | 'f-35b',
      (root: THREE.Object3D) => THREE.Object3D[],
    ])[] = [
      ['sr22t', (r) => [r.getObjectByName('Elevator')!]],
      [
        'a350-1000',
        (r) => {
          const out: THREE.Object3D[] = [];
          r.traverse((o) => {
            if (o.name.startsWith('JetPitch') && Array.isArray(o.userData['hinge'])) out.push(o);
          });
          return out;
        },
      ],
      [
        'c-17',
        (r) => {
          const out: THREE.Object3D[] = [];
          r.traverse((o) => {
            if (o.name.startsWith('JetPitch') && Array.isArray(o.userData['hinge'])) out.push(o);
          });
          return out;
        },
      ],
      ['f-35b', (r) => [r.getObjectByName('Pivot_Elevators')!]],
    ];

    for (const [id, findSurfaces] of cases) {
      const root = await loadTestModel(id);
      const rig = createAircraftRig();
      rig.attach(root, id);
      const surfaces = findSurfaces(root);
      expect(surfaces.length, id).toBeGreaterThan(0);

      rig.updateArticulated({
        ...input,
        flapsActual: 0,
        aileronDeflection: 0,
        elevatorDeflection: 0,
        rudderDeflection: 0,
      });
      const neutral = surfaces.map(trailingEdgeY);

      rig.updateArticulated({
        ...input,
        flapsActual: 0,
        aileronDeflection: 0,
        elevatorDeflection: 1,
        rudderDeflection: 0,
      });
      const pullUp = surfaces.map(trailingEdgeY);

      for (let i = 0; i < surfaces.length; i++) {
        expect(pullUp[i]! - neutral[i]!, `${id}:${surfaces[i]!.name}`).toBeGreaterThan(0.01);
      }
      rig.dispose();
    }
  });
});
