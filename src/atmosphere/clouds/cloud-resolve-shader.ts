import {
  abs,
  clamp,
  dot,
  exp,
  float,
  floor,
  Fn,
  getViewPosition,
  If,
  log2,
  luminance,
  max,
  min,
  mix,
  normalize,
  outputStruct,
  sqrt,
  property,
  screenUV,
  smoothstep,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type * as THREE from 'three/webgpu';
import { cloudDisplacement } from './cloud-motion';
import {
  EARTH_CURVATURE_FACTOR,
  MAX_CLOUD_DIST,
  WEATHER_WORLD_SPAN,
  type AtmosphereUniforms,
} from '../atmosphere-uniforms';
import { cloudDepth } from './cloud-depth';
import { cloudRowPhase } from './cloud-sampling';

const rgbToYCoCg = (c: THREE.Node<'vec3'>) =>
  vec3(
    dot(c, vec3(0.25, 0.5, 0.25)),
    dot(c, vec3(0.5, 0.0, -0.5)),
    dot(c, vec3(-0.25, 0.5, -0.25)),
  );

const ycocgToRGB = (c: THREE.Node<'vec3'>) =>
  vec3(c.x.add(c.y).sub(c.z), c.x.add(c.z), c.x.sub(c.y).sub(c.z));

const clipHistoryToAABB = Fn(
  ([history, boxMin, boxMax]: [THREE.Node<'vec3'>, THREE.Node<'vec3'>, THREE.Node<'vec3'>]) => {
    const center = boxMax.add(boxMin).mul(0.5);
    const extents = boxMax.sub(boxMin).mul(0.5).add(1e-6);
    const offset = history.sub(center);
    const unit = abs(offset.div(extents));
    const maxAxis = max(unit.x, max(unit.y, unit.z));
    return maxAxis.greaterThan(1.0).select(center.add(offset.div(maxAxis)), history);
  },
);

export function buildCloudResolveMaterial(
  resolveMaterial: THREE.NodeMaterial,
  sharedContext: THREE.NodeMaterial['contextNode'],
  u: AtmosphereUniforms,
  rawCloudTexNode: THREE.TextureNode,
  rawMetaTexNode: THREE.TextureNode,
  prevAccumTexNode: THREE.TextureNode,
  prevDistanceTexNode: THREE.TextureNode,
  sceneDepthNode: THREE.Node<'float'>,
): void {
  const history = Fn(([uv]: [THREE.Node<'vec2'>]) => {
    const p = uv.mul(u.uResolveResolution);
    const corner = floor(p.sub(0.5)).add(0.5);
    const f = p.sub(corner).toConst();
    const w0 = f.mul(-0.5).mul(f.oneMinus()).mul(f.oneMinus());
    const w3 = f.mul(f).mul(-0.5).mul(f.oneMinus());
    const w12 = w0.add(w3).oneMinus().toConst();
    const w2 = f.mul(f.mul(f.mul(-1.5).add(2)).add(0.5));
    const center = corner.add(w2.div(w12)).toConst();
    const sample = (xy: THREE.Node<'vec2'>) =>
      prevAccumTexNode.sample(xy.div(u.uResolveResolution)).level(float(0));
    const wc = w12.x.mul(w12.y);
    const neighbors = sample(vec2(corner.x.sub(1), center.y))
      .mul(w0.x.mul(w12.y))
      .add(sample(vec2(corner.x.add(2), center.y)).mul(w3.x.mul(w12.y)))
      .add(sample(vec2(center.x, corner.y.sub(1))).mul(w0.y.mul(w12.x)))
      .add(sample(vec2(center.x, corner.y.add(2))).mul(w3.y.mul(w12.x)));
    return max(vec4(0), sample(center).mul(wc).add(neighbors).div(w12.x.add(w12.y).sub(wc)));
  });

  const logRange = Math.log2(MAX_CLOUD_DIST + 1);
  const logDistance = property('vec2');
  const resolveFn = Fn(() => {
    const uvCoord = screenUV.toConst();
    const invRes = u.uCloudInvResolution.toConst();

    const rawPixel = uvCoord.mul(u.uCloudResolution).sub(u.uCloudSubpixel).toConst();
    const center = floor(rawPixel).add(0.5).toConst();
    const depth = float(sceneDepthNode).toConst();
    const view = getViewPosition(uvCoord, depth, u.uCamProjInv).toConst();
    const { logDepth: centerLogDist } = cloudDepth(u, depth, view);
    const temporalReady = u.uHistoryValid.mul(float(1).sub(u.uMotionFactor.mul(0.6)));
    const interlace = u.uCloudStridePhase.x.sub(1).toConst();
    const sharpness = mix(
      float(0.88),
      float(2.18).sub(interlace.mul(0.22)),
      temporalReady,
    ).toConst();

    const karisScale = (rgb: THREE.Node<'vec3'>) =>
      float(1.0).div(luminance(rgb).mul(0.35).add(1.0));
    const invKarisRGB = (scaled: THREE.Node<'vec3'>) =>
      scaled.div(max(float(0.05), float(1.0).sub(luminance(scaled).mul(0.35))));
    const m1 = vec3(0).toVar();
    const m2 = vec3(0).toVar();
    const minT = float(1).toVar();
    const maxT = float(0).toVar();
    const minLogD = centerLogDist.toVar();
    const maxLogD = centerLogDist.toVar();
    const spatialAccum = vec4(0).toVar();
    const spatialWeight = float(0).toVar();
    const hitKmAccum = float(0).toVar();
    const hitKmWeight = float(0).toVar();
    const validWeight = float(0).toVar();

    const offsets: readonly (readonly [number, number])[] = [
      [-1, -1],
      [0, -1],
      [1, -1],
      [-1, 0],
      [0, 0],
      [1, 0],
      [-1, 1],
      [0, 1],
      [1, 1],
    ];

    const spacing = u.uCloudStridePhase.x;
    const rows = [-1, 0, 1].map((oy) => {
      const row = clamp(center.y.add(oy), float(0.5), u.uCloudResolution.y.sub(0.5)).toConst();
      const phase = cloudRowPhase(u, row).toConst();
      const cell = floor(rawPixel.x.sub(0.5).sub(phase).div(spacing).add(0.5)).toConst();
      const last = floor(u.uCloudResolution.x.sub(1).sub(phase).div(spacing)).toConst();
      return { row, phase, cell, last };
    });
    for (const [ox, oy] of offsets) {
      const { row, phase, cell, last } = rows[oy + 1]!;
      const col = clamp(cell.add(ox), float(0), last).toConst();
      const tapCenter = vec2(col.mul(spacing).add(phase).add(0.5), row).toConst();
      const tapUV = vec2(col.add(0.5), row).mul(invRes).toConst();
      const tap = rawCloudTexNode.sample(tapUV).level(float(0)).toConst();
      const tapMeta = rawMetaTexNode.sample(tapUV).level(float(0)).toConst();
      const tapLogD = tapMeta.y;
      const diff = abs(centerLogDist.sub(tapLogD)).toConst();
      const depthSim = exp(diff.mul(-4.6)).toConst();
      const valid = smoothstep(float(0.3), float(1.3), diff).oneMinus().toConst();
      const offset = tapCenter.sub(rawPixel);
      const radiusSq = dot(offset, offset).toConst();
      const w = depthSim.mul(exp(sharpness.mul(radiusSq).negate()));
      spatialAccum.addAssign(tap.mul(w));
      spatialWeight.addAssign(w);
      const wHit = depthSim.mul(tap.a.oneMinus().add(0.035)).div(radiusSq.add(0.54));
      hitKmAccum.addAssign(tapMeta.x.mul(wHit));
      hitKmWeight.addAssign(wHit);
      const tapY = rgbToYCoCg(tap.rgb.mul(karisScale(tap.rgb))).toConst();
      m1.addAssign(tapY.mul(valid));
      m2.addAssign(tapY.mul(tapY).mul(valid));
      validWeight.addAssign(valid);
      minT.assign(min(minT, valid.greaterThan(0.05).select(tap.a, float(1))));
      maxT.assign(max(maxT, valid.greaterThan(0.05).select(tap.a, float(0))));
      minLogD.assign(min(minLogD, tapLogD));
      maxLogD.assign(max(maxLogD, tapLogD));
    }

    const hitDistM = hitKmAccum
      .div(max(hitKmWeight, float(0.0001)))
      .mul(1000)
      .toConst();
    const logHit = log2(hitDistM.add(1)).toConst();
    logDistance.assign(vec2(centerLogDist, logHit).div(logRange));
    const count = max(validWeight, float(0.001)).toConst();
    const meanY = m1.div(count).toConst();
    const varY = max(vec3(0), m2.div(count).sub(meanY.mul(meanY))).toConst();
    const denoisedCurr = spatialWeight
      .greaterThan(0.00008)
      .select(spatialAccum.div(max(spatialWeight, float(0.00008))), vec4(0, 0, 0, 1))
      .toConst();

    const result = denoisedCurr.toVar();

    If(validWeight.greaterThan(0.85).and(u.uHistoryValid.greaterThan(0.5)), () => {
      const viewPosMid = getViewPosition(uvCoord, float(0.5), u.uCamProjInv).toConst();
      const rdView = normalize(viewPosMid).toConst();
      const rdWorld = normalize(u.uCamWorld.mul(vec4(rdView, float(0.0))).xyz).toConst();
      const delta = rdWorld.mul(hitDistM).toConst();
      const world = u.uCameraPos.add(delta).toConst();
      const wind = u.uWindOffset.mul(WEATHER_WORLD_SPAN);
      const curved = dot(delta.xz, delta.xz).mul(EARTH_CURVATURE_FACTOR);
      const weather = world.add(vec3(wind.x, curved, wind.y)).toConst();
      const deformation = cloudDisplacement(u, weather, u.uCloudFlowStep);
      const worldCloudPos = world
        .add(deformation)
        .add(vec3(u.uWindAdvectStep.x, 0, u.uWindAdvectStep.y))
        .toConst();

      const prevClip = u.uPrevViewProj.mul(vec4(worldCloudPos, float(1.0))).toConst();
      const validClipW = prevClip.w.greaterThan(0.0001);
      const ndcXY = prevClip.xy.div(max(abs(prevClip.w), float(0.0001)));
      const prevUV = vec2(ndcXY.x.mul(0.5).add(0.5), float(0.5).sub(ndcXY.y.mul(0.5))).toConst();

      const inBounds = validClipW
        .and(prevUV.x.greaterThan(0))
        .and(prevUV.x.lessThan(1))
        .and(prevUV.y.greaterThan(0))
        .and(prevUV.y.lessThan(1));

      If(inBounds, () => {
        const stdY = sqrt(varY.add(1e-7)).toConst();

        const depthEdgeSpan = maxLogD.sub(minLogD).toConst();
        const depths = prevDistanceTexNode.sample(prevUV).gather(0).mul(logRange).toConst();
        const errors = abs(depths.sub(centerLogDist)).toConst();
        const mismatch = max(max(errors.x, errors.y), max(errors.z, errors.w));
        const disoccluded = smoothstep(float(0.13), float(0.49), mismatch).toConst();
        const isFgDepthEdge = smoothstep(float(0.23), float(0.85), depthEdgeSpan).toConst();

        const flashRelax = clamp(
          max(u.uLightningIntensity, u.uStrobePulse.mul(u.uLocalInCloud)),
          float(0.0),
          float(1.0),
        );
        const gamma = mix(
          float(1.88).add(interlace.mul(0.206)),
          float(0.75),
          max(isFgDepthEdge, flashRelax.mul(0.55)),
        ).toConst();
        const boxMinY = meanY.sub(stdY.mul(gamma)).toConst();
        const boxMaxY = meanY.add(stdY.mul(gamma)).toConst();

        const prev = history(prevUV).toConst();
        const prevKS = karisScale(prev.rgb).toConst();
        const prevY = rgbToYCoCg(prev.rgb.mul(prevKS)).toConst();
        const clippedY = clipHistoryToAABB(prevY, boxMinY, boxMaxY).toConst();
        const clippedRGB = max(vec3(0.0), invKarisRGB(ycocgToRGB(clippedY))).toConst();
        const tSlack = float(0.015).mul(float(1.0).sub(isFgDepthEdge));
        const clippedT = clamp(
          prev.a,
          max(float(0.0), minT.sub(tSlack)),
          min(float(1.0), maxT.add(tSlack)),
        ).toConst();

        const priorHit = prevDistanceTexNode.sample(prevUV).level(float(0)).g.mul(logRange);
        const layerChange = smoothstep(float(0.35), float(1.7), abs(priorHit.sub(logHit)));
        const opacityChange = smoothstep(float(0.09), float(0.55), abs(prev.a.sub(denoisedCurr.a)));
        const lightChange = smoothstep(float(0.075), float(0.37), abs(prevY.x.sub(meanY.x)));
        const reactive = layerChange.mul(max(opacityChange, lightChange)).toConst();
        const imcLiveMotion = u.uLocalInCloud.mul(0.18);
        const pixelDelta = center.sub(rawPixel);
        const confidence = smoothstep(float(0.02), float(0.42), dot(pixelDelta, pixelDelta));
        const baseAlpha = mix(
          mix(
            confidence.mul(0.061).add(0.882),
            smoothstep(float(0.5), float(1.04), spatialWeight).mul(-0.092).add(0.979),
            interlace,
          ),
          float(0.79).add(interlace.mul(0.038)),
          max(u.uMotionFactor, imcLiveMotion),
        );
        const edgeAlpha = baseAlpha.mul(mix(float(1.0), float(0.26), isFgDepthEdge));
        const temporalAlpha = edgeAlpha
          .mul(disoccluded.oneMinus())
          .mul(reactive.mul(0.72).oneMinus())
          .mul(flashRelax.mul(0.41).oneMinus())
          .toConst();

        result.assign(
          vec4(
            mix(denoisedCurr.rgb, clippedRGB, temporalAlpha),
            mix(denoisedCurr.a, clippedT, temporalAlpha),
          ),
        );
      });
    });

    return result;
  });

  resolveMaterial.contextNode = sharedContext;
  resolveMaterial.fragmentNode = outputStruct(resolveFn(), logDistance);
  resolveMaterial.needsUpdate = true;
}
