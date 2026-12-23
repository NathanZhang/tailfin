import * as THREE from 'three/webgpu';
import { DETAIL_3D_SIZE, NOISE_3D_SIZE, WEATHER_TEX_SIZE } from '../atmosphere-uniforms';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildWorleyPoints3D(period: number, seed: number): Float32Array {
  const rng = mulberry32(seed);
  const total = period * period * period;
  const pts = new Float32Array(total * 3);
  for (let i = 0; i < total; i += 1) {
    pts[i * 3] = rng();
    pts[i * 3 + 1] = rng();
    pts[i * 3 + 2] = rng();
  }
  return pts;
}

function samplePeriodicWorley3DGrid(size: number, period: number, pts: Float32Array): Float32Array {
  const out = new Float32Array(size * size * size);
  const invSize = period / size;
  const p2 = period * period;

  for (let z = 0; z < size; z += 1) {
    const fz = z * invSize;
    const cz = Math.floor(fz);
    const lz = fz - cz;
    const zOff = z * size * size;
    const nz0 = (cz - 1 + period) % period;
    const nz1 = cz % period;
    const nz2 = (cz + 1) % period;

    for (let y = 0; y < size; y += 1) {
      const fy = y * invSize;
      const cy = Math.floor(fy);
      const ly = fy - cy;
      const yzOff = zOff + y * size;
      const ny0 = (cy - 1 + period) % period;
      const ny1 = cy % period;
      const ny2 = (cy + 1) % period;

      for (let x = 0; x < size; x += 1) {
        const fx = x * invSize;
        const cx = Math.floor(fx);
        const lx = fx - cx;
        const nx0 = (cx - 1 + period) % period;
        const nx1 = cx % period;
        const nx2 = (cx + 1) % period;

        let minDistSq = 10.0;
        for (let iz = 0; iz < 3; iz += 1) {
          const dz = iz - 1;
          const nzBase = (iz === 0 ? nz0 : iz === 1 ? nz1 : nz2) * p2;
          for (let iy = 0; iy < 3; iy += 1) {
            const dy = iy - 1;
            const nyzBase = nzBase + (iy === 0 ? ny0 : iy === 1 ? ny1 : ny2) * period;
            for (let ix = 0; ix < 3; ix += 1) {
              const dx = ix - 1;
              const idx = (nyzBase + (ix === 0 ? nx0 : ix === 1 ? nx1 : nx2)) * 3;
              const ox = dx + (pts[idx] ?? 0) - lx;
              const oy = dy + (pts[idx + 1] ?? 0) - ly;
              const oz = dz + (pts[idx + 2] ?? 0) - lz;
              const dSq = ox * ox + oy * oy + oz * oz;
              if (dSq < minDistSq) {
                minDistSq = dSq;
              }
            }
          }
        }

        const dist = Math.sqrt(minDistSq);
        const inv = 1.0 - Math.min(1.0, dist * 1.04);
        const billow = inv * inv * (3.0 - 2.0 * inv);
        out[yzOff + x] = billow;
      }
    }
  }
  return out;
}

function samplePeriodicValue3D(
  x: number,
  y: number,
  z: number,
  period: number,
  grid: Float32Array,
): number {
  const fx = (((x % 1) + 1) % 1) * period;
  const fy = (((y % 1) + 1) % 1) * period;
  const fz = (((z % 1) + 1) % 1) * period;
  const x0 = Math.floor(fx) % period;
  const y0 = Math.floor(fy) % period;
  const z0 = Math.floor(fz) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const z1 = (z0 + 1) % period;

  const tx = fx - Math.floor(fx);
  const ty = fy - Math.floor(fy);
  const tz = fz - Math.floor(fz);
  const sx = tx * tx * (3.0 - 2.0 * tx);
  const sy = ty * ty * (3.0 - 2.0 * ty);
  const sz = tz * tz * (3.0 - 2.0 * tz);

  const p2 = period * period;
  const c000 = grid[z0 * p2 + y0 * period + x0] ?? 0;
  const c100 = grid[z0 * p2 + y0 * period + x1] ?? 0;
  const c010 = grid[z0 * p2 + y1 * period + x0] ?? 0;
  const c110 = grid[z0 * p2 + y1 * period + x1] ?? 0;
  const c001 = grid[z1 * p2 + y0 * period + x0] ?? 0;
  const c101 = grid[z1 * p2 + y0 * period + x1] ?? 0;
  const c011 = grid[z1 * p2 + y1 * period + x0] ?? 0;
  const c111 = grid[z1 * p2 + y1 * period + x1] ?? 0;

  const c00 = c000 + (c100 - c000) * sx;
  const c10 = c010 + (c110 - c010) * sx;
  const c01 = c001 + (c101 - c001) * sx;
  const c11 = c011 + (c111 - c011) * sx;
  const c0 = c00 + (c10 - c00) * sy;
  const c1 = c01 + (c11 - c01) * sy;
  return c0 + (c1 - c0) * sz;
}

function trilinearSample3D(
  field: Float32Array,
  size: number,
  u: number,
  v: number,
  w: number,
): number {
  const fx = u * size;
  const fy = v * size;
  const fz = w * size;
  const x0 = Math.floor(fx) % size;
  const y0 = Math.floor(fy) % size;
  const z0 = Math.floor(fz) % size;
  const x1 = (x0 + 1) % size;
  const y1 = (y0 + 1) % size;
  const z1 = (z0 + 1) % size;
  const tx = fx - Math.floor(fx);
  const ty = fy - Math.floor(fy);
  const tz = fz - Math.floor(fz);

  const s2 = size * size;
  const c000 = field[z0 * s2 + y0 * size + x0] ?? 0;
  const c100 = field[z0 * s2 + y0 * size + x1] ?? 0;
  const c010 = field[z0 * s2 + y1 * size + x0] ?? 0;
  const c110 = field[z0 * s2 + y1 * size + x1] ?? 0;
  const c001 = field[z1 * s2 + y0 * size + x0] ?? 0;
  const c101 = field[z1 * s2 + y0 * size + x1] ?? 0;
  const c011 = field[z1 * s2 + y1 * size + x0] ?? 0;
  const c111 = field[z1 * s2 + y1 * size + x1] ?? 0;

  const c00 = c000 + (c100 - c000) * tx;
  const c10 = c010 + (c110 - c010) * tx;
  const c01 = c001 + (c101 - c001) * tx;
  const c11 = c011 + (c111 - c011) * tx;
  const c0 = c00 + (c10 - c00) * ty;
  const c1 = c01 + (c11 - c01) * ty;
  return c0 + (c1 - c0) * tz;
}

let cachedNoise3DBytes: Uint8Array | null = null;
let cachedDetail3DBytes: Uint8Array | null = null;

export function createCloudNoise3DTexture(): THREE.Data3DTexture {
  const N = NOISE_3D_SIZE;
  let data = cachedNoise3DBytes;
  if (!data) {
    const lowGrid = 32;
    const hiGrid = 48;

    const w4Grid = samplePeriodicWorley3DGrid(lowGrid, 4, buildWorleyPoints3D(4, 1337));
    const w6Grid = samplePeriodicWorley3DGrid(lowGrid, 6, buildWorleyPoints3D(6, 4219));
    const w11Grid = samplePeriodicWorley3DGrid(hiGrid, 11, buildWorleyPoints3D(11, 7919));
    const w18Grid = samplePeriodicWorley3DGrid(hiGrid, 18, buildWorleyPoints3D(18, 15485));

    const rng = mulberry32(99173);
    const val4 = new Float32Array(4 * 4 * 4);
    for (let i = 0; i < val4.length; i += 1) val4[i] = rng();
    const val8 = new Float32Array(8 * 8 * 8);
    for (let i = 0; i < val8.length; i += 1) val8[i] = rng();
    const val16 = new Float32Array(16 * 16 * 16);
    for (let i = 0; i < val16.length; i += 1) val16[i] = rng();

    data = new Uint8Array(N * N * N * 4);
    const invN = 1 / N;

    for (let z = 0; z < N; z += 1) {
      const w = z * invN;
      const zBase = z * N * N;
      for (let y = 0; y < N; y += 1) {
        const v = y * invN;
        const yzBase = zBase + y * N;
        for (let x = 0; x < N; x += 1) {
          const u = x * invN;
          const voxelIdx = yzBase + x;

          const pFbm =
            samplePeriodicValue3D(u, v, w, 4, val4) * 0.54 +
            samplePeriodicValue3D(u + 0.37, v + 0.19, w + 0.61, 8, val8) * 0.3 +
            samplePeriodicValue3D(u + 0.71, v + 0.43, w + 0.29, 16, val16) * 0.16;

          const w4 = trilinearSample3D(w4Grid, lowGrid, u, v, w);
          const w6 = trilinearSample3D(w6Grid, lowGrid, u, v, w);
          const w11 = trilinearSample3D(w11Grid, hiGrid, u, v, w);
          const w18 = trilinearSample3D(w18Grid, hiGrid, u, v, w);

          const worleyMacro = w4 * 0.6 + w6 * 0.4;
          const lowBound = (1.0 - worleyMacro) * 0.72;
          const perlinWorley = Math.max(
            0,
            Math.min(1, (pFbm - lowBound) / (1.0 - lowBound + 1e-4)),
          );
          const baseShape = Math.max(0, Math.min(1, perlinWorley * 0.62 + worleyMacro * 0.38));

          const outIdx = voxelIdx * 4;
          data[outIdx] = Math.round(baseShape * 255);
          data[outIdx + 1] = Math.round(w6 * 255);
          data[outIdx + 2] = Math.round(w11 * 255);
          data[outIdx + 3] = Math.round(w18 * 255);
        }
      }
    }
    cachedNoise3DBytes = data;
  }

  const tex = new THREE.Data3DTexture(data, N, N, N);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.wrapR = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createCloudDetail3DTexture(): THREE.Data3DTexture {
  const N = DETAIL_3D_SIZE;
  let data = cachedDetail3DBytes;
  if (!data) {
    const lowGrid = 32;
    const hiGrid = 48;
    const d5Grid = samplePeriodicWorley3DGrid(lowGrid, 5, buildWorleyPoints3D(5, 21013));
    const d10Grid = samplePeriodicWorley3DGrid(hiGrid, 10, buildWorleyPoints3D(10, 37199));
    const d18Grid = samplePeriodicWorley3DGrid(hiGrid, 18, buildWorleyPoints3D(18, 54881));

    const rng = mulberry32(61333);
    const val8 = new Float32Array(8 * 8 * 8);
    for (let i = 0; i < val8.length; i += 1) val8[i] = rng();
    const val16 = new Float32Array(16 * 16 * 16);
    for (let i = 0; i < val16.length; i += 1) val16[i] = rng();

    data = new Uint8Array(N * N * N * 4);
    const invN = 1 / N;
    const billows = new Float32Array(N ** 3);
    const potential = new Float32Array(N ** 3);
    for (let z = 0; z < N; z += 1) {
      const w = z * invN;
      const zBase = z * N * N;
      for (let y = 0; y < N; y += 1) {
        const v = y * invN;
        const yzBase = zBase + y * N;
        for (let x = 0; x < N; x += 1) {
          const u = x * invN;
          const i = yzBase + x;
          const r = trilinearSample3D(d5Grid, lowGrid, u, v, w);
          const g = trilinearSample3D(d10Grid, hiGrid, u, v, w);
          const b = trilinearSample3D(d18Grid, hiGrid, u, v, w);
          const wisp =
            samplePeriodicValue3D(u, v, w, 8, val8) * 0.56 +
            samplePeriodicValue3D(u, v, w, 16, val16) * 0.44;
          potential[i] = wisp;
          billows[i] = r * 0.61 + g * 0.32 + b * 0.21 + (wisp - 0.5) * 0.38;
        }
      }
    }

    const at = (x: number, y: number, z: number) =>
      potential[((z & (N - 1)) * N + (y & (N - 1))) * N + (x & (N - 1))]!;
    const byte = (v: number) => Math.round(THREE.MathUtils.clamp(v, 0, 1) * 255);
    for (let z = 0; z < N; z++) {
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
          const curlX =
            at(x, y + 1, z) -
            at(x, y - 1, z) -
            at(x + 15, y + 31, z + 8) +
            at(x + 15, y + 31, z + 6);
          const curlY =
            at(x + 34, y + 9, z + 26) -
            at(x + 34, y + 9, z + 24) -
            at(x + 1, y, z) +
            at(x - 1, y, z);
          const curlZ =
            at(x + 16, y + 31, z + 7) -
            at(x + 14, y + 31, z + 7) -
            at(x + 34, y + 10, z + 25) +
            at(x + 34, y + 8, z + 25);
          const base = ((z * N + y) * N + x) * 4;
          const warped = trilinearSample3D(
            billows,
            N,
            1 + (x + 4.8 * curlX) * invN,
            1 + (y + 4.8 * curlY) * invN,
            1 + (z + 4.8 * curlZ) * invN,
          );
          data[base] = byte(warped);
          data[base + 1] = byte(0.5 + curlX * 1.65);
          data[base + 2] = byte(0.5 + curlY * 1.65);
          data[base + 3] = byte(0.5 + curlZ * 1.65);
        }
      }
    }
    cachedDetail3DBytes = data;
  }

  const tex = new THREE.Data3DTexture(data, N, N, N);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.wrapR = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function samplePeriodicValue2D(u: number, v: number, period: number, grid: Float32Array): number {
  const fx = (((u % 1) + 1) % 1) * period;
  const fy = (((v % 1) + 1) % 1) * period;
  const x0 = Math.floor(fx) % period;
  const y0 = Math.floor(fy) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const tx = fx - Math.floor(fx);
  const ty = fy - Math.floor(fy);
  const sx = tx * tx * (3.0 - 2.0 * tx);
  const sy = ty * ty * (3.0 - 2.0 * ty);

  const c00 = grid[y0 * period + x0] ?? 0;
  const c10 = grid[y0 * period + x1] ?? 0;
  const c01 = grid[y1 * period + x0] ?? 0;
  const c11 = grid[y1 * period + x1] ?? 0;
  const c0 = c00 + (c10 - c00) * sx;
  const c1 = c01 + (c11 - c01) * sx;
  return c0 + (c1 - c0) * sy;
}

function buildPeriodicGrid2D(period: number, seed: number): Float32Array {
  const rng = mulberry32(seed);
  const grid = new Float32Array(period * period);
  for (let i = 0; i < grid.length; i += 1) {
    grid[i] = rng();
  }
  return grid;
}

export interface WeatherMapData {
  readonly texture: THREE.DataTexture;
  readonly bytes: Uint8Array;
}

export function createWeatherMapTexture(): WeatherMapData {
  const S = WEATHER_TEX_SIZE;
  const bytes = new Uint8Array(S * S * 4);

  const g2 = buildPeriodicGrid2D(2, 1777);
  const g3 = buildPeriodicGrid2D(3, 2411);
  const g4 = buildPeriodicGrid2D(4, 3011);
  const g8 = buildPeriodicGrid2D(8, 5023);
  const g16 = buildPeriodicGrid2D(16, 8017);
  const g32 = buildPeriodicGrid2D(32, 12041);
  const gTower = buildPeriodicGrid2D(5, 20021);
  const gTop = buildPeriodicGrid2D(7, 31019);

  for (let y = 0; y < S; y += 1) {
    const v = y / S;
    const rowBase = y * S;
    for (let x = 0; x < S; x += 1) {
      const u = x / S;

      const warpU =
        (samplePeriodicValue2D(u, v, 2, g2) - 0.5) * 0.15 +
        (samplePeriodicValue2D(u + 0.13, v + 0.41, 4, g4) - 0.5) * 0.095;
      const warpV =
        (samplePeriodicValue2D(u + 0.37, v + 0.19, 2, g2) - 0.5) * 0.15 +
        (samplePeriodicValue2D(u + 0.59, v + 0.07, 4, g4) - 0.5) * 0.095;
      const wu = u + warpU;
      const wv = v + warpV;

      const n2 = samplePeriodicValue2D(wu, wv, 2, g2);
      const n3 = samplePeriodicValue2D(wu + 0.23, wv + 0.61, 3, g3);
      const n4 = samplePeriodicValue2D(wu + 0.41, wv + 0.17, 4, g4);
      const n8 = samplePeriodicValue2D(wu + 0.67, wv + 0.53, 8, g8);
      const n16 = samplePeriodicValue2D(wu + 0.19, wv + 0.83, 16, g16);
      const n32 = samplePeriodicValue2D(wu + 0.73, wv + 0.37, 32, g32);

      const synopticFront = n2 * 0.52 + n3 * 0.48;
      const dryBreakMask = THREE.MathUtils.smoothstep(synopticFront, 0.26, 0.64);
      const clusterField = n4 * 0.5 + n8 * 0.34 + n16 * 0.16;

      const rawCov = clusterField * (0.38 + 0.62 * dryBreakMask) + synopticFront * 0.25;
      const cov = Math.max(0, Math.min(1, (rawCov - 0.17) / 0.54));

      const towerNoise =
        samplePeriodicValue2D(wu, wv, 5, gTower) * 0.56 +
        samplePeriodicValue2D(wu + 0.19, wv + 0.31, 16, g16) * 0.28 +
        dryBreakMask * 0.16;
      const tower = Math.max(0, Math.min(1, (towerNoise - 0.28) / 0.48));

      const topRaw =
        samplePeriodicValue2D(wu, wv, 7, gTop) * 0.42 + tower * 0.42 + dryBreakMask * 0.16;
      const topHeight = 0.24 + 0.76 * Math.pow(Math.max(0, Math.min(1, topRaw)), 1.28);

      const fineMod = 0.5 + 0.5 * (n8 * 0.32 + n16 * 0.42 + n32 * 0.26);

      const idx = (rowBase + x) * 4;
      bytes[idx] = Math.round(cov * 255);
      bytes[idx + 1] = Math.round(tower * 255);
      bytes[idx + 2] = Math.round(Math.max(0, Math.min(1, topHeight)) * 255);
      bytes[idx + 3] = Math.round(Math.max(0, Math.min(1, fineMod)) * 255);
    }
  }

  const weatherTex = new THREE.DataTexture(bytes, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  weatherTex.wrapS = THREE.RepeatWrapping;
  weatherTex.wrapT = THREE.RepeatWrapping;
  weatherTex.minFilter = THREE.LinearFilter;
  weatherTex.magFilter = THREE.LinearFilter;
  weatherTex.generateMipmaps = false;
  weatherTex.colorSpace = THREE.NoColorSpace;
  weatherTex.needsUpdate = true;

  return { texture: weatherTex, bytes };
}
