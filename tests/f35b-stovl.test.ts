import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { FLEET } from '@/config/fleet.catalog';
import { applyF35BGear, applyF35BStovl, bindF35BControls } from '@/aircraft/models/f35b/animation';
import { createStovlAction } from '@/aircraft/models/f35b/stovl';
import { loadTestModel } from './glb';

describe('F-35B Lightning II', () => {
  it('uses the same non-emissive metal on the exposed swivel sleeve and nozzle', async () => {
    const root = await loadTestModel('f-35b');
    const nozzle = root.getObjectByName('NozzleAssembly') as THREE.Mesh;
    const sleeve = root.getObjectByName('NozzleReheat') as THREE.Mesh;
    expect(sleeve.material).toBe(nozzle.material);
    expect(sleeve.material).toMatchObject({ emissive: new THREE.Color(0) });
  });

  it('matches real-world wingspan and animates STOVL doors, lift fan, nozzle, controls and gear', async () => {
    const root = await loadTestModel('f-35b');
    const airframe = root.getObjectByName('Airframe')!;
    const box = new THREE.Box3().setFromObject(airframe);
    const size = box.getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(FLEET['f-35b'].span, 1);

    const nozzle = root.getObjectByName('Pivot_NozzleSwivel')!;
    const fanDoor = root.getObjectByName('Pivot_DoorFanTop')!;
    const liftFan = root.getObjectByName('Rotor_LiftFan')!;
    const gearNose = root.getObjectByName('Pivot_GearNose')!;

    const restNozzle = nozzle.quaternion.clone();
    const restFanDoor = fanDoor.quaternion.clone();

    const action = createStovlAction(airframe);
    expect(action.id).toBe('stovl');
    expect(action.status().busy).toBe(false);
    expect(liftFan.visible).toBe(false);

    // Trigger STOVL transition
    expect(action.trigger(false)).toBe(true);
    expect(action.status().busy).toBe(true);

    const camera = new THREE.PerspectiveCamera();
    const vel = new THREE.Vector3();
    const wind = { x: 0, z: 0 };

    // Step through full STOVL conversion (3.5s > 3.2s transition)
    for (let i = 0; i < 35; i++) {
      action.step(0.1, vel, wind, camera);
    }
    expect(action.status().busy).toBe(false);
    expect(liftFan.visible).toBe(true);
    // Nozzle swivels 95 deg (~1.658 rad), fan door opens 80 deg (~1.396 rad)
    expect(nozzle.quaternion.angleTo(restNozzle)).toBeCloseTo((95 * Math.PI) / 180, 2);
    expect(fanDoor.quaternion.angleTo(restFanDoor)).toBeCloseTo((80 * Math.PI) / 180, 2);

    // Reset returns cleanly to CTOL
    action.reset();
    expect(nozzle.quaternion.angleTo(restNozzle)).toBeLessThan(1e-4);
    expect(fanDoor.quaternion.angleTo(restFanDoor)).toBeLessThan(1e-4);
    expect(liftFan.visible).toBe(false);

    // Control surfaces & gear bind cleanly
    const updateControls = bindF35BControls(airframe);
    updateControls({
      dt: 0.016,
      elapsed: 1,
      weather: 'sky-clear',
      cameraMode: 'chase',
      rpm: 2000,
      throttle: 0.8,
      flapsActual: 0.5,
      aileronDeflection: 0.5,
      elevatorDeflection: 0.4,
      rudderDeflection: -0.3,
      gearActual: 0,
    });
    expect(gearNose.visible).toBe(false);

    updateControls({
      dt: 0.016,
      elapsed: 2,
      weather: 'sky-clear',
      cameraMode: 'chase',
      rpm: 2000,
      throttle: 0.8,
      flapsActual: 0.5,
      aileronDeflection: 0,
      elevatorDeflection: 0,
      rudderDeflection: 0,
      gearActual: 1,
    });
    expect(gearNose.visible).toBe(true);
  });

  it('preserves rest gear pose when retracted on Airframe before binding on scene root', async () => {
    const root = await loadTestModel('f-35b');
    const airframe = root.getObjectByName('Airframe')!;
    const gearNose = root.getObjectByName('Pivot_GearNose')!;
    const gearMainL = root.getObjectByName('Pivot_GearMainL')!;
    const gearMainR = root.getObjectByName('Pivot_GearMainR')!;

    const restNose = gearNose.quaternion.clone();
    const restMainL = gearMainL.quaternion.clone();
    const restMainR = gearMainR.quaternion.clone();
    const restMainLPos = gearMainL.position.clone();
    const restMainRPos = gearMainR.position.clone();

    // Mirrors assemble.ts retracting gear on Airframe before AircraftRig binds on scene root.
    applyF35BGear(airframe, 0);
    const updateControls = bindF35BControls(root);

    updateControls({
      dt: 0.016,
      elapsed: 1,
      weather: 'sky-clear',
      cameraMode: 'chase',
      rpm: 2000,
      throttle: 0.5,
      flapsActual: 0,
      aileronDeflection: 0,
      elevatorDeflection: 0,
      rudderDeflection: 0,
      gearActual: 1,
    });

    expect(gearNose.quaternion.angleTo(restNose)).toBeLessThan(1e-4);
    expect(gearMainL.quaternion.angleTo(restMainL)).toBeLessThan(1e-4);
    expect(gearMainR.quaternion.angleTo(restMainR)).toBeLessThan(1e-4);
    expect(gearMainL.position.distanceTo(restMainLPos)).toBeLessThan(1e-4);
    expect(gearMainR.position.distanceTo(restMainRPos)).toBeLessThan(1e-4);

    root.updateMatrixWorld(true);
    for (const meshName of ['GearNose', 'GearMainL', 'GearMainR']) {
      const box = new THREE.Box3().setFromObject(root.getObjectByName(meshName)!);
      expect(box.min.y).toBeLessThan(-2.0);
      expect(box.max.y).toBeLessThan(0.5);
    }

    // Main gear stays below the wing root upper skin throughout retraction/extension.
    const airframeMesh = root.getObjectByName('F35B_Airframe') as THREE.Mesh;
    const canopyMesh = root.getObjectByName('Canopy') as THREE.Mesh;
    const raycaster = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    const sample = new THREE.Vector3();
    let maxPenetration = -Infinity;
    for (const g of [0.25, 0.4, 0.55, 0.7, 0.85, 1]) {
      applyF35BGear(root, g);
      root.updateMatrixWorld(true);
      for (const meshName of ['GearMainL', 'GearMainR']) {
        const gearMesh = root.getObjectByName(meshName) as THREE.Mesh;
        const pos = gearMesh.geometry.attributes['position'] as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i += 8) {
          sample.fromBufferAttribute(pos, i).applyMatrix4(gearMesh.matrixWorld);
          if (sample.y < 0.0) continue;
          raycaster.set(new THREE.Vector3(sample.x, 10, sample.z), down);
          const hits = raycaster.intersectObjects([airframeMesh, canopyMesh], false);
          if (hits.length > 0) {
            maxPenetration = Math.max(maxPenetration, sample.y - hits[0]!.point.y);
          }
        }
      }
    }
    expect(maxPenetration).toBeLessThan(0);

    // Cloning mid-flight (with STOVL open) still resets cleanly to stowed rest in preview.
    applyF35BStovl(airframe, 1, 1);
    const preview = airframe.clone();
    applyF35BGear(preview, 0);
    applyF35BStovl(preview, 0, 0);
    const previewNozzle = preview.getObjectByName('Pivot_NozzleSwivel')!;
    const restNozzle = root.getObjectByName('Pivot_NozzleSwivel')!.userData['f35bRestQuat'] as [
      number,
      number,
      number,
      number,
    ];
    expect(previewNozzle.quaternion.angleTo(new THREE.Quaternion(...restNozzle))).toBeLessThan(
      1e-4,
    );
  });
});
