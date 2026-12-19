import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { DisposableBag } from '@engine/core/disposable';
import { isMesh } from '@/aircraft/mesh';
import { prepareFighterPreview } from '@/aircraft/models/f35/cockpit';
import { exhaustState, installFighterExhaust } from '@/aircraft/models/f35/exhaust';
import { applyF35BStovl } from '@/aircraft/models/f35b/animation';
import { DEFAULT_FLIGHT_SETTINGS } from '@/config/constants';
import { FIGHTER_CRUISE } from '@/config/flight-profiles';
import { loadTestModel } from './glb';

const full = { throttle: 1, rpm: FIGHTER_CRUISE.rpm.maximum, iasKt: 450, tasKt: 650 };

describe('F135 reheat', () => {
  it('ignites progressively with throttle and spool, independently of airspeed', () => {
    const level = (throttle: number, rpm: number = full.rpm) =>
      exhaustState({ ...full, throttle, rpm }, 0).burn;
    expect(level(FIGHTER_CRUISE.throttle.trim)).toBe(0);
    expect(level(0.82)).toBe(0);
    expect(level(0.91)).toBeCloseTo(0.5);
    expect(level(1, FIGHTER_CRUISE.rpm.minimum)).toBe(0);
    expect(level(1)).toBe(1);
    const dense = exhaustState({ ...full, iasKt: 190, tasKt: 190 }, 0);
    expect(dense.burn).toBe(1);
    expect(dense.spacing).toBeLessThan(exhaustState(full, 0).spacing);
    expect(exhaustState({ ...full, iasKt: Number.NaN }, 0)).toEqual(dense);
  });

  it('fades out before the first swivel motion and stays dry throughout lift mode', () => {
    expect(exhaustState(full, 0.14).burn).toBeCloseTo(0.5);
    expect(exhaustState(full, 0.35).burn).toBe(0);
    expect(exhaustState(full, 1)).toMatchObject({ power: 1, burn: 0 });
  });
});

describe.each(['f-35b', 'f-35c'] as const)('%s exhaust', (id) => {
  it('fits the actual exit lip, follows the nozzle and stays out of the cockpit and preview', async () => {
    const root = await loadTestModel(id);
    const nodes = new Map<string, THREE.Object3D>();
    root.traverse((node) => nodes.set(node.name, node));
    const bag = new DisposableBag();
    const params = { ...DEFAULT_FLIGHT_SETTINGS };
    let conversion = 0;
    const update = installFighterExhaust(
      { params, bag },
      nodes,
      id === 'f-35b' ? () => conversion : undefined,
    );
    try {
      const exhaust = root.getObjectByName('F135_Exhaust')!;
      const plume = exhaust.getObjectByName('F135_Plume')!;
      const light = exhaust.getObjectByProperty('isPointLight', true) as THREE.PointLight;
      const nozzle = nodes.get(id === 'f-35b' ? 'NozzleAssembly' : 'F35_Airframe');
      if (!nozzle || !isMesh(nozzle)) throw new Error('Missing nozzle mesh');
      root.updateMatrixWorld();
      // In exit-radius coordinates the innermost lip should encircle the
      // origin, just upstream of the volume, on all four sides.
      const local = exhaust.matrixWorld.clone().invert().multiply(nozzle.matrixWorld);
      const pos = nozzle.geometry.getAttribute('position');
      const vertex = new THREE.Vector3();
      const lip = new THREE.Box3();
      for (let i = 0; i < pos.count; i++) {
        vertex.fromBufferAttribute(pos, i).applyMatrix4(local);
        if (vertex.z < 0 && vertex.z > -0.1 && Math.hypot(vertex.x, vertex.y) < 1.05)
          lip.expandByPoint(vertex);
      }
      expect(lip.min.x).toBeCloseTo(-1, 1);
      expect(lip.min.y).toBeCloseTo(-1, 1);
      expect(lip.max.x).toBeCloseTo(1, 1);
      expect(lip.max.y).toBeCloseTo(1, 1);
      update(full, 1);
      expect(plume.visible).toBe(true);
      expect(plume.castShadow).toBe(false);
      expect(plume).toMatchObject({
        material: { transparent: true, depthTest: true, depthWrite: false },
      });
      expect(light.intensity).toBeGreaterThan(1);
      const preview = root.clone();
      prepareFighterPreview(preview);
      expect(preview.getObjectByName('F135_Exhaust')).toBeUndefined();
      expect(root.getObjectByName('F135_Exhaust')).toBe(exhaust);

      if (id === 'f-35b') {
        conversion = 1;
        applyF35BStovl(nodes.get('Airframe')!, conversion, 0);
      }
      update(full, 2);
      const direction = plume.getWorldDirection(new THREE.Vector3());
      expect(direction.y).toBeCloseTo(id === 'f-35b' ? -Math.sin(THREE.MathUtils.degToRad(95)) : 0);
      expect(light.intensity < 0.1).toBe(id === 'f-35b');
      params.cameraMode = 'cockpit';
      update(full, 2);
      expect(plume.visible).toBe(false);
      expect(light.intensity).toBe(0);
      params.cameraMode = 'chase';
      update({ ...full, rpm: Number.NaN }, 3);
      expect(plume.visible).toBe(false);
      update(full, 4);
      expect(plume.visible).toBe(true);
    } finally {
      bag.dispose();
    }
  });
});
