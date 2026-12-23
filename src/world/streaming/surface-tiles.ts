import { createGlobalGeoTransform, isPolarLatitude, isValidTileY, wrapTileX } from '../geo-math';

export const SURFACE_GRID = 3;
export const SURFACE_SIZE = 1024;
export const SHORE_OFFSET = 16;

export function encodeShoreDistance(data: Uint8ClampedArray, size: number, meters: number) {
  const pitch = Math.max(1, Math.round(meters / size));
  const diagonal = Math.round((Math.SQRT2 * meters) / size);
  const stride = size * 4;
  for (let y = 0; y < size; ++y) {
    for (let x = 0, i = stride * y + 3; x < size; ++x, i += 4) {
      if (data[i - 3]! < 128) {
        data[i] = SHORE_OFFSET;
        continue;
      }
      let d = x ? data[i - 4]! + pitch : 255;
      if (y) {
        d = Math.min(d, data[i - stride]! + pitch);
        if (x) d = Math.min(d, data[i - stride - 4]! + diagonal);
        if (x + 1 < size) d = Math.min(d, data[i - stride + 4]! + diagonal);
      }
      data[i] = d;
    }
  }
  for (let y = size - 1; y >= 0; --y) {
    for (let x = size - 1, i = stride * (y + 1) - 1; x >= 0; --x, i -= 4) {
      let d = data[i]!;
      if (d === SHORE_OFFSET) continue;
      if (x + 1 < size) d = Math.min(d, data[i + 4]! + pitch);
      if (y + 1 < size) {
        d = Math.min(d, data[i + stride]! + pitch);
        if (x) d = Math.min(d, data[i + stride - 4]! + diagonal);
        if (x + 1 < size) d = Math.min(d, data[i + stride + 4]! + diagonal);
      }
      data[i] = d;
    }
  }
}

export interface SurfaceTile {
  key: string;
  layer: number;
  meters: number;
}

export interface SurfacePixels {
  tile: SurfaceTile;
  pixels: Uint8ClampedArray;
  urban: boolean;
}

export function surfaceProjection(lat: number, lon: number) {
  const geo = createGlobalGeoTransform(lat, lon);
  if (isPolarLatitude(lat)) return null;
  const zoom = Math.min(12, Math.floor(Math.log2(1 / (5500 * geo.normPerMeter))));
  const scale = 2 ** zoom;
  const tileScale = geo.normPerMeter * scale;
  return { zoom, originX: geo.normX0 * scale, originY: geo.normY0 * scale, tileScale };
}

export function surfaceTiles(zoom: number, cx: number, cy: number, meters: number) {
  const tiles: SurfaceTile[] = [];
  for (const dy of [0, -1, 1]) {
    const y = cy + dy;
    if (!isValidTileY(y, zoom)) continue;
    for (const dx of [0, -1, 1]) {
      const x = cx + dx;
      const layer =
        (((x % SURFACE_GRID) + SURFACE_GRID) % SURFACE_GRID) + (y % SURFACE_GRID) * SURFACE_GRID;
      tiles.push({ key: `${zoom}/${wrapTileX(x, zoom)}/${y}`, layer, meters });
    }
  }
  return tiles;
}

const TILE_TEMPLATE =
  /^https:\/\/tiles\.openfreemap\.org\/planet\/[a-z0-9_-]+\/\{z\}\/\{x\}\/\{y\}\.pbf$/i;

export function surfaceEndpoint(metadata: unknown) {
  if (!metadata || typeof metadata !== 'object' || !('tiles' in metadata)) return null;
  const url: unknown = Array.isArray(metadata.tiles) ? metadata.tiles[0] : null;
  return typeof url === 'string' && TILE_TEMPLATE.test(url)
    ? url.slice(0, url.indexOf('{z}'))
    : null;
}
