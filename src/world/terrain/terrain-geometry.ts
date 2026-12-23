import { dot, float, floor, Fn, fract, mix, vec2, vec3 } from 'three/tsl';
import * as THREE from 'three/webgpu';
import {
  CLIPMAP_BASE_CELL,
  CLIPMAP_HALF_CELLS,
  CLIPMAP_HOLE_HALF,
  CLIPMAP_NUM_RINGS,
} from '../world-constants';

export const hash21TSL = Fn(([p]: [THREE.Node<'vec2'>]) => {
  const wx = p.x.sub(floor(p.x.div(512.0)).mul(512.0));
  const wz = p.y.sub(floor(p.y.div(512.0)).mul(512.0));
  const p3 = vec3(fract(wx.mul(0.1031)), fract(wz.mul(0.1031)), fract(wx.mul(0.1031))).toVar();
  const d = dot(p3, vec3(p3.y, p3.z, p3.x).add(33.33));
  p3.addAssign(d);
  return fract(p3.x.add(p3.y).mul(p3.z));
});

export const vnoise2TSL = Fn(([p]: [THREE.Node<'vec2'>]) => {
  const i = floor(p).toVar();
  const f = fract(p).toVar();
  const u = f
    .mul(f)
    .mul(f)
    .mul(f.mul(f.mul(6.0).sub(15.0)).add(10.0))
    .toVar();
  const a = hash21TSL(i);
  const b = hash21TSL(i.add(vec2(1.0, 0.0)));
  const c = hash21TSL(i.add(vec2(0.0, 1.0)));
  const d = hash21TSL(i.add(vec2(1.0, 1.0)));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
});

export const fbm3TSL = Fn(([pIn]: [THREE.Node<'vec2'>]) => {
  const p = pIn.toVar();
  const sum = float(0.0).toVar();
  let amp = 0.54;
  let norm = 0.0;
  for (let i = 0; i < 3; i++) {
    sum.addAssign(vnoise2TSL(p).mul(amp));
    norm += amp;
    const nx = p.x.mul(1.6).sub(p.y.mul(1.2)).add(13.7);
    const nz = p.x.mul(1.2).add(p.y.mul(1.6)).sub(9.3);
    p.assign(vec2(nx, nz));
    amp *= 0.48;
  }
  return sum.div(norm);
});

export function createClipmapGeometry(): THREE.BufferGeometry {
  const H = CLIPMAP_HALF_CELLS;
  const HOLE = CLIPMAP_HOLE_HALF;
  const stride = 2 * H + 1;
  const vertexIndices = new Int32Array(stride * stride);
  const outerRings = CLIPMAP_NUM_RINGS - 1;
  const quads = 4 * (H * H * CLIPMAP_NUM_RINGS - HOLE * HOLE * outerRings);
  const trimVertices = 2 * (2 * HOLE + 2) + 2 * (2 * HOLE + 1);
  const capacity =
    stride * stride * CLIPMAP_NUM_RINGS + (trimVertices - 4 * HOLE * HOLE) * outerRings;
  const positions = new Float32Array(3 * capacity);
  const gridCoords = new Float32Array(2 * capacity);
  const ringMeta = new Float32Array(4 * capacity);
  const indices = new Uint32Array(6 * quads);
  let vertexCount = 0;
  let indexCount = 0;

  const vertex = (
    x: number,
    z: number,
    cellSize: number,
    morphEnable: number,
    trimType: number,
    level: number,
  ): number => {
    const key = (z + H) * stride + x + H;
    const existing = vertexIndices[key]!;
    if (existing >= 0) return existing;
    positions[3 * vertexCount] = x * cellSize;
    positions[3 * vertexCount + 2] = z * cellSize;
    gridCoords[2 * vertexCount] = x;
    gridCoords[2 * vertexCount + 1] = z;
    ringMeta[4 * vertexCount] = cellSize;
    ringMeta[4 * vertexCount + 1] = morphEnable;
    ringMeta[4 * vertexCount + 2] = trimType;
    ringMeta[4 * vertexCount + 3] = level;
    vertexIndices[key] = vertexCount;
    return vertexCount++;
  };

  const pushQuad = (
    gx: number,
    gz: number,
    cellSize: number,
    morphEnable: number,
    trimType: number,
    level: number,
  ): void => {
    const a = vertex(gx, gz, cellSize, morphEnable, trimType, level);
    const b = vertex(gx + 1, gz, cellSize, morphEnable, trimType, level);
    const c = vertex(gx, gz + 1, cellSize, morphEnable, trimType, level);
    const d = vertex(gx + 1, gz + 1, cellSize, morphEnable, trimType, level);
    indices[indexCount++] = a;
    indices[indexCount++] = c;
    indices[indexCount++] = d;
    indices[indexCount++] = a;
    indices[indexCount++] = d;
    indices[indexCount++] = b;
  };

  for (let level = 0; level < CLIPMAP_NUM_RINGS; level++) {
    vertexIndices.fill(-1);
    const cellSize = CLIPMAP_BASE_CELL * 2 ** level;
    const morphEnable = level < CLIPMAP_NUM_RINGS - 1 ? 1.0 : 0.0;

    if (level === 0) {
      for (let iz = -H; iz < H; iz++) {
        for (let ix = -H; ix < H; ix++) {
          pushQuad(ix, iz, cellSize, morphEnable, 0.0, level);
        }
      }
    } else {
      for (let iz = -H; iz < H; iz++) {
        for (let ix = -H; ix < H; ix++) {
          if (ix >= -HOLE && ix <= HOLE && iz >= -HOLE && iz <= HOLE) {
            continue;
          }
          pushQuad(ix, iz, cellSize, morphEnable, 0.0, level);
        }
      }
      vertexIndices.fill(-1);
      for (let ix = -HOLE; ix <= HOLE; ix++) {
        pushQuad(ix, 0, cellSize, 0.0, 1.0, level);
      }
      vertexIndices.fill(-1);
      for (let iz = -HOLE; iz < HOLE; iz++) {
        pushQuad(0, iz, cellSize, 0.0, 2.0, level);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aGridPos', new THREE.BufferAttribute(gridCoords, 2));
  geometry.setAttribute('aRingMeta', new THREE.BufferAttribute(ringMeta, 4));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1000, 0), 350_000);
  return geometry;
}
