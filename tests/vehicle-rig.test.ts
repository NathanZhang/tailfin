import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { createAircraftRig } from '@/aircraft/aircraft-rig';
import { isMesh } from '@/aircraft/mesh';
import { applyF35CGear } from '@/aircraft/models/f35/animation';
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
  it('keeps the imported F-35C at full scale and animates landing gear doors and legs smoothly', async () => {
    const root = await loadTestModel('f-35c');
    const airframe = root.getObjectByName('Airframe')!;
    const hull = root.getObjectByName('F35_Airframe') as THREE.Mesh;
    const canopy = root.getObjectByName('Canopy') as THREE.Mesh;
    const size = new THREE.Box3().setFromObject(hull, true).getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(FLEET['f-35c'].span, 2);
    expect(size.z).toBeCloseTo(15.73, 2);

    const gearUp = root.getObjectByName('GearUp')!;
    const gearNose = root.getObjectByName('Pivot_GearNose')!;
    const noseBrace = root.getObjectByName('Pivot_NoseBrace')!;
    const gearMainL = root.getObjectByName('Pivot_GearMainL')!;
    const gearMainR = root.getObjectByName('Pivot_GearMainR')!;
    const doorMain1L = root.getObjectByName('Pivot_DoorMain1L')!;
    const doorNoseL = root.getObjectByName('Pivot_DoorNoseL')!;
    const doorNoseAft = root.getObjectByName('Pivot_DoorNoseAft')!;
    const landingLight = root.getObjectByName('LandingLight')!;

    const restNose = gearNose.quaternion.clone();
    const restBrace = noseBrace.quaternion.clone();
    const restMainL = gearMainL.quaternion.clone();
    const restMainR = gearMainR.quaternion.clone();
    const restMainLPos = gearMainL.position.clone();
    const restMainRPos = gearMainR.position.clone();
    const restDoorMain1L = doorMain1L.quaternion.clone();
    const restDoorNoseL = doorNoseL.quaternion.clone();
    const restDoorNoseAft = doorNoseAft.quaternion.clone();

    // Mirrors assemble.ts retracting gear on Airframe before AircraftRig binds on scene root.
    applyF35CGear(airframe, 0);
    const rig = createAircraftRig();
    rig.attach(root, 'f-35c');
    expect(rig.pilotEyeLocal.z).toBeLessThan(-4);

    // Fully retracted: flush GearUp shown, doors and legs hidden
    rig.updateArticulated({ ...input, gearActual: 0 });
    expect(gearUp.visible).toBe(true);
    expect(doorNoseL.visible).toBe(false);
    expect(gearNose.visible).toBe(false);
    expect(landingLight.visible).toBe(false);

    // Mid-transition: bay doors open, forward main door open, legs and nose drag brace swinging down
    rig.updateArticulated({ ...input, gearActual: 0.5 });
    expect(gearUp.visible).toBe(false);
    expect(doorNoseL.visible).toBe(true);
    expect(doorMain1L.quaternion.angleTo(restDoorMain1L)).toBeGreaterThan(1.0);
    expect(doorNoseAft.quaternion.angleTo(restDoorNoseAft)).toBeGreaterThan(0.2);
    expect(gearNose.visible).toBe(true);
    expect(noseBrace.visible).toBe(true);
    expect(gearMainL.visible).toBe(true);
    expect(gearMainR.visible).toBe(true);
    expect(gearNose.quaternion.angleTo(restNose)).toBeGreaterThan(0.3);
    expect(noseBrace.quaternion.angleTo(restBrace)).toBeGreaterThan(0.1);
    expect(noseBrace.scale.z).toBeGreaterThan(1.1);
    expect(gearMainL.quaternion.angleTo(restMainL)).toBeGreaterThan(0.3);
    const midwayNose = gearNose.quaternion.clone();

    // Fully extended: legs and brace at exact rest pose, forward main door closed flush, nose doors open
    rig.updateArticulated({ ...input, gearActual: 1 });
    expect(gearUp.visible).toBe(false);
    expect(gearNose.visible).toBe(true);
    expect(noseBrace.visible).toBe(true);
    expect(landingLight.visible).toBe(true);
    expect(gearNose.quaternion.angleTo(restNose)).toBeLessThan(1e-4);
    expect(noseBrace.quaternion.angleTo(restBrace)).toBeLessThan(1e-4);
    expect(noseBrace.scale.z).toBeCloseTo(1, 5);
    expect(gearMainL.quaternion.angleTo(restMainL)).toBeLessThan(1e-4);
    expect(gearMainR.quaternion.angleTo(restMainR)).toBeLessThan(1e-4);
    expect(gearMainL.position.distanceTo(restMainLPos)).toBeLessThan(1e-4);
    expect(gearMainR.position.distanceTo(restMainRPos)).toBeLessThan(1e-4);
    expect(doorMain1L.quaternion.angleTo(restDoorMain1L)).toBeLessThan(1e-4);
    expect(doorNoseL.quaternion.angleTo(restDoorNoseL)).toBeLessThan(1e-4);
    expect(doorNoseAft.quaternion.angleTo(restDoorNoseAft)).toBeLessThan(1e-4);

    // Reversing back to 0.5 retraces the exact same pose
    rig.updateArticulated({ ...input, gearActual: 0.5 });
    expect(gearNose.quaternion.angleTo(midwayNose)).toBeLessThan(1e-5);

    // Nearly closed nose doors swing inward toward the centerline (not outward through the fuselage).
    applyF35CGear(root, 0.01);
    root.updateMatrixWorld(true);
    const closedNoseL = new THREE.Box3().setFromObject(root.getObjectByName('DoorNoseL')!, true);
    const closedNoseR = new THREE.Box3().setFromObject(root.getObjectByName('DoorNoseR')!, true);
    expect(closedNoseL.max.x).toBeGreaterThan(-0.12);
    expect(closedNoseL.min.x).toBeGreaterThan(-0.56);
    expect(closedNoseR.min.x).toBeLessThan(0.12);
    expect(closedNoseR.max.x).toBeLessThan(0.56);

    // Nose drag brace forward tip tracks the moving nose strut lug in Three.js world space.
    const braceLocalTip = new THREE.Vector3(0, 0, -Math.hypot(1.17, -0.66));
    const noseLocalLug = new THREE.Vector3(0, -0.8, 0.19);
    for (const g of [0.25, 0.45, 0.65, 0.85, 1]) {
      applyF35CGear(root, g);
      root.updateMatrixWorld(true);
      const tipWorld = braceLocalTip.clone().applyMatrix4(noseBrace.matrixWorld);
      const lugWorld = noseLocalLug.clone().applyMatrix4(gearNose.matrixWorld);
      expect(tipWorld.distanceTo(lugWorld)).toBeLessThan(0.01);
    }

    // All gear legs and brace stay below the upper fuselage and wing root skin throughout transit.
    const raycaster = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    const sample = new THREE.Vector3();
    let maxPenetration = -Infinity;
    for (const g of [0.25, 0.4, 0.55, 0.7, 0.85, 1]) {
      applyF35CGear(root, g);
      root.updateMatrixWorld(true);
      for (const meshName of ['GearNose', 'GearNoseBrace', 'GearMainL', 'GearMainR']) {
        const gearMesh = root.getObjectByName(meshName) as THREE.Mesh;
        const pos = gearMesh.geometry.attributes['position'] as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i += 8) {
          sample.fromBufferAttribute(pos, i).applyMatrix4(gearMesh.matrixWorld);
          if (sample.y < -0.2) continue;
          raycaster.set(new THREE.Vector3(sample.x, 10, sample.z), down);
          const hits = raycaster.intersectObjects([hull, canopy], false);
          if (hits.length > 0) {
            maxPenetration = Math.max(maxPenetration, sample.y - hits[0]!.point.y);
          }
        }
      }
    }
    expect(maxPenetration).toBeLessThan(0);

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
        if (!isMesh(child)) return;
        const pos = child.geometry.getAttribute('position');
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
