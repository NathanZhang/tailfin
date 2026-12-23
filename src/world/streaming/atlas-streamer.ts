import type * as THREE from 'three/webgpu';
import { REAL_EARTH_REGIONS, REGION_SPAWNS } from '@/config/regions.catalog';
import type {
  FlightMapCoverage,
  RegionPreset,
  SatelliteMapSource,
  TerrainTileStats,
} from '@/contracts';
import { prepareAtlasSnapshot } from './capture-coverage';
import { createAtlasBackingBuffers } from './atlas-buffers';
import { compositeGlobalColorAtlas } from './atlas-compositor';
import { detailProfile, takeProfile, tileLayout, type SurveyFootprint } from './tile-layout';
import { createCascadePumper, snapCoord } from './cascade-pump';
import {
  beginCascadeStagingTask,
  createCascadeSlot,
  resetCascadeSlot,
  sampleElevationFromCascades,
  sampleMaxElevationFromCascades,
  shiftCascadeOrigin,
  stepCascadeStagingTask,
  type CascadeSlot,
  type CascadeStagingTask,
} from './cascade-state';
import {
  classifyRegionFromGeo,
  createGlobalGeoTransform,
  createWorldReprojection,
  worldToGeo,
  type GeoTransform,
} from '../geo-math';
import { RealEarthTileLoader } from './tile-streamer';
import {
  BASE_DEM_SIZE,
  DEFAULT_ORIGIN_LAT,
  DEFAULT_ORIGIN_LON,
  DETAIL_DEM_ROWS_PER_STEP,
  DETAIL_DEM_SIZE,
  DETAIL_SNAP_METERS,
  FAR_DEM_ROWS_PER_STEP,
  FAR_FORWARD_BIAS_M,
  FAR_RECENTER_THRESHOLD_M,
  FAR_SNAP_METERS,
  FAR_WINDOW_METERS,
  MID_DEM_ROWS_PER_STEP,
  MID_DEM_SIZE,
  MID_FORWARD_BIAS_M,
  MID_RECENTER_THRESHOLD_M,
  MID_SNAP_METERS,
  MID_WINDOW_METERS,
  ORIGIN_REBASE_THRESHOLD_M,
} from '../world-constants';

export interface OriginRebaseResult {
  readonly shiftX: number;
  readonly shiftZ: number;
  readonly originLat: number;
  readonly originLon: number;
  reproject(x: number, z: number): { x: number; z: number };
}

export interface AtlasStreamerInit {
  readonly initialRegion: RegionPreset;
  readonly initialLat?: number;
  readonly initialLon?: number;
  readonly initialLabel?: string;
  readonly initialAltitudeMeters?: number;
  readonly uBaseBounds: THREE.UniformNode<'vec4'>;
  readonly uMidBounds: THREE.UniformNode<'vec4'>;
  readonly uDetailBounds: THREE.UniformNode<'vec4'>;
}

export interface AtlasStreamerHandle {
  readonly baseDemTex: THREE.DataTexture;
  readonly midDemTex: THREE.DataTexture;
  readonly detailDemTex: THREE.DataTexture;
  readonly baseColorTex: THREE.CanvasTexture;
  readonly midColorTex: THREE.CanvasTexture;
  readonly detailColorTex: THREE.CanvasTexture;
  prepareCapture(
    footprint?: SurveyFootprint,
  ): Promise<Omit<FlightMapCoverage, 'surface' | 'buildings' | 'lights'>>;
  getReadyPromise(): Promise<void>;
  setGlobalOrigin(lat: number, lon: number, label?: string, heading?: number): void;
  rebaseOrigin(aircraftX: number, aircraftZ: number): OriginRebaseResult | null;
  getGeoAtWorld(x: number, z: number): { lat: number; lon: number };
  getMaxElevationNear(x: number, z: number, radiusM?: number): number;
  setAltitudeMeters(altM: number): void;
  sampleElevation(x: number, z: number): number;
  updateStreaming(
    acX: number,
    acZ: number,
    viewDirX: number,
    viewDirZ: number,
    warpedThisFrame: boolean,
    aim?: SurveyFootprint,
  ): void;
  getTileStats(lastAcX: number, lastAcZ: number): TerrainTileStats;
  getSatelliteMapSource(): SatelliteMapSource | null;
  dispose(): void;
}

function resolveInitialOrigin(init: AtlasStreamerInit): {
  lat: number;
  lon: number;
  label: string;
} {
  if (init.initialLat !== undefined && init.initialLon !== undefined) {
    return { lat: init.initialLat, lon: init.initialLon, label: init.initialLabel ?? 'global' };
  }
  if (init.initialRegion === 'norwegian-fjords' || init.initialRegion === 'sf-bay') {
    const spec = REAL_EARTH_REGIONS[init.initialRegion];
    return { lat: spec.geoCenter.lat, lon: spec.geoCenter.lon, label: spec.label };
  }
  if (init.initialRegion === 'open-ocean') {
    return { lat: -16.5, lon: -151.74, label: 'Bora Bora' };
  }
  return { lat: DEFAULT_ORIGIN_LAT, lon: DEFAULT_ORIGIN_LON, label: 'Swiss Alps' };
}

export function createAtlasStreamer(init: AtlasStreamerInit): AtlasStreamerHandle {
  const tileLoader = new RealEarthTileLoader();
  const buffers = createAtlasBackingBuffers();

  const origin = resolveInitialOrigin(init);
  let geo: GeoTransform = createGlobalGeoTransform(origin.lat, origin.lon, origin.label);
  let originLabel = origin.label;

  const initSpawn = REGION_SPAWNS[init.initialRegion];
  let lastFwdX = -Math.sin(initSpawn.yaw);
  let lastFwdZ = -Math.cos(initSpawn.yaw);
  const hasExplicitCoords = init.initialLat !== undefined && init.initialLon !== undefined;
  const initAcX = hasExplicitCoords ? 0 : initSpawn.x;
  const initAcZ = hasExplicitCoords ? 0 : initSpawn.z;

  let altitude = init.initialAltitudeMeters ?? 12_000;
  let profile = detailProfile(altitude);
  let layout = tileLayout(geo, profile);
  let preloading = true;
  let deferredView: Parameters<AtlasStreamerHandle['updateStreaming']> | undefined;

  const farSlot = createCascadeSlot({
    id: 'far',
    demSize: BASE_DEM_SIZE,
    rowsPerStep: FAR_DEM_ROWS_PER_STEP,
    demHeights: buffers.baseDemHeights,
    demHalf: buffers.baseDemHalf,
    demTex: buffers.baseDemTex,
    colorCanvas: buffers.baseColorCanvas,
    colorTex: buffers.baseColorTex,
    uBounds: init.uBaseBounds,
    windowMeters: FAR_WINDOW_METERS,
    centerX: snapCoord(initAcX + lastFwdX * FAR_FORWARD_BIAS_M, FAR_SNAP_METERS),
    centerZ: snapCoord(initAcZ + lastFwdZ * FAR_FORWARD_BIAS_M, FAR_SNAP_METERS),
  });

  const midSlot = createCascadeSlot({
    id: 'mid',
    demSize: MID_DEM_SIZE,
    rowsPerStep: MID_DEM_ROWS_PER_STEP,
    demHeights: buffers.midDemHeights,
    demHalf: buffers.midDemHalf,
    demTex: buffers.midDemTex,
    colorCanvas: buffers.midColorCanvas,
    colorTex: buffers.midColorTex,
    uBounds: init.uMidBounds,
    windowMeters: MID_WINDOW_METERS,
    centerX: snapCoord(initAcX + lastFwdX * MID_FORWARD_BIAS_M, MID_SNAP_METERS),
    centerZ: snapCoord(initAcZ + lastFwdZ * MID_FORWARD_BIAS_M, MID_SNAP_METERS),
  });

  const detailSlot = createCascadeSlot({
    id: 'detail',
    demSize: DETAIL_DEM_SIZE,
    rowsPerStep: DETAIL_DEM_ROWS_PER_STEP,
    demHeights: buffers.detailDemHeights,
    demHalf: buffers.detailDemHalf,
    demTex: buffers.detailDemTex,
    colorCanvas: buffers.detailColorCanvas,
    colorTex: buffers.detailColorTex,
    uBounds: init.uDetailBounds,
    windowMeters: profile.window,
    centerX: snapCoord(initAcX + lastFwdX * profile.bias, DETAIL_SNAP_METERS),
    centerZ: snapCoord(initAcZ + lastFwdZ * profile.bias, DETAIL_SNAP_METERS),
  });

  let activeEpoch = tileLoader.getEpoch();
  let activeStagingTask: CascadeStagingTask | null = null;
  let lastPumpCheckMs = 0;
  let disposed = false;

  const pumper = createCascadePumper({
    tileLoader,
    buffers,
    farSlot,
    midSlot,
    detailSlot,
    getGeo: () => geo,
    getActiveEpoch: () => activeEpoch,
    isDisposed: () => disposed,
    getLayout: () => layout,
    cancelStagingForSlot: (slot) => {
      if (activeStagingTask && activeStagingTask.slot === slot) activeStagingTask = null;
    },
  });

  const preload = (epoch: number) => {
    preloading = true;
    return pumper.preloadOriginAsync(epoch, lastFwdX, lastFwdZ).finally(() => {
      if (epoch === activeEpoch) preloading = false;
    });
  };
  let currentReadyPromise = preload(activeEpoch);

  const setGlobalOrigin = (lat: number, lon: number, label?: string, heading?: number): void => {
    if (disposed) return;
    if (lat === geo.latDeg && Math.abs(lon - geo.lonDeg) < 1e-9 && farSlot.ready) {
      originLabel = label ?? originLabel;
      return;
    }
    if (heading !== undefined && Number.isFinite(heading)) {
      const radians = (heading * Math.PI) / 180;
      lastFwdX = Math.sin(radians);
      lastFwdZ = -Math.cos(radians);
    }
    deferredView = undefined;
    activeEpoch = tileLoader.resetEpoch();
    activeStagingTask = null;
    pumper.resetForOrigin();

    profile = detailProfile(altitude);
    originLabel = label ?? `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
    geo = createGlobalGeoTransform(lat, lon, originLabel);
    layout = tileLayout(geo, profile);
    resetCascadeSlot(farSlot, 0, 0, FAR_WINDOW_METERS);
    resetCascadeSlot(
      midSlot,
      snapCoord(lastFwdX * MID_FORWARD_BIAS_M, MID_SNAP_METERS),
      snapCoord(lastFwdZ * MID_FORWARD_BIAS_M, MID_SNAP_METERS),
      MID_WINDOW_METERS,
    );
    resetCascadeSlot(
      detailSlot,
      snapCoord(lastFwdX * profile.bias, DETAIL_SNAP_METERS),
      snapCoord(lastFwdZ * profile.bias, DETAIL_SNAP_METERS),
      profile.window,
    );

    currentReadyPromise = preload(activeEpoch);
  };

  const rebaseOrigin = (aircraftX: number, aircraftZ: number): OriginRebaseResult | null => {
    if (disposed || Math.hypot(aircraftX, aircraftZ) <= ORIGIN_REBASE_THRESHOLD_M) return null;
    const previous = geo;
    const { lat: originLat, lon: originLon } = worldToGeo(previous, aircraftX, aircraftZ);
    geo = createGlobalGeoTransform(originLat, originLon, originLabel);
    layout = tileLayout(geo, profile);

    if (activeStagingTask) {
      activeStagingTask.slot.stagingRequested = true;
      activeStagingTask = null;
    }

    shiftCascadeOrigin(farSlot, aircraftX, aircraftZ);
    shiftCascadeOrigin(midSlot, aircraftX, aircraftZ);
    shiftCascadeOrigin(detailSlot, aircraftX, aircraftZ);
    return {
      shiftX: aircraftX,
      shiftZ: aircraftZ,
      originLat,
      originLon,
      reproject: createWorldReprojection(previous, geo),
    };
  };

  const setAltitudeMeters = (altM: number): void => {
    if (Number.isFinite(altM)) altitude = altM;
  };

  const maybeStartNextStaging = (nowMs: number): void => {
    const trySlot = (
      slot: CascadeSlot,
      demZooms: readonly number[],
      colorZooms: readonly number[],
      minIntervalMs: number,
    ): boolean => {
      if (!slot.stagingRequested && !slot.dirty && !slot.colorDirty) return false;
      const elapsed = nowMs - slot.lastUploadMs;
      if (
        slot.ready &&
        elapsed < minIntervalMs &&
        !(pumper.stats.detailTilesPending === 0 && elapsed >= 320)
      ) {
        return false;
      }
      if (slot.ready && !slot.dirty && !slot.stagingRequested) {
        compositeGlobalColorAtlas(
          slot.colorCanvas,
          buffers.polarScratch,
          slot.activeRect,
          geo,
          tileLoader,
          colorZooms,
        );
        slot.colorDirty = false;
        slot.colorTex.needsUpdate = true;
        slot.lastUploadMs = nowMs;
        return true;
      }
      activeStagingTask = beginCascadeStagingTask(
        slot,
        activeEpoch,
        geo,
        tileLoader,
        demZooms,
        colorZooms,
      );
      stepCascadeStagingTask(activeStagingTask, activeEpoch, buffers, geo, tileLoader);
      return true;
    };

    if (!farSlot.ready && trySlot(farSlot, layout.farDem, layout.farColors, 180)) return;
    if (!midSlot.ready && trySlot(midSlot, layout.midDem, layout.midColors, 180)) return;
    if (trySlot(detailSlot, layout.detailDem, layout.detailColors, 760)) return;
    if (trySlot(midSlot, layout.midDem, layout.midColors, 1120)) return;
    trySlot(farSlot, layout.farDem, layout.farColors, 1_850);
  };

  const updateStreaming = (
    acX: number,
    acZ: number,
    viewDirX: number,
    viewDirZ: number,
    warpedThisFrame: boolean,
    aim?: SurveyFootprint,
  ): void => {
    if (disposed) return;
    lastFwdX = viewDirX;
    lastFwdZ = viewDirZ;
    if (preloading) {
      deferredView = [acX, acZ, viewDirX, viewDirZ, warpedThisFrame, aim];
      return;
    }
    deferredView = undefined;
    const nowMs = performance.now();

    const farFocusX = acX + viewDirX * FAR_FORWARD_BIAS_M;
    const farFocusZ = acZ + viewDirZ * FAR_FORWARD_BIAS_M;
    const midFocusX = acX + viewDirX * MID_FORWARD_BIAS_M;
    const midFocusZ = acZ + viewDirZ * MID_FORWARD_BIAS_M;
    const next = detailProfile(altitude, aim?.width);
    const resized = profile !== next;
    if (resized) {
      profile = next;
      layout = tileLayout(geo, profile);
      detailSlot.windowMeters = profile.window;
    }
    const step = Math.min(DETAIL_SNAP_METERS, profile.recenter * 0.5);
    const detailFocusX = aim?.x ?? acX + viewDirX * profile.bias;
    const detailFocusZ = aim?.z ?? acZ + viewDirZ * profile.bias;

    if (
      warpedThisFrame ||
      Math.hypot(farFocusX - farSlot.targetCenterX, farFocusZ - farSlot.targetCenterZ) >
        FAR_RECENTER_THRESHOLD_M
    ) {
      pumper.pumpCascade(farSlot, farFocusX, farFocusZ, viewDirX, viewDirZ, FAR_SNAP_METERS, true);
    }
    if (
      warpedThisFrame ||
      Math.hypot(midFocusX - midSlot.targetCenterX, midFocusZ - midSlot.targetCenterZ) >
        MID_RECENTER_THRESHOLD_M
    ) {
      pumper.pumpCascade(midSlot, midFocusX, midFocusZ, viewDirX, viewDirZ, MID_SNAP_METERS, true);
    }
    if (
      resized ||
      warpedThisFrame ||
      Math.hypot(detailFocusX - detailSlot.targetCenterX, detailFocusZ - detailSlot.targetCenterZ) >
        profile.recenter
    ) {
      pumper.pumpCascade(detailSlot, detailFocusX, detailFocusZ, viewDirX, viewDirZ, step, true);
    } else if (pumper.stats.detailTilesPending < 12 && nowMs - lastPumpCheckMs >= 260) {
      lastPumpCheckMs = nowMs;
      pumper.pumpCascade(
        detailSlot,
        detailSlot.targetCenterX,
        detailSlot.targetCenterZ,
        viewDirX,
        viewDirZ,
        step,
        false,
      );
      pumper.pumpCascade(
        midSlot,
        midSlot.targetCenterX,
        midSlot.targetCenterZ,
        viewDirX,
        viewDirZ,
        MID_SNAP_METERS,
        false,
      );
      if (pumper.stats.farTilesPending < 8) {
        pumper.pumpCascade(
          farSlot,
          farSlot.targetCenterX,
          farSlot.targetCenterZ,
          viewDirX,
          viewDirZ,
          FAR_SNAP_METERS,
          false,
        );
      }
    }

    if (activeStagingTask) {
      if (!stepCascadeStagingTask(activeStagingTask, activeEpoch, buffers, geo, tileLoader)) {
        activeStagingTask = null;
      }
    } else {
      maybeStartNextStaging(nowMs);
    }
  };

  const satelliteMapSource: SatelliteMapSource = {
    image: buffers.baseColorCanvas,
    get minX() {
      return farSlot.activeRect.minX;
    },
    get maxX() {
      return farSlot.activeRect.maxX;
    },
    get minZ() {
      return farSlot.activeRect.minZ;
    },
    get maxZ() {
      return farSlot.activeRect.maxZ;
    },
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    activeStagingTask = null;
    pumper.dispose();
    tileLoader.dispose();
    buffers.dispose();
  };

  return {
    baseDemTex: buffers.baseDemTex,
    midDemTex: buffers.midDemTex,
    detailDemTex: buffers.detailDemTex,
    baseColorTex: buffers.baseColorTex,
    midColorTex: buffers.midColorTex,
    detailColorTex: buffers.detailColorTex,
    getReadyPromise: () => currentReadyPromise,
    async prepareCapture(footprint) {
      const epoch = activeEpoch;
      if (preloading) await currentReadyPromise;
      if (disposed || epoch !== activeEpoch) throw new Error('Origin changed during capture');
      if (deferredView) updateStreaming(...deferredView);
      if (footprint) {
        profile = takeProfile(footprint.width);
        layout = tileLayout(geo, profile);
        detailSlot.windowMeters = profile.window;
        pumper.pumpCascade(detailSlot, footprint.x, footprint.z, lastFwdX, lastFwdZ, 1, true);
      }
      const snapshot = await prepareAtlasSnapshot({
        geo,
        layout,
        buffers,
        tileLoader,
        farSlot,
        midSlot,
        detailSlot,
        ...(activeStagingTask && { staging: activeStagingTask.slot }),
        current: () => !disposed && epoch === activeEpoch,
        pending: () => pumper.stats.detailTilesPending + pumper.stats.farTilesPending,
      });
      activeStagingTask = null;
      return snapshot;
    },
    setGlobalOrigin,
    rebaseOrigin,
    getGeoAtWorld: (x, z) => worldToGeo(geo, x, z),
    getMaxElevationNear: (x, z, radiusM) =>
      sampleMaxElevationFromCascades(
        detailSlot,
        midSlot,
        farSlot,
        tileLoader,
        geo,
        layout,
        x,
        z,
        radiusM,
      ),
    setAltitudeMeters,
    sampleElevation: (x, z) =>
      sampleElevationFromCascades(detailSlot, midSlot, farSlot, tileLoader, geo, layout, x, z),
    updateStreaming,
    getTileStats: (lastAcX, lastAcZ): TerrainTileStats => {
      const { lat, lon } = worldToGeo(geo, lastAcX, lastAcZ);
      return {
        baseTilesLoaded: pumper.stats.baseTilesLoaded,
        baseTilesTotal: pumper.stats.baseTilesTotal,
        detailTilesLoaded: pumper.stats.detailTilesLoaded,
        detailTilesPending: pumper.stats.detailTilesPending,
        failedTiles: tileLoader.failedTiles,
        fallbackActive: tileLoader.realTilesLoaded === 0 && tileLoader.failedTiles > 0,
        activeRegion: classifyRegionFromGeo(lat, lon),
        nearestIslandName: originLabel,
      };
    },
    getSatelliteMapSource: () => satelliteMapSource,
    dispose,
  };
}
