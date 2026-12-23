import {
  abs,
  atan,
  clamp,
  cos,
  cross,
  dot,
  float,
  floor,
  Fn,
  fract,
  getViewPosition,
  hash,
  If,
  length,
  max,
  mix,
  texture3DLevel,
  exp,
  normalize,
  pow,
  reflect,
  sin,
  smoothstep,
  sqrt,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import type { AtmosphereUniforms } from '../atmosphere-uniforms';
import { cloudDepth } from '../clouds/cloud-depth';

export interface WindshieldRainUniforms {
  readonly uCockpitInvRot: THREE.UniformNode<'mat3'>;
  readonly uFlowTime: THREE.UniformNode<'float'>;
  readonly uRainImpactRate: THREE.UniformNode<'float'>;
  readonly uWetness: THREE.UniformNode<'float'>;
}

export interface WindshieldRainUpdateInput {
  readonly dt: number;
  readonly isCockpit: boolean;
  readonly weatherFxVisible: boolean;
  readonly rainIntensity: number;
  readonly localInCloud: number;
  readonly speedNorm: number;
  readonly aircraftQuaternion: THREE.Quaternion | null;
  readonly fallbackFwdX: number;
  readonly fallbackFwdZ: number;
  readonly fallbackRightX: number;
  readonly fallbackRightZ: number;
  readonly weatherChangedJump: boolean;
}

export interface WindshieldRainHandle {
  readonly uniforms: WindshieldRainUniforms;
  update(input: WindshieldRainUpdateInput): number;
}

const WET_RISE_SECONDS = 2.0;
const WET_DRY_SECONDS = 8.0;

export function createWindshieldRainState(initialRainIntensity: number): WindshieldRainHandle {
  const uCockpitInvRot = uniform(new THREE.Matrix3());
  const uRainImpactRate = uniform(0.0);
  const uFlowTime = uniform(0.0);
  const uWetness = uniform(initialRainIntensity > 0.02 ? Math.min(1.0, initialRainIntensity) : 0.0);

  let wetness = uWetness.value;
  const _invQuat = new THREE.Quaternion();
  const _invRotMat4 = new THREE.Matrix4();

  const update = (input: WindshieldRainUpdateInput): number => {
    const {
      dt,
      isCockpit,
      weatherFxVisible,
      rainIntensity,
      localInCloud,
      speedNorm,
      aircraftQuaternion,
      fallbackFwdX,
      fallbackFwdZ,
      fallbackRightX,
      fallbackRightZ,
      weatherChangedJump,
    } = input;

    if (aircraftQuaternion) {
      _invQuat.copy(aircraftQuaternion).invert();
      _invRotMat4.makeRotationFromQuaternion(_invQuat);
      uCockpitInvRot.value.setFromMatrix4(_invRotMat4);
    } else {
      uCockpitInvRot.value.set(
        fallbackRightX,
        0,
        fallbackRightZ,
        0,
        1,
        0,
        -fallbackFwdX,
        0,
        -fallbackFwdZ,
      );
    }

    const activePrecip = weatherFxVisible ? Math.max(rainIntensity, localInCloud * 0.85) : 0.0;
    const targetWetness = activePrecip > 0.02 ? Math.min(1.0, activePrecip * 1.15) : 0.0;

    if (!weatherFxVisible) {
      wetness = 0.0;
    } else if (weatherChangedJump) {
      wetness = targetWetness > 0.02 ? Math.max(wetness, targetWetness * 0.82) : 0.0;
    } else if (targetWetness > wetness) {
      wetness = Math.min(targetWetness, wetness + dt / WET_RISE_SECONDS);
    } else {
      wetness = Math.max(targetWetness, wetness - dt / WET_DRY_SECONDS);
    }

    uWetness.value = wetness;
    uRainImpactRate.value = activePrecip * speedNorm * 0.95;
    uFlowTime.value += dt * Math.max(0.16, uRainImpactRate.value) * 1.76;

    if (!isCockpit || !weatherFxVisible || wetness <= 0.008) {
      return 0.0;
    }
    return Math.max(activePrecip, wetness);
  };

  return {
    uniforms: { uCockpitInvRot, uRainImpactRate, uFlowTime, uWetness },
    update,
  };
}

export function createApplyWindscreenRain(params: {
  u: AtmosphereUniforms;
  w: WindshieldRainUniforms;
  sceneColorNode: THREE.TextureNode;
  sceneDepthNode: THREE.TextureNode;
  resolvedCloudTex: THREE.TextureNode;
}) {
  const { u, w, sceneColorNode, resolvedCloudTex } = params;

  const CELL_RAD = 0.026;
  const MIST_CELL_RAD = 0.0072;

  return Fn(
    ([baseRgb, uvCoord, sceneDist, rdW]: [
      THREE.Node<'vec3'>,
      THREE.Node<'vec2'>,
      THREE.Node<'float'>,
      THREE.Node<'vec3'>,
    ]) => {
      const result = baseRgb.toVar();

      If(u.uCockpitRainStrength.greaterThan(0.01).and(w.uWetness.greaterThan(0.005)), () => {
        const dirL = normalize(w.uCockpitInvRot.mul(rdW)).toConst();
        const horizLen = max(length(vec2(dirL.x, dirL.z)), float(0.0001));
        const g = vec2(atan(dirL.x, dirL.z.negate()), atan(dirL.y, horizLen)).toConst();

        const glassDistMask = smoothstep(float(1.6), float(2.4), sceneDist);
        const azimuthMask = smoothstep(float(1.0), float(1.13), abs(g.x)).oneMinus();
        const bottomMask = smoothstep(float(-0.3), float(-0.24), g.y);
        const topMask = smoothstep(float(0.62), float(0.72), g.y).oneMinus();
        const glassMask = glassDistMask.mul(azimuthMask).mul(bottomMask).mul(topMask).toConst();

        If(glassMask.greaterThan(0.004), () => {
          const flow = normalize(vec2(g.x.mul(0.64), float(1))).toConst();
          const perp = vec2(flow.y, flow.x.negate()).toConst();
          const travelDist = mix(float(0.016), float(0.043), u.uAircraftSpeedNorm).toConst();

          const beadCov = float(0.0).toVar();
          const beadHgt = float(0.0).toVar();
          const beadDoverR = float(1.0).toVar();
          const beadNorm = vec3(0.0, 0.0, 1.0).toVar();
          const wetTrail = float(0.0).toVar();
          const splashRing = float(0.0).toVar();

          const baseCell = floor(g.div(CELL_RAD)).toConst();
          const occupancyCutoff = mix(
            float(0.81),
            float(0.18),
            clamp(u.uCockpitRainStrength, float(0.0), float(1.0)),
          ).toConst();

          for (let oy = -2; oy <= 0; oy += 1) {
            for (let ox = -1; ox <= 1; ox += 1) {
              const cell = baseCell.add(vec2(float(ox), float(oy)));
              const cellKey = cell.add(vec2(512.0, 512.0));
              const h1 = hash(cellKey.x.mul(127.1).add(cellKey.y.mul(311.7)));
              const h2 = hash(cellKey.x.mul(269.5).add(cellKey.y.mul(183.3)));
              const h3 = hash(cellKey.x.mul(419.2).add(cellKey.y.mul(371.9)));
              const h4 = hash(cellKey.x.mul(93.7).add(cellKey.y.mul(527.1)));

              const cycleClock = w.uFlowTime.mul(float(0.73).add(h1)).add(h2);
              const phase = fract(cycleClock);
              const cycleId = floor(cycleClock);

              const seed = cellKey.x.mul(127.1).add(cellKey.y.mul(311.7)).add(cycleId.mul(17.31));
              const jx = hash(seed.add(1.7));
              const jy = hash(seed.add(5.3));
              const hr = hash(seed.add(9.1));
              const hOcc = hash(seed.add(13.7));
              const cellActive = smoothstep(occupancyCutoff, occupancyCutoff.add(0.08), hOcc);

              const c0 = cell
                .add(vec2(mix(float(0.05), float(0.95), jx), mix(float(0.2), float(0.9), jy)))
                .mul(CELL_RAD);
              const rBase = mix(float(0.00086), float(0.0041), hr.mul(hr));

              const impactT = clamp(phase.div(0.04), float(0.0), float(1.0));
              const rGrow = rBase.mul(
                smoothstep(float(0.0), float(1.0), impactT).mul(0.75).add(0.25),
              );

              const wobbleAmp = smoothstep(float(0.04), float(0.12), phase).mul(0.00048);
              const wobble = vec2(
                sin(u.uElapsed.mul(21.0).add(h3.mul(31.4))),
                cos(u.uElapsed.mul(17.0).add(h4.mul(29.1))),
              ).mul(wobbleAmp);

              const slideT = clamp(phase.sub(0.09).div(0.91), float(0.0), float(1.0));
              const slideSq = slideT.mul(slideT);
              const cellFlow = normalize(vec2(c0.x.mul(0.64), float(1)));
              const cellPerp = vec2(cellFlow.y, cellFlow.x.negate());
              const slideDist = travelDist.mul(slideSq);
              const c = c0
                .add(wobble.mul(float(1.0).sub(slideT.mul(0.65))))
                .add(cellFlow.mul(slideDist));

              const fadeOut = smoothstep(float(0.85), float(1.0), phase).oneMinus();
              const r = rGrow.mul(mix(float(0.45), float(1.0), fadeOut));

              const delta = g.sub(c);
              const along = dot(delta, cellFlow);
              const across = dot(delta, cellPerp);
              const tail = smoothstep(float(0.0), float(0.002), along.negate());
              const stretch = float(1.0).add(slideT.mul(tail.mul(3.9).add(1.34)));
              const d = length(vec2(across, along.div(stretch)));
              const dOverR = clamp(d.div(max(r, float(0.0001))), float(0.0), float(1.0));
              const cov = smoothstep(float(0.48), float(1.0), dOverR)
                .oneMinus()
                .mul(cellActive)
                .mul(fadeOut)
                .mul(w.uWetness);

              If(cov.greaterThan(beadCov), () => {
                const hgt = sqrt(max(float(0.0), float(1.0).sub(dOverR.mul(dOverR))));
                beadCov.assign(cov);
                beadHgt.assign(hgt);
                beadDoverR.assign(dOverR);
                beadNorm.assign(
                  normalize(
                    vec3(
                      cellPerp
                        .mul(across)
                        .add(cellFlow.mul(along.div(stretch)))
                        .div(max(r, float(0.0001))),
                      hgt.add(0.001),
                    ),
                  ),
                );
              });

              const activeImpactGate = smoothstep(float(0.05), float(0.2), w.uRainImpactRate);
              const inSplash = smoothstep(float(0.03), float(0.045), phase).oneMinus();
              const splashR = rBase.mul(mix(float(0.65), float(1.9), impactT));
              const ringDist = abs(length(g.sub(c0)).sub(splashR));
              const ring = smoothstep(float(0.0002), float(0.00075), ringDist)
                .oneMinus()
                .mul(inSplash)
                .mul(cellActive)
                .mul(activeImpactGate);
              splashRing.assign(max(splashRing, ring));

              const fromStart = g.sub(c0);
              const proj = dot(fromStart, cellFlow);
              const perpDist = abs(dot(fromStart, cellPerp));
              const trailRatio = clamp(
                proj.div(max(slideDist, float(0.0005))),
                float(0.0),
                float(1.0),
              );
              const trailHalfW = rBase
                .mul(0.65)
                .mul(mix(float(0.37), float(0.88), trailRatio))
                .add(0.00024);
              const trailInside = smoothstep(float(0.0), float(0.0018), proj)
                .mul(smoothstep(float(0.0), float(0.0018), slideDist.sub(proj)))
                .mul(smoothstep(float(0.0006), float(0.002), slideDist));
              const trailCross = smoothstep(trailHalfW.mul(0.3), trailHalfW, perpDist).oneMinus();
              const wake = trailCross.mul(trailInside).mul(cellActive).mul(fadeOut).mul(w.uWetness);
              wetTrail.assign(max(wetTrail, wake));
            }
          }

          const flowCoord = g.y;
          const perpCoord = g.x.mul(exp(g.y.mul(-0.64))).toConst();
          const sampleFlow = (x: THREE.Node<'float'>, y: THREE.Node<'float'>) =>
            texture3DLevel(u.detail3DTexture, vec3(x, y, 0.34), float(0)).toConst();
          const feed = sampleFlow(
            perpCoord.mul(0.94),
            flowCoord.mul(0.41).sub(w.uFlowTime.mul(0.094)),
          );
          const bend = sampleFlow(perpCoord.mul(1.7), flowCoord.mul(0.45));
          const meander = perpCoord.add(bend.r.sub(0.5).mul(0.0065));
          const rivNoise = sampleFlow(
            meander.mul(8.6),
            flowCoord.sub(w.uFlowTime.mul(0.63)).mul(0.33),
          );
          const runoff = smoothstep(float(0.36), float(0.69), feed.r.mul(0.8).add(feed.b.mul(0.2)));
          const rivMask = smoothstep(float(0.58), float(0.81), rivNoise.r)
            .mul(w.uWetness)
            .mul(runoff)
            .mul(0.78);

          const mistCoord = g.div(MIST_CELL_RAD);
          const mCell = floor(mistCoord);
          const mFrac = fract(mistCoord);
          const mCellKey = mCell.add(vec2(1024.0, 1024.0));
          const mh1 = hash(mCellKey.x.mul(157.3).add(mCellKey.y.mul(419.1)));
          const mh2 = hash(mCellKey.x.mul(311.9).add(mCellKey.y.mul(97.7)));
          const mh3 = hash(mCellKey.x.mul(521.3).add(mCellKey.y.mul(233.5)));
          const mActive = smoothstep(float(0.6), float(0.75), mh3.add(feed.r.sub(0.5).mul(0.53)));
          const mCenter = vec2(
            mix(float(0.22), float(0.78), mh1),
            mix(float(0.22), float(0.78), mh2),
          );
          const mDelta = mFrac.sub(mCenter).mul(MIST_CELL_RAD);
          const mR = float(0.0009).mul(mix(float(0.78), float(1.22), mh1));
          const mDoverR = clamp(
            length(vec2(dot(mDelta, flow).mul(0.6), dot(mDelta, perp))).div(mR),
            float(0),
            float(1),
          );
          const mCov = smoothstep(float(0.76), float(1.0), mDoverR)
            .oneMinus()
            .mul(mActive)
            .mul(w.uWetness);

          If(mCov.mul(0.52).greaterThan(beadCov), () => {
            const mHgt = sqrt(max(float(0.0), float(1.0).sub(mDoverR.mul(mDoverR))));
            beadCov.assign(mCov.mul(0.52));
            beadHgt.assign(mHgt);
            beadDoverR.assign(mDoverR);
            beadNorm.assign(normalize(vec3(mDelta.x.div(mR), mDelta.y.div(mR), mHgt.add(0.001))));
          });

          const trailFilm = clamp(max(wetTrail, rivMask), float(0.0), float(1.0));
          const anyWater = max(max(beadCov, trailFilm), splashRing);

          If(anyWater.greaterThan(0.004), () => {
            const beadOffset = vec2(beadNorm.x.negate(), beadNorm.y).mul(0.018).mul(beadHgt);
            const trailOffset = vec2(perp.x, perp.y.negate())
              .mul(0.008)
              .mul(trailFilm)
              .mul(rivNoise.g.mul(2).sub(1));
            const refrOffset = beadCov.greaterThan(0.02).select(beadOffset, trailOffset);
            const refrUv = clamp(uvCoord.add(refrOffset), vec2(0.002), vec2(0.998));

            const scene = sceneColorNode.sample(refrUv).level(float(0)).toConst();
            const refrRgb = scene.rgb.toVar();
            If(u.uCloudsEnabled.greaterThan(0.5), () => {
              const depth = float(params.sceneDepthNode.sample(refrUv).level(float(0)).r).toConst();
              const view = getViewPosition(refrUv, depth, u.uCamProjInv).toConst();
              If(cloudDepth(u, depth, view).airframe.not(), () => {
                const cloud = resolvedCloudTex.sample(refrUv).level(float(0)).toConst();
                const lit = scene.rgb.mul(clamp(cloud.a, 0, 1)).add(max(vec3(0), cloud.rgb));
                refrRgb.assign(mix(scene.rgb, lit, scene.a));
              });
            });

            const wetLight = mix(u.uCloudBaseAmbient.mul(0.3), baseRgb, float(0.67));
            const trailRgb = mix(baseRgb, refrRgb, float(0.74))
              .mul(float(1).sub(trailFilm.mul(0.43)))
              .add(wetLight.mul(rivNoise.g.mul(0.81)).mul(trailFilm));
            result.assign(
              mix(result, trailRgb, clamp(trailFilm.mul(glassMask), float(0.0), float(1.0))),
            );

            const splashRgb = refrRgb.mul(1.04).add(wetLight.mul(0.22));
            result.assign(
              mix(
                result,
                splashRgb,
                clamp(splashRing.mul(glassMask).mul(0.36), float(0.0), float(0.6)),
              ),
            );

            If(beadCov.greaterThan(0.004), () => {
              const tRight = normalize(vec3(dirL.z.negate(), float(0.0), dirL.x));
              const tUp = normalize(cross(tRight, dirL));
              const tOut = dirL.negate();

              const sunDirL = normalize(w.uCockpitInvRot.mul(u.uSunDir));
              const sunT = vec3(dot(sunDirL, tRight), dot(sunDirL, tUp), dot(sunDirL, tOut));
              const sunForwardT = normalize(vec3(sunT.x, sunT.y, abs(sunT.z).add(0.25)));

              const reflDir = reflect(vec3(0.0, 0.0, -1.0), beadNorm);
              const directSpec = pow(max(dot(reflDir, sunT), float(0.0)), float(180.0));
              const causticSpec = pow(max(dot(reflDir, sunForwardT), float(0.0)), float(150.0)).mul(
                0.75,
              );
              const sunSpec = max(directSpec, causticSpec)
                .mul(1.5)
                .mul(u.uSunVisibility)
                .mul(u.uLocalInCloud.mul(0.9).oneMinus())
                .mul(smoothstep(float(-0.05), float(0.04), u.uSunDir.y));

              const zenithL = normalize(w.uCockpitInvRot.mul(vec3(0.0, 1.0, 0.0)));
              const zenithT = vec3(
                dot(zenithL, tRight),
                dot(zenithL, tUp),
                abs(dot(zenithL, tOut)).add(0.35),
              );
              const skyCapGlint = pow(
                max(dot(reflDir, normalize(zenithT)), float(0.0)),
                float(16.0),
              ).mul(0.68);
              const lowerCaustic = smoothstep(float(0.05), float(0.78), beadNorm.y.negate())
                .mul(smoothstep(float(0.22), float(0.9), beadDoverR))
                .mul(0.65);

              const fresnel = pow(
                float(1.0).sub(clamp(beadNorm.z, float(0.0), float(1.0))),
                float(3.0),
              );
              const upperRimWeight = mix(
                float(0.35),
                float(0.64),
                clamp(beadNorm.y.mul(0.5).add(0.5), float(0.0), float(1.0)),
              );
              const rimDark = float(1.0).sub(
                smoothstep(float(0.58), float(1.0), beadDoverR).mul(upperRimWeight),
              );
              const strobeGlint = vec3(0.85, 0.93, 1.0).mul(
                u.uStrobePulse.mul(u.uLocalInCloud).mul(0.068).mul(fresnel.add(0.018)),
              );

              const beadRgb = mix(baseRgb, refrRgb, float(0.74))
                .mul(0.74)
                .mul(rimDark)
                .add(u.uSunColor.mul(sunSpec))
                .add(wetLight.mul(fresnel.mul(0.48).add(lowerCaustic)))
                .add(mix(wetLight, u.uCloudTopAmbient, float(0.24)).mul(skyCapGlint))
                .add(strobeGlint);

              result.assign(
                mix(result, beadRgb, clamp(beadCov.mul(glassMask), float(0.0), float(1.0))),
              );
            });
          });
        });
      });

      return result;
    },
  );
}
