import * as THREE from 'three/webgpu';
import { createPolarScratchCanvas, type PolarScratchCanvas } from './atlas-compositor';
import { clampCPU, mixCPU, type AtlasRect } from '../geo-math';
import {
  BASE_COLOR_SIZE,
  BASE_DEM_SIZE,
  DETAIL_COLOR_SIZE,
  DETAIL_DEM_SIZE,
  MID_COLOR_SIZE,
  MID_DEM_SIZE,
  OPEN_OCEAN_BED_Y,
} from '../world-constants';

function createDemTexture(data: Uint16Array, size: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.flipY = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

function createColorAtlasCanvas(size: number): {
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
} {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (ctx) {
    ctx.fillStyle = '#09233c';
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 16;
  return { canvas, texture };
}

export interface AtlasBackingBuffers {
  readonly baseDemHeights: Float32Array;
  readonly baseDemHalf: Uint16Array;
  readonly midDemHeights: Float32Array;
  readonly midDemHalf: Uint16Array;
  readonly detailDemHeights: Float32Array;
  readonly detailDemHalf: Uint16Array;
  readonly stagingDemHeights: Float32Array;
  readonly stagingShelfScratch: Float32Array;
  readonly stagingDemHalf: Uint16Array;
  readonly baseDemTex: THREE.DataTexture;
  readonly midDemTex: THREE.DataTexture;
  readonly detailDemTex: THREE.DataTexture;
  readonly baseColorCanvas: HTMLCanvasElement;
  readonly baseColorTex: THREE.CanvasTexture;
  readonly midColorCanvas: HTMLCanvasElement;
  readonly midColorTex: THREE.CanvasTexture;
  readonly detailColorCanvas: HTMLCanvasElement;
  readonly detailColorTex: THREE.CanvasTexture;
  readonly polarScratch: PolarScratchCanvas;
  dispose(): void;
}

export function createAtlasBackingBuffers(): AtlasBackingBuffers {
  const polarScratch = createPolarScratchCanvas();

  const baseDemHeights = new Float32Array(BASE_DEM_SIZE * BASE_DEM_SIZE);
  const baseDemHalf = new Uint16Array(BASE_DEM_SIZE * BASE_DEM_SIZE * 4);
  baseDemHeights.fill(OPEN_OCEAN_BED_Y);

  const midDemHeights = new Float32Array(MID_DEM_SIZE * MID_DEM_SIZE);
  const midDemHalf = new Uint16Array(MID_DEM_SIZE * MID_DEM_SIZE * 4);
  midDemHeights.fill(OPEN_OCEAN_BED_Y);

  const detailDemHeights = new Float32Array(DETAIL_DEM_SIZE * DETAIL_DEM_SIZE);
  const detailDemHalf = new Uint16Array(DETAIL_DEM_SIZE * DETAIL_DEM_SIZE * 4);
  detailDemHeights.fill(OPEN_OCEAN_BED_Y);

  const stagingDemHeights = new Float32Array(DETAIL_DEM_SIZE * DETAIL_DEM_SIZE);
  const stagingShelfScratch = new Float32Array(DETAIL_DEM_SIZE * DETAIL_DEM_SIZE);
  const stagingDemHalf = new Uint16Array(DETAIL_DEM_SIZE * DETAIL_DEM_SIZE * 4);

  const baseDemTex = createDemTexture(baseDemHalf, BASE_DEM_SIZE);
  const midDemTex = createDemTexture(midDemHalf, MID_DEM_SIZE);
  const detailDemTex = createDemTexture(detailDemHalf, DETAIL_DEM_SIZE);

  const { canvas: baseColorCanvas, texture: baseColorTex } =
    createColorAtlasCanvas(BASE_COLOR_SIZE);
  const { canvas: midColorCanvas, texture: midColorTex } = createColorAtlasCanvas(MID_COLOR_SIZE);
  const { canvas: detailColorCanvas, texture: detailColorTex } =
    createColorAtlasCanvas(DETAIL_COLOR_SIZE);

  baseDemTex.needsUpdate = true;
  midDemTex.needsUpdate = true;
  detailDemTex.needsUpdate = true;
  baseColorTex.needsUpdate = true;
  midColorTex.needsUpdate = true;
  detailColorTex.needsUpdate = true;

  const dispose = (): void => {
    baseDemTex.dispose();
    midDemTex.dispose();
    detailDemTex.dispose();
    baseColorTex.dispose();
    midColorTex.dispose();
    detailColorTex.dispose();
    baseColorCanvas.width = 1;
    baseColorCanvas.height = 1;
    midColorCanvas.width = 1;
    midColorCanvas.height = 1;
    detailColorCanvas.width = 1;
    detailColorCanvas.height = 1;
    polarScratch.canvas.width = 1;
    polarScratch.canvas.height = 1;
  };

  return {
    baseDemHeights,
    baseDemHalf,
    midDemHeights,
    midDemHalf,
    detailDemHeights,
    detailDemHalf,
    stagingDemHeights,
    stagingShelfScratch,
    stagingDemHalf,
    baseDemTex,
    midDemTex,
    detailDemTex,
    baseColorCanvas,
    baseColorTex,
    midColorCanvas,
    midColorTex,
    detailColorCanvas,
    detailColorTex,
    polarScratch,
    dispose,
  };
}

export function sampleDemGridBilinear(
  heights: Float32Array,
  size: number,
  rect: AtlasRect,
  x: number,
  z: number,
  edgeMargin: number,
): number | null {
  const spanX = rect.maxX - rect.minX;
  const spanZ = rect.maxZ - rect.minZ;
  if (spanX <= 0 || spanZ <= 0) return null;
  const u = (x - rect.minX) / spanX;
  const v = (z - rect.minZ) / spanZ;
  if (u <= edgeMargin || u >= 1.0 - edgeMargin || v <= edgeMargin || v >= 1.0 - edgeMargin) {
    return null;
  }
  const fx = u * (size - 1);
  const fy = v * (size - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(x0 + 1, size - 1);
  const y1 = Math.min(y0 + 1, size - 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const h00 = heights[y0 * size + x0] ?? OPEN_OCEAN_BED_Y;
  const h10 = heights[y0 * size + x1] ?? OPEN_OCEAN_BED_Y;
  const h01 = heights[y1 * size + x0] ?? OPEN_OCEAN_BED_Y;
  const h11 = heights[y1 * size + x1] ?? OPEN_OCEAN_BED_Y;
  return mixCPU(mixCPU(h00, h10, tx), mixCPU(h01, h11, tx), ty);
}

export function sampleDemGridMaxInDisk(
  heights: Float32Array,
  size: number,
  rect: AtlasRect,
  x: number,
  z: number,
  radiusM: number,
): number | null {
  const spanX = rect.maxX - rect.minX;
  const spanZ = rect.maxZ - rect.minZ;
  if (spanX <= 0 || spanZ <= 0) return null;
  if (
    x + radiusM < rect.minX ||
    x - radiusM > rect.maxX ||
    z + radiusM < rect.minZ ||
    z - radiusM > rect.maxZ
  ) {
    return null;
  }

  const minPx = Math.floor(clampCPU((x - radiusM - rect.minX) / spanX, 0, 1) * (size - 1));
  const maxPx = Math.ceil(clampCPU((x + radiusM - rect.minX) / spanX, 0, 1) * (size - 1));
  const minPy = Math.floor(clampCPU((z - radiusM - rect.minZ) / spanZ, 0, 1) * (size - 1));
  const maxPy = Math.ceil(clampCPU((z + radiusM - rect.minZ) / spanZ, 0, 1) * (size - 1));

  const spanCells = Math.max(maxPx - minPx, maxPy - minPy, 1);
  const stride = Math.max(1, Math.floor(spanCells / 48));
  const rSq = radiusM * radiusM;
  const invSize = 1.0 / (size - 1);

  let best = Number.NEGATIVE_INFINITY;
  for (let py = minPy; py <= maxPy; py += stride) {
    const wz = rect.minZ + py * invSize * spanZ;
    const dz = wz - z;
    const dzSq = dz * dz;
    const row = py * size;
    for (let px = minPx; px <= maxPx; px += stride) {
      const wx = rect.minX + px * invSize * spanX;
      const dx = wx - x;
      if (dx * dx + dzSq > rSq) continue;
      const h = heights[row + px];
      if (h !== undefined && h > best) {
        best = h;
      }
    }
  }
  return Number.isFinite(best) ? best : null;
}
