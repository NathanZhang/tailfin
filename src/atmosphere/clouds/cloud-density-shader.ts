import {
  clamp,
  cos,
  dot,
  float,
  Fn,
  length,
  max,
  min,
  mix,
  pow,
  sin,
  smoothstep,
  texture3DLevel,
  textureLevel,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type * as THREE from 'three/webgpu';
import {
  CLOUD_CLUSTER_SCALE,
  CLOUD_GOLDEN_INV,
  CLOUD_ROT37_COS,
  CLOUD_ROT37_SIN,
  CLOUD_ROT58_COS,
  CLOUD_ROT58_SIN,
  INV_WEATHER_WORLD_SPAN,
  type AtmosphereUniforms,
} from '../atmosphere-uniforms';

export const evalCloudDomainWarpXZ = Fn(([xz]: [THREE.Node<'vec2'>]) => {
  const warpX = sin(dot(xz, vec2(0.000113, 0.000067)))
    .mul(210.0)
    .add(cos(dot(xz, vec2(-0.000089, 0.000137)).add(1.37)).mul(135.0))
    .add(sin(dot(xz, vec2(-0.000148, -0.000073)).add(2.61)).mul(70.0));
  const warpZ = cos(dot(xz, vec2(0.000071, -0.000119)).add(0.83))
    .mul(215.0)
    .add(sin(dot(xz, vec2(-0.000131, -0.000083)).add(2.19)).mul(130.0))
    .add(cos(dot(xz, vec2(0.000059, 0.000157)).add(4.07)).mul(70.0));
  return vec2(warpX, warpZ);
});

export function sampleWarpedWeatherMap(
  u: AtmosphereUniforms,
  worldXZ: THREE.Node<'vec2'>,
  warpXZ: THREE.Node<'vec2'>,
): THREE.Node<'vec4'> {
  const posWind = worldXZ.add(warpXZ).toConst();
  const uvA = posWind.mul(float(INV_WEATHER_WORLD_SPAN));
  const wA = textureLevel(u.weatherTexture, uvA, float(0.0)).toConst();

  const rotX = posWind.x.mul(float(CLOUD_ROT37_COS)).sub(posWind.y.mul(float(CLOUD_ROT37_SIN)));
  const rotZ = posWind.x.mul(float(CLOUD_ROT37_SIN)).add(posWind.y.mul(float(CLOUD_ROT37_COS)));
  const uvB = vec2(rotX, rotZ)
    .mul(float(INV_WEATHER_WORLD_SPAN * CLOUD_GOLDEN_INV))
    .add(vec2(0.31, 0.73));
  const wB = textureLevel(u.weatherTexture, uvB, float(0.0)).toConst();

  const cellMod = sin(dot(posWind, vec2(0.000173, -0.000119)).add(0.9))
    .mul(0.55)
    .add(cos(dot(posWind, vec2(-0.000131, -0.000197)).add(2.3)).mul(0.45))
    .toConst();

  const covGain = mix(float(0.76), float(1.24), wB.r).add(cellMod.mul(0.08));
  const cov = clamp(wA.r.mul(covGain), float(0.0), float(1.0));
  const tower = clamp(wA.g.mul(mix(float(0.74), float(1.28), wB.g)), float(0.0), float(1.0));
  const top = clamp(
    wA.b.mul(mix(float(0.8), float(1.2), wB.b)).add(cellMod.mul(0.07)),
    float(0.2),
    float(1.0),
  );
  const alto = mix(wA.a, wB.a, float(0.24));
  return vec4(cov, tower, top, alto);
}

export const evalHG = Fn(([cosT, g]: [THREE.Node<'float'>, THREE.Node<'float'>]) => {
  const g2 = g.mul(g);
  const denom = max(float(0.045), float(1.0).add(g2).sub(g.mul(2.0).mul(cosT)));
  return float(1.0)
    .sub(g2)
    .div(pow(denom, float(1.5)).mul(float(4.0 * Math.PI)));
});

export function createCloudField(u: AtmosphereUniforms) {
  return Fn(([p]: [THREE.Node<'vec3'>]) => {
    const cb = smoothstep(float(0.24), float(0.56), u.uStormDarkening).toConst();
    const lift = clamp(
      p.y.sub(u.uCloudBase).div(u.uCloudTop.sub(u.uCloudBase)),
      float(0),
      float(1),
    );
    const tilt = lift.mul(lift).mul(cb);
    const warpXZ = evalCloudDomainWarpXZ(p.xz).add(vec2(2230, -1450).mul(tilt)).toConst();
    const weather = sampleWarpedWeatherMap(u, p.xz, warpXZ).toConst();

    const weatherBaseVar = clamp(weather.a.sub(0.75).mul(2.8), float(-1.0), float(1.0));
    const baseWave1 = sin(dot(p.xz, vec2(0.00043, 0.00027)).add(warpXZ.x.mul(0.0022)));
    const baseWave2 = cos(dot(p.xz, vec2(-0.00033, 0.00053)).add(warpXZ.y.mul(0.0022)).add(1.4));
    const baseWave3 = sin(dot(p.xz, vec2(0.00081, -0.00067)).add(2.7)).mul(0.5);
    const baseWaveFbm = baseWave1.add(baseWave2).add(baseWave3).mul(0.4);
    const baseLift = clamp(
      weatherBaseVar.mul(210.0).add(baseWaveFbm.mul(195.0)),
      float(-320.0),
      float(320.0),
    ).toConst();

    const effectiveCloudBase = u.uCloudBase.add(baseLift).toConst();
    const slabThickness = max(float(450.0), u.uCloudTop.sub(effectiveCloudBase));
    const hRaw = p.y.sub(effectiveCloudBase).div(slabThickness);
    const hNorm = clamp(hRaw, float(0.0), float(1.0)).toConst();

    const heroDist = length(p.xz.sub(u.uHeroClearPos)).toConst();
    const heroWindow = smoothstep(float(1100.0), float(3400.0), heroDist);
    const clearFactor = mix(float(1.0), heroWindow, u.uHeroClearance);

    const vfrClusterWeight = clamp(
      float(1.0).sub(max(u.uOvercastMix.mul(2.2), u.uStormDarkening.mul(2.5))),
      float(0.0),
      float(1.0),
    ).toConst();
    const posWind = p.xz.add(warpXZ).toConst();
    const rotCX = posWind.x.mul(float(CLOUD_ROT58_COS)).sub(posWind.y.mul(float(CLOUD_ROT58_SIN)));
    const rotCZ = posWind.x.mul(float(CLOUD_ROT58_SIN)).add(posWind.y.mul(float(CLOUD_ROT58_COS)));
    const uvC = vec2(rotCX, rotCZ)
      .mul(float(INV_WEATHER_WORLD_SPAN * CLOUD_CLUSTER_SCALE))
      .add(vec2(0.67, 0.29));
    const wC = textureLevel(u.weatherTexture, uvC, float(0.0)).toConst();
    const clusterMask = smoothstep(float(0.22), float(0.78), wC.r).toConst();

    const vfrBreakStrength = vfrClusterWeight
      .mul(smoothstep(float(0.14), float(0.42), u.uCloudCoverage))
      .mul(smoothstep(float(0.62), float(0.96), u.uCloudCoverage).oneMinus());
    const clusterGain = mix(
      float(1.0),
      mix(float(0.32), float(1.26), clusterMask),
      vfrBreakStrength,
    );
    const stormCellBoost = smoothstep(float(0.22), float(0.76), weather.g)
      .mul(u.uStormDarkening)
      .mul(0.58);
    const synopticCov = clamp(
      weather.r.mul(clusterGain).mul(clearFactor).add(stormCellBoost).add(weather.g.mul(0.1)),
      float(0.0),
      float(1.0),
    );
    const stratusFill = u.uOvercastMix
      .mul(u.uOvercastMix)
      .mul(0.5)
      .mul(smoothstep(float(0.72), float(0.98), u.uCloudCoverage));
    const baseCov = max(mix(synopticCov, float(1.0), stratusFill), u.uImcCoreStrength.mul(0.96));
    const threshold = clamp(float(1.0).sub(u.uCloudCoverage), float(0.05), float(0.9));
    const cov = clamp(
      baseCov.sub(threshold).div(max(float(1.0).sub(threshold), float(0.1))),
      float(0.0),
      float(1.0),
    ).toConst();

    const variedTop = mix(weather.b, wC.b, float(0.45));
    const vfrDomeTop = clamp(
      variedTop
        .mul(mix(float(0.64), float(1.12), clusterMask))
        .mul(mix(float(0.64), float(1.16), wC.g))
        .add(0.16),
      float(0.38),
      float(1.0),
    );
    const updraft = smoothstep(
      float(0.36),
      float(0.87),
      weather.g.mul(0.37).add(wC.g.mul(0.35)).add(wC.a.sub(0.73).mul(0.9)).add(0.12),
    ).toConst();
    const stormTowerTop = mix(
      float(0.34),
      float(0.99),
      smoothstep(float(0.25), float(1.03), updraft),
    ).add(weather.b.sub(0.55).mul(0.39));
    const baseLocalTop = mix(mix(weather.b, vfrDomeTop, vfrClusterWeight), stormTowerTop, cb);
    const covDomeShape = mix(float(0.44), float(1.0), pow(max(cov, float(0.0001)), float(0.5)));
    const thermal = smoothstep(float(0.56), float(0.89), wC.a.mul(0.72).add(wC.g.mul(0.28)));
    const cap = mix(float(1), mix(float(0.48), float(1.13), thermal), vfrBreakStrength);
    const taperedTop = mix(baseLocalTop, baseLocalTop.mul(covDomeShape).mul(cap), vfrClusterWeight);
    const localTop = mix(taperedTop, float(1.0), u.uImcCoreStrength);
    const h = clamp(hRaw.div(max(localTop, float(0.18))), float(0.0), float(1.0)).toConst();

    const sheet = smoothstep(float(0.15), float(0.85), u.uOvercastMix).toConst();
    const shear = hNorm.mul(hNorm).mul(float(270).add(sheet.mul(440)).add(cb.mul(1200)));
    const along = vec2(dot(posWind, vec2(0.64, -0.43)), dot(posWind, vec2(0.63, 0.95)));
    const streaks = mix(posWind, along, sheet).toConst();
    const flow = vec3(streaks.x.add(shear), p.y, streaks.y.sub(shear.mul(0.68))).toConst();
    const scale = mix(float(1 / 8050), float(1 / 8700), cb);
    const uvw = flow.mul(
      vec3(scale, scale.mul(mix(float(0.84).sub(cb.mul(0.23)), float(1.45), sheet)), scale),
    );
    const rotated = vec3(
      uvw.x.mul(CLOUD_ROT37_COS).sub(uvw.z.mul(CLOUD_ROT37_SIN)),
      uvw.y.mul(0.8),
      uvw.x.mul(CLOUD_ROT37_SIN).add(uvw.z.mul(CLOUD_ROT37_COS)),
    )
      .mul(CLOUD_GOLDEN_INV)
      .add(vec3(0.37, 0.19, 0.61));
    const secondary = texture3DLevel(u.noise3DTexture, rotated, float(0)).toConst();
    const primary = texture3DLevel(
      u.noise3DTexture,
      uvw.add(secondary.gba.sub(0.44).mul(vec3(0.15, 0.115, 0.145))),
      float(0),
    ).toConst();
    const convection = dot(
      primary.sub(vec4(0.288, 0.442, 0.447, 0.445)),
      vec4(0.48, 0.27, 0.2, 0.14),
    )
      .add(secondary.r.sub(0.288).mul(0.29))
      .toConst();

    const tower = cov
      .sub(0.635)
      .mul(0.87)
      .add(convection.mul(1.15))
      .add(0.045)
      .sub(h.mul(h).mul(0.255))
      .sub(smoothstep(float(0.72), float(1.08), hRaw.div(max(localTop, float(0.18)))).mul(0.66));
    const feeder = cov
      .sub(0.505)
      .mul(0.62)
      .add(convection.mul(0.68))
      .add(weather.a.sub(0.76).mul(0.48))
      .sub(smoothstep(float(0.099), float(0.32), hNorm).mul(0.85))
      .sub(0.095);
    const ice = smoothstep(float(0.56), float(0.83), hNorm);
    const cell = updraft.mul(0.6).add(cov.mul(0.4)).toConst();
    const anvil = cb.mul(ice).mul(smoothstep(float(0.65), float(1), cell));
    const crest = float(0.73).add(weather.b.mul(0.21)).add(wC.b.sub(0.52).mul(0.16));
    const falloff = smoothstep(crest.sub(0.102), crest.add(0.1), hNorm);
    const stormCrest = cell
      .sub(0.828)
      .sub(hNorm.mul(0.16))
      .add(anvil.mul(0.183))
      .add(convection.mul(0.54))
      .sub(falloff.mul(0.63))
      .sub(cb.oneMinus());
    const banks = max(max(tower, feeder), stormCrest)
      .sub(clearFactor.oneMinus().mul(cb).mul(0.77))
      .mul(1.28);
    const inversion = float(0.405)
      .add(weather.b.mul(0.35))
      .add(wC.b.mul(0.16))
      .add(cov.sub(0.68).mul(0.26))
      .add(convection.mul(0.526));
    const stratus = inversion
      .sub(hRaw)
      .mul(1.76)
      .sub(smoothstep(float(0.25), float(0.55), cov).oneMinus().mul(0.32));
    const drySlot = weather.g.oneMinus().mul(0.39).add(wC.g.oneMinus().mul(0.24));
    const scud = hRaw.mul(2.85).sub(drySlot).add(convection.mul(1.43));
    const lower = mix(hRaw.mul(4).sub(0.12).add(convection.mul(0.43)), scud, sheet);
    const upper = hRaw.oneMinus().mul(3.5).sub(0.16);
    const field = min(min(upper, lower), mix(banks, stratus, sheet)).toConst();
    const normalizedHeight = mix(max(h, hNorm), hNorm, max(sheet, anvil));
    const meanDensity = smoothstep(float(-0.089), float(0.265), field);
    return vec4(field.add(0.5), normalizedHeight, hNorm, meanDensity);
  });
}
