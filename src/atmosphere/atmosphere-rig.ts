import { DisposableBag } from '@engine/core/disposable';
import { float, mix, normalize, positionLocal, smoothstep, uniform } from 'three/tsl';
import * as THREE from 'three/webgpu';
import type {
  AtmosphereCloudsHandle,
  AtmosphereUpdateInput,
  WeatherPreset,
  WeatherStyle,
} from '@/contracts';
import type { AtmosphereUniforms, SkyRadianceEvalFn } from './atmosphere-uniforms';
import { cockpitView, FLEET } from '@/config/fleet.catalog';
import { MOON_DIRECTION } from '@/config/celestial';
import type { SkyPalette } from './sky-shader';
import { aircraftLightTransmission } from './weather-lighting';

const SHADOW_HALF_EXTENT = 7;

export interface AtmosphereLightingRig {
  readonly skyDome: THREE.Mesh;
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly lightningLight: THREE.PointLight;
  updateLighting(
    input: AtmosphereUpdateInput,
    uniforms: AtmosphereUniforms,
    currentStyle: WeatherStyle,
    density: AtmosphereCloudsHandle['sampleCloudDensityCPU'],
  ): void;
  rebuildSkyPMREM(weather: WeatherPreset, sunEl: number, sunAz: number, nowSec: number): void;
  maybeRebuildSkyPMREM(weather: WeatherPreset, sunEl: number, sunAz: number, nowSec: number): void;
}

export function createAtmosphereLightingRig(params: {
  scene: THREE.Scene;
  renderer: THREE.WebGPURenderer;
  group: THREE.Group;
  disposables: DisposableBag;
  palette: SkyPalette;
  sunDirection: THREE.Vector3;
  evalSkyRadiance: SkyRadianceEvalFn;
}): AtmosphereLightingRig {
  const { scene, renderer, group, disposables, palette, sunDirection, evalSkyRadiance } = params;

  const skyGeo = disposables.track(new THREE.SphereGeometry(1, 56, 36));
  const skyMat = disposables.track(
    new THREE.MeshBasicNodeMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      fog: false,
    }),
  );
  skyMat.colorNode = evalSkyRadiance(normalize(positionLocal), float(1.0), float(1.0));
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.name = 'PhysicalSkyDome';
  skyDome.scale.setScalar(280_000);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -100;
  group.add(skyDome);

  const sunLight = new THREE.DirectionalLight(palette.sunColor, palette.sunLightIntensity);
  sunLight.name = 'SunDirectionalLight';
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.left = -SHADOW_HALF_EXTENT;
  sunLight.shadow.camera.right = SHADOW_HALF_EXTENT;
  sunLight.shadow.camera.top = SHADOW_HALF_EXTENT;
  sunLight.shadow.camera.bottom = -SHADOW_HALF_EXTENT;
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 85;
  sunLight.position.copy(sunDirection).multiplyScalar(42);
  group.add(sunLight);
  group.add(sunLight.target);
  disposables.add(() => {
    sunLight.dispose();
  });

  const hemiLight = new THREE.HemisphereLight(
    palette.midSkyColor,
    palette.groundBounceColor,
    palette.hemiIntensity,
  );
  hemiLight.name = 'SkyHemisphereLight';
  group.add(hemiLight);
  disposables.add(() => {
    hemiLight.dispose();
  });

  const lightningLight = new THREE.PointLight('#b5d1ff', 0, 0, 2);
  lightningLight.name = 'StormLightningLight';
  lightningLight.castShadow = false;
  group.add(lightningLight);
  disposables.add(() => {
    lightningLight.dispose();
  });

  // Capture the same sky as the pilot. A separate lower hemisphere represents
  // diffuse ground return, avoiding a second sun in the belly of the fuselage.
  const pmrem = disposables.track(new THREE.PMREMGenerator(renderer));
  const environmentScene = new THREE.Scene();
  const envMat = disposables.track(new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide }));
  const ground = uniform(palette.groundBounceColor);
  const dir = normalize(positionLocal);
  const sky = evalSkyRadiance(dir, float(0), float(1));
  envMat.colorNode = mix(ground, sky, smoothstep(float(-0.4), float(0.04), dir.y));
  environmentScene.add(new THREE.Mesh(skyGeo, envMat));
  let environment: ReturnType<typeof pmrem.fromScene> | null = null;
  let lastPmremWeather: WeatherPreset | null = null;
  let lastPmremSunEl = -999;
  let lastPmremSunAz = -999;
  let lastPmremTime = -10;

  const rebuildSkyPMREM = (
    weather: WeatherPreset,
    sunEl: number,
    sunAz: number,
    nowSec: number,
  ) => {
    environment = pmrem.fromScene(environmentScene, 0, 0.1, 10, {
      size: 128,
      renderTarget: environment,
    });
    scene.environment = environment.texture;
    lastPmremWeather = weather;
    lastPmremSunEl = sunEl;
    lastPmremSunAz = sunAz;
    lastPmremTime = nowSec;
  };

  disposables.add(() => {
    if (scene.environment === environment?.texture) {
      scene.environment = null;
      scene.environmentIntensity = 1;
    }
    environment?.dispose();
    environment = null;
  });

  const maybeRebuildSkyPMREM = (
    weather: WeatherPreset,
    sunEl: number,
    sunAz: number,
    nowSec: number,
  ) => {
    const elevationDelta = Math.abs(sunEl - lastPmremSunEl);
    const changed = elevationDelta >= (sunEl < 8 ? 0.5 : 2) || Math.abs(sunAz - lastPmremSunAz) > 4;
    const weatherChanged = weather !== lastPmremWeather;
    if (
      weatherChanged ||
      elevationDelta > 6 ||
      nowSec < lastPmremTime ||
      (changed && nowSec - lastPmremTime >= 0.16)
    ) {
      rebuildSkyPMREM(weather, sunEl, sunAz, nowSec);
    }
  };

  const updateLighting: AtmosphereLightingRig['updateLighting'] = (
    input,
    uniforms,
    currentStyle,
    density,
  ) => {
    const localInCloud = uniforms.uLocalInCloud.value;
    uniforms.uSunColor.value.copy(palette.sunColor);
    uniforms.uZenithColor.value.copy(palette.zenithColor);
    uniforms.uMidSkyColor.value.copy(palette.midSkyColor);
    uniforms.uHorizonColor.value.copy(palette.horizonColor);
    uniforms.uHorizonWarmColor.value.copy(palette.horizonWarmColor);
    uniforms.uCloudTopAmbient.value.copy(palette.cloudTopAmbient);
    uniforms.uCloudBaseAmbient.value.copy(palette.cloudBaseAmbient);
    uniforms.uGroundBounceColor.value.copy(palette.groundBounceColor);

    const interior = cockpitView(input.aircraft, input.cameraMode);
    // Ground projection needs the full airframe in the map even from the pilot's seat.
    const cockpitShadow = input.shadowFocus ? undefined : interior;
    const half =
      cockpitShadow?.shadowHalfExtentM ??
      (input.aircraft === null
        ? SHADOW_HALF_EXTENT
        : FLEET[input.aircraft].effects.shadowHalfExtentM);
    const anchor = input.shadowFocus ?? (interior ? input.camera.position : input.aircraftPos);
    const shadow = sunLight.shadow;
    if (shadow.camera.right !== half) {
      shadow.camera.left = shadow.camera.bottom = -half;
      shadow.camera.right = shadow.camera.top = half;
      shadow.camera.updateProjectionMatrix();
    }
    const texelWorld = (half * 2) / shadow.mapSize.x;
    shadow.normalBias = texelWorld * 1.7;
    shadow.bias = -texelWorld / (shadow.camera.far - shadow.camera.near);
    shadow.radius = 1.6;
    sunLight.target.position.set(
      Math.round(anchor.x / texelWorld) * texelWorld,
      Math.round(anchor.y / texelWorld) * texelWorld,
      Math.round(anchor.z / texelWorld) * texelWorld,
    );
    const moonlight = 1 - THREE.MathUtils.smoothstep(input.sunElevation, -11, -4);
    const keyDir = moonlight > 0 ? MOON_DIRECTION : sunDirection;
    uniforms.uLightDir.value.copy(keyDir);
    if (moonlight > 0) {
      uniforms.uLightColor.value.setRGB(0.006, 0.0115, 0.021).multiplyScalar(moonlight);
    } else {
      uniforms.uLightColor.value.copy(palette.sunColor);
    }
    sunLight.position.copy(sunLight.target.position).addScaledVector(keyDir, 42);
    sunLight.target.updateMatrixWorld();
    sunLight.color.copy(palette.sunColor);
    const transmission =
      uniforms.uCloudsEnabled.value > 0.5
        ? aircraftLightTransmission(
            input.aircraftPos,
            moonlight > 0 ? MOON_DIRECTION : sunDirection,
            currentStyle.cloudTop,
            density,
            input.elapsed,
          )
        : 1;
    const imcSunAtten = Math.min(transmission, 1 - localInCloud * 0.88);
    scene.environmentIntensity = 1 - 0.29 * (1 - transmission) - 0.34 * localInCloud;
    if (moonlight > 0) {
      sunLight.color.setRGB(0.52, 0.68, 1);
      sunLight.intensity = 0.41 * moonlight * imcSunAtten * currentStyle.sunVisibility;
    } else {
      sunLight.intensity = palette.sunLightIntensity * imcSunAtten;
    }

    // Inside a cloud the surrounding droplets replace the open sky and ground
    // as diffuse sources, including on the underside of the wings.
    hemiLight.color.copy(palette.midSkyColor).lerp(palette.cloudTopAmbient, localInCloud);
    hemiLight.groundColor
      .copy(palette.groundBounceColor)
      .lerp(palette.cloudTopAmbient, localInCloud * 0.56);
    hemiLight.intensity = THREE.MathUtils.lerp(palette.hemiIntensity, 2.65, localInCloud);

    lightningLight.position.copy(uniforms.uLightningPos.value);
    const lightning = uniforms.uLightningIntensity.value;
    const strikeDistanceSq = lightningLight.position.distanceToSquared(input.aircraftPos);
    lightningLight.intensity = Math.min(32_000_000, strikeDistanceSq * 4.11) * lightning;
    if (lightning > 0) {
      hemiLight.intensity += lightning * (0.8 + localInCloud * 0.64);
      hemiLight.color.lerp(lightningLight.color, lightning * 0.23);
    }
    const ceilingCompensation =
      uniforms.uSkyCover.value * THREE.MathUtils.smoothstep(input.sunElevation, -5, 11);
    renderer.toneMappingExposure =
      (interior ? 1.15 : 1) *
      (1 + 0.68 * (1 - THREE.MathUtils.smoothstep(input.sunElevation, -11, 4))) *
      (1 + 0.2 * localInCloud + 0.27 * ceilingCompensation);
  };
  return {
    updateLighting,
    skyDome,
    sunLight,
    hemiLight,
    lightningLight,
    rebuildSkyPMREM,
    maybeRebuildSkyPMREM,
  };
}

export function blendWeatherStyleInPlace(
  currentStyle: WeatherStyle,
  targetStyle: Readonly<WeatherStyle>,
  effectiveTargetTop: number,
  dt: number,
): void {
  const blend = 1.0 - Math.exp(-dt * 3.4);
  const lerpNum = (a: number, b: number) => a + (b - a) * blend;

  currentStyle.cloudBase = lerpNum(currentStyle.cloudBase, targetStyle.cloudBase);
  currentStyle.cloudTop = lerpNum(currentStyle.cloudTop, effectiveTargetTop);
  currentStyle.coverageBias = lerpNum(currentStyle.coverageBias, targetStyle.coverageBias);
  currentStyle.coverageScale = lerpNum(currentStyle.coverageScale, targetStyle.coverageScale);
  currentStyle.densityMultiplier = lerpNum(
    currentStyle.densityMultiplier,
    targetStyle.densityMultiplier,
  );
  currentStyle.extinctionSigma = lerpNum(currentStyle.extinctionSigma, targetStyle.extinctionSigma);
  currentStyle.overcastMix = lerpNum(currentStyle.overcastMix, targetStyle.overcastMix);
  currentStyle.stormDarkening = lerpNum(currentStyle.stormDarkening, targetStyle.stormDarkening);
  currentStyle.sunVisibility = lerpNum(currentStyle.sunVisibility, targetStyle.sunVisibility);
  currentStyle.cirrusStrength = lerpNum(currentStyle.cirrusStrength, targetStyle.cirrusStrength);
  currentStyle.aerialExtinction = lerpNum(
    currentStyle.aerialExtinction,
    targetStyle.aerialExtinction,
  );
  currentStyle.rainIntensity = lerpNum(currentStyle.rainIntensity, targetStyle.rainIntensity);
  currentStyle.rainWetness = lerpNum(currentStyle.rainWetness, targetStyle.rainWetness);
  currentStyle.windSpeedX = lerpNum(currentStyle.windSpeedX, targetStyle.windSpeedX);
  currentStyle.windSpeedZ = lerpNum(currentStyle.windSpeedZ, targetStyle.windSpeedZ);
  currentStyle.heroClearance = lerpNum(currentStyle.heroClearance, targetStyle.heroClearance);
  currentStyle.sunIntensityScale = lerpNum(
    currentStyle.sunIntensityScale,
    targetStyle.sunIntensityScale,
  );
  currentStyle.hemiIntensityScale = lerpNum(
    currentStyle.hemiIntensityScale,
    targetStyle.hemiIntensityScale,
  );
  currentStyle.imcCoreStrength = lerpNum(currentStyle.imcCoreStrength, targetStyle.imcCoreStrength);
}
