import {
  abs,
  dFdx,
  dFdy,
  dot,
  float,
  floor,
  fract,
  int,
  max,
  mod,
  smoothstep,
  texture,
  uniform,
  vec2,
} from 'three/tsl';
import { waitForLayer } from './capture-coverage';
import * as THREE from 'three/webgpu';
import {
  surfaceProjection,
  surfaceTiles,
  SHORE_OFFSET,
  SURFACE_GRID,
  SURFACE_SIZE,
  type SurfacePixels,
} from './surface-tiles';

const LAYERS = SURFACE_GRID ** 2;
const STRIDE = SURFACE_SIZE ** 2 * 4;

export function createSurfaceMap() {
  const data = new Uint8Array(STRIDE * LAYERS);
  const atlas = new THREE.DataArrayTexture(data, SURFACE_SIZE, SURFACE_SIZE, LAYERS);
  atlas.generateMipmaps = true;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.magFilter = THREE.LinearFilter;
  atlas.needsUpdate = true;
  const bounds = uniform(new THREE.Vector4());
  const scale = uniform(0);
  const loaded = new Map<number, string>();
  const developed = new Set<number>();
  const water = new Set<number>();
  const expected = new Map<number, string>();
  let worker: Worker | null = null;
  let projection: ReturnType<typeof surfaceProjection> = null;
  let cx = NaN;
  let cy = NaN;

  try {
    worker = new Worker(new URL('./surface.worker.ts', import.meta.url), { type: 'module' });
    worker.addEventListener(
      'message',
      ({ data: { tile, pixels, urban } }: MessageEvent<SurfacePixels>) => {
        if (expected.get(tile.layer) !== tile.key || pixels.length !== STRIDE) return;
        data.set(pixels, tile.layer * STRIDE);
        if (urban) developed.add(tile.layer);
        else developed.delete(tile.layer);
        water.delete(tile.layer);
        for (let i = 0; i < STRIDE; i += 4 * 107) {
          if (pixels[i]! > 127) {
            water.add(tile.layer);
            break;
          }
        }
        loaded.set(tile.layer, tile.key);
        atlas.addLayerUpdate(tile.layer);
        atlas.needsUpdate = true;
      },
    );
  } catch {}

  function setOrigin({ lat, lon }: { lat: number; lon: number }) {
    projection = surfaceProjection(lat, lon);
    cx = cy = NaN;
    scale.value = projection?.tileScale ?? 0;
    if (!projection) {
      worker?.postMessage([], []);
      expected.clear();
      bounds.value.set(4, 4, 0, 0);
    }
  }

  function update(x: number, z: number) {
    if (!worker || !projection) return;
    const { originX, originY, tileScale, zoom } = projection;
    const px = originX + x * tileScale;
    const py = originY + z * tileScale;
    if (Math.abs(px - cx - 0.5) < 0.55 && Math.abs(py - cy - 0.5) < 0.55) return;
    cx = Math.floor(px);
    cy = Math.floor(py);
    bounds.value.set(
      originX - cx,
      originY - cy,
      (cx % SURFACE_GRID) + SURFACE_GRID * 2,
      (cy % SURFACE_GRID) + SURFACE_GRID * 2,
    );
    const tiles = surfaceTiles(zoom, cx, cy, 1 / tileScale);
    expected.clear();
    for (const tile of tiles) expected.set(tile.layer, tile.key);
    for (const [layer, key] of loaded) {
      if (expected.get(layer) === key) continue;
      developed.delete(layer);
      water.delete(layer);
      loaded.delete(layer);
      data.fill(0, STRIDE * layer, STRIDE * (layer + 1));
      atlas.addLayerUpdate(layer);
      atlas.needsUpdate = true;
    }
    worker.postMessage(
      tiles.filter((t) => loaded.get(t.layer) !== t.key),
      [],
    );
  }

  function sample(xz: THREE.Node<'vec2'>, level?: number) {
    const st = xz.mul(scale).add(bounds.xy).toVar();
    const slot = mod(floor(st).add(bounds.zw), vec2(SURFACE_GRID));
    const layer = int(dot(slot, vec2(1, SURFACE_GRID)));
    const cell = texture(atlas, fract(st)).depth(layer);
    const value = (
      level === undefined ? cell.grad(dFdx(st), dFdy(st)) : cell.level(float(level))
    ).toVar();
    const edge = abs(st.sub(0.5));
    const weight = smoothstep(float(0.96), float(1.47), max(edge.x, edge.y))
      .oneMinus()
      .mul(smoothstep(float(0), float(SHORE_OFFSET / 255), value.a))
      .toVar();
    const bank = max(float(0), value.a.mul(255).sub(SHORE_OFFSET));
    return {
      bank,
      water: value.r,
      lamps: value.g.mul(weight),
      bridge: value.b.mul(weight),
      weight,
    };
  }

  return {
    async prepareCapture() {
      if (!worker || !projection || !expected.size)
        throw new Error('Surface unavailable for capture');
      await waitForLayer(
        'surface',
        () => expected.size - loaded.size,
        () => {
          const tiles = surfaceTiles(projection!.zoom, cx, cy, 1 / projection!.tileScale);
          worker?.postMessage(
            tiles.filter((t) => loaded.get(t.layer) !== t.key),
            [],
          );
        },
      );
      return loaded.size;
    },
    hasWater: () => !!projection && water.size > 0,
    developedAt(x: number, z: number) {
      if (!projection) return false;
      const a = Math.floor(projection.originX + x * projection.tileScale);
      const b = Math.floor(projection.originY + z * projection.tileScale);
      if (Math.abs(a - cx) > 1 || Math.abs(b - cy) > 1) return false;
      return developed.has(
        (((a % SURFACE_GRID) + SURFACE_GRID) % SURFACE_GRID) + (b % SURFACE_GRID) * SURFACE_GRID,
      );
    },
    setOrigin,
    update,
    sample,
    dispose() {
      worker?.terminate();
      worker = null;
      atlas.dispose();
    },
  };
}

export type SurfaceMap = ReturnType<typeof createSurfaceMap>;
