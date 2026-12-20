import {
  abs,
  attribute,
  cameraPosition,
  clamp,
  dot,
  float,
  floor,
  Fn,
  If,
  ivec2,
  length,
  max,
  min,
  mix,
  smoothstep,
  step,
  texture,
  textureLoad,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import { fbm3TSL } from './terrain-geometry';
import {
  BASE_DEM_SIZE,
  MID_DEM_SIZE,
  DETAIL_DEM_SIZE,
  CLIPMAP_HALF_CELLS,
  CLIPMAP_HOLE_HALF,
  CLIPMAP_NUM_RINGS,
  CLIPMAP_BASE_CELL,
  OCEAN_RADIUS,
  OPEN_OCEAN_BED_Y,
} from '../world-constants';

export interface TerrainShaderUniforms {
  readonly uThermalOrigin: THREE.UniformNode<'vec2'>;
  readonly uTropical: THREE.UniformNode<'float'>;
  readonly uLightningPos: THREE.UniformNode<'vec3'>;
  readonly uWaterVisible: THREE.UniformNode<'float'>;
  readonly uLandVisible: THREE.UniformNode<'float'>;
  readonly uHorizonColor: THREE.UniformNode<'color'>;
  readonly uHorizonWarmColor: THREE.UniformNode<'color'>;
  readonly uElapsed: THREE.UniformNode<'float'>;
  readonly uCamXZ: THREE.UniformNode<'vec2'>;
  readonly uSunDir: THREE.UniformNode<'vec3'>;
  readonly uSunColor: THREE.UniformNode<'color'>;
  readonly uSkyColor: THREE.UniformNode<'color'>;
  readonly uRainWetness: THREE.UniformNode<'float'>;
  readonly uOceanOffset: THREE.UniformNode<'vec2'>;
  readonly uWindStrength: THREE.UniformNode<'float'>;
  readonly uLightningFlash: THREE.UniformNode<'float'>;
  readonly uBaseBounds: THREE.UniformNode<'vec4'>;
  readonly uMidBounds: THREE.UniformNode<'vec4'>;
  readonly uDetailBounds: THREE.UniformNode<'vec4'>;
}

export interface TerrainDemSamplers {
  readonly wheelPatch: THREE.Vector3;
  readonly terrainVertex: (xz: THREE.Node<'vec2'>) => THREE.Node<'vec3'>;
  readonly computeMidWeightTSL: (xz: THREE.Node<'vec2'>) => THREE.Node<'float'>;
  readonly computeDetailWeightTSL: (xz: THREE.Node<'vec2'>) => THREE.Node<'float'>;
  readonly sampleTerrainSunTSL: (
    xz: THREE.Node<'vec2'>,
    sunDir: THREE.Node<'vec3'>,
    midWeight: THREE.Node<'float'>,
  ) => THREE.Node<'float'>;
  readonly sampleTerrainDemTSL: (xz: THREE.Node<'vec2'>) => THREE.Node<'vec4'>;
}

// The CPU grids store both endpoints. Texture UV 0 and 1 land half a sample
// outside the first and last texel centers, up to 107 m on the far ring.
function demUv(uv: THREE.Node<'vec2'>, size: number) {
  return uv.mul((size - 1) / size).add(0.5 / size);
}

export function createTerrainDemSamplers(
  baseDemTex: THREE.DataTexture,
  midDemTex: THREE.DataTexture,
  detailDemTex: THREE.DataTexture,
  uBaseBounds: THREE.UniformNode<'vec4'>,
  uMidBounds: THREE.UniformNode<'vec4'>,
  uDetailBounds: THREE.UniformNode<'vec4'>,
): TerrainDemSamplers {
  const computeMidWeightTSL = Fn(([xz]: [THREE.Node<'vec2'>]) => {
    const uvM = xz.sub(uMidBounds.xy).mul(uMidBounds.z);
    const centered = abs(uvM.sub(0.5)).mul(2.0);
    const boxDist = max(centered.x, centered.y);
    const radialDist = length(centered);
    const edgeDist = mix(boxDist, radialDist, float(0.5));
    const featherMask = smoothstep(float(0.72), float(0.98), edgeDist).oneMinus();
    return featherMask.mul(uMidBounds.w);
  });

  const computeDetailWeightTSL = Fn(([xz]: [THREE.Node<'vec2'>]) => {
    const uvD = xz.sub(uDetailBounds.xy).mul(uDetailBounds.z);
    const centered = abs(uvD.sub(0.5)).mul(2.0);
    const boxDist = max(centered.x, centered.y);
    const radialDist = length(centered);
    const edgeDist = mix(boxDist, radialDist, float(0.5));
    const featherMask = smoothstep(float(0.72), float(0.98), edgeDist).oneMinus();
    return featherMask.mul(uDetailBounds.w);
  });

  const sampleTerrainDemTSL = Fn(([xz]: [THREE.Node<'vec2'>]) => {
    const uvBaseRaw = xz.sub(uBaseBounds.xy).mul(uBaseBounds.z);
    const uvBase = clamp(uvBaseRaw, vec2(0.0005), vec2(0.9995));
    const baseCentered = abs(uvBaseRaw.sub(0.5)).mul(2.0);
    const baseBox = max(baseCentered.x, baseCentered.y);
    const baseRadial = length(baseCentered);
    const baseEdge = mix(baseBox, baseRadial, float(0.65));
    const inBase = smoothstep(float(0.76), float(0.96), baseEdge).oneMinus().mul(uBaseBounds.w);

    const baseRaw = texture(baseDemTex, demUv(uvBase, BASE_DEM_SIZE)).level(float(0));
    // Probe 4 fixed interior quadrants (zero UV-clamping dependence) so outer horizon relief
    // never extrudes 1D border rows into rays, while coastal/ocean regions stay submerged.
    const p00 = texture(baseDemTex, vec2(0.25, 0.25)).level(float(0)).x;
    const p10 = texture(baseDemTex, vec2(0.75, 0.25)).level(float(0)).x;
    const p01 = texture(baseDemTex, vec2(0.25, 0.75)).level(float(0)).x;
    const p11 = texture(baseDemTex, vec2(0.75, 0.75)).level(float(0)).x;
    const regionMinH = min(min(p00, p10), min(p01, p11));
    const inlandRegion = smoothstep(float(-12.0), float(4.0), regionMinH);
    const outerFbm = fbm3TSL(xz.mul(0.000042).add(vec2(1.9, -2.7)));
    const outerDecay = smoothstep(float(0.94), float(1.65), baseEdge).oneMinus();
    const outerShelfH = mix(float(14.0), float(18.0).add(outerFbm.mul(135.0)), outerDecay);
    const outerH = mix(
      float(OPEN_OCEAN_BED_Y),
      mix(float(OPEN_OCEAN_BED_Y), outerShelfH, inlandRegion),
      uBaseBounds.w,
    );
    const outerSample = vec4(
      outerH,
      float(0.0),
      float(0.0),
      smoothstep(float(-1), float(1), outerH),
    );
    const farSample = mix(outerSample, baseRaw, inBase);

    const wMid = computeMidWeightTSL(xz);
    const uvMid = clamp(xz.sub(uMidBounds.xy).mul(uMidBounds.z), vec2(0.0008), vec2(0.9992));
    const midSample = texture(midDemTex, demUv(uvMid, MID_DEM_SIZE)).level(float(0));
    const farMid = mix(farSample, midSample, wMid);

    const wDetail = computeDetailWeightTSL(xz);
    const uvDetail = clamp(
      xz.sub(uDetailBounds.xy).mul(uDetailBounds.z),
      vec2(0.0008),
      vec2(0.9992),
    );
    const detailSample = texture(detailDemTex, demUv(uvDetail, DETAIL_DEM_SIZE)).level(float(0));

    return mix(farMid, detailSample, wDetail);
  });

  const sampleTerrainSunTSL = Fn(
    ([xz, sunDir, midWeight]: [THREE.Node<'vec2'>, THREE.Node<'vec3'>, THREE.Node<'float'>]) => {
      // Keep the receiver and the occluders on the same grid. Comparing
      // different DEM resolutions causes false shadows along steep ridges.
      const uv = demUv(xz.sub(uMidBounds.xy).mul(uMidBounds.z), MID_DEM_SIZE).toVar();
      const receiver = max(texture(midDemTex, uv).level(float(0)).r, float(0))
        .add(5)
        .toVar();
      const horizon = float(-1).toVar();
      for (const distance of [125, 260, 510, 950, 1_600, 2_600, 4_100, 6_400]) {
        const probe = uv.add(sunDir.xz.mul(uMidBounds.z).mul(distance));
        const elevation = texture(midDemTex, probe).level(float(0)).r;
        horizon.assign(max(horizon, elevation.sub(receiver).div(distance)));
      }
      const sunlight = smoothstep(float(-0.055), float(0.055), sunDir.y.sub(horizon));
      return mix(float(1), sunlight, midWeight.mul(0.8));
    },
  );

  function filteredHeight(
    xz: THREE.Node<'vec2'>,
    bounds: THREE.UniformNode<'vec4'>,
    tex: THREE.DataTexture,
    size: number,
  ) {
    const uv = clamp(xz.sub(bounds.xy).mul(bounds.z), 0, 1).mul(size - 1);
    const cell = floor(uv);
    const f = uv.sub(cell);
    const read = (dx: number, dz: number) => textureLoad(tex, ivec2(cell).add(ivec2(dx, dz)), 0).x;
    const top = mix(read(0, 0), read(1, 0), f.x);
    const bottom = mix(read(0, 1), read(1, 1), f.x);
    return mix(top, bottom, f.y);
  }
  const patch = uniform(new THREE.Vector3());
  const terrainVertex = Fn(([xz]: [THREE.Node<'vec2'>]) => {
    const y = sampleTerrainDemTSL(xz).x.toVar();
    // Some adapters round filtered RGBA16F heights to half precision, enough
    // to leave a tire visibly above an alpine slope. Match the wheel solver
    // with full-precision interpolation at just the nearby grid vertices.
    const delta = xz.sub(patch.xy);
    const radiusSq = dot(delta, delta);
    If(radiusSq.lessThan(patch.z), () => {
      const base = filteredHeight(xz, uBaseBounds, baseDemTex, BASE_DEM_SIZE);
      const mid = filteredHeight(xz, uMidBounds, midDemTex, MID_DEM_SIZE);
      const detail = filteredHeight(xz, uDetailBounds, detailDemTex, DETAIL_DEM_SIZE);
      const coarse = mix(base, mid, computeMidWeightTSL(xz));
      const height = mix(coarse, detail, computeDetailWeightTSL(xz));
      y.assign(mix(height, y, smoothstep(24 ** 2, patch.z, radiusSq)));
    });
    const offset = xz.sub(cameraPosition.xz);
    const curvature = dot(offset, offset).div(2 * 6_371_000);
    return vec3(xz.x, max(y, float(0)).sub(curvature), xz.y);
  });

  return {
    computeMidWeightTSL,
    computeDetailWeightTSL,
    sampleTerrainDemTSL,
    sampleTerrainSunTSL,
    terrainVertex,
    wheelPatch: patch.value,
  };
}

export function createTerrainPositionNode(
  uCamXZ: THREE.UniformNode<'vec2'>,
  terrainVertex: TerrainDemSamplers['terrainVertex'],
): THREE.Node<'vec3'> {
  return Fn(() => {
    const gPos = attribute('aGridPos', 'vec2');
    const meta = attribute('aRingMeta', 'vec4');
    const cellSize = meta.x;
    const morphEnable = meta.y;
    const trimType = meta.z;

    const snap2 = cellSize.mul(2.0);
    const ringOriginX = floor(uCamXZ.x.div(snap2)).mul(snap2);
    const ringOriginZ = floor(uCamXZ.y.div(snap2)).mul(snap2);

    const innerOriginX = floor(uCamXZ.x.div(cellSize)).mul(cellSize);
    const innerOriginZ = floor(uCamXZ.y.div(cellSize)).mul(cellSize);

    const shiftX = clamp(
      floor(innerOriginX.sub(ringOriginX).div(cellSize).add(0.5)),
      float(0.0),
      float(1.0),
    );
    const shiftZ = clamp(
      floor(innerOriginZ.sub(ringOriginZ).div(cellSize).add(0.5)),
      float(0.0),
      float(1.0),
    );

    const gx = gPos.x.toVar();
    const gz = gPos.y.toVar();

    const isHorizTrim = step(float(0.5), trimType).mul(step(trimType, float(1.5)));
    const isVertTrim = step(float(1.5), trimType);

    gz.addAssign(isHorizTrim.mul(mix(float(CLIPMAP_HOLE_HALF), float(-CLIPMAP_HOLE_HALF), shiftZ)));
    gx.addAssign(isVertTrim.mul(mix(float(CLIPMAP_HOLE_HALF), float(-CLIPMAP_HOLE_HALF), shiftX)));
    gz.addAssign(isVertTrim.mul(shiftZ));

    const edgeDist = max(abs(gx), abs(gz));
    const morph = smoothstep(
      float(CLIPMAP_HALF_CELLS * 0.72),
      float(CLIPMAP_HALF_CELLS),
      edgeDist,
    ).mul(morphEnable);

    const oddX = abs(gx.sub(floor(gx.mul(0.5)).mul(2.0)));
    const oddZ = abs(gz.sub(floor(gz.mul(0.5)).mul(2.0)));
    const morphedGX = gx.sub(oddX.mul(morph));
    const morphedGZ = gz.sub(oddZ.mul(morph));

    // Expand only the outer skirt beyond the imagery, leaving the inner stitching intact.
    const outerRadius = CLIPMAP_HALF_CELLS * CLIPMAP_BASE_CELL * 2 ** (CLIPMAP_NUM_RINGS - 1);
    const extension = smoothstep(float(0.76), float(1), edgeDist.div(CLIPMAP_HALF_CELLS))
      .mul(morphEnable.oneMinus())
      .mul(step(float(CLIPMAP_NUM_RINGS - 1), meta.w));
    const scale = cellSize.mul(mix(float(1), float(OCEAN_RADIUS / outerRadius), extension));
    const wx = ringOriginX.add(morphedGX.mul(scale));
    const wz = ringOriginZ.add(morphedGZ.mul(scale));
    return terrainVertex(vec2(wx, wz));
  })();
}
