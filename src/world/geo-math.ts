import {
  ALPINE_FJORD_BLEND_X,
  REAL_EARTH_REGIONS,
  WORLD_ATLAS_BOUNDS,
} from '@/config/regions.catalog';
import type { RealEarthLandRegionId, RegionPreset } from '@/contracts';
import {
  ARCHIPELAGO_MASK_SIZE,
  DEG2RAD,
  EARTH_CIRCUMFERENCE_M,
  LAND_REGION_IDS,
  MAX_WEB_MERCATOR_LAT,
  METERS_PER_LAT_DEG,
  POLAR_FALLBACK_LAT,
  TILE_PX,
} from './world-constants';

export interface AtlasRect {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export function clampCPU(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function fractCPU(v: number): number {
  return v - Math.floor(v);
}

export function smoothstepCPU(low: number, high: number, x: number): number {
  const t = clampCPU((x - low) / (high - low), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

export function mixCPU(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function hash21CPU(ix: number, iz: number): number {
  const wx = ix - Math.floor(ix / 512.0) * 512.0;
  const wz = iz - Math.floor(iz / 512.0) * 512.0;
  let px = fractCPU(wx * 0.1031);
  let py = fractCPU(wz * 0.1031);
  let pz = px;
  const d = px * (py + 33.33) + py * (pz + 33.33) + pz * (px + 33.33);
  px += d;
  py += d;
  pz += d;
  return fractCPU((px + py) * pz);
}

export function vnoise2CPU(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * fx * (fx * (fx * 6.0 - 15.0) + 10.0);
  const uz = fz * fz * fz * (fz * (fz * 6.0 - 15.0) + 10.0);
  const a = hash21CPU(ix, iz);
  const b = hash21CPU(ix + 1.0, iz);
  const c = hash21CPU(ix, iz + 1.0);
  const d = hash21CPU(ix + 1.0, iz + 1.0);
  return mixCPU(mixCPU(a, b, ux), mixCPU(c, d, ux), uz);
}

export function fbm3CPU(x: number, z: number): number {
  let px = x;
  let pz = z;
  let sum = 0.0;
  let amp = 0.54;
  let norm = 0.0;
  for (let i = 0; i < 3; i++) {
    sum += vnoise2CPU(px, pz) * amp;
    norm += amp;
    const nx = px * 1.6 - pz * 1.2 + 13.7;
    const nz = px * 1.2 + pz * 1.6 - 9.3;
    px = nx;
    pz = nz;
    amp *= 0.48;
  }
  return sum / norm;
}

export function ridged3CPU(x: number, z: number): number {
  let px = x;
  let pz = z;
  let sum = 0.0;
  let amp = 0.55;
  let norm = 0.0;
  for (let i = 0; i < 3; i++) {
    const n = vnoise2CPU(px, pz) * 2.0 - 1.0;
    const r = Math.max(0.0, 1.0 - Math.sqrt(n * n + 0.02));
    sum += r * r * amp;
    norm += amp;
    const nx = px * 1.62 - pz * 1.22 + 17.1;
    const nz = px * 1.22 + pz * 1.62 - 12.4;
    px = nx;
    pz = nz;
    amp *= 0.48;
  }
  return sum / norm;
}

export interface ArchipelagoMasks {
  readonly maskAB: number;
  readonly maskC: number;
  readonly tAB: number;
}

export function evaluateArchipelagoMasks(wx: number, wz: number): ArchipelagoMasks {
  const warpMacro = (fbm3CPU(wx * 0.000_075 + 3.1, wz * 0.000_075 - 1.9) - 0.5) * 4_600.0;
  const warpCove = (fbm3CPU(wx * 0.000_26 - 5.4, wz * 0.000_26 + 4.2) - 0.5) * 1_650.0;
  const coastWarp = warpMacro + warpCove;

  const regionA = REAL_EARTH_REGIONS['swiss-alps'];
  const regionB = REAL_EARTH_REGIONS['norwegian-fjords'];
  const regionC = REAL_EARTH_REGIONS['sf-bay'];

  const qx = clampCPU(wx, regionB.worldCenter.x, regionA.worldCenter.x);
  const qz = regionA.worldCenter.z;
  const distAB = Math.hypot(wx - qx, wz - qz) + coastWarp;
  const maskAB = 1.0 - smoothstepCPU(15_200.0, 22_800.0, distAB);

  const borderWarp = (fbm3CPU(wx * 0.000_18 + 8.2, wz * 0.000_18 - 6.1) - 0.5) * 1_150.0;
  const tAB = smoothstepCPU(ALPINE_FJORD_BLEND_X.min, ALPINE_FJORD_BLEND_X.max, wx + borderWarp);

  const distC =
    Math.hypot(wx - regionC.worldCenter.x, wz - regionC.worldCenter.z) + coastWarp * 0.85;
  const maskC = 1.0 - smoothstepCPU(15_400.0, 22_400.0, distC);

  return { maskAB, maskC, tAB };
}

export class ArchipelagoMaskLUT {
  private readonly size = ARCHIPELAGO_MASK_SIZE;
  private readonly data: Float32Array;

  constructor() {
    this.data = new Float32Array(this.size * this.size * 3);
    const { minX, minZ, sizeMeters } = WORLD_ATLAS_BOUNDS;
    const inv = 1.0 / (this.size - 1);
    for (let py = 0; py < this.size; py++) {
      const wz = minZ + py * inv * sizeMeters;
      for (let px = 0; px < this.size; px++) {
        const wx = minX + px * inv * sizeMeters;
        const m = evaluateArchipelagoMasks(wx, wz);
        const idx = (py * this.size + px) * 3;
        this.data[idx] = m.maskAB;
        this.data[idx + 1] = m.maskC;
        this.data[idx + 2] = m.tAB;
      }
    }
  }

  sample(wx: number, wz: number): ArchipelagoMasks {
    const { minX, minZ, sizeMeters } = WORLD_ATLAS_BOUNDS;
    const u = (wx - minX) / sizeMeters;
    const v = (wz - minZ) / sizeMeters;
    if (u <= 0.0 || u >= 1.0 || v <= 0.0 || v >= 1.0) {
      return { maskAB: 0.0, maskC: 0.0, tAB: 1.0 };
    }
    const fx = u * (this.size - 1);
    const fy = v * (this.size - 1);
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(x0 + 1, this.size - 1);
    const y1 = Math.min(y0 + 1, this.size - 1);
    const tx = fx - x0;
    const ty = fy - y0;

    const i00 = (y0 * this.size + x0) * 3;
    const i10 = (y0 * this.size + x1) * 3;
    const i01 = (y1 * this.size + x0) * 3;
    const i11 = (y1 * this.size + x1) * 3;

    const maskAB = mixCPU(
      mixCPU(this.data[i00] ?? 0, this.data[i10] ?? 0, tx),
      mixCPU(this.data[i01] ?? 0, this.data[i11] ?? 0, tx),
      ty,
    );
    const maskC = mixCPU(
      mixCPU(this.data[i00 + 1] ?? 0, this.data[i10 + 1] ?? 0, tx),
      mixCPU(this.data[i01 + 1] ?? 0, this.data[i11 + 1] ?? 0, tx),
      ty,
    );
    const tAB = mixCPU(
      mixCPU(this.data[i00 + 2] ?? 1, this.data[i10 + 2] ?? 1, tx),
      mixCPU(this.data[i01 + 2] ?? 1, this.data[i11 + 2] ?? 1, tx),
      ty,
    );
    return { maskAB, maskC, tAB };
  }
}

export interface GeoTransform {
  readonly id: string;
  readonly fallbackKind: RealEarthLandRegionId | 'island' | 'atoll' | 'global' | 'polar';
  readonly worldCenterX: number;
  readonly worldCenterZ: number;
  readonly latDeg: number;
  readonly lonDeg: number;
  readonly cosLat: number;
  readonly normX0: number;
  readonly normY0: number;
  readonly normPerMeter: number;
}

export function wrapLongitudeDeg(lonDeg: number): number {
  const wrapped = ((((lonDeg + 180.0) % 360.0) + 360.0) % 360.0) - 180.0;
  return wrapped === -180.0 && lonDeg > 0 ? 180.0 : wrapped;
}

export function wrapTileX(tx: number, z: number): number {
  const n = 2 ** z;
  return ((tx % n) + n) % n;
}

export function isValidTileY(ty: number, z: number): boolean {
  return ty >= 0 && ty < 2 ** z;
}

export function isPolarLatitude(latDeg: number): boolean {
  return Math.abs(latDeg) > POLAR_FALLBACK_LAT;
}

function mercatorY(latRad: number): number {
  return (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) * 0.5;
}

function polarLongitudeScale(lat: number): number {
  return METERS_PER_LAT_DEG * Math.max(Math.cos(lat * DEG2RAD), 0.015);
}

export function createGeoTransform(
  id: string,
  fallbackKind: GeoTransform['fallbackKind'],
  worldCenterX: number,
  worldCenterZ: number,
  latDeg: number,
  lonDeg: number,
): GeoTransform {
  const clampedLon = wrapLongitudeDeg(lonDeg);
  const clampedMercLat = clampCPU(latDeg, -MAX_WEB_MERCATOR_LAT, MAX_WEB_MERCATOR_LAT);
  const latRad = clampedMercLat * DEG2RAD;
  const cosLat = Math.cos(latRad);
  const normX0 = (clampedLon + 180.0) / 360.0;
  const normY0 = mercatorY(latRad);
  const normPerMeter = 1.0 / (EARTH_CIRCUMFERENCE_M * cosLat);
  return {
    id,
    fallbackKind,
    worldCenterX,
    worldCenterZ,
    latDeg: clampCPU(latDeg, -90.0, 90.0),
    lonDeg: clampedLon,
    cosLat,
    normX0,
    normY0,
    normPerMeter,
  };
}

export function createGlobalGeoTransform(
  latDeg: number,
  lonDeg: number,
  label = 'global',
): GeoTransform {
  const clampedLat = clampCPU(latDeg, -90.0, 90.0);
  const kind: GeoTransform['fallbackKind'] = isPolarLatitude(clampedLat) ? 'polar' : 'global';
  return createGeoTransform(label, kind, 0.0, 0.0, clampedLat, lonDeg);
}

export function worldToGeo(
  geo: GeoTransform,
  wx: number,
  wz: number,
): { lat: number; lon: number } {
  const dx = wx - geo.worldCenterX;
  const dz = wz - geo.worldCenterZ;

  if (isPolarLatitude(geo.latDeg)) {
    const lat = clampCPU(geo.latDeg - dz / METERS_PER_LAT_DEG, -90.0, 90.0);
    const lon = wrapLongitudeDeg(geo.lonDeg + dx / polarLongitudeScale(lat));
    return { lat, lon };
  }

  const normX = geo.normX0 + dx * geo.normPerMeter;
  const normY = geo.normY0 + dz * geo.normPerMeter;
  const lon = wrapLongitudeDeg(normX * 360.0 - 180.0);

  if (normY >= 0.0 && normY <= 1.0) {
    const mercN = Math.PI * (1.0 - 2.0 * normY);
    const lat = Math.atan(Math.sinh(mercN)) / DEG2RAD;
    return { lat: clampCPU(lat, -90.0, 90.0), lon };
  }

  const edgeSign = normY < 0.0 ? 1.0 : -1.0;
  const overshootNorm = normY < 0.0 ? -normY : normY - 1.0;
  const overshootMeters = overshootNorm / geo.normPerMeter;
  const lat = clampCPU(
    edgeSign * (MAX_WEB_MERCATOR_LAT + overshootMeters / METERS_PER_LAT_DEG),
    -90.0,
    90.0,
  );
  return { lat, lon };
}

export function createWorldReprojection(from: GeoTransform, to: GeoTransform) {
  return (x: number, z: number) => {
    const { lat, lon } = worldToGeo(from, x, z);
    const deltaLon = wrapLongitudeDeg(lon - to.lonDeg);
    if (isPolarLatitude(to.latDeg)) {
      return {
        x: to.worldCenterX + deltaLon * polarLongitudeScale(lat),
        z: to.worldCenterZ + (to.latDeg - lat) * METERS_PER_LAT_DEG,
      };
    }
    const clipped = clampCPU(lat, -MAX_WEB_MERCATOR_LAT, MAX_WEB_MERCATOR_LAT);
    const normY = clampCPU(mercatorY(clipped * DEG2RAD), 0, 1);
    const dz = (normY - to.normY0) / to.normPerMeter;
    return {
      x: to.worldCenterX + deltaLon / (360 * to.normPerMeter),
      z: to.worldCenterZ + dz + (clipped - lat) * METERS_PER_LAT_DEG,
    };
  };
}

export function evaluatePolarElevation(latDeg: number, wx: number, wz: number): number {
  if (latDeg < 0.0) {
    const dome = fbm3CPU(wx * 0.000_045 + 2.1, wz * 0.000_045 - 1.7);
    const ridges = ridged3CPU(wx * 0.000_16 - 4.2, wz * 0.000_16 + 3.5);
    return 2_450.0 + dome * 680.0 + ridges * 140.0;
  }
  const floeField = fbm3CPU(wx * 0.000_24 + 5.7, wz * 0.000_24 - 3.3);
  const pressureRidge = ridged3CPU(wx * 0.000_65 - 1.4, wz * 0.000_65 + 6.2);
  const iceMask = smoothstepCPU(0.38, 0.56, floeField);
  return mixCPU(-22.0, 1.4 + pressureRidge * 4.2, iceMask);
}

export function classifyRegionFromGeo(lat: number, lon: number): RegionPreset {
  for (const id of LAND_REGION_IDS) {
    const c = REAL_EARTH_REGIONS[id].geoCenter;
    if (Math.hypot(lat - c.lat, (lon - c.lon) * Math.cos(c.lat * DEG2RAD)) < 1.2) {
      return id;
    }
  }
  return 'swiss-alps';
}

function buildRegionGeoTransforms(): Record<RealEarthLandRegionId, GeoTransform> {
  const out = {} as Record<RealEarthLandRegionId, GeoTransform>;
  for (const id of LAND_REGION_IDS) {
    const spec = REAL_EARTH_REGIONS[id];
    out[id] = createGeoTransform(
      id,
      id,
      spec.worldCenter.x,
      spec.worldCenter.z,
      spec.geoCenter.lat,
      spec.geoCenter.lon,
    );
  }
  return out;
}

export const REGION_TRANSFORMS = buildRegionGeoTransforms();

export function localOffsetToTileFrac(
  geo: GeoTransform,
  dx: number,
  dz: number,
  z: number,
): { tx: number; ty: number } {
  const scale = 2 ** z;
  return {
    tx: (geo.normX0 + dx * geo.normPerMeter) * scale,
    ty: (geo.normY0 + dz * geo.normPerMeter) * scale,
  };
}

export function worldToTileFrac(
  geo: GeoTransform,
  wx: number,
  wz: number,
  z: number,
): { tx: number; ty: number } {
  return localOffsetToTileFrac(geo, wx - geo.worldCenterX, wz - geo.worldCenterZ, z);
}

export function tileToLocalBounds(
  geo: GeoTransform,
  z: number,
  x: number,
  y: number,
): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const invScale = 1.0 / 2 ** z;
  const metersPerNorm = 1.0 / geo.normPerMeter;
  return {
    minX: (x * invScale - geo.normX0) * metersPerNorm,
    maxX: ((x + 1) * invScale - geo.normX0) * metersPerNorm,
    minZ: (y * invScale - geo.normY0) * metersPerNorm,
    maxZ: ((y + 1) * invScale - geo.normY0) * metersPerNorm,
  };
}

export function tileToWorldBounds(
  geo: GeoTransform,
  z: number,
  x: number,
  y: number,
): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const b = tileToLocalBounds(geo, z, x, y);
  return {
    minX: geo.worldCenterX + b.minX,
    maxX: geo.worldCenterX + b.maxX,
    minZ: geo.worldCenterZ + b.minZ,
    maxZ: geo.worldCenterZ + b.maxZ,
  };
}

export function classifyActiveRegion(masks: ArchipelagoMasks): RegionPreset {
  if (masks.maskC > 0.28) return 'sf-bay';
  if (masks.maskAB > 0.28) {
    return masks.tAB >= 0.5 ? 'swiss-alps' : 'norwegian-fjords';
  }
  return 'open-ocean';
}

export function fallbackGeoElevation(geo: GeoTransform, wx: number, wz: number): number {
  if (geo.fallbackKind === 'polar' || isPolarLatitude(geo.latDeg)) {
    return evaluatePolarElevation(geo.latDeg, wx, wz);
  }
  const ridge = ridged3CPU(wx * 0.000_14 + 1.4, wz * 0.000_14 - 2.2);
  const hills = fbm3CPU(wx * 0.000_32 - 3.7, wz * 0.000_32 + 5.1);
  if (geo.fallbackKind === 'global') {
    return 120.0 + ridge * 640.0 + hills * 180.0;
  }
  if (geo.fallbackKind === 'swiss-alps') {
    return 560.0 + ridge * 2_950.0 + hills * 480.0;
  }
  if (geo.fallbackKind === 'norwegian-fjords') {
    const fjordCarve = smoothstepCPU(0.32, 0.62, fbm3CPU(wx * 0.000_19 + 4.1, wz * 0.000_19 - 3.2));
    return mixCPU(-20.0, 260.0 + ridge * 1_450.0 + hills * 320.0, fjordCarve);
  }
  if (geo.fallbackKind === 'sf-bay') {
    const bayCarve = smoothstepCPU(0.42, 0.68, fbm3CPU(wx * 0.000_16 - 2.1, wz * 0.000_16 + 1.8));
    return mixCPU(-18.0, 40.0 + ridge * 580.0 + hills * 240.0, bayCarve);
  }
  if (geo.fallbackKind === 'atoll') {
    const d = Math.hypot(wx - geo.worldCenterX, wz - geo.worldCenterZ);
    const ring = Math.exp(-Math.pow((d - 1600) / 700, 2));
    return ring * 12.0 + 0.4;
  }
  const d = Math.hypot(wx - geo.worldCenterX, wz - geo.worldCenterZ);
  const cone = Math.max(0.0, 1.0 - d / 3_500.0);
  return cone * cone * (420.0 + ridge * 380.0) - 8.0;
}

export function createFallbackDemTile(
  geo: GeoTransform,
  z: number,
  x: number,
  y: number,
): Float32Array {
  const out = new Float32Array(TILE_PX * TILE_PX);
  const b = tileToWorldBounds(geo, z, x, y);
  const stepX = (b.maxX - b.minX) / TILE_PX;
  const stepZ = (b.maxZ - b.minZ) / TILE_PX;
  for (let py = 0; py < TILE_PX; py++) {
    const wz = b.minZ + (py + 0.5) * stepZ;
    for (let px = 0; px < TILE_PX; px++) {
      const wx = b.minX + (px + 0.5) * stepX;
      out[py * TILE_PX + px] = fallbackGeoElevation(geo, wx, wz);
    }
  }
  return out;
}

export function createFallbackColorTile(
  geo: GeoTransform,
  z: number,
  x: number,
  y: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = TILE_PX;
  canvas.height = TILE_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const img = ctx.createImageData(TILE_PX, TILE_PX);
  const data = img.data;
  const b = tileToWorldBounds(geo, z, x, y);
  const stepX = (b.maxX - b.minX) / TILE_PX;
  const stepZ = (b.maxZ - b.minZ) / TILE_PX;

  for (let py = 0; py < TILE_PX; py++) {
    const wz = b.minZ + (py + 0.5) * stepZ;
    for (let px = 0; px < TILE_PX; px++) {
      const wx = b.minX + (px + 0.5) * stepX;
      const h = fallbackGeoElevation(geo, wx, wz);
      const n = fbm3CPU(wx * 0.000_8, wz * 0.000_8);
      let r = 64;
      let g = 86;
      let bl = 54;
      if (geo.fallbackKind === 'atoll' && h < 2.5) {
        r = 26 + n * 18;
        g = 148 + n * 42;
        bl = 166 + n * 34;
      } else if (h <= 0.5) {
        r = 16;
        g = 48;
        bl = 76;
      } else if (geo.fallbackKind === 'swiss-alps' && h > 2150) {
        r = 224;
        g = 232;
        bl = 240;
      } else if (geo.fallbackKind === 'norwegian-fjords' && h > 1150) {
        r = 210;
        g = 220;
        bl = 232;
      } else if (h > 1300) {
        r = 104 + n * 30;
        g = 102 + n * 28;
        bl = 98 + n * 26;
      } else if (geo.fallbackKind === 'sf-bay') {
        r = 112 + n * 42;
        g = 114 + n * 34;
        bl = 84 + n * 26;
      } else {
        r = 46 + n * 38;
        g = 76 + n * 44;
        bl = 42 + n * 28;
      }
      const idx = (py * TILE_PX + px) * 4;
      data[idx] = clampCPU(Math.round(r), 0, 255);
      data[idx + 1] = clampCPU(Math.round(g), 0, 255);
      data[idx + 2] = clampCPU(Math.round(bl), 0, 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}
