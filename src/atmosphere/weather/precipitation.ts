import type { DisposableBag } from '@engine/core/disposable';
import {
  abs,
  clamp,
  Discard,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  hash,
  If,
  instanceIndex,
  length,
  max,
  mix,
  mx_noise_float,
  normalize,
  positionLocal,
  pow,
  smoothstep,
  uniform,
  uv,
  varyingProperty,
  vec3,
  vec4,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import type { AtmosphereUniforms } from '../atmosphere-uniforms';

export const VAPOR_BOX_X = 64;
export const VAPOR_BOX_Y = 38;
export const VAPOR_BOX_Z = 72;
export const RAIN_BOX_XZ = 48.0;
export const RAIN_BOX_Y = 24.0;
export const RAIN_SCROLL_WRAP_MULT = 8.0;

export interface RainVolumeHandle {
  readonly mesh: THREE.InstancedMesh;
  readonly uRainOpacity: THREE.UniformNode<'float'>;
  readonly uRainScroll: THREE.UniformNode<'vec3'>;
  readonly uApparentVel: THREE.UniformNode<'vec3'>;
  readonly uPixelAngle: THREE.UniformNode<'float'>;
  readonly uMinCamDist: THREE.UniformNode<'float'>;
}

export function createRainVolume(
  disposables: DisposableBag,
  u: AtmosphereUniforms,
): RainVolumeHandle {
  const COUNT = 1400;
  const MIN_STREAK_WIDTH_M = 0.01;

  const uRainOpacity = uniform(0.0);
  const uRainScroll = uniform(new THREE.Vector3(0, 0, 0));
  const uApparentVel = uniform(new THREE.Vector3(0, -9, 108));
  const uPixelAngle = uniform(0.001);
  const uMinCamDist = uniform(2.6);

  const geo = disposables.track(new THREE.PlaneGeometry(1.0, 1.0, 1, 1));
  const mat = disposables.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    }),
  );

  const vRainWorldDist = varyingProperty('vec4', 'vRainWorldDist');
  const vRainWidthRatio = varyingProperty('float', 'vRainWidthRatio');

  mat.positionNode = Fn(() => {
    const idx = instanceIndex.toFloat();
    const seedX = hash(idx.mul(1.13).add(3.7));
    const seedY = hash(idx.mul(2.71).add(11.3));
    const seedZ = hash(idx.mul(4.19).add(23.1));
    const speedStep = floor(hash(idx.mul(6.37).add(5.1)).mul(4.0)).add(7.0);
    const speedScale = speedStep.div(RAIN_SCROLL_WRAP_MULT);

    const basePos = vec3(seedX.mul(RAIN_BOX_XZ), seedY.mul(RAIN_BOX_Y), seedZ.mul(RAIN_BOX_XZ));
    const drifted = basePos.add(uRainScroll.mul(speedScale));
    const rel = vec3(
      fract(drifted.x.sub(u.uCameraPos.x).sub(u.uParticleOrigin.x).div(RAIN_BOX_XZ).add(0.5))
        .sub(0.5)
        .mul(RAIN_BOX_XZ),
      fract(drifted.y.sub(u.uCameraPos.y).div(RAIN_BOX_Y).add(0.5)).sub(0.5).mul(RAIN_BOX_Y),
      fract(drifted.z.sub(u.uCameraPos.z).sub(u.uParticleOrigin.y).div(RAIN_BOX_XZ).add(0.5))
        .sub(0.5)
        .mul(RAIN_BOX_XZ),
    );

    const dist = length(rel);

    const velLen = max(length(uApparentVel), float(2.0));
    const velDir = uApparentVel.div(velLen);
    const toCam = normalize(rel.negate().add(vec3(0.0001, 0.0002, 0.0001)));
    const sideRaw = vec3(
      velDir.y.mul(toCam.z).sub(velDir.z.mul(toCam.y)),
      velDir.z.mul(toCam.x).sub(velDir.x.mul(toCam.z)),
      velDir.x.mul(toCam.y).sub(velDir.y.mul(toCam.x)),
    );
    const sideDir = normalize(sideRaw.add(vec3(0.00002, 0.00003, 0.00002)));

    const streakLen = clamp(velLen.mul(speedScale).mul(1 / 210), float(0.09), float(0.76));
    const streakWidth = max(float(MIN_STREAK_WIDTH_M), dist.mul(uPixelAngle).mul(1.25));
    const worldPos = u.uCameraPos
      .add(rel)
      .add(sideDir.mul(positionLocal.x.mul(streakWidth)))
      .add(velDir.mul(positionLocal.y.mul(streakLen)));

    vRainWorldDist.assign(vec4(worldPos, dist));
    vRainWidthRatio.assign(float(MIN_STREAK_WIDTH_M).div(streakWidth));
    return worldPos;
  })();

  mat.colorNode = Fn(() => {
    const wPos = vRainWorldDist.xyz;
    const portDelta = wPos.sub(u.uPortWingPos);
    const stbdDelta = wPos.sub(u.uStbdWingPos);
    const portXenon = exp(dot(portDelta, portDelta).mul(-0.022));
    const stbdXenon = exp(dot(stbdDelta, stbdDelta).mul(-0.022));
    const xenonFlash = vec3(0.84, 0.92, 1.0).mul(
      portXenon.add(stbdXenon).mul(u.uStrobePulse).mul(1.8),
    );
    const ambientStrobe = vec3(0.75, 0.85, 1.0).mul(u.uStrobePulse.mul(u.uLocalInCloud).mul(0.28));

    const litBase = u.uCloudBaseAmbient
      .mul(0.9)
      .add(u.uSunColor.mul(u.uSunVisibility).mul(0.15))
      .mul(1.2);
    return litBase
      .add(xenonFlash)
      .add(ambientStrobe)
      .add(vec3(0.48, 0.62, 0.93).mul(u.uLightningIntensity));
  })();

  mat.opacityNode = Fn(() => {
    const vUv = uv();
    const dist = vRainWorldDist.w;
    const axial = pow(smoothstep(float(0.0), float(0.92), vUv.y), float(1.6)).mul(
      smoothstep(float(0.92), float(1.0), vUv.y).oneMinus(),
    );
    const radial = smoothstep(
      float(0.0),
      float(0.48),
      float(0.5)
        .sub(abs(vUv.x.sub(0.5)))
        .mul(2.0),
    );
    const nearFade = smoothstep(uMinCamDist, uMinCamDist.add(1.2), dist);
    const farFade = smoothstep(float(14.0), float(22.0), dist).oneMinus();

    const alpha = clamp(
      axial
        .mul(radial)
        .mul(nearFade)
        .mul(farFade)
        .mul(pow(vRainWidthRatio, float(0.65)))
        .mul(uRainOpacity)
        .mul(0.88),
      float(0.0),
      float(0.55),
    );
    If(alpha.lessThan(0.003), () => {
      Discard();
    });
    return alpha;
  })();

  const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
  mesh.name = 'StormRainIceVolume';
  mesh.frustumCulled = false;
  mesh.renderOrder = 14;
  mesh.visible = false;

  const identity = new THREE.Matrix4();
  for (let i = 0; i < COUNT; i += 1) {
    mesh.setMatrixAt(i, identity);
  }
  mesh.instanceMatrix.needsUpdate = true;

  return {
    mesh,
    uRainOpacity,
    uRainScroll,
    uApparentVel,
    uPixelAngle,
    uMinCamDist,
  };
}

export interface CloudVaporVolumeHandle {
  readonly mesh: THREE.InstancedMesh;
  readonly uVaporOpacity: THREE.UniformNode<'float'>;
  readonly uVaporVel: THREE.UniformNode<'vec3'>;
  readonly uVaporMinDist: THREE.UniformNode<'float'>;
}

export function createCloudVaporVolume(
  disposables: DisposableBag,
  u: AtmosphereUniforms,
): CloudVaporVolumeHandle {
  const COUNT = 112;
  const BOX_X = VAPOR_BOX_X;
  const BOX_Y = VAPOR_BOX_Y;
  const BOX_Z = VAPOR_BOX_Z;

  const uVaporOpacity = uniform(0.0);
  const uVaporVel = uniform(new THREE.Vector3(0, 0, 108));
  const uVaporMinDist = uniform(3.6);

  const geo = disposables.track(new THREE.PlaneGeometry(1.0, 1.0, 1, 1));
  const mat = disposables.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    }),
  );

  const vVaporSeeds = varyingProperty('vec4', 'vVaporSeeds');
  const vVaporWorldDist = varyingProperty('vec4', 'vVaporWorldDist');

  mat.positionNode = Fn(() => {
    const idx = instanceIndex.toFloat();
    const seedX = hash(idx.mul(1.73).add(7.1));
    const seedY = hash(idx.mul(3.19).add(13.9));
    const seedZ = hash(idx.mul(5.41).add(29.3));
    const seedSize = hash(idx.mul(8.17).add(41.7));
    const seedTone = hash(idx.mul(13.37).add(19.9));
    const speedScale = floor(hash(idx.mul(11.13).add(3.3)).mul(4))
      .add(7)
      .div(RAIN_SCROLL_WRAP_MULT);

    const basePos = vec3(seedX.mul(BOX_X), seedY.mul(BOX_Y), seedZ.mul(BOX_Z));
    const drifted = basePos.add(u.uVaporScroll.mul(speedScale));
    const rel = vec3(
      fract(drifted.x.sub(u.uCameraPos.x).sub(u.uParticleOrigin.x).div(BOX_X).add(0.5))
        .sub(0.5)
        .mul(BOX_X),
      fract(drifted.y.sub(u.uCameraPos.y).div(BOX_Y).add(0.5)).sub(0.5).mul(BOX_Y),
      fract(drifted.z.sub(u.uCameraPos.z).sub(u.uParticleOrigin.y).div(BOX_Z).add(0.5))
        .sub(0.5)
        .mul(BOX_Z),
    );

    const velLen = max(length(uVaporVel), float(4.0));
    const velDir = uVaporVel.div(velLen);
    const toCam = normalize(rel.negate().add(vec3(0.0001, 0.0002, 0.0001)));
    const sideRaw = vec3(
      velDir.y.mul(toCam.z).sub(velDir.z.mul(toCam.y)),
      velDir.z.mul(toCam.x).sub(velDir.x.mul(toCam.z)),
      velDir.x.mul(toCam.y).sub(velDir.y.mul(toCam.x)),
    );
    const sideDir = normalize(sideRaw.add(vec3(0.0001, 0.0, 0.0001)));

    const wispWidth = mix(float(2.4), float(7.4), seedSize);
    const wispLength = mix(float(8.5), float(21.0), seedSize).mul(
      clamp(velLen.div(85.0), float(0.7), float(1.45)),
    );

    const worldPos = u.uCameraPos
      .add(rel)
      .add(sideDir.mul(positionLocal.x.mul(wispWidth)))
      .add(velDir.mul(positionLocal.y.mul(wispLength)));

    vVaporSeeds.assign(vec4(seedX, seedY, seedZ, seedTone));
    vVaporWorldDist.assign(vec4(worldPos, length(rel)));
    return worldPos;
  })();

  mat.colorNode = Fn(() => {
    const vUv = uv();
    const sX = vVaporSeeds.x;
    const sZ = vVaporSeeds.z;
    const sTone = vVaporSeeds.w;
    const wPos = vVaporWorldDist.xyz;

    const n1 = mx_noise_float(
      vec3(vUv.x.mul(3.6).add(sX.mul(12.0)), vUv.y.mul(2.4).add(u.uElapsed.mul(2.2)), sZ.mul(9.0)),
    )
      .mul(0.5)
      .add(0.5);

    const portDelta = wPos.sub(u.uPortWingPos);
    const stbdDelta = wPos.sub(u.uStbdWingPos);
    const dPortSq = dot(portDelta, portDelta);
    const dStbdSq = dot(stbdDelta, stbdDelta);
    const portXenon = exp(dPortSq.mul(-0.018));
    const stbdXenon = exp(dStbdSq.mul(-0.018));
    const portNavTiny = exp(dPortSq.mul(-0.18));
    const stbdNavTiny = exp(dStbdSq.mul(-0.18));

    const xenonGlow = vec3(0.88, 0.95, 1.0).mul(
      portXenon.add(stbdXenon).mul(u.uStrobePulse).mul(2.6),
    );
    const navEdgeTiny = vec3(1.0, 0.16, 0.12)
      .mul(portNavTiny.mul(0.28))
      .add(vec3(0.12, 1.0, 0.38).mul(stbdNavTiny.mul(0.28)))
      .mul(u.uWingLights);

    const darkShred = vec3(0.014, 0.024, 0.042);
    const silverShred = vec3(0.095, 0.132, 0.175);
    const stormShredBase = mix(
      darkShred,
      silverShred,
      clamp(n1.mul(0.68).add(sTone.mul(0.32)), float(0.0), float(1.0)),
    );
    const dayShredBase = mix(u.uCloudBaseAmbient.mul(0.75), u.uCloudTopAmbient.mul(1.08), n1).add(
      u.uSunColor.mul(u.uSunVisibility.mul(0.18)),
    );

    return mix(dayShredBase, stormShredBase, u.uImcCoreStrength.mul(0.82))
      .add(navEdgeTiny.mul(u.uLocalInCloud))
      .add(xenonGlow);
  })();

  mat.opacityNode = Fn(() => {
    const vUv = uv();
    const sX = vVaporSeeds.x;
    const sY = vVaporSeeds.y;
    const sZ = vVaporSeeds.z;
    const distFromCam = vVaporWorldDist.w;

    const centered = vUv.sub(0.5).mul(2.0);
    const radialSq = dot(centered, centered);
    const softOval = smoothstep(float(0.04), float(1.0), radialSq).oneMinus();

    const n1 = mx_noise_float(
      vec3(vUv.x.mul(3.6).add(sX.mul(12.0)), vUv.y.mul(2.4).add(u.uElapsed.mul(2.2)), sZ.mul(9.0)),
    )
      .mul(0.5)
      .add(0.5);
    const n2 = mx_noise_float(
      vec3(vUv.x.mul(7.8).sub(sY.mul(15.0)), vUv.y.mul(5.2).sub(u.uElapsed.mul(3.4)), sX.mul(6.0)),
    )
      .mul(0.5)
      .add(0.5);
    const shredMask = smoothstep(float(0.24), float(0.84), n1.mul(0.62).add(n2.mul(0.38)));

    const nearFade = smoothstep(uVaporMinDist, uVaporMinDist.add(3.8), distFromCam);
    const farFade = smoothstep(
      uVaporMinDist.add(12.0),
      uVaporMinDist.add(24.5),
      distFromCam,
    ).oneMinus();

    const alpha = clamp(
      softOval.mul(shredMask).mul(nearFade).mul(farFade).mul(uVaporOpacity).mul(0.36),
      float(0.0),
      float(0.38),
    );
    If(alpha.lessThan(0.008), () => {
      Discard();
    });
    return alpha;
  })();

  const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
  mesh.name = 'ImcRushingCloudVaporVolume';
  mesh.frustumCulled = false;
  mesh.renderOrder = 15;
  mesh.visible = false;

  const identity = new THREE.Matrix4();
  for (let i = 0; i < COUNT; i += 1) {
    mesh.setMatrixAt(i, identity);
  }
  mesh.instanceMatrix.needsUpdate = true;

  return { mesh, uVaporOpacity, uVaporVel, uVaporMinDist };
}
