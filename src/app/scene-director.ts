import * as THREE from 'three/webgpu';
import { atlasConditions } from '@/navigation/overflight';
import type { FlightAudioController } from '@/audio/flight-audio';
import { CAMERA_MODE_BY_SHOT, DEFAULT_FLIGHT_SETTINGS } from '@/config/constants';
import { flightEnvelope, hasAltitudeSelector } from '@/config/flight-envelope';
import { flightDefaults, flightSystems, motionFor, supportsCamera } from '@/config/fleet.catalog';
import { RADIO_STATIONS } from '@/config/radio.catalog';
import { REGION_SPAWNS } from '@/config/regions.catalog';
import {
  SOLAR_MIN_DEG,
  SOLAR_MAX_DEG,
  TIME_OF_DAY_PRESETS,
  WEATHER_OPTIONS,
} from '@/config/weather.presets';
import {
  buildCompactLocationTag,
  buildRegionTeleportInput,
  formatLatLon,
  LANDMARK_ID_TO_REGION,
  pickRandomFlight,
  resolveInitialLocationMeta,
} from '@/navigation';
import type {
  AltitudeState,
  AtmosphereCloudsHandle,
  FlightSettings,
  FlightCommands,
  FlightMetrics,
  FlightEvents,
  FlightTelemetry,
  RadioStationId,
  RegionPreset,
  TeleportLocationInput,
  WeatherPreset,
} from '@/contracts';
import type { GlobalTerrainWorldHandle } from '@/world/terrain-world';
import { hasStandardGamepad } from '@/simulation/gamepad-input';
import { snapTargetAltitudeM } from '@/simulation/flight-atmosphere';
import type { ExtendedFlightDynamicsHandle } from '@/simulation/flight-dynamics';

export { resolveInitialLocationMeta };

function isValidRegion(region: string): region is RegionPreset {
  return Object.prototype.hasOwnProperty.call(REGION_SPAWNS, region);
}

function isValidRadioStation(stationId: string): stationId is RadioStationId {
  return RADIO_STATIONS.some((s) => s.id === stationId);
}

export interface SceneDirectorState {
  currentRegion: RegionPreset;
  currentTargetAltM: number;
  currentRadioStation: RadioStationId;
  currentRadioVolume: number;
  activeLocationId: string | null;
  locationLabel: string;
  locationTag: string;
  isNavigating: boolean;
  cloudsVisible: boolean;
  weatherFxVisible: boolean;
  lastElapsed: number;
  emaFps: number;
  lastTelemetry: FlightTelemetry;
}

export interface SceneDirectorActions extends FlightCommands {
  cycleWeather(): void;
  cycleTimeOfDay(): void;
  cycleRadio(): void;
  toggleAudioMute(): void;
}

export function createSceneDirector(deps: {
  params: FlightSettings;
  state: SceneDirectorState;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGPURenderer;
  isWebGPU: boolean;
  readyMs: number;
  atmosphere: AtmosphereCloudsHandle;
  terrain: GlobalTerrainWorldHandle;
  flightDynamics: ExtendedFlightDynamicsHandle;
  audio: FlightAudioController;
  callbacks?: FlightEvents;
  resetSession: () => void;
  isDisposed: () => boolean;
  stepSimulation: (dt: number, elapsed: number) => void;
}): SceneDirectorActions {
  const {
    params,
    state,
    camera,
    renderer,
    isWebGPU,
    readyMs,
    atmosphere,
    terrain,
    flightDynamics,
    audio,
    callbacks,
    stepSimulation,
  } = deps;

  let navRequestSeq = 0;

  const syncParams = (patch: Partial<FlightSettings>) => {
    Object.assign(params, patch);
    callbacks?.onParamsSync?.(patch);
  };

  const emitNavState = () => {
    callbacks?.onNavigationState?.({
      activeLocationId: state.activeLocationId,
      locationLabel: state.locationLabel,
      locationTag: state.locationTag,
      isNavigating: state.isNavigating,
    });
  };

  const setShot = (shotId: number) => {
    const mode = CAMERA_MODE_BY_SHOT[shotId];
    if (!mode || !supportsCamera(params.aircraft, mode)) return;
    syncParams({ cameraMode: mode });
    flightDynamics.setCameraMode(mode);
    atmosphere.resetTemporalHistory?.();
    stepSimulation(0, state.lastElapsed);
  };

  const settleWeather = () => {
    atmosphere.resetTemporalHistory?.();
    for (let i = 0; i < 6; i += 1) {
      atmosphere.update({
        aircraft: params.aircraft,
        dt: 0.45,
        elapsed: state.lastElapsed,
        camera,
        aircraftPos: flightDynamics.aircraftPosition,
        aircraftVel: flightDynamics.aircraftVelocity,
        attitude: flightDynamics.aircraftQuaternion,
        cameraMode: params.cameraMode,
        weather: params.weather,
        sunElevation: params.sunElevation,
        sunAzimuth: params.sunAzimuth,
        cloudCoverage: params.cloudCoverage,
        cloudsVisible: state.cloudsVisible,
        weatherFxVisible: state.weatherFxVisible,
        region: state.currentRegion,
      });
    }
    stepSimulation(0, state.lastElapsed);
  };

  const setWeather = (weather: WeatherPreset) => {
    syncParams({ weather, atlasWeather: false });
    settleWeather();
  };

  const teleportToLocation = (loc: TeleportLocationInput) => {
    if (
      !loc ||
      !Number.isFinite(loc.lat) ||
      !Number.isFinite(loc.lon) ||
      typeof loc.label !== 'string' ||
      (loc.regionTag !== undefined && typeof loc.regionTag !== 'string') ||
      (loc.id !== undefined && typeof loc.id !== 'string') ||
      (loc.headingDeg !== undefined && !Number.isFinite(loc.headingDeg)) ||
      (loc.recommendedAltM !== undefined && !Number.isFinite(loc.recommendedAltM)) ||
      deps.isDisposed()
    )
      return;
    const headingDeg = (loc.headingDeg ?? 335) % 360;
    const lat = THREE.MathUtils.clamp(loc.lat, -85, 85);
    const wrappedLon = ((((loc.lon + 180) % 360) + 360) % 360) - 180;
    const label = loc.label.trim() || formatLatLon(lat, wrappedLon, 2);
    const locationTag = buildCompactLocationTag(loc, lat, wrappedLon);

    deps.resetSession();
    const mappedRegion =
      loc.id && Object.hasOwn(LANDMARK_ID_TO_REGION, loc.id)
        ? LANDMARK_ID_TO_REGION[loc.id]
        : undefined;
    if (mappedRegion) state.currentRegion = mappedRegion;

    state.activeLocationId = loc.id ?? null;
    state.locationLabel = label;
    state.locationTag = locationTag;
    state.isNavigating = true;

    const desiredAltM =
      loc.recommendedAltM !== undefined
        ? snapTargetAltitudeM(loc.recommendedAltM, flightEnvelope(motionFor(params.aircraft)))
        : state.currentTargetAltM;

    if (loc.frameDestination && params.cameraMode !== 'chase') {
      syncParams({ cameraMode: 'chase' });
      flightDynamics.setCameraMode('chase');
    }
    terrain.setAltitudeMeters(desiredAltM);
    terrain.setGlobalOrigin(lat, wrappedLon, label, headingDeg);

    flightDynamics.teleportToGlobalSpawn({
      frameDestination: loc.frameDestination ?? false,
      ...(loc.target && { target: loc.target }),
      ...(loc.view && { view: loc.view }),
      ...(loc.exactAltitude !== undefined && { exactAltitude: loc.exactAltitude }),
      altM: loc.recommendedAltM ?? desiredAltM,
      headingDeg,
      label,
      lat,
      lon: wrappedLon,
      immediate: true,
    });

    const altState = flightDynamics.getAltitudeState();
    state.currentTargetAltM = altState.selectedAltM;
    terrain.setAltitudeMeters(altState.currentAltM);
    audio.clearThunder();
    atmosphere.resetWeatherOrigin(flightDynamics.aircraftPosition, lat, wrappedLon);

    const automatic = loc.frameDestination && params.atlasWeather;
    syncParams({
      region: state.currentRegion,
      targetAltitudeMeters: state.currentTargetAltM,
      ...(automatic ? atlasConditions(loc) : {}),
    });
    emitNavState();
    callbacks?.onCockpitToast?.({
      type: 'navigation',
      id: state.activeLocationId,
      name: label,
      lat,
      lon: wrappedLon,
      altitude: state.currentTargetAltM,
    });

    if (automatic) settleWeather();
    else stepSimulation(0, state.lastElapsed);
    callbacks?.onTelemetry?.({ ...state.lastTelemetry });

    const token = ++navRequestSeq;
    void terrain.readyPromise.then(() => {
      if (token !== navRequestSeq || deps.isDisposed()) return;
      state.isNavigating = false;
      const peakM = terrain.getMaxElevationNear(0, 0, 4000);
      if (Number.isFinite(peakM) && peakM > 0) {
        stepSimulation(0, state.lastElapsed);
        terrain.setAltitudeMeters(flightDynamics.getAltitudeState().currentAltM);
      }
      emitNavState();
    });
  };

  const flyToRandomLandmark = () => {
    const pick = pickRandomFlight(state.activeLocationId ?? undefined);
    teleportToLocation({
      id: pick.landmark.id,
      lat: pick.lat,
      lon: pick.lon,
      label: pick.landmark.name,
      regionTag: [pick.landmark.icao, pick.landmark.region].filter(Boolean).join(' · '),
      headingDeg: pick.headingDeg,
      recommendedAltM: pick.recommendedAltM,
    });
  };

  const setTargetAltitude = (meters: number): number => {
    if (!hasAltitudeSelector(motionFor(params.aircraft))) return state.currentTargetAltM;
    const snapped = flightDynamics.setTargetAltitude(meters);
    state.currentTargetAltM = snapped;
    const altState = flightDynamics.getAltitudeState();
    syncParams({ targetAltitudeMeters: snapped });
    callbacks?.onCockpitToast?.({
      type: 'altitude',
      selected: snapped,
      floor: altState.msaActive ? altState.msaFloorM : null,
    });
    stepSimulation(0, state.lastElapsed);
    callbacks?.onTelemetry?.({ ...state.lastTelemetry });
    return snapped;
  };

  const getAltitudeState = (): AltitudeState => flightDynamics.getAltitudeState();

  const setRegion = (region: RegionPreset) => {
    if (!isValidRegion(region)) return;
    state.currentRegion = region;
    teleportToLocation(buildRegionTeleportInput(region));
  };

  const setTimeOfDay = (sunElevation: number, sunAzimuth?: number) => {
    const patch: Partial<FlightSettings> = {
      atlasWeather: false,
      sunElevation: THREE.MathUtils.clamp(sunElevation, SOLAR_MIN_DEG, SOLAR_MAX_DEG),
    };
    if (sunAzimuth !== undefined && Number.isFinite(sunAzimuth)) {
      patch.sunAzimuth = ((sunAzimuth % 360) + 360) % 360;
    }
    syncParams(patch);
    stepSimulation(0, state.lastElapsed);
  };

  const setCloudCoverage = (coverage: number) => {
    syncParams({ atlasWeather: false, cloudCoverage: THREE.MathUtils.clamp(coverage, 0.05, 0.95) });
    stepSimulation(0, state.lastElapsed);
  };

  const setAutopilot = (enabled: boolean) => {
    if (!flightSystems(params.aircraft).autopilot) return;
    syncParams({ autopilot: enabled });
    flightDynamics.setAutopilot(enabled);
  };

  const setFlaps = (flaps: number) => {
    if (!flightSystems(params.aircraft).flaps) return;
    const clamped = THREE.MathUtils.clamp(flaps, 0, 1);
    syncParams({ flaps: clamped });
    flightDynamics.setFlaps(clamped);
  };

  const setCockpitLook = (yawDeg: number, pitchDeg: number) => {
    if (!supportsCamera(params.aircraft, 'cockpit')) return;
    if (params.cameraMode !== 'cockpit') {
      syncParams({ cameraMode: 'cockpit' });
      flightDynamics.setCameraMode('cockpit');
      atmosphere.resetTemporalHistory?.();
    }
    flightDynamics.setCockpitLook(yawDeg, pitchDeg);
    stepSimulation(0, state.lastElapsed);
  };

  const setRadio = (stationId: RadioStationId) => {
    if (!isValidRadioStation(stationId)) return;
    state.currentRadioStation = stationId;
    syncParams({ radioStation: stationId });
    audio.setRadioStation?.(stationId);
  };

  const setRadioVolume = (volume: number) => {
    const clamped = THREE.MathUtils.clamp(volume, 0, 1);
    state.currentRadioVolume = clamped;
    syncParams({ radioVolume: clamped });
    audio.setRadioVolume?.(clamped);
  };

  const cycleWeather = () => {
    const curIdx = WEATHER_OPTIONS.findIndex((opt) => opt.id === params.weather);
    const next = WEATHER_OPTIONS[(curIdx + 1) % WEATHER_OPTIONS.length] ?? WEATHER_OPTIONS[0];
    if (!next) return;
    setWeather(next.id);
    callbacks?.onCockpitToast?.({
      type: 'weather',
      id: next.id,
      tag: next.id === 'sky-clear' ? 'SKC' : next.tag,
    });
  };

  const cycleTimeOfDay = () => {
    let closestIdx = 0;
    let closestErr = Number.POSITIVE_INFINITY;
    for (let i = 0; i < TIME_OF_DAY_PRESETS.length; i += 1) {
      const preset = TIME_OF_DAY_PRESETS[i];
      if (!preset) continue;
      const err =
        Math.abs(params.sunElevation - preset.sunElevation) * 3 +
        Math.abs(params.sunAzimuth - preset.sunAzimuth) * 0.2;
      if (err < closestErr) {
        closestErr = err;
        closestIdx = i;
      }
    }
    const next =
      TIME_OF_DAY_PRESETS[(closestIdx + 1) % TIME_OF_DAY_PRESETS.length] ?? TIME_OF_DAY_PRESETS[0];
    if (!next) return;
    setTimeOfDay(next.sunElevation, next.sunAzimuth);
    callbacks?.onCockpitToast?.({
      type: 'time',
      id: next.id,
      elevation: next.sunElevation,
    });
  };

  const cycleRadio = () => {
    const curIdx = RADIO_STATIONS.findIndex((s) => s.id === state.currentRadioStation);
    const next = RADIO_STATIONS[(curIdx + 1) % RADIO_STATIONS.length] ?? RADIO_STATIONS[0];
    setRadio(next.id);
    callbacks?.onCockpitToast?.({ type: 'radio', station: next.id });
  };

  const reset = () => {
    deps.resetSession();
    navRequestSeq += 1;
    const defaultMeta = resolveInitialLocationMeta(DEFAULT_FLIGHT_SETTINGS.region);
    state.currentRegion = DEFAULT_FLIGHT_SETTINGS.region;
    const defaults = flightDefaults(params.aircraft);
    state.currentTargetAltM = defaults.targetAltitudeMeters;
    state.currentRadioStation = DEFAULT_FLIGHT_SETTINGS.radioStation;
    state.currentRadioVolume = DEFAULT_FLIGHT_SETTINGS.radioVolume;
    state.activeLocationId = defaultMeta.activeLocationId;
    state.locationLabel = defaultMeta.locationLabel;
    state.locationTag = defaultMeta.locationTag;
    state.isNavigating = false;

    terrain.setAltitudeMeters(state.currentTargetAltM);
    terrain.setGlobalOrigin(46.58, 7.98, 'Swiss Alps');
    audio.setRadioStation?.(state.currentRadioStation);
    audio.setRadioVolume?.(state.currentRadioVolume);
    syncParams({
      ...DEFAULT_FLIGHT_SETTINGS,
      ...defaults,
      turnResponse: params.turnResponse,
      autoLevel: params.autoLevel,
      handling: params.handling,
      actionCamera: params.actionCamera,
      reduceFlashes: params.reduceFlashes,
      effectsVolume: params.effectsVolume,
    });
    emitNavState();
    flightDynamics.reset();
    audio.clearThunder();
    atmosphere.resetWeatherOrigin(flightDynamics.aircraftPosition, 46.58, 7.98);
    settleWeather();
  };

  const toggleAudioMute = () => {
    void audio.toggleMute();
  };

  const getMetrics = (): FlightMetrics => ({
    aircraft: params.aircraft,
    fps: Math.round(state.emaFps * 10) / 10,
    drawCalls: renderer.info.render.drawCalls ?? renderer.info.render.calls ?? 0,
    triangles: renderer.info.render.triangles ?? 0,
    isWebGPU,
    readyMs,
    weather: params.weather,
    cameraMode: params.cameraMode,
    region: state.currentRegion,
    cruiseAltitudeMeters: flightEnvelope(motionFor(params.aircraft)).cruiseM,
    autopilot: params.autopilot,
    telemetry: { ...state.lastTelemetry },
    tileStats: terrain.getTileStats(),
  });

  return {
    setShot,
    setWeather,
    setAtlasWeather: (atlasWeather) => syncParams({ atlasWeather }),
    setRegion,
    setTimeOfDay,
    setCloudCoverage,
    setTurnResponse: (turnResponse) => syncParams({ turnResponse }),
    setAutoLevel: (autoLevel) => syncParams({ autoLevel }),
    setHandling: (handling) => syncParams({ handling }),
    setAutopilot,
    setFlaps,
    setCockpitLook,
    setRadio,
    setRadioVolume,
    teleportToLocation,
    flyToRandomLandmark,
    setTargetAltitude,
    getAltitudeState,
    getGearState: flightDynamics.getGearState,
    toggleGear: () => {
      flightDynamics.toggleGear();
      callbacks?.onTelemetry?.({ ...state.lastTelemetry });
    },
    getGamepadConnected: hasStandardGamepad,
    cycleWeather,
    cycleTimeOfDay,
    cycleRadio,
    toggleAudioMute,
    getTelemetry: () => ({ ...state.lastTelemetry }),
    getMetrics,
    reset,
  };
}

export function createFlightSyncCallbacks(params: FlightSettings, callbacks?: FlightEvents) {
  return {
    onCameraModeChange: (mode: FlightSettings['cameraMode']) => {
      if (params.cameraMode !== mode) {
        params.cameraMode = mode;
        callbacks?.onParamsSync?.({ cameraMode: mode });
      }
    },
    onAutopilotChange: (enabled: boolean) => {
      if (params.autopilot !== enabled) {
        params.autopilot = enabled;
        callbacks?.onParamsSync?.({ autopilot: enabled });
      }
    },
    onFlapsChange: (flaps: number) => {
      if (Math.abs(params.flaps - flaps) > 0.001) {
        params.flaps = flaps;
        callbacks?.onParamsSync?.({ flaps });
      }
    },
    onRegionChange: (region: RegionPreset) => {
      if (params.region !== region) {
        params.region = region;
        callbacks?.onParamsSync?.({ region });
      }
    },
  };
}
