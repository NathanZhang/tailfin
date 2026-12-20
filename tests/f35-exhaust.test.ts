import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { DisposableBag } from '@engine/core/disposable';
import { isMesh } from '@/aircraft/mesh';
import { prepareFighterPreview } from '@/aircraft/models/f35/cockpit';
import { exhaustState, installFighterExhaust } from '@/aircraft/models/f35/exhaust';
import { applyF35BStovl } from '@/aircraft/models/f35b/animation';
import { DEFAULT_FLIGHT_SETTINGS, EXHAUST_LAYER, HUD_LAYER } from '@/config/constants';
import { FIGHTER_CRUISE } from '@/config/flight-profiles';
import { loadTestModel } from './glb';

const full = {
  throttle: 1,
  rpm: FIGHTER_CRUISE.rpm.maximum,
  posY: 7000,
  jet: { spool: 1, afterburner: 1, axialThrustN: 145000, conversion: 0 },
};

describe('F135 reheat', () => {
  it('uses delivered power and varies cell spacing with density independently of speed', () => {
    const dense = exhaustState({ ...full, posY: 0 });
    expect(dense.burn).toBe(1);
    expect(dense.spacing).toBeLessThan(exhaustState(full).spacing);
    expect(exhaustState({ ...full, posY: Number.NaN })).toEqual(dense);
    expect(exhaustState({ ...full, jet: { ...full.jet, afterburner: 0.5 } }).burn).toBe(0.5);
    expect(exhaustState({ ...full, jet: undefined }).burn).toBe(0);
  });
});

describe.each(['f-35b', 'f-35c'] as const)('%s exhaust', (id) => {
  it('fits the actual exit lip, follows the nozzle and stays out of the cockpit and preview', async () => {
    const root = await loadTestModel(id);
    const nodes = new Map<string, THREE.Object3D>();
    root.traverse((node) => nodes.set(node.name, node));
    const bag = new DisposableBag();
    const params = { ...DEFAULT_FLIGHT_SETTINGS };
    const update = installFighterExhaust({ params, bag }, nodes);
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
      const throat = exhaust.getObjectByName('F135_Throat')!;
      for (const emitter of [throat, plume]) {
        expect(emitter.layers.mask).toBe(1 << EXHAUST_LAYER);
        expect(emitter.layers.isEnabled(0)).toBe(false);
        expect(emitter.layers.isEnabled(HUD_LAYER)).toBe(false);
        expect(emitter).toMatchObject({
          material: {
            transparent: true,
            depthTest: true,
            depthWrite: false,
            blendSrcAlpha: THREE.ZeroFactor,
            blendDstAlpha: THREE.OneFactor,
          },
        });
      }
      expect(light.layers.isEnabled(0)).toBe(true);
      expect(light.intensity).toBeGreaterThan(1);
      const preview = root.clone();
      prepareFighterPreview(preview);
      expect(preview.getObjectByName('F135_Exhaust')).toBeUndefined();
      expect(root.getObjectByName('F135_Exhaust')).toBe(exhaust);

      if (id === 'f-35b') {
        applyF35BStovl(nodes.get('Airframe')!, 1, 0);
      }
      const jet = id === 'f-35b' ? { ...full.jet, afterburner: 0, conversion: 1 } : full.jet;
      update({ ...full, jet }, 2);
      const direction = plume.getWorldDirection(new THREE.Vector3());
      expect(direction.y).toBeCloseTo(id === 'f-35b' ? -Math.sin(THREE.MathUtils.degToRad(95)) : 0);
      expect(light.intensity < 0.1).toBe(id === 'f-35b');
      params.cameraMode = 'cockpit';
      update(full, 2);
      expect(plume.visible).toBe(false);
      expect(throat.visible).toBe(false);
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
