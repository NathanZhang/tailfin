import { uniform } from 'three/tsl';
import * as THREE from 'three/webgpu';
import type {
  AtmosphereCloudsHandle,
  CameraMode,
  RegionPreset,
  WeatherPreset,
  WeatherStyle,
} from '@/contracts';
import type { WeatherMapData } from './clouds/cloud-noise';
import { advectCloudSample, BILLOW_SPAN, PLUME_SPAN } from './clouds/cloud-motion';
import type { SkyPalette } from './sky-shader';

export const NOISE_3D_SIZE = 96;
export const DETAIL_3D_SIZE = 64;
export const WEATHER_TEX_SIZE = 256;
export const WEATHER_WORLD_SPAN = 64_000;
export const INV_WEATHER_WORLD_SPAN = 1 / WEATHER_WORLD_SPAN;

export const EARTH_RADIUS_M = 6_371_000;
export const EARTH_CURVATURE_FACTOR = 0.5 / EARTH_RADIUS_M;
export const MAX_CLOUD_DIST = 115_000;
export const MARCH_ITERS = 132;
export const IMC_NEAR_ONLY = 0.85;
export const CLOUD_DETAIL_CUTOFF = 0.329;
export const BILLOW_WEIGHT = 0.455;
export const PLUME_WEIGHT = 0.231;
export const LOCAL_SUN_OFFSET_M = 52;

export const CLOUD_ROT37_COS = 0.7986355;
export const CLOUD_ROT37_SIN = 0.601815;
export const CLOUD_GOLDEN_INV = 0.6180339;
export const CLOUD_ROT58_COS = 0.5299193;
export const CLOUD_ROT58_SIN = -0.8480481;
export const CLOUD_CLUSTER_SCALE = 2.15;

export const CLOUD_RT_SCALE = 0.74;
export const MAX_CLOUD_RT_LONG_EDGE = 1280;
export const MAX_CLOUD_RESOLVE_EDGE = 2304;

export const DEG2RAD = Math.PI / 180;

export interface AtmosphereUniforms {
  readonly uElapsed: THREE.UniformNode<'float'>;
  readonly uSunDir: THREE.UniformNode<'vec3'>;
  readonly uSunColor: THREE.UniformNode<'color'>;
  readonly uLightDir: THREE.UniformNode<'vec3'>;
  readonly uLightColor: THREE.UniformNode<'color'>;
  readonly uZenithColor: THREE.UniformNode<'color'>;
  readonly uMidSkyColor: THREE.UniformNode<'color'>;
  readonly uHorizonColor: THREE.UniformNode<'color'>;
  readonly uHorizonWarmColor: THREE.UniformNode<'color'>;
  readonly uCloudTopAmbient: THREE.UniformNode<'color'>;
  readonly uCloudBaseAmbient: THREE.UniformNode<'color'>;
  readonly uGroundBounceColor: THREE.UniformNode<'color'>;
  readonly uEarthHorizonDip: THREE.UniformNode<'float'>;
  readonly uCameraPos: THREE.UniformNode<'vec3'>;
  readonly uAirframe: THREE.UniformNode<'vec4'>;
  readonly uCamProjInv: THREE.UniformNode<'mat4'>;
  readonly uCamWorld: THREE.UniformNode<'mat4'>;
  readonly uPrevViewProj: THREE.UniformNode<'mat4'>;
  readonly uCloudBase: THREE.UniformNode<'float'>;
  readonly uCloudTop: THREE.UniformNode<'float'>;
  readonly uCloudCoverage: THREE.UniformNode<'float'>;
  readonly uCloudDensityMult: THREE.UniformNode<'float'>;
  readonly uCloudSigma: THREE.UniformNode<'float'>;
  readonly uWindOffset: THREE.UniformNode<'vec2'>;
  readonly uWindAdvectStep: THREE.UniformNode<'vec2'>;
  readonly uCloudFlow: THREE.UniformNode<'vec4'>;
  readonly uCloudFlowStep: THREE.UniformNode<'vec4'>;
  readonly uCloudEddy: THREE.UniformNode<'vec4'>;
  readonly uHeroClearPos: THREE.UniformNode<'vec2'>;
  readonly uImcCoreStrength: THREE.UniformNode<'float'>;
  readonly uImcNearStart: THREE.UniformNode<'float'>;
  readonly uLocalInCloud: THREE.UniformNode<'float'>;
  readonly uSkyCover: THREE.UniformNode<'float'>;
  readonly uOvercastMix: THREE.UniformNode<'float'>;
  readonly uStormDarkening: THREE.UniformNode<'float'>;
  readonly uSunVisibility: THREE.UniformNode<'float'>;
  readonly uCirrusStrength: THREE.UniformNode<'float'>;
  readonly uRainColumn: THREE.UniformNode<'float'>;
  readonly uAerialExtinction: THREE.UniformNode<'float'>;
  readonly uHeroClearance: THREE.UniformNode<'float'>;
  readonly uCloudsEnabled: THREE.UniformNode<'float'>;
  readonly uLightningAxis: THREE.UniformNode<'vec3'>;
  readonly uLightningPos: THREE.UniformNode<'vec3'>;
  readonly uLightningIntensity: THREE.UniformNode<'float'>;
  readonly uWingLights: THREE.UniformNode<'float'>;
  readonly uStrobePulse: THREE.UniformNode<'float'>;
  readonly uPortWingPos: THREE.UniformNode<'vec3'>;
  readonly uStbdWingPos: THREE.UniformNode<'vec3'>;
  readonly uParticleOrigin: THREE.UniformNode<'vec2'>;
  readonly uVaporScroll: THREE.UniformNode<'vec3'>;
  readonly uAircraftFwd: THREE.UniformNode<'vec3'>;
  readonly uCockpitRainStrength: THREE.UniformNode<'float'>;
  readonly uAircraftSpeedNorm: THREE.UniformNode<'float'>;
  readonly uTemporalJitter: THREE.UniformNode<'float'>;
  readonly uHistoryValid: THREE.UniformNode<'float'>;
  readonly uMotionFactor: THREE.UniformNode<'float'>;
  readonly uCloudStridePhase: THREE.UniformNode<'vec2'>;
  readonly uCloudSubpixel: THREE.UniformNode<'vec2'>;
  readonly uResolveResolution: THREE.UniformNode<'vec2'>;
  readonly uCloudResolution: THREE.UniformNode<'vec2'>;
  readonly uCloudInvResolution: THREE.UniformNode<'vec2'>;
  readonly weatherTexture: THREE.DataTexture;
  readonly noise3DTexture: THREE.Data3DTexture;
  readonly detail3DTexture: THREE.Data3DTexture;
}

export interface ExtendedAtmosphereCloudsHandle extends AtmosphereCloudsHandle {
  readonly uniforms: AtmosphereUniforms;
}

export function createAtmosphereUniforms(params: {
  sunDirection: THREE.Vector3;
  palette: SkyPalette;
  initStyle: Readonly<WeatherStyle>;
  initCoverage: number;
  initWeather: WeatherPreset;
  initCloudsActive?: boolean;
  initCamMode: CameraMode;
  initSpawnX: number;
  initSpawnZ: number;
  initAltMeters: number;
  weatherTexture: THREE.DataTexture;
  noise3DTexture: THREE.Data3DTexture;
  detail3DTexture: THREE.Data3DTexture;
}): AtmosphereUniforms {
  const {
    sunDirection,
    palette,
    initStyle,
    initCoverage,
    initWeather,
    initCloudsActive = true,
    initCamMode,
    initSpawnX,
    initSpawnZ,
    initAltMeters,
    weatherTexture,
    noise3DTexture,
    detail3DTexture,
  } = params;

  return {
    uElapsed: uniform(0),
    uSunDir: uniform(sunDirection.clone()),
    uSunColor: uniform(palette.sunColor.clone()),
    uLightDir: uniform(sunDirection.clone()),
    uLightColor: uniform(palette.sunColor.clone()),
    uZenithColor: uniform(palette.zenithColor.clone()),
    uMidSkyColor: uniform(palette.midSkyColor.clone()),
    uHorizonColor: uniform(palette.horizonColor.clone()),
    uHorizonWarmColor: uniform(palette.horizonWarmColor.clone()),
    uCloudTopAmbient: uniform(palette.cloudTopAmbient.clone()),
    uCloudBaseAmbient: uniform(palette.cloudBaseAmbient.clone()),
    uGroundBounceColor: uniform(palette.groundBounceColor.clone()),
    uEarthHorizonDip: uniform(Math.sqrt((2 * Math.max(0, initAltMeters)) / EARTH_RADIUS_M)),
    uCameraPos: uniform(new THREE.Vector3(initSpawnX, initAltMeters, initSpawnZ)),
    uAirframe: uniform(new THREE.Vector4(0, 0, 0, 0)),
    uCamProjInv: uniform(new THREE.Matrix4()),
    uCamWorld: uniform(new THREE.Matrix4()),
    uPrevViewProj: uniform(new THREE.Matrix4()),
    uCloudBase: uniform(initStyle.cloudBase),
    uCloudTop: uniform(initStyle.cloudTop),
    uCloudCoverage: uniform(
      initCloudsActive
        ? THREE.MathUtils.clamp(
            initCoverage * initStyle.coverageScale + initStyle.coverageBias,
            0.06,
            0.98,
          )
        : 0.0,
    ),
    uCloudDensityMult: uniform(initStyle.densityMultiplier),
    uCloudSigma: uniform(initStyle.extinctionSigma),
    uWindOffset: uniform(new THREE.Vector2(0, 0)),
    uWindAdvectStep: uniform(new THREE.Vector2(0, 0)),
    uCloudFlow: uniform(new THREE.Vector4(0, 0, 0, 0)),
    uCloudFlowStep: uniform(new THREE.Vector4(0, 0, 0, 0)),
    uCloudEddy: uniform(new THREE.Vector4(0, 0, 0, 0.13)),
    uHeroClearPos: uniform(new THREE.Vector2(initSpawnX, initSpawnZ)),
    uImcCoreStrength: uniform(initStyle.imcCoreStrength),
    uImcNearStart: uniform(initCamMode === 'cockpit' ? 3.4 : 14.8),
    uLocalInCloud: uniform(initCloudsActive && initWeather === 'imc-storm' ? 0.96 : 0.0),
    uSkyCover: uniform(initStyle.overcastMix),
    uOvercastMix: uniform(initStyle.overcastMix),
    uStormDarkening: uniform(initStyle.stormDarkening),
    uSunVisibility: uniform(initStyle.sunVisibility),
    uCirrusStrength: uniform(initCloudsActive ? initStyle.cirrusStrength : 0.0),
    uRainColumn: uniform(initStyle.rainIntensity),
    uAerialExtinction: uniform(initStyle.aerialExtinction),
    uHeroClearance: uniform(initStyle.heroClearance),
    uCloudsEnabled: uniform(initCloudsActive ? 1.0 : 0.0),
    uLightningAxis: uniform(new THREE.Vector3(0, 1, 0)),
    uLightningPos: uniform(new THREE.Vector3(initSpawnX, 10_800, initSpawnZ - 6200)),
    uLightningIntensity: uniform(0.0),
    uWingLights: uniform(0.0),
    uStrobePulse: uniform(0.0),
    uPortWingPos: uniform(new THREE.Vector3()),
    uStbdWingPos: uniform(new THREE.Vector3()),
    uParticleOrigin: uniform(new THREE.Vector2()),
    uVaporScroll: uniform(new THREE.Vector3(0, 0, 0)),
    uAircraftFwd: uniform(new THREE.Vector3(0, 0, -1)),
    uCockpitRainStrength: uniform(0.0),
    uAircraftSpeedNorm: uniform(0.85),
    uTemporalJitter: uniform(0.0),
    uHistoryValid: uniform(0.0),
    uMotionFactor: uniform(0.0),
    uCloudStridePhase: uniform(new THREE.Vector2(1, 0)),
    uCloudSubpixel: uniform(new THREE.Vector2()),
    uResolveResolution: uniform(new THREE.Vector2(1920, 1080)),
    uCloudResolution: uniform(new THREE.Vector2(1280, 720)),
    uCloudInvResolution: uniform(new THREE.Vector2(1 / 1280, 1 / 720)),
    weatherTexture,
    noise3DTexture,
    detail3DTexture,
  };
}

function samplePeriodicRgba(
  bytes: ArrayLike<number>,
  size: number,
  u: number,
  v: number,
  w?: number,
): readonly [number, number, number, number] {
  const px = (u - Math.floor(u)) * size - 0.5;
  const py = (v - Math.floor(v)) * size - 0.5;
  const pz = w === undefined ? 0 : (w - Math.floor(w)) * size - 0.5;
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const z0 = Math.floor(pz);
  const tx = px - x0;
  const ty = py - y0;
  const tz = pz - z0;
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 0;
  for (let dz = 0; dz <= (w === undefined ? 0 : 1); dz += 1) {
    const plane = ((z0 + dz + size) % size) * size;
    for (let dy = 0; dy < 2; dy += 1) {
      const row = (plane + ((y0 + dy + size) % size)) * size;
      for (let dx = 0; dx < 2; dx += 1) {
        const idx = (row + ((x0 + dx + size) % size)) * 4;
        const weight = ((dx ? tx : 1 - tx) * (dy ? ty : 1 - ty) * (dz ? tz : 1 - tz)) / 255;
        r += (bytes[idx] ?? 0) * weight;
        g += (bytes[idx + 1] ?? 0) * weight;
        b += (bytes[idx + 2] ?? 0) * weight;
        a += (bytes[idx + 3] ?? 0) * weight;
      }
    }
  }
  return [r, g, b, a];
}

export function moveWeatherFrame(offset: THREE.Vector2, x: number, z: number) {
  offset.x += x * INV_WEATHER_WORLD_SPAN;
  offset.y += z * INV_WEATHER_WORLD_SPAN;
}

export function sampleCloudDensityOnCpu(
  u: AtmosphereUniforms,
  weatherMap: WeatherMapData,
  worldX: number,
  worldY: number,
  worldZ: number,
): number {
  const imcCore = u.uImcCoreStrength.value;
  if (u.uCloudsEnabled.value < 0.5) return 0;
  if (imcCore > IMC_NEAR_ONLY) return 0.96;

  const base = u.uCloudBase.value;
  const top = u.uCloudTop.value;
  if (worldY < base - 360 || worldY > top + 160) return 0;
  const [x, y, z] = advectCloudSample(
    worldX + u.uWindOffset.value.x * WEATHER_WORLD_SPAN,
    worldY,
    worldZ + u.uWindOffset.value.y * WEATHER_WORLD_SPAN,
    THREE.MathUtils.clamp((worldY - base) / (top - base), 0, 1),
    u.uCloudFlow.value,
  );

  const storm = u.uStormDarkening.value;
  const cb = THREE.MathUtils.smoothstep(storm, 0.24, 0.56);
  const tilt = THREE.MathUtils.clamp((y - base) / (top - base), 0, 1) ** 2 * cb;
  const warpX =
    2230 * tilt +
    Math.sin(x * 0.000113 + z * 0.000067) * 210 +
    Math.cos(x * -0.000089 + z * 0.000137 + 1.37) * 135 +
    Math.sin(x * -0.000148 + z * -0.000073 + 2.61) * 70;
  const warpZ =
    -1450 * tilt +
    Math.cos(x * 0.000071 + z * -0.000119 + 0.83) * 215 +
    Math.sin(x * -0.000131 + z * -0.000083 + 2.19) * 130 +
    Math.cos(x * 0.000059 + z * 0.000157 + 4.07) * 70;
  const wx = x + warpX;
  const wz = z + warpZ;

  const [wAr, wAg, wAb, wAa] = samplePeriodicRgba(
    weatherMap.bytes,
    WEATHER_TEX_SIZE,
    wx * INV_WEATHER_WORLD_SPAN,
    wz * INV_WEATHER_WORLD_SPAN,
  );
  const rotX = wx * CLOUD_ROT37_COS - wz * CLOUD_ROT37_SIN;
  const rotZ = wx * CLOUD_ROT37_SIN + wz * CLOUD_ROT37_COS;
  const [wBr, wBg, wBb, wBa] = samplePeriodicRgba(
    weatherMap.bytes,
    WEATHER_TEX_SIZE,
    rotX * INV_WEATHER_WORLD_SPAN * CLOUD_GOLDEN_INV + 0.31,
    rotZ * INV_WEATHER_WORLD_SPAN * CLOUD_GOLDEN_INV + 0.73,
  );

  const cellMod =
    Math.sin(wx * 0.000173 - wz * 0.000119 + 0.9) * 0.55 +
    Math.cos(wx * -0.000131 - wz * 0.000197 + 2.3) * 0.45;
  const weatherR = THREE.MathUtils.clamp(wAr * (0.76 + 0.48 * wBr + cellMod * 0.08), 0, 1);
  const weatherG = THREE.MathUtils.clamp(wAg * (0.74 + 0.54 * wBg), 0, 1);
  const weatherB = THREE.MathUtils.clamp(wAb * (0.8 + 0.4 * wBb) + cellMod * 0.07, 0.2, 1);
  const weatherA = wAa * 0.76 + wBa * 0.24;

  const weatherBaseVar = THREE.MathUtils.clamp((weatherA - 0.75) * 2.8, -1, 1);
  const baseWaveFbm =
    (Math.sin(x * 0.00043 + z * 0.00027 + warpX * 0.0022) +
      Math.cos(x * -0.00033 + z * 0.00053 + warpZ * 0.0022 + 1.4) +
      Math.sin(x * 0.00081 - z * 0.00067 + 2.7) * 0.5) *
    0.4;
  const baseLift = THREE.MathUtils.clamp(weatherBaseVar * 210 + baseWaveFbm * 195, -320, 320);
  const effectiveBase = base + baseLift;

  const hRaw = (y - effectiveBase) / Math.max(450, top - effectiveBase);

  const dxHero = x - u.uHeroClearPos.value.x;
  const dzHero = z - u.uHeroClearPos.value.y;
  const heroDist = Math.hypot(dxHero, dzHero);
  const heroWindow = THREE.MathUtils.smoothstep(heroDist, 1100, 3400);
  const clearFactor = THREE.MathUtils.lerp(1.0, heroWindow, u.uHeroClearance.value);

  const vfrClusterWeight = THREE.MathUtils.clamp(
    1.0 - Math.max(u.uOvercastMix.value * 2.2, u.uStormDarkening.value * 2.5),
    0,
    1,
  );
  const rotCX = wx * CLOUD_ROT58_COS - wz * CLOUD_ROT58_SIN;
  const rotCZ = wx * CLOUD_ROT58_SIN + wz * CLOUD_ROT58_COS;
  const [wCr, wCg, wCb, wCa] = samplePeriodicRgba(
    weatherMap.bytes,
    WEATHER_TEX_SIZE,
    rotCX * INV_WEATHER_WORLD_SPAN * CLOUD_CLUSTER_SCALE + 0.67,
    rotCZ * INV_WEATHER_WORLD_SPAN * CLOUD_CLUSTER_SCALE + 0.29,
  );
  const clusterMask = THREE.MathUtils.smoothstep(wCr, 0.22, 0.78);
  const vfrBreakStrength =
    vfrClusterWeight *
    THREE.MathUtils.smoothstep(u.uCloudCoverage.value, 0.14, 0.42) *
    (1.0 - THREE.MathUtils.smoothstep(u.uCloudCoverage.value, 0.62, 0.96));
  const clusterGain = THREE.MathUtils.lerp(
    1.0,
    THREE.MathUtils.lerp(0.32, 1.26, clusterMask),
    vfrBreakStrength,
  );
  const { clamp, lerp, smoothstep } = THREE.MathUtils;
  const stormCellBoost = smoothstep(weatherG, 0.22, 0.76) * storm * 0.58;
  const synopticCov = clamp(
    weatherR * clusterGain * clearFactor + stormCellBoost + weatherG * 0.1,
    0,
    1,
  );
  const stratusFill =
    u.uOvercastMix.value ** 2 * 0.5 * smoothstep(u.uCloudCoverage.value, 0.72, 0.98);
  const baseCov = Math.max(lerp(synopticCov, 1, stratusFill), imcCore * 0.96);
  const threshold = THREE.MathUtils.clamp(1.0 - u.uCloudCoverage.value, 0.05, 0.9);
  const cov = THREE.MathUtils.clamp((baseCov - threshold) / Math.max(1.0 - threshold, 0.1), 0, 1);

  const variedTop = lerp(weatherB, wCb, 0.45);
  const vfrDomeTop = clamp(
    variedTop * lerp(0.64, 1.12, clusterMask) * lerp(0.64, 1.16, wCg) + 0.16,
    0.38,
    1,
  );
  const updraft = smoothstep(weatherG * 0.37 + wCg * 0.35 + (wCa - 0.73) * 0.9 + 0.12, 0.36, 0.87);
  const stormTowerTop =
    lerp(0.34, 0.99, smoothstep(updraft, 0.25, 1.03)) + (weatherB - 0.55) * 0.39;
  const baseLocalTop = lerp(lerp(weatherB, vfrDomeTop, vfrClusterWeight), stormTowerTop, cb);
  const covDomeShape = lerp(0.44, 1, Math.sqrt(Math.max(cov, 0.0001)));
  const thermal = smoothstep(wCa * 0.72 + wCg * 0.28, 0.56, 0.89);
  const cap = lerp(1, lerp(0.48, 1.13, thermal), vfrBreakStrength);
  const taperedTop = lerp(baseLocalTop, baseLocalTop * covDomeShape * cap, vfrClusterWeight);
  const localTop = lerp(taperedTop, 1, imcCore);
  const h = clamp(hRaw / Math.max(localTop, 0.18), 0, 1);

  const { data, width } = u.noise3DTexture.image;
  if (!data) return 0;
  const sheet = smoothstep(u.uOvercastMix.value, 0.15, 0.85);
  const normalized = clamp(hRaw, 0, 1);
  const shear = normalized ** 2 * (270 + sheet * 440 + cb * 1200);
  const scale = lerp(1 / 8050, 1 / 8700, cb);
  const sx = (lerp(wx, wx * 0.64 - wz * 0.43, sheet) + shear) * scale;
  const sy = y * scale * lerp(0.84 - cb * 0.23, 1.45, sheet);
  const sz = (lerp(wz, wx * 0.63 + wz * 0.95, sheet) - shear * 0.68) * scale;
  const [r, g, b, a] = samplePeriodicRgba(
    data,
    width,
    (sx * CLOUD_ROT37_COS - sz * CLOUD_ROT37_SIN) * CLOUD_GOLDEN_INV + 0.37,
    sy * 0.8 * CLOUD_GOLDEN_INV + 0.19,
    (sx * CLOUD_ROT37_SIN + sz * CLOUD_ROT37_COS) * CLOUD_GOLDEN_INV + 0.61,
  );
  const [pr, pg, pb, pa] = samplePeriodicRgba(
    data,
    width,
    sx + (g - 0.44) * 0.15,
    sy + (b - 0.44) * 0.115,
    sz + (a - 0.44) * 0.145,
  );
  const convection =
    (pr - 0.288) * 0.48 +
    (pg - 0.442) * 0.27 +
    (pb - 0.447) * 0.2 +
    (pa - 0.445) * 0.14 +
    (r - 0.288) * 0.29;
  const tower =
    (cov - 0.635) * 0.87 +
    convection * 1.15 +
    0.045 -
    h * h * 0.255 -
    smoothstep(hRaw / Math.max(localTop, 0.18), 0.72, 1.08) * 0.66;
  const feeder =
    (cov - 0.505) * 0.62 +
    convection * 0.68 +
    (weatherA - 0.76) * 0.48 -
    smoothstep(normalized, 0.099, 0.32) * 0.85 -
    0.095;
  const cell = updraft * 0.6 + cov * 0.4;
  const anvil = cb * smoothstep(normalized, 0.56, 0.83) * smoothstep(cell, 0.65, 1);
  const crest = 0.73 + weatherB * 0.21 + (wCb - 0.52) * 0.16;
  const falloff = smoothstep(normalized, crest - 0.102, crest + 0.1);
  const stormCrest =
    cell -
    0.828 -
    normalized * 0.16 +
    anvil * 0.183 +
    convection * 0.54 -
    falloff * 0.63 -
    (1 - cb);
  const banks = (Math.max(tower, feeder, stormCrest) - (1 - clearFactor) * cb * 0.77) * 1.28;
  const inversion = 0.405 + weatherB * 0.35 + wCb * 0.16 + (cov - 0.68) * 0.26 + convection * 0.526;
  const stratus = (inversion - hRaw) * 1.76 - (1 - smoothstep(cov, 0.25, 0.55)) * 0.32;
  const drySlot = (1 - weatherG) * 0.39 + (1 - wCg) * 0.24;
  const lower = lerp(
    hRaw * 4 - 0.12 + convection * 0.43,
    hRaw * 2.85 - drySlot + convection * 1.43,
    sheet,
  );
  const upper = (1 - hRaw) * 3.5 - 0.16;
  const field = Math.min(lower, upper, lerp(banks, stratus, sheet));
  if (field + 0.5 < CLOUD_DETAIL_CUTOFF || normalized <= 0 || normalized >= 1) return 0;

  const detail = u.detail3DTexture.image;
  if (!detail.data) return 0;
  const dx = x * (1 - sheet * 0.12);
  const dy = y * (1 + sheet * 0.52 + storm * 0.12 * smoothstep(normalized, 0.73, 0.94));
  const drift = u.uCloudEddy.value;
  const [large, vx, vy, vz] = samplePeriodicRgba(
    detail.data,
    detail.width,
    dx / BILLOW_SPAN + drift.x,
    dy / BILLOW_SPAN + drift.y,
    z / BILLOW_SPAN + drift.z,
  );
  const [medium] = samplePeriodicRgba(
    detail.data,
    detail.width,
    (dx * 0.8 - z * 0.6) / PLUME_SPAN + (vx - 0.5) * drift.w + drift.x * 2,
    (dx * 0.36 + dy * 0.8 + z * 0.48) / PLUME_SPAN + (vy - 0.5) * drift.w + drift.y * 2,
    (dx * 0.48 - dy * 0.6 + z * 0.64) / PLUME_SPAN + (vz - 0.5) * drift.w + drift.z * 2,
  );
  const humidity = field + (large - 0.5) * BILLOW_WEIGHT + (medium - 0.5) * PLUME_WEIGHT;
  const fade = smoothstep(normalized, 0, 0.045) * (1 - smoothstep(normalized, 0.93, 1));
  return smoothstep(humidity, -0.028, 0.214) * fade;
}

export type SkyRadianceEvalFn = (
  rayDir: THREE.Node<'vec3'>,
  includeSunDisc: THREE.Node<'float'>,
  includeCirrus: THREE.Node<'float'>,
) => THREE.Node<'vec3'>;

export type RegionKey = RegionPreset;
