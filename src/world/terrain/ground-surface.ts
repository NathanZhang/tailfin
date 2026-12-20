import { DataUtils, MathUtils, type DataTexture, type Vector4 } from 'three/webgpu';
import type { AtlasStreamerHandle } from '../streaming/atlas-streamer';
import { CLIPMAP_BASE_CELL } from '../world-constants';
import type { TerrainShaderUniforms } from './terrain-dem-sampler';

type Height = (x: number, z: number) => number;

// Match the innermost clipmap's a-c-d / a-d-b triangles at the wheels.
// Interpolating the source DEM at the aircraft origin misses both the
// triangle edges and the half-float rounding of the uploaded heights.
function sampleGroundTriangle(x: number, z: number, vertex: Height) {
  const cell = CLIPMAP_BASE_CELL;
  const x0 = Math.floor(x / cell) * cell;
  const z0 = Math.floor(z / cell) * cell;
  const u = (x - x0) / cell;
  const v = (z - z0) / cell;
  const a = vertex(x0, z0);
  const d = vertex(x0 + cell, z0 + cell);
  if (v > u) return a * (1 - v) + vertex(x0, z0 + cell) * (v - u) + d * u;
  return a * (1 - u) + vertex(x0 + cell, z0) * (u - v) + d * v;
}

function heightSampler(texture: DataTexture, bounds: Vector4, coarser: Height): Height {
  const data = texture.image.data as Uint16Array;
  const size = texture.image.width;
  const texel = (index: number) => DataUtils.fromHalfFloat(data[4 * index]!);
  return (x, z) => {
    if (!bounds.w) return coarser(x, z);
    const u = (x - bounds.x) * bounds.z;
    const v = (z - bounds.y) * bounds.z;
    const dx = Math.abs(u * 2 - 1);
    const dz = Math.abs(v * 2 - 1);
    const edge = (Math.max(dx, dz) + Math.hypot(dx, dz)) / 2;
    const weight = 1 - MathUtils.smoothstep(edge, 0.72, 0.98);
    if (!weight) return coarser(x, z);
    const fx = u * (size - 1);
    const fz = v * (size - 1);
    const index = Math.floor(fz) * size + Math.floor(fx);
    const tx = fx - Math.floor(fx);
    const top = MathUtils.lerp(texel(index), texel(index + 1), tx);
    const bottom = MathUtils.lerp(texel(index + size), texel(index + size + 1), tx);
    const height = MathUtils.lerp(top, bottom, fz - Math.floor(fz));
    return weight === 1 ? height : MathUtils.lerp(coarser(x, z), height, weight);
  };
}

export function createGroundSampler(
  atlas: Pick<AtlasStreamerHandle, 'baseDemTex' | 'midDemTex' | 'detailDemTex' | 'sampleElevation'>,
  uniforms: Pick<TerrainShaderUniforms, 'uBaseBounds' | 'uMidBounds' | 'uDetailBounds'>,
): Height {
  const far = heightSampler(atlas.baseDemTex, uniforms.uBaseBounds.value, atlas.sampleElevation);
  const mid = heightSampler(atlas.midDemTex, uniforms.uMidBounds.value, far);
  const detail = heightSampler(atlas.detailDemTex, uniforms.uDetailBounds.value, mid);
  const vertex: Height = (x, z) => Math.max(0, detail(x, z));
  return (x, z) => sampleGroundTriangle(x, z, vertex);
}
