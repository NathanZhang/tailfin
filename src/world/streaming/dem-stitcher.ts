import * as THREE from 'three/webgpu';
import {
  clampCPU,
  evaluatePolarElevation,
  fallbackGeoElevation,
  isPolarLatitude,
  isValidTileY,
  mixCPU,
  worldToTileFrac,
  type GeoTransform,
  type AtlasRect,
} from '../geo-math';
import type { RealEarthTileLoader } from './tile-streamer';
import { OPEN_OCEAN_BED_Y, TILE_PX } from '../world-constants';

const HEIGHT_LUT_MIN = -450.0;
const HEIGHT_LUT_MAX = 9_200.0;
const HEIGHT_LUT_SCALE = 8.0;
const HEIGHT_LUT_MAX_IDX = Math.round((HEIGHT_LUT_MAX - HEIGHT_LUT_MIN) * HEIGHT_LUT_SCALE);

const NORM_LUT_HALF = 2_048;
const NORM_LUT_MAX_IDX = NORM_LUT_HALF * 2;

let cachedHeightHalfLut: Uint16Array | null = null;
let cachedNormHalfLut: Uint16Array | null = null;

function getHalfFloatLuts(): { heightLut: Uint16Array; normLut: Uint16Array } {
  if (!cachedHeightHalfLut || !cachedNormHalfLut) {
    const toHalf = THREE.DataUtils.toHalfFloat;
    const hLut = new Uint16Array(HEIGHT_LUT_MAX_IDX + 1);
    for (let i = 0; i <= HEIGHT_LUT_MAX_IDX; i++) {
      hLut[i] = toHalf(HEIGHT_LUT_MIN + i / HEIGHT_LUT_SCALE);
    }
    const nLut = new Uint16Array(NORM_LUT_MAX_IDX + 1);
    for (let i = 0; i <= NORM_LUT_MAX_IDX; i++) {
      nLut[i] = toHalf(i / NORM_LUT_HALF - 1.0);
    }
    cachedHeightHalfLut = hLut;
    cachedNormHalfLut = nLut;
  }
  return { heightLut: cachedHeightHalfLut, normLut: cachedNormHalfLut };
}

type DemCache = Pick<RealEarthTileLoader, 'peekDemCached'>;

function samplePixel(
  cache: DemCache,
  z: number,
  tx: number,
  ty: number,
  tile: Float32Array,
  x: number,
  y: number,
): number {
  const dx = Math.floor(x / TILE_PX);
  const dy = Math.floor(y / TILE_PX);
  const adjacent = dx || dy ? cache.peekDemCached(z, tx + dx, ty + dy) : tile;
  if (adjacent) return adjacent[(y - dy * TILE_PX) * TILE_PX + x - dx * TILE_PX]!;
  return tile[clampCPU(y, 0, TILE_PX - 1) * TILE_PX + clampCPU(x, 0, TILE_PX - 1)]!;
}

function sampleTile(
  cache: DemCache,
  z: number,
  tx: number,
  ty: number,
  tile: Float32Array,
  fx: number,
  fy: number,
): number {
  const x = Math.floor(fx);
  const y = Math.floor(fy);
  const u = fx - x;
  const v = fy - y;
  let h0: number;
  let h1: number;
  if (x >= 0 && x + 1 < TILE_PX && y >= 0 && y + 1 < TILE_PX) {
    const idx = y * TILE_PX + x;
    h0 = mixCPU(tile[idx]!, tile[idx + 1]!, u);
    h1 = mixCPU(tile[idx + TILE_PX]!, tile[idx + TILE_PX + 1]!, u);
  } else {
    h0 = mixCPU(
      samplePixel(cache, z, tx, ty, tile, x, y),
      samplePixel(cache, z, tx, ty, tile, x + 1, y),
      u,
    );
    h1 = mixCPU(
      samplePixel(cache, z, tx, ty, tile, x, y + 1),
      samplePixel(cache, z, tx, ty, tile, x + 1, y + 1),
      u,
    );
  }
  return clampCPU(mixCPU(h0, h1, v), HEIGHT_LUT_MIN, HEIGHT_LUT_MAX);
}

export function sampleGlobalDemFromCache(
  loader: DemCache,
  geo: GeoTransform,
  wx: number,
  wz: number,
  preferredZooms: readonly number[],
): number {
  if (isPolarLatitude(geo.latDeg)) return evaluatePolarElevation(geo.latDeg, wx, wz);
  for (const z of preferredZooms) {
    const { tx, ty } = worldToTileFrac(geo, wx, wz, z);
    const ix = Math.floor(tx);
    const iy = Math.floor(ty);
    if (!isValidTileY(iy, z)) {
      return evaluatePolarElevation(iy < 0 ? 86.0 : -86.0, wx, wz);
    }
    const tile = loader.peekDemCached(z, ix, iy);
    if (tile) {
      return sampleTile(
        loader,
        z,
        ix,
        iy,
        tile,
        (tx - ix) * TILE_PX - 0.5,
        (ty - iy) * TILE_PX - 0.5,
      );
    }
  }
  return clampCPU(fallbackGeoElevation(geo, wx, wz), HEIGHT_LUT_MIN, HEIGHT_LUT_MAX);
}

export function createDemGridSampler(
  loader: DemCache,
  geo: GeoTransform,
  rect: AtlasRect,
  size: number,
  preferredZooms: readonly number[],
) {
  const cell = (rect.maxX - rect.minX) / (size - 1);
  const polar = isPolarLatitude(geo.latDeg);
  const layers = polar
    ? []
    : preferredZooms.map((z) => {
        const { tx, ty } = worldToTileFrac(geo, rect.minX, rect.minZ, z);
        const step = cell * geo.normPerMeter * 2 ** z;
        const left = Math.floor(tx) - 1;
        const top = Math.floor(ty) - 1;
        const width = Math.floor(tx + step * (size - 1)) - left + 2;
        const height = Math.floor(ty + step * (size - 1)) - top + 2;
        const tiles = Array.from({ length: width * height }, (_, i) =>
          loader.peekDemCached(z, left + (i % width), top + Math.floor(i / width)),
        );
        const cache: DemCache = {
          peekDemCached: (_zoom, x, y) => tiles[(y - top) * width + x - left],
        };
        return { z, tx, ty, step, cache };
      });

  return (out: Float32Array, firstRow: number, endRow: number) => {
    for (let py = firstRow; py < endRow; py++) {
      const row = py * size;
      let px = 0;
      while (px < size) {
        const start = px;
        let polarLatitude = polar ? geo.latDeg : 0;
        let stop = size;
        for (const { z, tx, ty, step, cache } of layers) {
          const ix = Math.floor(tx + px * step);
          const iy = Math.floor(ty + py * step);
          if (!isValidTileY(iy, z)) {
            polarLatitude = iy < 0 ? 86 : -86;
            break;
          }
          stop = Math.min(stop, Math.max(px + 1, Math.ceil((ix + 1 - tx) / step)));
          const tile = cache.peekDemCached(z, ix, iy);
          if (!tile) continue;
          const fy = (ty + py * step - iy) * TILE_PX - 0.5;
          for (; px < stop; px++) {
            const fx = (tx + px * step - ix) * TILE_PX - 0.5;
            out[row + px] = sampleTile(cache, z, ix, iy, tile, fx, fy);
          }
          break;
        }
        if (start === px) {
          const wz = rect.minZ + py * cell;
          for (; px < stop; px++) {
            const wx = rect.minX + px * cell;
            out[row + px] = polarLatitude
              ? evaluatePolarElevation(polarLatitude, wx, wz)
              : clampCPU(fallbackGeoElevation(geo, wx, wz), HEIGHT_LUT_MIN, HEIGHT_LUT_MAX);
          }
        }
      }
    }
  };
}

export function hasWater(heights: Float32Array): boolean {
  for (let i = 0; i < heights.length; i++) {
    if (heights[i]! <= 0) return true;
  }
  return false;
}

export function smoothUnderwaterCoastalShelf(
  heights: Float32Array,
  scratch: Float32Array,
  size: number,
  worldSpanMeters: number,
): void {
  if (!hasWater(heights)) return;
  sweepShelfForward(heights, scratch, size, worldSpanMeters, 0, size);
  sweepShelfBackward(heights, scratch, size, worldSpanMeters, 0, size);
}

export function sweepShelfForward(
  heights: Float32Array,
  scratch: Float32Array,
  size: number,
  worldSpanMeters: number,
  firstRow: number,
  endRow: number,
): void {
  const cell = worldSpanMeters / (size - 1);
  const diagonal = cell * Math.SQRT2;
  const offshore = 1_200;
  for (let y = firstRow; y < endRow; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      if (heights[i]! > 0) {
        scratch[i] = 0;
        continue;
      }
      let d = x ? Math.min(offshore, scratch[i - 1]! + cell) : offshore;
      if (y) {
        d = Math.min(d, scratch[i - size]! + cell);
        if (x) d = Math.min(d, scratch[i - size - 1]! + diagonal);
        if (x + 1 < size) d = Math.min(d, scratch[i - size + 1]! + diagonal);
      }
      scratch[i] = d;
    }
  }
}

export function sweepShelfBackward(
  heights: Float32Array,
  scratch: Float32Array,
  size: number,
  worldSpanMeters: number,
  firstRow: number,
  endRow: number,
): void {
  const cell = worldSpanMeters / (size - 1);
  const diagonal = cell * Math.SQRT2;
  for (let y = endRow - 1; y >= firstRow; y--) {
    for (let x = size - 1; x >= 0; x--) {
      const i = y * size + x;
      if (heights[i]! > 0) continue;
      let d = scratch[i]!;
      if (x + 1 < size) d = Math.min(d, scratch[i + 1]! + cell);
      if (y + 1 < size) {
        d = Math.min(d, scratch[i + size]! + cell);
        if (x) d = Math.min(d, scratch[i + size - 1]! + diagonal);
        if (x + 1 < size) d = Math.min(d, scratch[i + size + 1]! + diagonal);
      }
      scratch[i] = d;
      const depth = Math.max(0.25, (d - cell * 0.5) * 0.046);
      heights[i] = Math.max(Math.min(heights[i]!, OPEN_OCEAN_BED_Y), -depth);
    }
  }
}

export function packDemGridToHalfFloat(
  heights: Float32Array,
  outHalf: Uint16Array,
  size: number,
  worldSpanMeters: number,
  firstRow = 0,
  endRow = size,
): void {
  const cellM = worldSpanMeters / (size - 1);
  const invTwoCellM = 1.0 / (cellM * 2.0);
  const { heightLut, normLut } = getHalfFloatLuts();

  for (let py = firstRow; py < endRow; py++) {
    const pyPrev = py > 0 ? py - 1 : 0;
    const pyNext = py < size - 1 ? py + 1 : size - 1;
    const row = py * size;
    const rowPrev = pyPrev * size;
    const rowNext = pyNext * size;

    for (let px = 0; px < size; px++) {
      const pxPrev = px > 0 ? px - 1 : 0;
      const pxNext = px + 1 < size ? px + 1 : size - 1;

      const idx = row + px;
      const hC = heights[idx] ?? OPEN_OCEAN_BED_Y;
      const hL = heights[row + pxPrev] ?? hC;
      const hR = heights[row + pxNext] ?? hC;
      const hU = heights[rowPrev + px] ?? hC;
      const hD = heights[rowNext + px] ?? hC;

      const dhdx = (hR - hL) * invTwoCellM;
      const dhdz = (hD - hU) * invTwoCellM;
      const invLen = 1.0 / Math.sqrt(dhdx * dhdx + 1.0 + dhdz * dhdz);
      const nx = -dhdx * invLen;
      const nz = -dhdz * invLen;

      const hClamped =
        hC < HEIGHT_LUT_MIN ? HEIGHT_LUT_MIN : hC > HEIGHT_LUT_MAX ? HEIGHT_LUT_MAX : hC;
      const hIdx = Math.round((hClamped - HEIGHT_LUT_MIN) * HEIGHT_LUT_SCALE);
      const nxIdx = Math.round((clampCPU(nx, -0.995, 0.995) + 1.0) * NORM_LUT_HALF);
      const nzIdx = Math.round((clampCPU(nz, -0.995, 0.995) + 1.0) * NORM_LUT_HALF);
      const mIdx = hC > 0 ? NORM_LUT_MAX_IDX : NORM_LUT_HALF;

      const outIdx = idx * 4;
      outHalf[outIdx] = heightLut[hIdx]!;
      outHalf[outIdx + 1] = normLut[nxIdx]!;
      outHalf[outIdx + 2] = normLut[nzIdx]!;
      outHalf[outIdx + 3] = normLut[mIdx]!;
    }
  }
}
