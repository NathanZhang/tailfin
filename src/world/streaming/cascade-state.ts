import type * as THREE from 'three/webgpu';
import {
  sampleDemGridBilinear,
  sampleDemGridMaxInDisk,
  type AtlasBackingBuffers,
} from './atlas-buffers';
import { compositeGlobalColorAtlas } from './atlas-compositor';
import {
  createDemGridSampler,
  hasWater,
  sweepShelfForward,
  sweepShelfBackward,
  packDemGridToHalfFloat,
  sampleGlobalDemFromCache,
  smoothUnderwaterCoastalShelf,
} from './dem-stitcher';
import type { AtlasRect, GeoTransform } from '../geo-math';
import type { RealEarthTileLoader } from './tile-streamer';
import type { TileLayout } from './tile-layout';

export type CascadeId = 'far' | 'mid' | 'detail';

export interface CascadeSlot {
  readonly id: CascadeId;
  readonly demSize: number;
  readonly rowsPerStep: number;
  readonly demHeights: Float32Array;
  readonly demHalf: Uint16Array;
  readonly demTex: THREE.DataTexture;
  readonly colorCanvas: HTMLCanvasElement;
  readonly colorTex: THREE.CanvasTexture;
  readonly uBounds: THREE.UniformNode<'vec4'>;
  windowMeters: number;
  targetCenterX: number;
  targetCenterZ: number;
  activeCenterX: number;
  activeCenterZ: number;
  activeRect: AtlasRect;
  ready: boolean;
  dirty: boolean;
  colorDirty: boolean;
  stagingRequested: boolean;
  generation: number;
  lastUploadMs: number;
}

export interface CascadeStagingTask {
  readonly slot: CascadeSlot;
  readonly epoch: number;
  readonly generation: number;
  readonly centerX: number;
  readonly centerZ: number;
  readonly windowMeters: number;
  readonly rect: AtlasRect;
  readonly sampleRows: ReturnType<typeof createDemGridSampler>;
  readonly colorZooms: readonly number[];
  readonly rebuildColor: boolean;
  nextRow: number;
  phase: 'sample' | 'forward' | 'backward' | 'pack' | 'composite';
}

export function createRectFromCenter(cx: number, cz: number, windowMeters: number): AtlasRect {
  const half = windowMeters * 0.5;
  return {
    minX: cx - half,
    maxX: cx + half,
    minZ: cz - half,
    maxZ: cz + half,
  };
}

export function createCascadeSlot(params: {
  id: CascadeId;
  demSize: number;
  rowsPerStep: number;
  demHeights: Float32Array;
  demHalf: Uint16Array;
  demTex: THREE.DataTexture;
  colorCanvas: HTMLCanvasElement;
  colorTex: THREE.CanvasTexture;
  uBounds: THREE.UniformNode<'vec4'>;
  windowMeters: number;
  centerX: number;
  centerZ: number;
}): CascadeSlot {
  const activeRect = createRectFromCenter(params.centerX, params.centerZ, params.windowMeters);
  params.uBounds.value.set(activeRect.minX, activeRect.minZ, 1.0 / params.windowMeters, 0.0);
  return {
    id: params.id,
    demSize: params.demSize,
    rowsPerStep: params.rowsPerStep,
    demHeights: params.demHeights,
    demHalf: params.demHalf,
    demTex: params.demTex,
    colorCanvas: params.colorCanvas,
    colorTex: params.colorTex,
    uBounds: params.uBounds,
    windowMeters: params.windowMeters,
    targetCenterX: params.centerX,
    targetCenterZ: params.centerZ,
    activeCenterX: params.centerX,
    activeCenterZ: params.centerZ,
    activeRect,
    ready: false,
    dirty: false,
    colorDirty: false,
    stagingRequested: false,
    generation: 0,
    lastUploadMs: 0,
  };
}

export function resetCascadeSlot(
  slot: CascadeSlot,
  centerX: number,
  centerZ: number,
  windowMeters: number,
): void {
  slot.windowMeters = windowMeters;
  slot.targetCenterX = centerX;
  slot.targetCenterZ = centerZ;
  slot.activeCenterX = centerX;
  slot.activeCenterZ = centerZ;
  slot.activeRect = createRectFromCenter(centerX, centerZ, windowMeters);
  slot.ready = false;
  slot.dirty = false;
  slot.colorDirty = false;
  slot.stagingRequested = false;
  slot.generation += 1;
  slot.lastUploadMs = 0;
  slot.uBounds.value.set(slot.activeRect.minX, slot.activeRect.minZ, 1.0 / windowMeters, 0.0);
}

export function shiftCascadeOrigin(slot: CascadeSlot, shiftX: number, shiftZ: number): void {
  slot.targetCenterX -= shiftX;
  slot.targetCenterZ -= shiftZ;
  slot.activeCenterX -= shiftX;
  slot.activeCenterZ -= shiftZ;
  slot.activeRect = {
    minX: slot.activeRect.minX - shiftX,
    maxX: slot.activeRect.maxX - shiftX,
    minZ: slot.activeRect.minZ - shiftZ,
    maxZ: slot.activeRect.maxZ - shiftZ,
  };
  slot.uBounds.value.x -= shiftX;
  slot.uBounds.value.y -= shiftZ;
}

export function rebuildCascadeSynchronously(
  slot: CascadeSlot,
  buffers: AtlasBackingBuffers,
  geo: GeoTransform,
  loader: RealEarthTileLoader,
  demZooms: readonly number[],
  colorZooms: readonly number[],
): void {
  const size = slot.demSize;
  const rect = createRectFromCenter(slot.targetCenterX, slot.targetCenterZ, slot.windowMeters);
  const n = size * size;
  const heights = buffers.stagingDemHeights.subarray(0, n);
  const scratch = buffers.stagingShelfScratch.subarray(0, n);
  const halfOut = buffers.stagingDemHalf.subarray(0, n * 4);

  const sampleRows = createDemGridSampler(loader, geo, rect, size, demZooms);
  sampleRows(heights, 0, size);
  smoothUnderwaterCoastalShelf(heights, scratch, size, slot.windowMeters);
  packDemGridToHalfFloat(heights, halfOut, size, slot.windowMeters);
  compositeGlobalColorAtlas(slot.colorCanvas, buffers.polarScratch, rect, geo, loader, colorZooms);

  slot.demHeights.set(heights);
  slot.demHalf.set(halfOut);
  slot.activeCenterX = slot.targetCenterX;
  slot.activeCenterZ = slot.targetCenterZ;
  slot.activeRect = rect;
  slot.ready = true;
  slot.dirty = false;
  slot.colorDirty = false;
  slot.stagingRequested = false;
  slot.demTex.needsUpdate = true;
  slot.colorTex.needsUpdate = true;
  slot.uBounds.value.set(rect.minX, rect.minZ, 1.0 / slot.windowMeters, 1.0);
  slot.lastUploadMs = performance.now();
}

export function beginCascadeStagingTask(
  slot: CascadeSlot,
  epoch: number,
  geo: GeoTransform,
  loader: RealEarthTileLoader,
  demZooms: readonly number[],
  colorZooms: readonly number[],
): CascadeStagingTask {
  const rebuildColor = !slot.ready || slot.stagingRequested || slot.colorDirty;
  slot.dirty = false;
  slot.colorDirty = false;
  slot.stagingRequested = false;
  const rect = createRectFromCenter(slot.targetCenterX, slot.targetCenterZ, slot.windowMeters);
  return {
    slot,
    epoch,
    generation: slot.generation,
    centerX: slot.targetCenterX,
    centerZ: slot.targetCenterZ,
    windowMeters: slot.windowMeters,
    rect,
    sampleRows: createDemGridSampler(loader, geo, rect, slot.demSize, demZooms),
    colorZooms,
    rebuildColor,
    nextRow: 0,
    phase: 'sample',
  };
}

export function stepCascadeStagingTask(
  task: CascadeStagingTask,
  currentEpoch: number,
  buffers: AtlasBackingBuffers,
  geo: GeoTransform,
  loader: RealEarthTileLoader,
): boolean {
  const { slot } = task;
  if (task.epoch !== currentEpoch || task.generation !== slot.generation) {
    return false;
  }

  const size = slot.demSize;
  const n = size * size;
  const heights = buffers.stagingDemHeights.subarray(0, n);
  const scratch = buffers.stagingShelfScratch.subarray(0, n);
  const halfOut = buffers.stagingDemHalf.subarray(0, n * 4);

  const deadline = performance.now() + 5;
  while (task.phase !== 'composite') {
    const start = task.nextRow;
    const end = Math.min(start + slot.rowsPerStep, size);
    task.nextRow = end === size ? 0 : end;
    switch (task.phase) {
      case 'sample':
        task.sampleRows(heights, start, end);
        if (end === size) task.phase = hasWater(heights) ? 'forward' : 'pack';
        break;
      case 'forward':
        sweepShelfForward(heights, scratch, size, task.windowMeters, start, end);
        if (end === size) task.phase = 'backward';
        break;
      case 'backward':
        sweepShelfBackward(heights, scratch, size, task.windowMeters, size - end, size - start);
        if (end === size) task.phase = 'pack';
        break;
      case 'pack':
        packDemGridToHalfFloat(heights, halfOut, size, task.windowMeters, start, end);
        if (end === size) task.phase = 'composite';
        break;
    }
    if (performance.now() >= deadline || task.phase === 'composite') return true;
  }

  if (task.rebuildColor || slot.colorDirty) {
    compositeGlobalColorAtlas(
      slot.colorCanvas,
      buffers.polarScratch,
      task.rect,
      geo,
      loader,
      task.colorZooms,
    );
    slot.colorDirty = false;
    slot.colorTex.needsUpdate = true;
  }
  slot.demHeights.set(heights);
  slot.demHalf.set(halfOut);
  slot.activeCenterX = task.centerX;
  slot.activeCenterZ = task.centerZ;
  slot.activeRect = task.rect;
  slot.ready = true;
  slot.demTex.needsUpdate = true;
  slot.uBounds.value.set(task.rect.minX, task.rect.minZ, 1.0 / task.windowMeters, 1.0);
  slot.lastUploadMs = performance.now();
  return false;
}

export function sampleElevationFromCascades(
  detailSlot: CascadeSlot,
  midSlot: CascadeSlot,
  farSlot: CascadeSlot,
  tileLoader: RealEarthTileLoader,
  geo: GeoTransform,
  layout: TileLayout,
  x: number,
  z: number,
): number {
  if (detailSlot.ready) {
    const h = sampleDemGridBilinear(
      detailSlot.demHeights,
      detailSlot.demSize,
      detailSlot.activeRect,
      x,
      z,
      0.04,
    );
    if (h !== null) return h;
  }
  if (midSlot.ready) {
    const h = sampleDemGridBilinear(
      midSlot.demHeights,
      midSlot.demSize,
      midSlot.activeRect,
      x,
      z,
      0.03,
    );
    if (h !== null) return h;
  }
  if (farSlot.ready) {
    const h = sampleDemGridBilinear(
      farSlot.demHeights,
      farSlot.demSize,
      farSlot.activeRect,
      x,
      z,
      0.0,
    );
    if (h !== null) return h;
  }
  return sampleGlobalDemFromCache(tileLoader, geo, x, z, layout.detailDem);
}

export function sampleMaxElevationFromCascades(
  detailSlot: CascadeSlot,
  midSlot: CascadeSlot,
  farSlot: CascadeSlot,
  tileLoader: RealEarthTileLoader,
  geo: GeoTransform,
  layout: TileLayout,
  x: number,
  z: number,
  radiusM = 4_000,
): number {
  const r = Math.max(250, radiusM);
  let peak = Number.NEGATIVE_INFINITY;
  const slots = [detailSlot, midSlot, farSlot] as const;
  for (const slot of slots) {
    if (!slot.ready) continue;
    const v = sampleDemGridMaxInDisk(slot.demHeights, slot.demSize, slot.activeRect, x, z, r);
    if (v !== null && v > peak) peak = v;
  }
  if (!Number.isFinite(peak)) {
    const step = r * 0.5;
    for (let dz = -r; dz <= r; dz += step) {
      for (let dx = -r; dx <= r; dx += step) {
        if (dx * dx + dz * dz > r * r) continue;
        const h = sampleGlobalDemFromCache(tileLoader, geo, x + dx, z + dz, layout.detailDem);
        if (h > peak) peak = h;
      }
    }
  }
  return Number.isFinite(peak) ? peak : 0.0;
}
