import {
  abs,
  Break,
  Continue,
  clamp,
  dot,
  exp,
  float,
  Fn,
  fract,
  getViewPosition,
  If,
  isBackgroundDepth,
  length,
  log2,
  Loop,
  max,
  min,
  mix,
  normalize,
  outputStruct,
  pow,
  property,
  screenCoordinate,
  screenUV,
  smoothstep,
  sqrt,
  vec2,
  texture3DLevel,
  textureLevel,
  vec3,
  vec4,
} from 'three/tsl';
import type * as THREE from 'three/webgpu';
import {
  EARTH_CURVATURE_FACTOR,
  MARCH_ITERS,
  MAX_CLOUD_DIST,
  type AtmosphereUniforms,
  type SkyRadianceEvalFn,
} from '../atmosphere-uniforms';
import { cloudPhase, cloudRadiance, createCloudOptics, sampleImc } from './cloud-scattering';
import { createCloudShafts } from './cloud-shafts';
import type { CloudVolume } from './cloud-volume';

type Scalar = THREE.Node<'float'>;

// Intersect the same local paraboloid as CloudVolume.toWeather. At a grazing
// angle the difference from a plane can exceed a kilometre. Rationalise each
// near root to keep the quadratic stable on nearly vertical rays.
const intersectLayer = Fn(([y, dy, bottom, top]: [Scalar, Scalar, Scalar, Scalar]) => {
  const a = dy.mul(dy).oneMinus().mul(EARTH_CURVATURE_FACTOR).toConst();
  const disc = (level: Scalar) => dy.mul(dy).add(a.mul(4).mul(level.sub(y)));
  const upperD = disc(top).toConst();
  const lowerD = disc(bottom).toConst();
  const upper = sqrt(max(upperD, float(0))).toConst();
  const lower = sqrt(max(lowerD, float(0))).toConst();
  const descending = dy.lessThan(0);
  const above = y.greaterThan(top);
  const below = y.lessThan(bottom);
  const eps = float(1e-9);
  const entryTop = y
    .sub(top)
    .mul(2)
    .div(max(eps, upper.sub(dy)));
  const entryBottom = bottom
    .sub(y)
    .mul(2)
    .div(max(eps, lower.add(dy)));
  const entry = above.select(entryTop, below.select(entryBottom, float(3.6)));
  const exitTop = descending.select(
    upper.sub(dy).div(max(eps, a.mul(2))),
    top
      .sub(y)
      .mul(2)
      .div(max(eps, upper.add(dy))),
  );
  const hitsBase = descending.and(y.greaterThanEqual(bottom)).and(lowerD.greaterThan(0));
  const exitBase = y
    .sub(bottom)
    .mul(2)
    .div(max(eps, lower.sub(dy)));
  const end = hitsBase.select(exitBase, exitTop);
  const valid = upperD.greaterThan(0).and(above.not().or(descending));
  return vec2(
    min(entry, float(MAX_CLOUD_DIST)),
    valid.select(min(end, float(MAX_CLOUD_DIST)), float(0)),
  );
});

export function buildCloudRaymarchMaterial(
  rawMaterial: THREE.NodeMaterial,
  sharedContext: THREE.NodeMaterial['contextNode'],
  u: AtmosphereUniforms,
  sceneDepthNode: THREE.TextureNode,
  evalSkyRadiance: SkyRadianceEvalFn,
  samplingTexture: THREE.DataTexture,
  volume: CloudVolume,
): void {
  const { moisture, localLight } = createCloudOptics(u, volume);
  const shafts = createCloudShafts(u, volume);

  const lightningScatter = Fn(([pos]: [THREE.Node<'vec3'>]) => {
    const glow = vec3(0.0).toVar();
    If(u.uLightningIntensity.greaterThan(0.001), () => {
      const delta = pos.sub(u.uLightningPos).mul(0.001).toConst();
      const line = u.uLightningAxis;
      const closest = line.mul(clamp(dot(delta, line), -2.7, 5.5));
      const offset = delta.sub(closest);
      const separation = dot(offset, offset).toConst();
      const alignment = max(
        0,
        dot(normalize(pos.sub(u.uCameraPos)), normalize(u.uLightningPos.sub(u.uCameraPos))),
      );
      const ambient = exp(dot(delta, delta).mul(-0.0124)).mul(0.13);
      const hot = exp(separation.mul(-0.325)).mul(0.76);
      const local = exp(separation.mul(-0.048)).mul(0.42);
      const light = ambient.add(hot).add(local);
      const diffused = pow(alignment, float(17)).mul(0.16).add(0.039);
      glow.assign(
        vec3(1.13, 1.38, 2.61)
          .mul(mix(light, diffused, u.uImcCoreStrength))
          .mul(u.uLightningIntensity),
      );
    });
    return glow;
  });

  const outCloud = property('vec4');
  const outMeta = property('vec4');

  const rawRaymarchFn = Fn(() => {
    const uvCoord = screenUV.add(u.uCloudSubpixel.mul(u.uCloudInvResolution)).toConst();
    const depthVal = float(sceneDepthNode.sample(uvCoord).r).toConst();
    const isSky = isBackgroundDepth(depthVal).toConst();
    const hitViewPos = getViewPosition(uvCoord, depthVal, u.uCamProjInv).toConst();
    const hitDist = length(hitViewPos).toConst();
    const sceneDist = isSky.select(float(MAX_CLOUD_DIST), hitDist).toConst();
    const logSceneDist = log2(sceneDist.add(1.0)).toConst();

    const accumLight = vec3(0.0).toVar();
    const finalT = float(1.0).toVar();
    const hitDistKm = float(MAX_CLOUD_DIST * 0.001).toVar();
    const hasCloud = float(0.0).toVar();

    If(u.uCloudsEnabled.greaterThan(0.5), () => {
      const viewPosMid = getViewPosition(uvCoord, float(0.5), u.uCamProjInv).toConst();
      const rdView = normalize(viewPosMid).toConst();
      const rdWorld = normalize(u.uCamWorld.mul(vec4(rdView, float(0.0))).xyz).toConst();

      const slabMin = max(float(100.0), u.uCloudBase.sub(360.0)).toConst();
      const slabMax = u.uCloudTop.add(160.0).toConst();
      const roY = u.uCameraPos.y.toConst();
      const rdY = rdWorld.y.toConst();

      const layer = intersectLayer(roY, rdY, slabMin, slabMax).toConst();
      const tStart = min(layer.x, sceneDist).toConst();
      const tEnd = min(layer.y, sceneDist).toConst();
      const marchSpan = tEnd.sub(tStart).toConst();

      const slabHitKm = clamp(tStart.add(marchSpan.mul(0.36)), float(40.0), float(MAX_CLOUD_DIST))
        .mul(0.001)
        .toConst();
      hitDistKm.assign(slabHitKm);

      // Only true IMC blind mode triggers the opaque near-field whiteout loop.
      const imcCoreActive = u.uImcCoreStrength.toConst();

      If(
        marchSpan
          .greaterThan(4.0)
          .or(imcCoreActive.greaterThan(0.05))
          .and(sceneDist.greaterThan(2.6)),
        () => {
          // Separate dimensions for the view, sunlight, stride and empty-space
          // traversal. Sharing a single phase stamps an angular grid on lit faces.
          const ranks = textureLevel(
            samplingTexture,
            screenCoordinate.xy.div(samplingTexture.image.width),
            float(0),
          )
            .mul(255 / 256)
            .add(0.5 / 256);
          const sequence = fract(
            ranks.add(vec4(0.618034, 0.414214, 0.754878, 0.56984).mul(u.uTemporalJitter)),
          ).toConst();
          const jitter = sequence.r;
          const lightJitter = sequence.g;
          const strideScale = sequence.b.mul(0.088).add(0.956).toConst();
          const skipScale = sequence.a.mul(0.19).add(0.905).toConst();

          const cosTheta = dot(rdWorld, u.uLightDir).toConst();
          const directSun = u.uLightColor
            .mul(smoothstep(float(-0.075), float(0.055), u.uLightDir.y))
            .toConst();

          const phase = cloudPhase(cosTheta);

          const transmittance = float(1.0).toVar();
          const hitWeightSum = float(0.0).toVar();
          const hitDistSum = float(0.0).toVar();

          const lowAltitudeHaze = smoothstep(float(2200), float(11000), roY).oneMinus().toConst();
          const horizonTint = evalSkyRadiance(
            normalize(
              vec3(rdWorld.x, max(rdWorld.y, u.uEarthHorizonDip.negate().add(0.005)), rdWorld.z),
            ),
            float(0.0),
            float(0.0),
          ).toConst();

          const towardSun = pow(max(cosTheta, float(0)), float(7)).toConst();
          const nearTint = mix(
            u.uMidSkyColor.mul(0.82),
            horizonTint,
            towardSun.mul(0.27).add(0.095),
          ).toConst();
          const aerosol = lowAltitudeHaze.mul(0.7).add(towardSun.mul(0.18)).toConst();

          If(imcCoreActive.greaterThan(0.05).and(sceneDist.greaterThan(u.uImcNearStart)), () => {
            const IMC_STEPS = 18;
            const invImcSteps = float(1.0 / IMC_STEPS);
            const imcSpan = float(210.0);
            const stormLightDir = normalize(vec3(0.34, 0.84, -0.42)).toConst();
            const shaftBias = clamp(
              dot(rdWorld, stormLightDir).mul(0.5).add(0.5),
              float(0.0),
              float(1.0),
            ).toConst();

            Loop(IMC_STEPS, ({ i }) => {
              const f0 = float(i).mul(invImcSteps);
              const f1 = float(i).add(1.0).mul(invImcSteps);
              const c0 = f0.mul(0.2).add(f0.mul(f0).mul(0.8));
              const c1 = f1.mul(0.2).add(f1.mul(f1).mul(0.8));

              const t0 = u.uImcNearStart.add(imcSpan.mul(c0)).toConst();
              const t1 = u.uImcNearStart.add(imcSpan.mul(c1)).toConst();
              const tNear = mix(t0, t1, jitter).toConst();
              const stepNear = max(float(0.8), min(t1, sceneDist).sub(t0)).toConst();

              If(t0.lessThan(sceneDist).and(transmittance.greaterThan(0.0022)), () => {
                const nearPos = u.uCameraPos.add(rdWorld.mul(tNear)).toConst();
                const advPos = volume.toWeather(nearPos).toConst();
                const { midDet, macroShaft, midRoll, sigmaExt } = sampleImc(u, advPos, tNear);

                const tapPos = advPos.add(stormLightDir.mul(85.0));
                const tapMacro = texture3DLevel(
                  u.noise3DTexture,
                  tapPos.mul(float(1.0 / 560.0)),
                  float(0.0),
                ).r;
                const occl = clamp(
                  tapMacro.mul(0.66).add(midDet.b.mul(0.34)),
                  float(0.0),
                  float(1.0),
                );
                const shaftLight = exp(occl.mul(-3.5))
                  .mul(mix(float(0.14), float(1.0), macroShaft))
                  .mul(mix(float(0.46), float(1.52), shaftBias));

                const broodingCore = u.uCloudTopAmbient.mul(0.42);
                const mistSilver = u.uCloudTopAmbient.mul(2.8).add(directSun.mul(0.085));
                const ridgeCrest = smoothstep(float(0.38), float(0.74), midRoll).mul(0.36);
                const billowShade = clamp(
                  pow(clamp(shaftLight.mul(1.72), float(0.0), float(1.0)), float(1.08)).add(
                    ridgeCrest.mul(mix(float(0.3), float(1.0), macroShaft)),
                  ),
                  float(0.0),
                  float(1.0),
                );
                const stepCol = mix(broodingCore, mistSilver, billowShade)
                  .add(directSun.mul(u.uSunVisibility.mul(0.08).mul(billowShade)))
                  .add(lightningScatter(nearPos).mul(billowShade.mul(0.58).add(0.12)))
                  .toVar();

                const pDelta = nearPos.sub(u.uPortWingPos);
                const sDelta = nearPos.sub(u.uStbdWingPos);
                const dPortSq = dot(pDelta, pDelta);
                const dStbdSq = dot(sDelta, sDelta);
                const xenonLocal = exp(dPortSq.mul(-0.026)).add(exp(dStbdSq.mul(-0.026)));
                const portTiny = exp(dPortSq.mul(-0.22));
                const stbdTiny = exp(dStbdSq.mul(-0.22));
                stepCol.addAssign(
                  vec3(0.88, 0.95, 1.0)
                    .mul(xenonLocal.mul(u.uStrobePulse).mul(1.85))
                    .add(vec3(1.0, 0.14, 0.1).mul(portTiny.mul(0.18)))
                    .add(vec3(0.1, 1.0, 0.36).mul(stbdTiny.mul(0.18)))
                    .mul(u.uWingLights),
                );

                const nearT = exp(sigmaExt.mul(stepNear).negate()).toConst();
                const nearOpac = float(1.0).sub(nearT);
                const nearW = transmittance.mul(nearOpac).toConst();

                accumLight.addAssign(stepCol.mul(nearW));
                hitDistSum.addAssign(tNear.mul(nearW));
                hitWeightSum.addAssign(nearW);
                transmittance.mulAssign(nearT);
              });
            });
          }).ElseIf(u.uLocalInCloud.greaterThan(0.05).and(sceneDist.greaterThan(6.0)), () => {
            const fringeDists: readonly [number, number][] = [
              [12.0, 16.0],
              [36.0, 32.0],
              [84.0, 58.0],
            ];
            for (const [dCenter, dStep] of fringeDists) {
              const tNear = float(dCenter)
                .add(jitter.sub(0.5).mul(float(dStep * 0.7)))
                .toConst();
              If(tNear.lessThan(sceneDist).and(transmittance.greaterThan(0.02)), () => {
                const nearPos = u.uCameraPos.add(rdWorld.mul(tNear)).toConst();
                const nearDet = texture3DLevel(
                  u.detail3DTexture,
                  volume.toWeather(nearPos).mul(float(1.0 / 135.0)),
                  float(0.0),
                );
                const fringeCol = mix(
                  u.uCloudBaseAmbient.mul(0.65),
                  u.uCloudTopAmbient.mul(1.02),
                  nearDet.g,
                )
                  .add(directSun.mul(u.uSunVisibility.mul(0.28)))
                  .add(lightningScatter(nearPos));
                const nearExt = u.uLocalInCloud.mul(u.uLocalInCloud).mul(nearDet.r).mul(0.012);
                const nearT = exp(nearExt.mul(float(dStep)).negate()).toConst();
                const nearW = transmittance.mul(float(1.0).sub(nearT)).toConst();
                accumLight.addAssign(fringeCol.mul(nearW));
                hitDistSum.addAssign(tNear.mul(nearW));
                hitWeightSum.addAssign(nearW);
                transmittance.mulAssign(nearT);
              });
            }
          });

          const pixelAngle = abs(u.uCamProjInv.mul(vec4(0.0, 1.0, 0.0, 0.0)).y)
            .mul(2.0)
            .mul(u.uCloudInvResolution.y)
            .toConst();
          const maxCoarseStep = clamp(marchSpan.div(14), float(380), float(1500)).toConst();
          const t = tStart.toVar();
          const emptyRun = float(0).toVar();

          Loop(MARCH_ITERS, () => {
            If(t.greaterThanEqual(tEnd).or(transmittance.lessThan(0.012)), () => {
              Break();
            });

            const footprint = t.mul(pixelAngle).toConst();
            const fineStep = clamp(
              max(footprint.mul(2.4), t.mul(0.0054)),
              float(17.0),
              float(210.0),
            )
              .mul(strideScale)
              .toConst();
            const curStep = min(
              maxCoarseStep,
              fineStep.mul(min(float(4.1), emptyRun.mul(0.8).add(1))),
            ).toConst();
            const stepLen = min(curStep, tEnd.sub(t)).toConst();
            const tSample = t.add(stepLen.mul(jitter)).toConst();
            const samplePos = u.uCameraPos.add(rdWorld.mul(tSample)).toConst();
            const parcel = volume.toWeather(samplePos).toConst();
            const blend = volume.cascadeWeight(parcel).toConst();
            const field = volume.sampleField(parcel, blend).toConst();
            If(field.r.lessThan(0.268), () => {
              const empty = smoothstep(float(0.051), float(0.268), field.r).oneMinus();
              const skip = min(maxCoarseStep, max(curStep, empty.mul(564).add(104)));
              emptyRun.assign(2);
              t.addAssign(skip.mul(skipScale));
            }).Else(() => {
              const detailLod = max(footprint, fineStep.mul(0.18)).toConst();
              const distFade = smoothstep(float(76000), float(114000), tSample).oneMinus();
              const featherSpan = mix(
                float(15),
                float(154),
                smoothstep(float(250), float(2450), sceneDist),
              );
              const depthFeather = isSky.select(
                float(1.0),
                smoothstep(float(0.0), featherSpan, sceneDist.sub(tSample)),
              );
              const dens = moisture(parcel, detailLod, field)
                .mul(distFade)
                .mul(depthFeather)
                .toConst();

              If(dens.greaterThan(0.000047), () => {
                // A coarse hit brackets a boundary, not a whole slab of
                // homogeneous vapour. Revisit that interval at the fine stride.
                If(stepLen.greaterThan(fineStep.mul(2.0)).and(dens.greaterThan(0.065)), () => {
                  emptyRun.assign(0);
                  Continue();
                });
                const pathLength = mix(stepLen, min(stepLen, fineStep), jitter).toConst();
                emptyRun.assign(0);
                const light = localLight(
                  parcel,
                  blend,
                  detailLod,
                  lightJitter,
                  dens,
                  field,
                ).toConst();
                const scatterCol = cloudRadiance(u, phase, light, field, vec3(directSun), dens).add(
                  lightningScatter(samplePos),
                );
                const intoLimb = smoothstep(float(18_000), float(102_000), tSample);
                const opticalPath = u.uAerialExtinction.mul(tSample);
                const rayleigh = exp(roY.add(max(float(0), parcel.y)).mul(-1 / 16400));
                const extinction = vec3(0.43, 0.75, 1.48)
                  .mul(rayleigh)
                  .add(aerosol)
                  .add(intoLimb.mul(1.18));
                const transmission = exp(extinction.mul(opticalPath).negate());
                const inscatter = mix(nearTint, horizonTint, intoLimb);
                const finalScatter = mix(inscatter, scatterCol, transmission);

                const stepTrans = exp(dens.mul(pathLength).mul(u.uCloudSigma).negate()).toConst();
                const stepOpac = float(1.0).sub(stepTrans).toConst();
                const contribW = transmittance.mul(stepOpac).toConst();

                accumLight.addAssign(finalScatter.mul(contribW));
                hitDistSum.addAssign(tSample.mul(contribW));
                hitWeightSum.addAssign(contribW);
                transmittance.mulAssign(stepTrans);
              }).Else(() => {
                emptyRun.addAssign(1.0);
              });
              t.addAssign(curStep);
            });
          });

          // The composite consumes premultiplied light and the matching Beer transmittance.
          // Remapping only alpha leaves a bright fringe over the ground.
          finalT.assign(transmittance);
          const cloudOpac = float(1.0).sub(finalT).toConst();
          hasCloud.assign(smoothstep(float(0.003), float(0.05), cloudOpac));
          If(hitWeightSum.greaterThan(0.002), () => {
            const rawHitKm = clamp(hitDistSum.div(hitWeightSum), float(6.0), float(MAX_CLOUD_DIST))
              .mul(0.001)
              .toConst();
            const hitTrust = smoothstep(float(0.06), float(0.45), cloudOpac);
            hitDistKm.assign(mix(slabHitKm, rawHitKm, hitTrust));
          });
        },
      );

      const airStart = roY.greaterThan(slabMax).select(tStart, float(0));
      const airExit = rdY.greaterThan(0).select(tEnd, float(MAX_CLOUD_DIST));
      const front = mix(min(sceneDist, float(51_000)), hitDistKm.mul(1000), finalT.oneMinus());
      const airEnd = min(airExit, min(sceneDist, min(front, float(51_000))));
      If(airEnd.greaterThan(airStart.add(240)).and(u.uImcCoreStrength.lessThan(0.05)), () => {
        const b = textureLevel(
          samplingTexture,
          screenCoordinate.yx.div(samplingTexture.image.width),
          float(0),
        ).b;
        const phase = fract(b.add(u.uTemporalJitter.mul(0.618034)));
        const air = shafts(rdWorld, airStart, airEnd, phase).toConst();
        accumLight.assign(accumLight.mul(air.a).add(air.rgb));
        finalT.mulAssign(air.a);
      });
    });

    outCloud.assign(vec4(accumLight, finalT));
    outMeta.assign(vec4(hitDistKm, logSceneDist, hasCloud, float(1.0)));
    return vec4(0.0);
  });

  rawMaterial.contextNode = sharedContext;
  rawMaterial.colorNode = rawRaymarchFn();
  rawMaterial.outputNode = outputStruct(outCloud, outMeta);
  rawMaterial.needsUpdate = true;
}
