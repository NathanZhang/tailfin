import { cameraPosition, clamp, color, exp, float, length, mix, uniform } from 'three/tsl';
import * as THREE from 'three/webgpu';
import { REGION_SPAWNS } from '@/config/regions.catalog';
import type {
  AerialPerspectiveApplyFn,
  FlightMapCoverage,
  CloudShadowSampleFn,
  CloudReflectionSampleFn,
  RegionPreset,
  TerrainWorldHandle,
  TerrainWorldUpdateInput,
} from '@/contracts';
import { createAtlasStreamer, type OriginRebaseResult } from './streaming/atlas-streamer';
import {
  clampCPU,
  evaluateArchipelagoMasks,
  fallbackGeoElevation,
  mixCPU,
  REGION_TRANSFORMS,
} from './geo-math';
import type { SurveyFootprint } from './streaming/tile-layout';
import { midwayBasin } from './landmarks/hydrothermal';
import { createCity } from './city/city';
import { createSurfaceMap } from './streaming/surface-map';
import { createNightLights } from './terrain/night-lights';
import {
  createTerrainDemSamplers,
  type TerrainShaderUniforms,
} from './terrain/terrain-dem-sampler';
import { createClipmapGeometry } from './terrain/terrain-geometry';
import { createAircraftShadow } from './terrain/ground-occlusion';
import { createGroundSampler } from './terrain/ground-surface';
import { createTerrainMaterial } from './terrain/terrain-shader';
import {
  CLIPMAP_FORWARD_BIAS_M,
  DETAIL_WINDOW_METERS,
  FAR_WINDOW_METERS,
  MID_WINDOW_METERS,
  OPEN_OCEAN_BED_Y,
} from './world-constants';

export interface GeoCoord {
  readonly lat: number;
  readonly lon: number;
}

export type OriginRebaseDelta = OriginRebaseResult;

export interface GlobalTerrainWorldHandle extends TerrainWorldHandle {
  sampleGearElevation(x: number, z: number): number;
  prepareCapture(spanMeters?: number): Promise<FlightMapCoverage>;
  endCaptureTake(): void;
  setCityBudget(count: number): void;
  renderCityLighting(renderer: THREE.WebGPURenderer, camera: THREE.PerspectiveCamera): void;
  setGlobalOrigin(lat: number, lon: number, label?: string, heading?: number): void;
  rebaseOrigin(aircraftX: number, aircraftZ: number): OriginRebaseDelta | null;
  getGeoAtWorld(x: number, z: number): GeoCoord;
  getMaxElevationNear(x: number, z: number, radiusM?: number): number;
  setAltitudeMeters(altM: number): void;
}

export interface TerrainWorldOptions {
  sunLight?: THREE.DirectionalLight;
  applyAerialPerspective?: AerialPerspectiveApplyFn;
  sampleCloudShadow?: CloudShadowSampleFn;
  sampleCloudReflection?: CloudReflectionSampleFn;
  initialRegion?: RegionPreset;
  initialLat?: number;
  initialLon?: number;
  initialLabel?: string;
  initialAltitudeMeters?: number;
}

let activeElevationSampler: ((x: number, z: number) => number) | null = null;

export function sampleTerrainHeight(x: number, z: number): number {
  if (activeElevationSampler) {
    return activeElevationSampler(x, z);
  }
  const m = evaluateArchipelagoMasks(x, z);
  if (m.maskC > m.maskAB && m.maskC > 0.01) {
    return mixCPU(
      OPEN_OCEAN_BED_Y,
      fallbackGeoElevation(REGION_TRANSFORMS['sf-bay'], x, z),
      m.maskC,
    );
  }
  if (m.maskAB > 0.01) {
    const hA = fallbackGeoElevation(REGION_TRANSFORMS['swiss-alps'], x, z);
    const hB = fallbackGeoElevation(REGION_TRANSFORMS['norwegian-fjords'], x, z);
    return mixCPU(OPEN_OCEAN_BED_Y, mixCPU(hB, hA, m.tAB), m.maskAB);
  }
  return OPEN_OCEAN_BED_Y;
}

export function createTerrainWorld(options: TerrainWorldOptions = {}): GlobalTerrainWorldHandle {
  const applyAerialPerspective: AerialPerspectiveApplyFn =
    options.applyAerialPerspective ??
    ((surfaceColor, worldPos) => {
      const dist = length(worldPos.sub(cameraPosition));
      const haze = float(1.0).sub(exp(dist.mul(-0.000_014)));
      return mix(surfaceColor, color('#7fa8d4'), clamp(haze, float(0.0), float(0.92)));
    });

  const sampleCloudShadow: CloudShadowSampleFn = options.sampleCloudShadow ?? (() => float(1.0));
  const initialRegion: RegionPreset = options.initialRegion ?? 'swiss-alps';
  const initSpawn = REGION_SPAWNS[initialRegion];
  const { initialLat, initialLon, initialLabel, initialAltitudeMeters } = options;
  const hasExplicitCoords = initialLat !== undefined && initialLon !== undefined;

  let lastAcX = hasExplicitCoords ? 0 : initSpawn.x;
  let lastAcZ = hasExplicitCoords ? 0 : initSpawn.z;
  let hasPrevAc = false;
  let explicitAltLockUntilMs = -1;
  let disposed = false;

  const uBaseBounds = uniform(
    new THREE.Vector4(
      lastAcX - FAR_WINDOW_METERS * 0.5,
      lastAcZ - FAR_WINDOW_METERS * 0.5,
      1.0 / FAR_WINDOW_METERS,
      0.0,
    ),
  );
  const uMidBounds = uniform(
    new THREE.Vector4(
      lastAcX - MID_WINDOW_METERS * 0.5,
      lastAcZ - MID_WINDOW_METERS * 0.5,
      1.0 / MID_WINDOW_METERS,
      0.0,
    ),
  );
  const uDetailBounds = uniform(
    new THREE.Vector4(
      lastAcX - DETAIL_WINDOW_METERS * 0.5,
      lastAcZ - DETAIL_WINDOW_METERS * 0.5,
      1.0 / DETAIL_WINDOW_METERS,
      0.0,
    ),
  );

  const atlas = createAtlasStreamer({
    initialRegion,
    ...(hasExplicitCoords && { initialLat, initialLon }),
    ...(initialLabel !== undefined && { initialLabel }),
    ...(initialAltitudeMeters !== undefined && { initialAltitudeMeters }),
    uBaseBounds,
    uMidBounds,
    uDetailBounds,
  });

  activeElevationSampler = atlas.sampleElevation;

  const shaderUniforms: TerrainShaderUniforms = {
    uElapsed: uniform(0.0),
    uTropical: uniform(0),
    uThermalOrigin: uniform(midwayBasin(atlas.getGeoAtWorld(0, 0))),
    uLightningPos: uniform(new THREE.Vector3()),
    uWaterVisible: uniform(1),
    uLandVisible: uniform(1),
    uHorizonColor: uniform(new THREE.Color()),
    uHorizonWarmColor: uniform(new THREE.Color()),
    uCamXZ: uniform(
      new THREE.Vector2(
        lastAcX - Math.sin(initSpawn.yaw) * CLIPMAP_FORWARD_BIAS_M,
        lastAcZ - Math.cos(initSpawn.yaw) * CLIPMAP_FORWARD_BIAS_M,
      ),
    ),
    uSunDir: uniform(new THREE.Vector3(-0.56, 0.27, -0.78).normalize()),
    uSunColor: uniform(new THREE.Color('#ffd39e')),
    uSkyColor: uniform(new THREE.Color('#5a8bc8')),
    uRainWetness: uniform(0.0),
    uOceanOffset: uniform(new THREE.Vector2()),
    uWindStrength: uniform(0.85),
    uLightningFlash: uniform(0.0),
    uBaseBounds,
    uMidBounds,
    uDetailBounds,
  };

  const samplers = createTerrainDemSamplers(
    atlas.baseDemTex,
    atlas.midDemTex,
    atlas.detailDemTex,
    shaderUniforms.uBaseBounds,
    shaderUniforms.uMidBounds,
    shaderUniforms.uDetailBounds,
  );

  const terrainGroup = new THREE.Group();
  terrainGroup.name = 'RealEarthTerrainAndOceanGroup';

  const clipmapGeo = createClipmapGeometry();
  const nightLights = createNightLights();
  const surface = createSurfaceMap();
  surface.setOrigin(atlas.getGeoAtWorld(0, 0));
  let refreshLights = true;
  let captureAltitude = 0;
  let revision = 0;
  let focusX = 0,
    focusZ = 0;
  let take: (SurveyFootprint & { version: string; error?: string }) | undefined;
  const endCaptureTake = () => {
    take = undefined;
  };
  const lighting = {
    uniforms: shaderUniforms,
    samplers,
    baseColorTex: atlas.baseColorTex,
    midColorTex: atlas.midColorTex,
    detailColorTex: atlas.detailColorTex,
    applyAerialPerspective,
    sampleCloudShadow,
  };
  const city = createCity(lighting, surface);
  city.setOrigin(atlas.getGeoAtWorld(0, 0));
  terrainGroup.add(city.scene);
  const terrainMat = createTerrainMaterial({
    ...lighting,
    nightLights,
    surface,
    sampleCityShadow: city.sample,
    sampleHarbor: city.reflect,
    sampleCloudReflection: options.sampleCloudReflection ?? ((_p, _rd, sky) => sky),
  });
  const terrainMesh = new THREE.Mesh(clipmapGeo, terrainMat);
  terrainMesh.name = 'RealEarthTerrainClipmap';
  terrainMesh.frustumCulled = false;
  terrainGroup.add(terrainMesh);
  const aircraftShadow =
    options.sunLight && createAircraftShadow(options.sunLight, samplers, shaderUniforms.uSunDir);
  if (aircraftShadow) terrainGroup.add(aircraftShadow.mesh);

  const setGlobalOrigin = (lat: number, lon: number, label?: string, heading?: number): void => {
    if (disposed) return;
    endCaptureTake();
    revision++;
    hasPrevAc = false;
    lastAcX = 0;
    lastAcZ = 0;
    shaderUniforms.uCamXZ.value.set(0, 0);
    shaderUniforms.uOceanOffset.value.set(0, 0);
    atlas.setGlobalOrigin(lat, lon, label, heading);
    const origin = atlas.getGeoAtWorld(0, 0);
    surface.setOrigin(origin);
    shaderUniforms.uThermalOrigin.value.copy(midwayBasin(origin));
    city.setOrigin(origin);
    refreshLights = true;
  };

  const rebaseOrigin = (aircraftX: number, aircraftZ: number): OriginRebaseDelta | null => {
    if (disposed) return null;
    const delta = atlas.rebaseOrigin(aircraftX, aircraftZ);
    if (!delta) return null;
    revision++;
    if (take) take.error = 'Origin moved during capture';
    const origin = atlas.getGeoAtWorld(0, 0);
    surface.setOrigin(origin);
    shaderUniforms.uThermalOrigin.value.copy(midwayBasin(origin));
    city.rebase(delta.originLat, delta.originLon);
    shaderUniforms.uOceanOffset.value.x += delta.shiftX;
    shaderUniforms.uOceanOffset.value.y += delta.shiftZ;
    refreshLights = true;
    lastAcX -= delta.shiftX;
    lastAcZ -= delta.shiftZ;
    shaderUniforms.uCamXZ.value.x -= delta.shiftX;
    shaderUniforms.uCamXZ.value.y -= delta.shiftZ;
    return delta;
  };

  const setAltitudeMeters = (altM: number): void => {
    if (disposed) return;
    explicitAltLockUntilMs = performance.now() + 500;
    atlas.setAltitudeMeters(altM);
  };

  const update = (input: TerrainWorldUpdateInput): void => {
    if (disposed) return;

    revision++;
    captureAltitude = input.aircraftPos.y;
    const acX = input.aircraftPos.x;
    const acZ = input.aircraftPos.z;
    samplers.wheelPatch.set(acX, acZ, input.gearClearanceM === undefined ? 0 : 48 ** 2);
    aircraftShadow?.update(input, shaderUniforms.uLandVisible.value > 0);
    const camX = input.cameraPos.x;
    const camZ = input.cameraPos.z;

    if (performance.now() > explicitAltLockUntilMs && Number.isFinite(input.aircraftPos.y)) {
      atlas.setAltitudeMeters(input.aircraftPos.y);
    }

    const warpedThisFrame = hasPrevAc && Math.hypot(acX - lastAcX, acZ - lastAcZ) > 1_200;
    hasPrevAc = true;
    lastAcX = acX;
    lastAcZ = acZ;
    // Follow the optical axis in the cockpit, in orbit and from a passenger seat.
    // Ease back to the aircraft when looking almost straight down.
    const dir = input.cameraDirection;
    const horizontal = Math.max(0.68, Math.hypot(dir.x, dir.z));
    const camLookX = dir.x / horizontal;
    const camLookZ = dir.z / horizontal;

    if (refreshLights && input.sunDirection.y < 0.064) {
      const { lat, lon } = atlas.getGeoAtWorld(0, 0);
      nightLights.refresh(lat, lon);
      refreshLights = false;
    }
    shaderUniforms.uElapsed.value = input.elapsed;
    if (!take)
      shaderUniforms.uCamXZ.value.set(
        camX + camLookX * CLIPMAP_FORWARD_BIAS_M,
        camZ + camLookZ * CLIPMAP_FORWARD_BIAS_M,
      );
    shaderUniforms.uSunDir.value.copy(input.sunDirection).normalize();
    shaderUniforms.uSunColor.value.copy(input.sunColor);
    shaderUniforms.uSkyColor.value.copy(input.skyColor);
    shaderUniforms.uHorizonColor.value.copy(input.horizonColor);
    shaderUniforms.uHorizonWarmColor.value.copy(input.horizonWarmColor);
    shaderUniforms.uRainWetness.value = clampCPU(input.rainWetness, 0.0, 1.0);
    shaderUniforms.uWindStrength.value = Math.max(0.25, input.windStrength);
    shaderUniforms.uLightningPos.value.copy(input.lightningPos);
    shaderUniforms.uTropical.value =
      1 - THREE.MathUtils.smoothstep(Math.abs(input.latitude), 24, 36);
    shaderUniforms.uLightningFlash.value = Math.max(0.0, input.lightningFlash);

    const lead = Math.min(input.aircraftPos.y * 0.96, 8_000);
    const aim = input.lens
      ? {
          x: camX + dir.x * input.lens.distance,
          z: camZ + dir.z * input.lens.distance,
          width: input.lens.width,
        }
      : undefined;
    focusX = aim?.x ?? acX + camLookX * lead;
    focusZ = aim?.z ?? acZ + camLookZ * lead;
    // Keep all geographic data, including clipmap tessellation, on the same
    // grid through a short camera move. Never silently switch LOD mid-take.
    if (take) {
      if (warpedThisFrame || Math.hypot(focusX - take.x, focusZ - take.z) > take.width * 0.4)
        take.error = 'Camera left the prepared map. Increase the take span.';
      return;
    }
    surface.update(focusX, focusZ);
    const y = input.aircraftPos.y;
    const focus = Math.min(
      1.47 * y,
      11_000,
      (y * Math.hypot(dir.x, dir.z)) / Math.max(0.1, -dir.y),
    );
    city.update(aim?.x ?? acX + camLookX * focus, aim?.z ?? acZ + camLookZ * focus, y);
    atlas.updateStreaming(acX, acZ, camLookX, camLookZ, warpedThisFrame, aim);
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    nightLights.dispose();
    city.dispose();
    surface.dispose();
    atlas.dispose();
    if (activeElevationSampler === atlas.sampleElevation) {
      activeElevationSampler = null;
    }
    clipmapGeo.dispose();
    terrainMat.dispose();
    aircraftShadow?.dispose();
    terrainGroup.clear();
  };

  return {
    terrainGroup,
    endCaptureTake,
    async prepareCapture(spanMeters) {
      const frame = revision;
      if (spanMeters !== undefined) {
        if (take || !hasPrevAc) throw new Error('Step a new flight before starting a take');
        take = { x: focusX, z: focusZ, width: spanMeters, version: '' };
        shaderUniforms.uCamXZ.value.set(focusX, focusZ);
      }
      const locked = take;
      if (locked?.error) throw new Error(locked.error);
      const { lat, lon } = atlas.getGeoAtWorld(0, 0);
      const [coverage, masks, lights] = await Promise.all([
        atlas.prepareCapture(spanMeters === undefined ? undefined : locked),
        surface.prepareCapture(),
        shaderUniforms.uSunDir.value.y < 0.064 ? nightLights.prepareCapture(lat, lon) : 0,
      ]);
      if (frame !== revision || disposed) throw new Error('Flight must be paused during capture');
      const buildings = await city.prepareCapture(captureAltitude);
      if (frame !== revision || disposed || locked !== take)
        throw new Error('Flight changed during capture');
      if (locked) {
        if (locked.version && coverage.atlasVersion !== locked.version)
          throw new Error('Map textures changed during take');
        locked.version = coverage.atlasVersion;
      }
      return { ...coverage, surface: masks, buildings, lights };
    },
    setCityBudget: city.setBudget,
    renderCityLighting: (renderer, camera) => city.render(renderer, camera, atlas.sampleElevation),
    get readyPromise() {
      return atlas.getReadyPromise();
    },
    setTerrainVisible: (visible) => {
      shaderUniforms.uLandVisible.value = visible ? 1 : 0;
    },
    setOceanVisible: (visible) => {
      shaderUniforms.uWaterVisible.value = visible ? 1 : 0;
    },
    setGlobalOrigin,
    rebaseOrigin,
    getGeoAtWorld: atlas.getGeoAtWorld,
    getMaxElevationNear: atlas.getMaxElevationNear,
    setAltitudeMeters,
    sampleElevation: atlas.sampleElevation,
    sampleGearElevation: createGroundSampler(atlas, shaderUniforms),
    getTileStats: () => atlas.getTileStats(lastAcX, lastAcZ),
    getSatelliteMapSource: atlas.getSatelliteMapSource,
    update,
    dispose,
  };
}
