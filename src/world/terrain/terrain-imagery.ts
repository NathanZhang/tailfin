import {
  abs,
  clamp,
  color,
  dFdx,
  dFdy,
  dot,
  float,
  length,
  max,
  mix,
  smoothstep,
  texture,
  vec2,
  vec3,
} from 'three/tsl';
import type * as THREE from 'three/webgpu';
import type { TerrainDemSamplers, TerrainShaderUniforms } from './terrain-dem-sampler';
import { fbm3TSL, vnoise2TSL } from './terrain-geometry';
import { BASE_COLOR_SIZE, DETAIL_COLOR_SIZE, MID_COLOR_SIZE } from '../world-constants';

export interface TerrainImagery {
  uniforms: TerrainShaderUniforms;
  samplers: TerrainDemSamplers;
  baseColorTex: THREE.CanvasTexture;
  midColorTex: THREE.CanvasTexture;
  detailColorTex: THREE.CanvasTexture;
}

function sampleColorRing(
  tex: THREE.CanvasTexture,
  uv: THREE.Node<'vec2'>,
  texSize: number,
  lumaWeights: THREE.Node<'vec3'>,
) {
  const dx = dFdx(uv).mul(0.84).toVar();
  const dy = dFdy(uv).mul(0.84).toVar();
  const radius = clamp(
    max(abs(dx), abs(dy)).mul(1.15),
    vec2(1.2 / texSize),
    vec2(6 / texSize),
  ).toVar();
  const offsetX = vec2(radius.x, 0);
  const offsetY = vec2(0, radius.y);
  const sample = (at: THREE.Node<'vec2'>) => texture(tex, at).grad(dx, dy).rgb.toVar();
  const center = sample(uv);
  const tapN = sample(uv.sub(offsetY));
  const tapS = sample(uv.add(offsetY));
  const tapE = sample(uv.add(offsetX));
  const tapW = sample(uv.sub(offsetX));
  const avg4 = tapN.add(tapS).add(tapE).add(tapW).mul(0.25);
  const gradX = dot(tapE.sub(tapW), lumaWeights);
  const gradZ = dot(tapS.sub(tapN), lumaWeights);
  const luma = dot(center, lumaWeights);
  const contrast = luma.sub(dot(avg4, lumaWeights)).div(luma.add(0.028));
  const detail = clamp(contrast.mul(0.61), float(-0.16), float(0.24));
  return { center, detail, gradX, gradZ };
}

export function sampleTerrainImagery(
  params: TerrainImagery,
  xz: THREE.Node<'vec2'>,
  camDist: THREE.Node<'float'>,
) {
  const {
    uniforms: { uBaseBounds, uMidBounds, uDetailBounds },
    samplers: { computeMidWeightTSL, computeDetailWeightTSL },
    baseColorTex,
    midColorTex,
    detailColorTex,
  } = params;
  const uvBaseRaw = xz.sub(uBaseBounds.xy).mul(uBaseBounds.z);
  const uvBase = clamp(uvBaseRaw, vec2(0.0005), vec2(0.9995));
  const baseCentered = abs(uvBaseRaw.sub(0.5)).mul(2.0);
  const baseBox = max(baseCentered.x, baseCentered.y);
  const baseRadial = length(baseCentered);
  const baseEdge = mix(baseBox, baseRadial, float(0.65));
  const inBaseColor = smoothstep(float(0.76), float(0.96), baseEdge).oneMinus().mul(uBaseBounds.w);
  const uvMid = clamp(xz.sub(uMidBounds.xy).mul(uMidBounds.z), vec2(0.0008), vec2(0.9992));
  const uvDetail = clamp(xz.sub(uDetailBounds.xy).mul(uDetailBounds.z), vec2(0.0008), vec2(0.9992));
  const wMid = computeMidWeightTSL(xz).toVar();
  const wDetail = computeDetailWeightTSL(xz).toVar();

  const lumaWeights = vec3(0.2126, 0.7152, 0.0722);
  const bRing = sampleColorRing(baseColorTex, uvBase, BASE_COLOR_SIZE, lumaWeights);
  const mRing = sampleColorRing(midColorTex, uvMid, MID_COLOR_SIZE, lumaWeights);
  const dRing = sampleColorRing(detailColorTex, uvDetail, DETAIL_COLOR_SIZE, lumaWeights);

  const detailSharpFade = smoothstep(float(16_000.0), float(48_000.0), camDist).oneMinus();
  const midSharpFade = smoothstep(float(24_000.0), float(78_000.0), camDist).oneMinus();
  const farSharpFade = smoothstep(float(42_000.0), float(115_000.0), camDist).oneMinus();
  const detailSharp = dRing.center.mul(dRing.detail.mul(detailSharpFade).add(1));
  const midSharp = mRing.center.mul(mRing.detail.mul(midSharpFade).mul(0.9).add(1));
  const farSharp = bRing.center.mul(bRing.detail.mul(farSharpFade).mul(0.6).add(1));

  const regionalTint = texture(baseColorTex, vec2(0.5, 0.5)).level(float(8.0)).rgb;
  const outerFbm = fbm3TSL(xz.mul(0.00008).add(vec2(4.2, -3.1)));
  const outerDetail = vnoise2TSL(xz.mul(0.00024).add(vec2(-7.5, 5.8)));
  const outerLandColor = mix(regionalTint, color('#5d6258'), float(0.28)).mul(
    mix(float(0.84), float(1.16), outerFbm.mul(0.7).add(outerDetail.mul(0.3))),
  );
  const bCenter = mix(outerLandColor, farSharp, inBaseColor);

  const farMidColor = mix(bCenter, midSharp, wMid);
  const sharpBlended = mix(farMidColor, detailSharp, wDetail);
  const rawSat = clamp(sharpBlended.mul(vec3(1.07, 1.035, 1.02)), vec3(0.0), vec3(1.0)).toVar();

  const gradWeight = clamp(
    max(wDetail, max(wMid, float(0.45).mul(inBaseColor))),
    float(0.0),
    float(1.0),
  );
  const farMidGradX = mix(bRing.gradX.mul(0.65).mul(inBaseColor), mRing.gradX.mul(0.82), wMid);
  const farMidGradZ = mix(bRing.gradZ.mul(0.65).mul(inBaseColor), mRing.gradZ.mul(0.82), wMid);
  const satGradX = clamp(
    mix(farMidGradX, dRing.gradX, wDetail).mul(gradWeight),
    float(-0.26),
    float(0.26),
  );
  const satGradZ = clamp(
    mix(farMidGradZ, dRing.gradZ, wDetail).mul(gradWeight),
    float(-0.26),
    float(0.26),
  );

  const saturation = mix(float(0.26), float(0.12), params.uniforms.uTropical);
  const satAlbedo = mix(rawSat, vec3(dot(rawSat, lumaWeights)), saturation).toVar();
  const footprint = max(length(dFdx(xz)), length(dFdy(xz))).toVar();
  const reference = bRing.center;

  return {
    rawSat,
    satAlbedo,
    satGradX,
    satGradZ,
    reference,
    footprint,
    inBaseColor,
    uvMid,
    wMid,
    lumaWeights,
  };
}
