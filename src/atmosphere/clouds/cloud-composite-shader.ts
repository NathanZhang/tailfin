import {
  abs,
  clamp,
  dot,
  float,
  Fn,
  getViewPosition,
  If,
  isBackgroundDepth,
  length,
  max,
  mix,
  normalize,
  pow,
  screenUV,
  smoothstep,
  texture3DLevel,
  vec3,
  vec4,
} from 'three/tsl';
import type { LightningPass } from '../weather/lightning-pass';
import type * as THREE from 'three/webgpu';
import { MAX_CLOUD_DIST, type AtmosphereUniforms } from '../atmosphere-uniforms';
import { createApplyWindscreenRain, type WindshieldRainUniforms } from '../weather/windshield-rain';
import { cloudDepth } from './cloud-depth';
import { createAircraftCloudMask } from './cloud-scattering';
import type { CloudVolume } from './cloud-volume';

export function buildCloudCompositeNode(params: {
  u: AtmosphereUniforms;
  volume: CloudVolume;
  lightning: LightningPass;
  windshield: WindshieldRainUniforms;
  sceneColorNode: THREE.TextureNode;
  sceneDepthNode: THREE.TextureNode;
  resolvedCloudTex: THREE.TextureNode;
}): THREE.Node<'vec4'> {
  const { u, lightning, windshield, sceneColorNode, sceneDepthNode, resolvedCloudTex } = params;
  const aircraftCloudMask = createAircraftCloudMask(u, params.volume);

  const applyWindscreenRain = createApplyWindscreenRain({
    u,
    w: windshield,
    sceneColorNode,
    sceneDepthNode,
    resolvedCloudTex,
  });

  const compositeFn = Fn(() => {
    const sceneCol = sceneColorNode;
    const outRgb = sceneCol.rgb.toVar();

    const depthVal = float(sceneDepthNode.r).toConst();
    const isSky = isBackgroundDepth(depthVal).toConst();
    const hitViewPos = getViewPosition(screenUV, depthVal, u.uCamProjInv).toConst();
    const hitDist = length(hitViewPos).toConst();
    const sceneDist = isSky.select(float(MAX_CLOUD_DIST), hitDist).toConst();

    const viewMid = getViewPosition(screenUV, float(0.5), u.uCamProjInv);
    const rdW = normalize(u.uCamWorld.mul(vec4(normalize(viewMid), float(0.0))).xyz).toConst();

    If(u.uCloudsEnabled.greaterThan(0.5), () => {
      const upsampled = resolvedCloudTex.sample(screenUV).level(float(0)).toConst();
      const crispCloudRgb = max(vec3(0.0), upsampled.rgb);

      const cloudMask = smoothstep(float(2.5), float(5.8), sceneDist).toVar();
      const { airframe } = cloudDepth(u, depthVal, hitViewPos);
      If(airframe, () => {
        cloudMask.mulAssign(aircraftCloudMask(rdW, sceneDist, upsampled.a.oneMinus()));
      });
      const finalT = mix(float(1.0), clamp(upsampled.a, float(0.0), float(1.0)), cloudMask);
      const cloudy = outRgb.mul(finalT).add(crispCloudRgb.mul(cloudMask));
      outRgb.assign(mix(outRgb, cloudy, sceneCol.a));

      If(
        u.uLocalInCloud
          .greaterThan(0.16)
          .and(u.uImcNearStart.lessThan(6.0))
          .and(sceneDist.greaterThan(3.2)),
        () => {
          const tunnelActive = smoothstep(float(0.16), float(0.6), u.uLocalInCloud);
          const fwdAlign = abs(dot(rdW, u.uAircraftFwd));
          const tunnelPeriphery = mix(float(1.22), float(0.52), pow(fwdAlign, float(2.2)));

          const shellOffsets: readonly [number, number, number][] = [
            [2.0, 0.22, 0.14],
            [8.2, 0.115, 0.17],
            [18.5, 0.062, 0.14],
          ];
          for (const [tOff, freq, weight] of shellOffsets) {
            const effShell = u.uImcNearStart.add(float(tOff));
            const shellGate = smoothstep(effShell.sub(1.2), effShell.add(1.8), sceneDist);
            const local = params.volume.toWeather(u.uCameraPos.add(rdW.mul(effShell))).toConst();
            const pShell = params.volume.advect(local);
            const scroll = u.uCloudEddy.xyz.mul(13);
            const detS = texture3DLevel(
              u.detail3DTexture,
              pShell.mul(float(freq)).add(scroll),
              float(0),
            );
            const wispVal = smoothstep(
              float(0.5),
              float(0.86),
              detS.r.mul(0.58).add(detS.a.mul(0.42)),
            );
            const shredAlpha = wispVal
              .mul(shellGate)
              .mul(tunnelActive)
              .mul(tunnelPeriphery)
              .mul(float(weight));
            const darkWisp = u.uCloudBaseAmbient.mul(0.64);
            const silverWisp = u.uCloudTopAmbient.mul(1.32);
            const shredCol = mix(
              darkWisp,
              silverWisp,
              smoothstep(float(0.28), float(0.76), detS.g),
            );
            outRgb.assign(mix(outRgb, shredCol, clamp(shredAlpha, float(0.0), float(0.24))));
          }
        },
      );
    });

    If(u.uLightningIntensity.greaterThan(0.0005).and(sceneDist.greaterThan(124)), () => {
      const delta = u.uLightningPos.sub(u.uCameraPos);
      const angular = dot(rdW, normalize(delta)).max(0);
      const path = clamp(sceneDist.div(length(delta)), 0, 1);
      const haze = pow(angular, 7).mul(0.057).add(pow(angular, 195).mul(0.028));
      const corona = haze.mul(u.uLightningIntensity).mul(path);
      outRgb.addAssign(vec3(0.54, 0.54, 1).mul(corona));
      If(lightning.energy.greaterThan(0.002), () => {
        const arc = lightning.radiance.sample(screenUV).level(float(0)).toConst();
        const visible = smoothstep(arc.b.mul(1000).sub(15), arc.b.mul(1000).add(15), sceneDist);
        const spark = vec3(0.79, 0.88, 1)
          .mul(arc.r)
          .add(vec3(0.41, 0.48, 1).mul(arc.g));
        outRgb.addAssign(spark.mul(visible).mul(lightning.energy));
      });
    });

    const withRain = applyWindscreenRain(outRgb, screenUV, sceneDist, rdW);
    const airframe = smoothstep(float(1.1), float(2.2), sceneDist).mul(
      smoothstep(float(255), float(371), sceneDist).oneMinus(),
    );
    return vec4(withRain, airframe);
  });

  return compositeFn();
}
