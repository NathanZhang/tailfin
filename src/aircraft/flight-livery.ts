import { createPaint } from '@engine/three/canvas-texture';
import type { Vehicle } from '@/plugins/sdk';
import { LIVERIES, type AircraftFinish, type VehicleFinish } from '@/config/liveries.catalog';
import { sameFinish } from './finish';
import type { DisposableBag } from '@engine/core/disposable';
import * as THREE from 'three/webgpu';
import { isMesh } from './mesh';

type Ctx = CanvasRenderingContext2D;
type Part = (ctx: Ctx, finish: AircraftFinish) => void;
export type Surface = {
  width: number;
  height: number;
  draw: Part;
  flipY?: boolean;
  field?: 'github' | 'x' | 'airline' | 'paint';
};
export interface PaintRig {
  surfaces: ReadonlyMap<string, Surface>;
  accents?: ReadonlyMap<string, 'base' | 'foil'>;
}

export function bindPaint(
  root: THREE.Object3D,
  rig: PaintRig | NonNullable<Vehicle['bindLivery']>,
  bag: DisposableBag,
  preview = false,
) {
  if (typeof rig === 'function') {
    const apply = rig(root, bag, preview);
    let previous: string | undefined;
    return ({ livery }: VehicleFinish) => {
      if (livery === previous) return;
      apply(livery);
      previous = livery;
    };
  }
  const parts = new Map<string, ReturnType<typeof createPaint>>();
  const materials = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
  const accents = new Map<THREE.MeshStandardMaterial, 'base' | 'foil'>();
  const scale = preview ? 0.5 : 1;
  const bind = (source: THREE.Material) => {
    if (!(source instanceof THREE.MeshStandardMaterial)) return source;
    const existing = materials.get(source);
    if (existing) return existing;
    const part = rig.surfaces.get(source.name);
    const accent = rig.accents?.get(source.name);
    if (!part && !accent) return source;
    const material = preview ? bag.track(source.clone()) : source;
    materials.set(source, material);
    if (accent) accents.set(material, accent);
    if (part) {
      let layer = parts.get(source.name);
      if (!layer) {
        layer = createPaint(part.width * scale, part.height * scale, bag);
        layer.ctx.scale(scale, scale);
        layer.texture.flipY = part.flipY ?? false;
        parts.set(source.name, layer);
      }
      material.map = layer.texture;
      material.color.set(0xffffff);
      material.needsUpdate = true;
    }
    return material;
  };
  root.traverse((obj) => {
    if (!isMesh(obj)) return;
    obj.material = Array.isArray(obj.material) ? obj.material.map(bind) : bind(obj.material);
  });
  let previous: AircraftFinish | undefined;
  return (finish: VehicleFinish) => {
    if (!('airline' in finish)) throw new Error('Missing aircraft markings');
    if (previous && sameFinish(previous, finish)) return;
    for (const [name, layer] of parts) {
      const { draw, field } = rig.surfaces.get(name)!;
      if (
        previous?.livery === finish.livery &&
        field &&
        (field === 'paint' ||
          (previous[field].text === finish[field].text &&
            previous[field].visible === finish[field].visible))
      )
        continue;
      draw(layer.ctx, finish);
      layer.texture.needsUpdate = true;
    }
    for (const [material, accent] of accents) material.color.set(LIVERIES[finish.livery][accent]);
    previous = finish;
  };
}
