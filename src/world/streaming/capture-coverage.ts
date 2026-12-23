import type { AtlasBackingBuffers } from './atlas-buffers';
import { rebuildCascadeSynchronously, type CascadeSlot } from './cascade-state';
import { isPolarLatitude, type GeoTransform } from '../geo-math';
import type { TileLayout } from './tile-layout';
import { visitTileRect } from './tile-scheduler';
import type { RealEarthTileLoader } from './tile-streamer';

type Window = Pick<CascadeSlot, 'targetCenterX' | 'targetCenterZ' | 'windowMeters'>;
type Tile = { z: number; x: number; y: number };
type Source = Pick<
  RealEarthTileLoader,
  'getDemCached' | 'getColorCached' | 'isFallbackDem' | 'isFallbackColor'
>;

export function captureCoverage(
  geo: GeoTransform,
  layout: TileLayout,
  far: Window,
  mid: Window,
  detail: Window,
  source: Source,
) {
  const elevation = new Set<string>();
  const imagery = new Set<string>();
  const missingDem: Tile[] = [];
  const missingColor: Tile[] = [];

  function inspect(slot: Window, z: number, dem: boolean) {
    visitTileRect(
      geo,
      z,
      slot.targetCenterX,
      slot.targetCenterZ,
      slot.windowMeters / 2,
      (_, y, x) => {
        const key = z + '/' + x + '/' + y;
        if (dem && !elevation.has(key)) {
          elevation.add(key);
          const grid = source.getDemCached(z, x, y);
          if (!grid || source.isFallbackDem(grid)) missingDem.push({ z, x, y });
        }
        if (imagery.has(key)) return;
        imagery.add(key);
        const image = source.getColorCached(z, x, y);
        if (!image || source.isFallbackColor(image)) missingColor.push({ z, x, y });
      },
    );
  }
  if (isPolarLatitude(geo.latDeg)) throw new Error('No satellite coverage outside Web Mercator');
  inspect(far, layout.far - 1, true);
  inspect(far, layout.far, true);
  inspect(mid, layout.mid, true);
  inspect(mid, layout.midColor, false);
  for (let z = layout.detail; z <= layout.detailColor; z++) inspect(detail, z, z === layout.detail);
  return { dem: elevation.size, imagery: imagery.size, missingDem, missingColor };
}

type CaptureLoader = Source & Pick<RealEarthTileLoader, 'drain' | 'loadDemTile' | 'loadColorTile'>;

export async function resolveCoverage(
  geo: GeoTransform,
  layout: TileLayout,
  far: Window,
  mid: Window,
  detail: Window,
  loader: CaptureLoader,
  valid: () => boolean,
) {
  await loader.drain();
  for (let pass = 0; ; pass++) {
    if (!valid()) throw new Error('Flight moved while preparing capture');
    const { dem, imagery, missingDem, missingColor } = captureCoverage(
      geo,
      layout,
      far,
      mid,
      detail,
      loader,
    );
    if (!missingDem.length && !missingColor.length) return { dem, imagery, repaired: pass > 0 };
    if (pass >= 3) {
      const tile = (missingDem[0] ?? missingColor[0])!;
      throw new Error(
        `Incomplete map at ${tile.z}/${tile.x}/${tile.y} (${missingDem.length} DEM, ${missingColor.length} imagery)`,
      );
    }
    if (pass) await new Promise<void>((resolve) => window.setTimeout(resolve, 350 * pass));
    if (!valid()) throw new Error('Capture cancelled');
    await Promise.all([
      ...missingDem.map(({ z, x, y }) => loader.loadDemTile(geo, z, x, y, 12_000, false, true)),
      ...missingColor.map(({ z, x, y }) => loader.loadColorTile(geo, z, x, y, 12_000, false, true)),
    ]);
  }
}

export async function waitForLayer(name: string, missing: () => number, retry: () => void) {
  let nextRetry = performance.now() + 4_000;
  const deadline = performance.now() + 30_000;
  while (missing()) {
    const now = performance.now();
    if (now >= deadline) throw new Error(`Missing ${missing()} ${name} tile(s)`);
    if (now >= nextRetry) {
      retry();
      nextRetry = now + 12_000;
    }
    await new Promise<void>((resolve) => window.setTimeout(resolve, 24));
  }
}

interface CaptureAtlas {
  geo: GeoTransform;
  layout: TileLayout;
  buffers: AtlasBackingBuffers;
  tileLoader: RealEarthTileLoader;
  farSlot: CascadeSlot;
  midSlot: CascadeSlot;
  detailSlot: CascadeSlot;
  staging?: CascadeSlot;
  current(): boolean;
  pending(): number;
}

export async function prepareAtlasSnapshot({
  geo,
  layout,
  buffers,
  tileLoader,
  farSlot,
  midSlot,
  detailSlot,
  staging,
  current,
  pending,
}: CaptureAtlas) {
  const slots = [farSlot, midSlot, detailSlot];
  const generations = slots.map((slot) => slot.generation);
  const valid = () => current() && slots.every((slot, i) => slot.generation === generations[i]);
  const { dem, imagery, repaired } = await resolveCoverage(
    geo,
    layout,
    farSlot,
    midSlot,
    detailSlot,
    tileLoader,
    valid,
  );
  if (!valid() || pending()) throw new Error('Map changed before render');
  function commit(slot: CascadeSlot, heights: number[], colors: number[]) {
    if (
      slot.ready &&
      slot !== staging &&
      !repaired &&
      !slot.dirty &&
      !slot.colorDirty &&
      !slot.stagingRequested
    )
      return;
    rebuildCascadeSynchronously(slot, buffers, geo, tileLoader, heights, colors);
  }
  commit(farSlot, layout.farDem, layout.farColors);
  commit(midSlot, layout.midDem, layout.midColors);
  commit(detailSlot, layout.detailDem, layout.detailColors);
  return {
    dem,
    imagery,
    detailZoom: layout.detailColor,
    detailMeters: detailSlot.windowMeters,
    atlasVersion: slots
      .map((slot) => [slot.demTex.version, slot.colorTex.version].join('.'))
      .join('/'),
  };
}
