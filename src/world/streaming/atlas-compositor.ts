import {
  clampCPU,
  evaluatePolarElevation,
  fbm3CPU,
  isPolarLatitude,
  isValidTileY,
  tileToWorldBounds,
  worldToTileFrac,
  type AtlasRect,
  type GeoTransform,
} from '../geo-math';
import type { ColorTileImage, RealEarthTileLoader } from './tile-streamer';
import { TILE_PX } from '../world-constants';

export interface PolarScratchCanvas {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D | null;
  readonly img: ImageData | null;
  readonly edges: readonly { dx: number; dy: number; mask: CanvasGradient }[];
}

export function createPolarScratchCanvas(): PolarScratchCanvas {
  const canvas = document.createElement('canvas');
  canvas.width = TILE_PX;
  canvas.height = TILE_PX;
  const ctx = canvas.getContext('2d');
  const img = ctx ? ctx.createImageData(TILE_PX, TILE_PX) : null;
  const edges = [];
  if (ctx) {
    for (const [dx, dy] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ] as const) {
      const x = ((dx + 1) * TILE_PX) / 2;
      const y = ((dy + 1) * TILE_PX) / 2;
      const mask = ctx.createLinearGradient(x, y, x - dx * 36, y - dy * 36);
      mask.addColorStop(0, 'transparent');
      mask.addColorStop(1, 'black');
      edges.push({ dx, dy, mask });
    }
  }
  return { canvas, ctx, img, edges };
}

function paintPolarFallbackAtlas(
  ctx: CanvasRenderingContext2D,
  size: number,
  rect: AtlasRect,
  latDeg: number,
  polarScratch: PolarScratchCanvas,
): void {
  const sCtx = polarScratch.ctx;
  const sImg = polarScratch.img;
  if (!sCtx || !sImg) {
    ctx.fillStyle = latDeg < 0 ? '#d8e4f0' : '#122c44';
    ctx.fillRect(0, 0, size, size);
    return;
  }

  const res = TILE_PX;
  const data = sImg.data;
  const spanX = rect.maxX - rect.minX;
  const spanZ = rect.maxZ - rect.minZ;
  const isAntarctic = latDeg < 0.0;

  for (let py = 0; py < res; py++) {
    const wz = rect.minZ + ((py + 0.5) / res) * spanZ;
    for (let px = 0; px < res; px++) {
      const wx = rect.minX + ((px + 0.5) / res) * spanX;
      const h = evaluatePolarElevation(latDeg, wx, wz);
      const drift = fbm3CPU(wx * 0.000_35 + 1.3, wz * 0.000_35 - 2.9);
      let r: number;
      let g: number;
      let b: number;
      if (isAntarctic || h > 0.2) {
        const shade = 0.86 + drift * 0.14;
        r = 216 * shade;
        g = 228 * shade;
        b = 240 * shade;
      } else {
        r = 14 + drift * 10;
        g = 36 + drift * 16;
        b = 58 + drift * 22;
      }
      const idx = (py * res + px) * 4;
      data[idx] = clampCPU(Math.round(r), 0, 255);
      data[idx + 1] = clampCPU(Math.round(g), 0, 255);
      data[idx + 2] = clampCPU(Math.round(b), 0, 255);
      data[idx + 3] = 255;
    }
  }
  sCtx.putImageData(sImg, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(polarScratch.canvas, 0, 0, size, size);
}

function featherIncompleteEdges(
  img: ColorTileImage,
  scratch: PolarScratchCanvas,
  loader: RealEarthTileLoader,
  tx: number,
  ty: number,
  z: number,
  minTx: number,
  maxTx: number,
  minTy: number,
  maxTy: number,
): ColorTileImage {
  const ctx = scratch.ctx;
  if (!ctx) return img;
  let masked = false;
  for (const { dx, dy, mask } of scratch.edges) {
    const x = tx + dx;
    const y = ty + dy;
    if (x < minTx || x > maxTx || y < minTy || y > maxTy) continue;
    const adjacent = loader.peekColorCached(z, x, y);
    if (adjacent && !loader.isFallbackColor(adjacent)) continue;
    if (!masked) {
      masked = true;
      ctx.globalCompositeOperation = 'copy';
      ctx.drawImage(img, 0, 0, TILE_PX, TILE_PX);
      ctx.globalCompositeOperation = 'destination-in';
    }
    ctx.fillStyle = mask;
    ctx.fillRect(0, 0, TILE_PX, TILE_PX);
  }
  if (!masked) return img;
  ctx.globalCompositeOperation = 'source-over';
  return scratch.canvas;
}

function childrenOpaque(loader: RealEarthTileLoader, z: number, x: number, y: number) {
  for (let dy = -1; dy <= 2; dy++) {
    const edge = dy === -1 || dy === 2;
    for (let dx = edge ? 0 : -1; dx <= (edge ? 1 : 2); dx++) {
      const child = loader.peekColorCached(z, x + dx, y + dy);
      if (!child || loader.isFallbackColor(child)) return false;
    }
  }
  return true;
}

export function compositeGlobalColorAtlas(
  targetCanvas: HTMLCanvasElement,
  polarScratch: PolarScratchCanvas,
  rect: AtlasRect,
  geo: GeoTransform,
  loader: RealEarthTileLoader,
  zoomsAscending: readonly number[],
): void {
  const size = targetCanvas.width;
  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return;

  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1.0;

  if (isPolarLatitude(geo.latDeg)) {
    paintPolarFallbackAtlas(ctx, size, rect, geo.latDeg, polarScratch);
    return;
  }

  ctx.fillStyle = '#09233c';
  ctx.fillRect(0, 0, size, size);

  const spanX = rect.maxX - rect.minX;
  const spanZ = rect.maxZ - rect.minZ;
  const pxPerMeterX = size / spanX;
  const pxPerMeterZ = size / spanZ;

  ctx.imageSmoothingEnabled = true;
  for (let zi = 0; zi < zoomsAscending.length; zi++) {
    const z = zoomsAscending[zi]!;
    const pixels = pxPerMeterX / (geo.normPerMeter * 2 ** z);
    ctx.imageSmoothingQuality = pixels < TILE_PX * 0.9 ? 'medium' : 'low';
    const nextZoom = zoomsAscending[zi + 1];
    const tl = worldToTileFrac(geo, rect.minX, rect.minZ, z);
    const br = worldToTileFrac(geo, rect.maxX, rect.maxZ, z);
    const minTx = Math.floor(Math.min(tl.tx, br.tx));
    const maxTx = Math.floor(Math.max(tl.tx, br.tx));
    const minTy = Math.floor(Math.min(tl.ty, br.ty));
    const maxTy = Math.floor(Math.max(tl.ty, br.ty));

    if (zi === 0) {
      const n = 2 ** z;
      if (minTy < 0) {
        const edge = tileToWorldBounds(geo, z, 0, 0);
        const yEnd = clampCPU((edge.minZ - rect.minZ) * pxPerMeterZ, 0, size);
        if (yEnd > 0.5) {
          ctx.fillStyle = '#cfe0ee';
          ctx.fillRect(0, 0, size, yEnd + 1);
        }
      }
      if (maxTy >= n) {
        const edge = tileToWorldBounds(geo, z, 0, n - 1);
        const yStart = clampCPU((edge.maxZ - rect.minZ) * pxPerMeterZ, 0, size);
        if (yStart < size - 0.5) {
          ctx.fillStyle = '#d8e4f0';
          ctx.fillRect(0, yStart - 1, size, size - yStart + 1);
        }
      }
    }

    for (let ty = minTy; ty <= maxTy; ty++) {
      if (!isValidTileY(ty, z)) continue;
      for (let tx = minTx; tx <= maxTx; tx++) {
        const img = loader.peekColorCached(z, tx, ty);
        if (!img) continue;
        if (nextZoom === z + 1 && childrenOpaque(loader, nextZoom, tx * 2, ty * 2)) continue;
        let hasRealParent = false;
        for (let parent = zi - 1; parent >= 0; parent--) {
          const zoom = zoomsAscending[parent]!;
          const scale = 2 ** (z - zoom);
          const base = loader.peekColorCached(zoom, Math.floor(tx / scale), Math.floor(ty / scale));
          if (base && !loader.isFallbackColor(base)) {
            hasRealParent = true;
            break;
          }
        }
        if (hasRealParent && loader.isFallbackColor(img)) continue;
        const tile = hasRealParent
          ? featherIncompleteEdges(img, polarScratch, loader, tx, ty, z, minTx, maxTx, minTy, maxTy)
          : img;

        const tb = tileToWorldBounds(geo, z, tx, ty);
        const dx = (tb.minX - rect.minX) * pxPerMeterX;
        const dy = (tb.minZ - rect.minZ) * pxPerMeterZ;
        const dw = (tb.maxX - tb.minX) * pxPerMeterX;
        const dh = (tb.maxZ - tb.minZ) * pxPerMeterZ;
        ctx.drawImage(tile, dx - 0.35, dy - 0.35, dw + 0.7, dh + 0.7);
      }
    }
  }
}
