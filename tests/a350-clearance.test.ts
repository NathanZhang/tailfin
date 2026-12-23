import * as THREE from 'three/webgpu';
import { expect, it, onTestFinished } from 'vitest';
import { bindAirbusControls } from '@/aircraft/models/a350/animation';
import { createAirbusLandingGear } from '@/aircraft/models/a350/gear';
import { DisposableBag } from '@engine/core/disposable';
import { loadTestModel } from './glb';
import { intersects, meshes } from './mesh-clearance';

function gearSweep(scene: THREE.Object3D) {
  const update = bindAirbusControls(scene);
  return (gearActual: number, flapsActual = 0) => {
    update({
      gearActual,
      flapsActual,
      elapsed: 0,
      dt: 0,
      rpm: 0,
      throttle: 0,
      aileronDeflection: 0,
      elevatorDeflection: 0,
      rudderDeflection: 0,
      weather: 'sky-clear',
      cameraMode: 'chase',
    });
    scene.updateMatrixWorld();
  };
}

it(
  'keeps the A350 main doors clear of the strut doors and wheel wells as they open',
  { timeout: 15_000 },
  async () => {
    const scene = await loadTestModel('a350-1000');
    const pose = gearSweep(scene);
    const walls = meshes(scene.getObjectByName('WheelWells')!).filter(
      ({ material }) => Array.isArray(material) || material.name !== 'Titanium',
    );
    expect(walls.length).toBeGreaterThan(0);
    for (const side of ['L', 'R']) {
      const main = meshes(scene.getObjectByName(`DoorMain${side}`)!);
      const strut = meshes(scene.getObjectByName(`DoorMainLeg${side}`)!);
      expect(main.length).toBeGreaterThan(0);
      expect(strut.length).toBeGreaterThan(0);
      const panels = [...main, ...strut];
      const adjacent = [...walls, ...strut];
      for (const stroke of [0, 0.01, 0.0125, 0.017, 0.02, 0.03]) {
        pose(stroke);
        for (const panel of panels) {
          const obstacles = main.includes(panel) ? adjacent : walls;
          const hit = obstacles.find((part) => intersects(panel, part));
          expect(hit?.name, `${panel.name} at gear ${stroke}`).toBeUndefined();
        }
      }
    }
  },
);

it.each([0, 1])(
  'keeps A350 tires clear of the airframe and doors with flaps at %i',
  { timeout: 15_000 },
  async (flapsActual) => {
    const bag = new DisposableBag();
    onTestFinished(() => bag.dispose());
    const scene = await loadTestModel('a350-1000');
    const body = scene.getObjectByName('Airframe')!;
    const hull = meshes(body);
    const gear = createAirbusLandingGear(bag);
    const tires = meshes(gear).filter(
      ({ material }) => !Array.isArray(material) && material.name === 'GearRubber',
    );
    expect(tires).toHaveLength(3);
    body.add(gear);
    const pose = gearSweep(scene);

    const stuck = body.getObjectByName('DoorNoseL')!.clone();
    body.add(stuck);
    const panels = meshes(stuck);
    let detected = false;
    const steps = 30;
    for (let i = 0; i <= steps; i++) {
      const gearActual = i / steps;
      pose(gearActual, flapsActual);
      for (const tire of tires) {
        const hit = hull.find((part) => intersects(tire, part));
        expect(hit?.name, `${tire.parent?.parent?.name} at gear ${gearActual}`).toBeUndefined();
        detected ||= panels.some((part) => intersects(tire, part));
      }
    }
    expect(detected).toBe(true);
  },
);
