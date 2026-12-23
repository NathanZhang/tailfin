import { DisposableBag } from '@engine/core/disposable';
import { createLightningPass } from './weather/lightning-pass';
import { createFlightPrecipitation } from './weather/flight-precipitation';
import { float } from 'three/tsl';
import * as THREE from 'three/webgpu';
import { cockpitView, FLEET } from '@/config/fleet.catalog';
import { updateWingLights } from './wing-lights';
import { DEFAULT_FLIGHT_SETTINGS } from '@/config/constants';
import { REGION_SPAWNS } from '@/config/regions.catalog';
import { isSkyClearWeather, resolveWeatherStyle } from '@/config/weather.presets';
import type {
  AtmosphereUpdateInput,
  CameraMode,
  FlightSettings,
  CloudShadowSampleFn,
  RegionPreset,
  WeatherPreset,
  WeatherStyle,
} from '@/contracts';
import {
  DEFAULT_ORIGIN_LAT,
  DEFAULT_ORIGIN_LON,
  METERS_PER_LAT_DEG,
} from '@/world/world-constants';
import { blendWeatherStyleInPlace, createAtmosphereLightingRig } from './atmosphere-rig';
import {
  createAtmosphereUniforms,
  EARTH_RADIUS_M,
  moveWeatherFrame,
  WEATHER_WORLD_SPAN,
  sampleCloudDensityOnCpu,
  type AtmosphereUniforms,
  type ExtendedAtmosphereCloudsHandle,
} from './atmosphere-uniforms';
import { buildCloudCompositeNode } from './clouds/cloud-composite-shader';
import { setCloudMotion } from './clouds/cloud-motion';
import {
  createCloudDetail3DTexture,
  createCloudNoise3DTexture,
  createWeatherMapTexture,
} from './clouds/cloud-noise';
import { VolumetricCloudTemporalNode } from './clouds/cloud-raymarch-pass';
import { createCloudHistory } from './clouds/cloud-history';
import { createCloudVolume } from './clouds/cloud-volume';

import {
  computeSunDirection,
  createAerialPerspectiveFn,
  createSkyPalette,
  createSkyRadianceEval,
  updateSkyPalette,
} from './sky-shader';

export type { AtmosphereUniforms, ExtendedAtmosphereCloudsHandle };

export function createAtmosphereClouds(
  scene: THREE.Scene,
  renderer: THREE.WebGPURenderer,
  initialParams: Partial<FlightSettings> = {},
): ExtendedAtmosphereCloudsHandle {
  const disposables = new DisposableBag();
  const group = new THREE.Group();
  group.name = 'AtmosphereGroup';

  const initWeather: WeatherPreset = initialParams.weather ?? DEFAULT_FLIGHT_SETTINGS.weather;
  const initSunEl = initialParams.sunElevation ?? DEFAULT_FLIGHT_SETTINGS.sunElevation;
  const initSunAz = initialParams.sunAzimuth ?? DEFAULT_FLIGHT_SETTINGS.sunAzimuth;
  const initCoverage = initialParams.cloudCoverage ?? DEFAULT_FLIGHT_SETTINGS.cloudCoverage;
  const initRegion: RegionPreset = initialParams.region ?? DEFAULT_FLIGHT_SETTINGS.region;
  const initCamMode: CameraMode = initialParams.cameraMode ?? DEFAULT_FLIGHT_SETTINGS.cameraMode;
  const initSpawn = REGION_SPAWNS[initRegion];
  const initAltMeters =
    initialParams.targetAltitudeMeters ?? DEFAULT_FLIGHT_SETTINGS.targetAltitudeMeters;

  const noise3DTexture = disposables.track(createCloudNoise3DTexture());
  const detail3DTexture = disposables.track(createCloudDetail3DTexture());
  const weatherMap = createWeatherMapTexture();
  disposables.track(weatherMap.texture);

  const sunDirection = computeSunDirection(initSunEl, initSunAz, new THREE.Vector3());
  const initIsSkyClear = isSkyClearWeather(initWeather);
  const initCloudsActive = !initIsSkyClear && initCoverage > 0.005;
  const initStyle = resolveWeatherStyle(initWeather);
  const palette = createSkyPalette();
  updateSkyPalette(
    palette,
    initSunEl,
    initAltMeters,
    initStyle.overcastMix,
    initStyle.stormDarkening,
    initStyle.sunIntensityScale,
    initStyle.hemiIntensityScale,
  );

  const uniforms = createAtmosphereUniforms({
    sunDirection,
    palette,
    initStyle,
    initCoverage,
    initWeather,
    initCloudsActive,
    initCamMode,
    initSpawnX: initSpawn.x,
    initSpawnZ: initSpawn.z,
    initAltMeters,
    weatherTexture: weatherMap.texture,
    noise3DTexture,
    detail3DTexture,
  });

  const volume = createCloudVolume(uniforms);
  disposables.add(() => volume.dispose());
  const evalSkyRadiance = createSkyRadianceEval(uniforms);
  const rig = createAtmosphereLightingRig({
    scene,
    renderer,
    group,
    disposables,
    palette,
    sunDirection,
    evalSkyRadiance,
  });

  const precipitation = createFlightPrecipitation(
    disposables,
    group,
    renderer,
    uniforms,
    initStyle.rainIntensity,
  );
  scene.add(group);
  disposables.add(() => {
    scene.remove(group);
  });

  rig.rebuildSkyPMREM(initWeather, initSunEl, initSunAz, 0);

  const applyAerialPerspective = createAerialPerspectiveFn(uniforms);
  const sampleCloudShadow: CloudShadowSampleFn = (worldPosXZ, height) =>
    volume.surfaceLight(worldPosXZ, height ?? float(0));

  const currentStyle: WeatherStyle = { ...initStyle };
  let curRainIntensity = initStyle.rainIntensity;
  let curRainWetness = initStyle.rainWetness;
  const surfaceSun = new THREE.Color();
  const lightning = createLightningPass(uniforms);
  disposables.add(() => lightning.dispose());
  let lastSunEl = initSunEl;
  let lastSunAz = initSunAz;
  let curWindSpeedX = initStyle.windSpeedX;
  let curWindSpeedZ = initStyle.windSpeedZ;

  let temporalNode: VolumetricCloudTemporalNode | null = null;
  const cloudHistory = createCloudHistory();
  let cloudTime = 0;
  let lastCameraMode: CameraMode = initCamMode;
  let lastAircraft: AtmosphereUpdateInput['aircraft'] =
    initialParams.aircraft ?? DEFAULT_FLIGHT_SETTINGS.aircraft;
  let lastRegion: RegionPreset = initRegion;
  let lastWeather: WeatherPreset = initWeather;
  let lastCloudsActive = initCloudsActive;
  let localInCloudSmooth = initCloudsActive && initWeather === 'imc-storm' ? 0.96 : 0.0;
  const heroClearAnchorXZ = new THREE.Vector2(initSpawn.x, initSpawn.z);

  const _camPos = new THREE.Vector3();
  const resetTemporalHistory = (): void => {
    cloudHistory.reset();
    uniforms.uHistoryValid.value = 0.0;
    temporalNode?.requestHistoryReset();
  };

  const shiftOrigin = (shiftX: number, shiftZ: number): void => {
    moveWeatherFrame(uniforms.uWindOffset.value, shiftX, shiftZ);
    precipitation.shiftOrigin(shiftX, shiftZ);
    lightning.shift(shiftX, shiftZ);
    uniforms.uLightningPos.value.x -= shiftX;
    uniforms.uLightningPos.value.z -= shiftZ;
    cloudHistory.rebase(shiftX, shiftZ);
  };

  const resetWeatherOrigin = (aircraft: THREE.Vector3, lat: number, lon: number): void => {
    const span = WEATHER_WORLD_SPAN * 4;
    const x =
      ((lon - DEFAULT_ORIGIN_LON) * METERS_PER_LAT_DEG * Math.cos(THREE.MathUtils.degToRad(lat))) %
      span;
    const z = ((DEFAULT_ORIGIN_LAT - lat) * METERS_PER_LAT_DEG) % span;
    uniforms.uWindOffset.value.set(0, 0);
    cloudTime = 0;
    setCloudMotion(uniforms, currentStyle, cloudTime);
    moveWeatherFrame(uniforms.uWindOffset.value, x, z);
    heroClearAnchorXZ.set(x + aircraft.x, z + aircraft.z);
    uniforms.uHeroClearPos.value.copy(heroClearAnchorXZ);
    precipitation.reset();
    lightning.reset();
    localInCloudSmooth = 0;
    resetTemporalHistory();
  };

  const createVolumetricCloudCompositeNode = (
    sceneColorNode: THREE.Node<'vec4'>,
    sceneDepthNode: THREE.TextureNode,
    camera: THREE.PerspectiveCamera,
  ): THREE.Node<'vec4'> => {
    camera.updateMatrixWorld();
    uniforms.uCamProjInv.value.copy(camera.projectionMatrixInverse);
    uniforms.uCamWorld.value.copy(camera.matrixWorld);
    camera.getWorldPosition(uniforms.uCameraPos.value);
    uniforms.uPrevViewProj.value.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );

    const cloudPassNode = new VolumetricCloudTemporalNode(
      uniforms,
      sceneDepthNode,
      evalSkyRadiance,
      volume,
    );
    temporalNode = cloudPassNode;
    disposables.add(() => {
      if (temporalNode === cloudPassNode) {
        temporalNode = null;
      }
      cloudPassNode.dispose();
    });

    return buildCloudCompositeNode({
      u: uniforms,
      volume,
      lightning,
      windshield: precipitation.windshield,
      sceneColorNode: sceneColorNode as THREE.TextureNode,
      sceneDepthNode,
      resolvedCloudTex: cloudPassNode.getResolvedTextureNode(),
    });
  };

  const updateCloudPass = (
    _renderer: THREE.WebGPURenderer,
    camera: THREE.PerspectiveCamera,
    _sceneDepthTexture?: THREE.Texture | null,
  ): void => {
    lightning.render(_renderer, camera, sampleCloudDensityCPU);
    if (uniforms.uCloudsEnabled.value < 0.5 && uniforms.uCockpitRainStrength.value <= 0.01) {
      return;
    }
    camera.updateMatrixWorld();
    uniforms.uCamProjInv.value.copy(camera.projectionMatrixInverse);
    uniforms.uCamWorld.value.copy(camera.matrixWorld);
    camera.getWorldPosition(uniforms.uCameraPos.value);
    const step = cloudHistory.begin(camera, uniforms.uCloudFlow.value);
    if (!step.valid) temporalNode?.requestHistoryReset();
    uniforms.uPrevViewProj.value.copy(step.previous);
    uniforms.uMotionFactor.value = step.motion;
    uniforms.uTemporalJitter.value = step.sample;
    uniforms.uWindAdvectStep.value.copy(step.wind);
    uniforms.uCloudFlowStep.value.copy(step.flow);
    volume.update(_renderer);
  };

  const sampleCloudDensityCPU = (x: number, y: number, z: number, _elapsed: number): number =>
    sampleCloudDensityOnCpu(uniforms, weatherMap, x, y, z);

  const update = (input: AtmosphereUpdateInput): void => {
    const dt = Math.min(Math.max(input.dt, 0), 0.1);
    uniforms.uElapsed.value = input.elapsed;

    const velX = input.aircraftVel.x;
    const velZ = input.aircraftVel.z;
    const horizSpeed = Math.hypot(velX, velZ);
    const fwdX = horizSpeed > 1.0 ? velX / horizSpeed : -0.25;
    const fwdZ = horizSpeed > 1.0 ? velZ / horizSpeed : -0.968;

    const weatherKey: WeatherPreset = input.weather;
    const isSkyClear = isSkyClearWeather(weatherKey);
    const cloudsActive = input.cloudsVisible && !isSkyClear && input.cloudCoverage > 0.005;
    const isImcStorm = cloudsActive && weatherKey === 'imc-storm';
    const isCockpit = cockpitView(input.aircraft, input.cameraMode) !== null;
    uniforms.uImcNearStart.value = isCockpit ? 3.4 : 14.8;

    const weatherChangedJump = weatherKey !== lastWeather;
    const regionChanged = input.region !== lastRegion;

    if (
      Math.abs(lastSunEl - input.sunElevation) >= 1 ||
      Math.abs(lastSunAz - input.sunAzimuth) > 2
    ) {
      resetTemporalHistory();
    }
    lastSunEl = input.sunElevation;
    lastSunAz = input.sunAzimuth;

    const discreteJump =
      input.aircraft !== lastAircraft ||
      input.cameraMode !== lastCameraMode ||
      regionChanged ||
      weatherChangedJump ||
      cloudsActive !== lastCloudsActive;

    if (discreteJump) {
      lastAircraft = input.aircraft;
      lastCameraMode = input.cameraMode;
      lastRegion = input.region;
      lastWeather = weatherKey;
      lastCloudsActive = cloudsActive;

      if (weatherChangedJump) {
        const nextStyle = resolveWeatherStyle(weatherKey);
        Object.assign(currentStyle, nextStyle);
        localInCloudSmooth = isImcStorm ? 0.96 : 0.0;
      }
      resetTemporalHistory();
    }

    uniforms.uHeroClearPos.value.copy(heroClearAnchorXZ);

    const targetStyle = resolveWeatherStyle(weatherKey);
    const highCovTurretLift =
      weatherKey === 'golden-cumulus'
        ? THREE.MathUtils.smoothstep(input.cloudCoverage, 0.72, 0.95) * 3000
        : 0;
    blendWeatherStyleInPlace(
      currentStyle,
      targetStyle,
      targetStyle.cloudTop + highCovTurretLift,
      dt,
    );

    curWindSpeedX = currentStyle.windSpeedX;
    curWindSpeedZ = currentStyle.windSpeedZ;

    const stepWindX = curWindSpeedX * dt;
    const stepWindZ = curWindSpeedZ * dt;
    moveWeatherFrame(uniforms.uWindOffset.value, stepWindX, stepWindZ);
    cloudHistory.advect(stepWindX, stepWindZ);
    cloudTime += dt;
    if (cloudsActive) setCloudMotion(uniforms, currentStyle, cloudTime);

    uniforms.uAircraftFwd.value.set(fwdX, 0, fwdZ);
    const span = input.aircraft ? FLEET[input.aircraft].camera.formationSpanM : 0;
    const { x, y, z } = input.aircraftPos;
    uniforms.uAirframe.value.set(x, y, z, (span * 0.8) ** 2);
    updateWingLights(
      input.aircraft === null ? null : FLEET[input.aircraft].effects.wingLights,
      input,
      uniforms,
    );

    input.camera.updateMatrixWorld();
    input.camera.getWorldPosition(_camPos);
    uniforms.uCameraPos.value.copy(_camPos);
    uniforms.uCamProjInv.value.copy(input.camera.projectionMatrixInverse);
    uniforms.uCamWorld.value.copy(input.camera.matrixWorld);

    const altMeters = Math.max(0, _camPos.y);
    uniforms.uEarthHorizonDip.value = Math.sqrt((2 * altMeters) / EARTH_RADIUS_M);

    rig.skyDome.position.copy(_camPos);
    const domeScale = Math.max(120_000, Math.min(input.camera.far * 0.85, 310_000));
    rig.skyDome.scale.setScalar(domeScale);

    computeSunDirection(input.sunElevation, input.sunAzimuth, sunDirection);
    uniforms.uSunDir.value.copy(sunDirection);

    uniforms.uCloudBase.value = currentStyle.cloudBase;
    uniforms.uCloudTop.value = currentStyle.cloudTop;
    uniforms.uCloudCoverage.value = cloudsActive
      ? THREE.MathUtils.clamp(
          input.cloudCoverage * currentStyle.coverageScale + currentStyle.coverageBias,
          0.06,
          0.98,
        )
      : 0.0;
    uniforms.uCloudDensityMult.value = cloudsActive ? currentStyle.densityMultiplier : 0.0;
    uniforms.uCloudSigma.value = currentStyle.extinctionSigma;
    uniforms.uOvercastMix.value = currentStyle.overcastMix;
    uniforms.uImcCoreStrength.value = cloudsActive ? currentStyle.imcCoreStrength : 0.0;
    uniforms.uStormDarkening.value = currentStyle.stormDarkening;
    uniforms.uHeroClearance.value =
      currentStyle.heroClearance *
      (1 - THREE.MathUtils.smoothstep(input.cloudCoverage, 0.62, 0.89));
    uniforms.uCloudsEnabled.value = cloudsActive ? 1.0 : 0.0;

    if (cloudsActive) {
      const rawLocalInCloud = sampleCloudDensityCPU(_camPos.x, _camPos.y, _camPos.z, input.elapsed);
      const imcBlend = 1.0 - Math.exp(-dt * 5.8);
      localInCloudSmooth = localInCloudSmooth + (rawLocalInCloud - localInCloudSmooth) * imcBlend;
    } else {
      localInCloudSmooth = 0.0;
    }
    uniforms.uLocalInCloud.value = localInCloudSmooth;

    const rainLayer =
      1 -
      THREE.MathUtils.smoothstep(altMeters, currentStyle.cloudTop - 1400, currentStyle.cloudTop);
    const localRain = isImcStorm
      ? 1
      : THREE.MathUtils.lerp(
          1,
          THREE.MathUtils.smoothstep(localInCloudSmooth, 0, 0.48),
          THREE.MathUtils.smoothstep(altMeters, currentStyle.cloudBase, currentStyle.cloudTop),
        );
    curRainIntensity = currentStyle.rainIntensity * rainLayer * localRain;
    curRainWetness = currentStyle.rainWetness;

    const exposureAbove = THREE.MathUtils.smoothstep(
      altMeters,
      currentStyle.cloudTop - 1800,
      currentStyle.cloudTop + 300,
    );
    const skyOcclusion = 1 - 0.95 * exposureAbove;
    updateSkyPalette(
      palette,
      input.sunElevation,
      altMeters,
      currentStyle.overcastMix * skyOcclusion,
      currentStyle.stormDarkening * skyOcclusion,
      THREE.MathUtils.lerp(currentStyle.sunIntensityScale, 1.03, exposureAbove),
      THREE.MathUtils.lerp(currentStyle.hemiIntensityScale, 1, exposureAbove),
    );

    surfaceSun
      .copy(palette.sunColor)
      .multiplyScalar(
        THREE.MathUtils.smoothstep(input.sunElevation, -0.5, 3) * currentStyle.sunIntensityScale,
      );
    uniforms.uSkyCover.value = currentStyle.overcastMix * skyOcclusion;
    uniforms.uSunVisibility.value = THREE.MathUtils.lerp(
      currentStyle.sunVisibility,
      1,
      exposureAbove,
    );
    uniforms.uCirrusStrength.value = cloudsActive ? currentStyle.cirrusStrength : 0.0;
    uniforms.uRainColumn.value =
      cloudsActive && input.weatherFxVisible ? currentStyle.rainIntensity : 0;
    uniforms.uAerialExtinction.value = currentStyle.aerialExtinction;
    const electric = input.weatherFxVisible && (weatherKey === 'thunderstorm' || isImcStorm);
    lightning.update(input, electric, isImcStorm, !!initialParams.reduceFlashes);

    rig.updateLighting(input, uniforms, currentStyle, sampleCloudDensityCPU);

    precipitation.update(
      input,
      dt,
      curRainIntensity,
      curWindSpeedX,
      curWindSpeedZ,
      weatherChangedJump,
    );

    rig.maybeRebuildSkyPMREM(weatherKey, input.sunElevation, input.sunAzimuth, input.elapsed);
  };

  return {
    group,
    sunLight: rig.sunLight,
    hemiLight: rig.hemiLight,
    lightningLight: rig.lightningLight,
    sunDirection,
    uniforms,
    applyAerialPerspective,
    sampleCloudShadow,
    sampleCloudReflection: volume.reflection,
    reflectSky: (at, ray) => volume.environment(at, ray, evalSkyRadiance(ray, float(0), float(1))),
    createVolumetricCloudCompositeNode,
    updateCloudPass,
    setCloudBudget(budget) {
      if (temporalNode) temporalNode.budget = budget;
    },
    resetTemporalHistory,
    shiftOrigin,
    resetWeatherOrigin,
    sampleCloudDensityCPU,
    getStrikeCount: lightning.strikes,
    getLightningFlashIntensity: () => uniforms.uLightningIntensity.value,
    getRainIntensity: () => curRainIntensity,
    getRainWetness: () => curRainWetness,
    getSunColor: () => surfaceSun,
    getSkyColor: () => palette.midSkyColor,
    windVelocity: {
      get x() {
        return curWindSpeedX;
      },
      get z() {
        return curWindSpeedZ;
      },
    },
    getWindStrength: () => Math.hypot(curWindSpeedX, curWindSpeedZ) / 45.0,
    update,
    dispose: () => {
      disposables.dispose();
    },
  };
}
