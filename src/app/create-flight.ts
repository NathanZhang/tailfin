import type { ViewportControlStore } from '@engine/core/viewport-controls';
import { precompileSceneAsync, yieldToMain } from '@engine/three/asset-loader';
import type { ThreeWebGPUContext, ThreeWebGPUController } from '@engine/three/ThreeWebGPUViewport';
import { createFlightPipeline } from './flight-pipeline';
import * as THREE from 'three/webgpu';
import { createAtmosphereClouds } from '@/atmosphere/atmosphere-system';
import { bindAudioUnlock, createFlightAudio } from '@/audio/flight-audio';
import { registerFlightShortcuts } from '@/aircraft/cockpit-interactions';
import { resolveCamera } from '@/config/camera-profiles';
import { FEET_TO_METERS, GROUND_SHADOW_RANGE_M } from '@/config/constants';
import { FLEET } from '@/config/fleet.catalog';
import { createFlightCapture, createFlightShutter } from '@/capture/flight-shutter';
import { createFlightQuality } from '@engine/core/flight-quality';
import { createFleet } from '@/aircraft/fleet';
import { flightTimeStep, MPS_TO_KT } from '@/simulation/flight-atmosphere';
import { createTimedCourse } from '@/gameplay/timed-course';
import { preloadAircraft } from './preload-aircraft';
import { createFlightActors } from './flight-actors';
import { buildFlightLayerToggles } from './flight-layers';
import {
  createFlightSyncCallbacks,
  createSceneDirector,
  resolveInitialLocationMeta,
  type SceneDirectorActions,
  type SceneDirectorState,
} from './scene-director';
import type {
  AircraftId,
  FlightSettings,
  FlightRuntime,
  CockpitToastEvent,
  FlightEvents,
} from '@/contracts';
import { createTerrainWorld } from '@/world/terrain-world';

export type { FlightRuntime, CockpitToastEvent, FlightEvents };

export async function createFlight(
  ctx: ThreeWebGPUContext,
  params: FlightSettings,
  viewportControls: ViewportControlStore,
  callbacks?: FlightEvents,
): Promise<FlightRuntime> {
  const setupStartMs = performance.now();
  const { renderer, scene, camera, canvas, disposables } = ctx;

  viewportControls.setLoadingProgress(0.05);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;

  let aircraftLoadRatio = 0;
  let terrainReady = false;
  const updateFetchProgress = () => {
    const ratio = 0.08 + aircraftLoadRatio * 0.44 + (terrainReady ? 0.24 : 0.06);
    viewportControls.setLoadingProgress(Math.min(0.78, ratio));
  };

  const atmosphere = createAtmosphereClouds(scene, renderer, params);
  disposables.add(() => atmosphere.dispose());

  await yieldToMain();
  if (disposables.isDisposed) throw new Error('Scene disposed during atmosphere bootstrap');

  const terrain = createTerrainWorld({
    sunLight: atmosphere.sunLight,
    applyAerialPerspective: atmosphere.applyAerialPerspective,
    sampleCloudShadow: atmosphere.sampleCloudShadow,
    sampleCloudReflection: atmosphere.sampleCloudReflection,
    initialRegion: params.region,
    initialAltitudeMeters: params.targetAltitudeMeters,
  });
  scene.add(terrain.terrainGroup);
  disposables.add(() => terrain.dispose());

  const terrainReadyPromise = terrain.readyPromise.then(() => {
    terrainReady = true;
    updateFetchProgress();
  });

  const fleet = createFleet({
    disposables,
    renderer,
    params,
    sampleElevation: (x, z) => terrain.sampleElevation(x, z),
    sampleCloudDensity: atmosphere.sampleCloudDensityCPU,
    cloudTransmission: atmosphere.cloudTransmission,
    reflectSky: atmosphere.reflectSky,
    getSatelliteMapSource: () => terrain.getSatelliteMapSource(),
  });
  scene.add(fleet.group);
  const aircraftReady = preloadAircraft(params.aircraft, fleet, disposables, (ratio) => {
    aircraftLoadRatio = ratio;
    updateFetchProgress();
  });

  const audio = createFlightAudio();
  disposables.add(() => audio.dispose());
  disposables.add(viewportControls.registerSoundscape(audio));
  audio.setEffectsVolume(params.effectsVolume);
  disposables.add(
    audio.subscribe(() => {
      callbacks?.onAudioMuteChange?.(audio.muted);
      callbacks?.onRadioState?.(audio.getRadioState());
    }),
  );
  callbacks?.onAudioMuteChange?.(audio.muted);

  bindAudioUnlock(audio, disposables);

  const [initialAircraft] = await Promise.all([aircraftReady, terrainReadyPromise]);
  if (disposables.isDisposed) throw new Error('Scene disposed during asset & real-Earth tile load');
  viewportControls.setLoadingProgress(0.8);
  const initialCamera = resolveCamera(FLEET[initialAircraft].camera, params.cameraMode);
  if (initialAircraft !== params.aircraft || initialCamera !== params.cameraMode) {
    params.aircraft = initialAircraft;
    params.cameraMode = initialCamera;
    callbacks?.onParamsSync?.({ aircraft: initialAircraft, cameraMode: params.cameraMode });
  }

  function triggerAircraftAction() {
    if (disposables.isDisposed || session.controlled !== aircraft) return false;
    return fleet.action?.trigger(params.actionCamera && params.autopilot) ?? false;
  }
  function releaseView() {
    if (!fleet.action?.following) return;
    fleet.action.releaseView();
    atmosphere.resetTemporalHistory?.();
  }
  function inspectAction(apply: (action: NonNullable<typeof fleet.action>) => void) {
    if (!fleet.action?.following) return false;
    if (!viewportControls.state.paused) {
      releaseView();
      return false;
    }
    apply(fleet.action);
    return true;
  }
  const { session, aircraft, flightDynamics } = createFlightActors(
    {
      domElement: canvas,
      onAircraftAction: triggerAircraftAction,
      getStovlConversion: () => fleet.action?.conversion ?? 0,
      onSelectView: releaseView,
      onActionDrag: (dx, dy) => inspectAction((a) => a.orbit(dx, dy)),
      onActionZoom: (delta) => inspectAction((a) => a.zoom(delta)),
      isActionView: () => !!fleet.action?.following,
      isPaused: () => viewportControls.state.paused,
      sampleElevation: (x, z) => terrain.sampleElevation(x, z),
      sampleGearElevation: terrain.sampleGearElevation,
      getMaxElevationNear: (x, z, r) => terrain.getMaxElevationNear(x, z, r),
      ...createFlightSyncCallbacks(params, callbacks),
    },
    params,
    camera,
    terrain.getGeoAtWorld,
    (x, y, z, elapsed) =>
      state.cloudsVisible ? atmosphere.sampleCloudDensityCPU(x, y, z, elapsed) : 0,
  );
  disposables.add(() => session.dispose());
  if (!(await fleet.select(params.aircraft, flightDynamics)) || disposables.isDisposed)
    throw new Error('Aircraft selection interrupted during setup');

  const initialLoc = resolveInitialLocationMeta(params.region);
  const state: SceneDirectorState = {
    currentRegion: params.region,
    currentTargetAltM: params.targetAltitudeMeters,
    currentRadioStation: params.radioStation,
    currentRadioVolume: params.radioVolume,
    activeLocationId: initialLoc.activeLocationId,
    locationLabel: initialLoc.locationLabel,
    locationTag: initialLoc.locationTag,
    isNavigating: false,
    cloudsVisible: true,
    weatherFxVisible: true,
    lastElapsed: 0,
    emaFps: 60,
    lastTelemetry: flightDynamics.getTelemetry(),
  };
  callbacks?.onNavigationState?.({
    activeLocationId: state.activeLocationId,
    locationLabel: state.locationLabel,
    locationTag: state.locationTag,
    isNavigating: false,
  });
  let directorRef: SceneDirectorActions | null = null;

  disposables.add(
    viewportControls.registerLayerToggles(
      buildFlightLayerToggles({
        aircraftGroup: fleet.group,
        state,
        atmosphere,
        terrain,
      }),
    ),
  );

  const renderPipeline = createFlightPipeline(ctx, atmosphere, () => fleet.exhaustRoot);
  const quality = createFlightQuality((status, budget) => {
    terrain.setCityBudget(
      status.level === 'performance' ? 0 : status.level === 'balanced' ? 7 : 13,
    );
    atmosphere.setCloudBudget(budget.clouds);
    viewportControls.setRenderBudget(budget.screen);
    callbacks?.onQuality?.(status);
  }, callbacks?.initialQuality);
  let strikes = 0;
  let telemetryNotifyAccum = 0;
  let lastCannon = state.lastTelemetry.cannon;
  let lastReportedTileCount = -1;

  audio.setRadioVolume?.(state.currentRadioVolume);
  if (state.currentRadioStation !== 'off') audio.setRadioStation?.(state.currentRadioStation);

  const ear = new THREE.Vector3();
  const nose = new THREE.Vector3();
  const stepSimulation = (delta: number, elapsed: number) => {
    const dt = flightTimeStep(delta);
    state.lastElapsed = elapsed;

    if (params.region !== state.currentRegion) {
      if (directorRef) {
        directorRef.setRegion(params.region);
        return;
      }
      state.currentRegion = params.region;
      flightDynamics.setRegion(state.currentRegion);
      atmosphere.resetTemporalHistory?.();
    }
    if (Math.abs(params.targetAltitudeMeters - state.currentTargetAltM) > 1) {
      const snapped = flightDynamics.setTargetAltitude(params.targetAltitudeMeters);
      state.currentTargetAltM = snapped;
      params.targetAltitudeMeters = snapped;
      terrain.setAltitudeMeters(flightDynamics.getAltitudeState().effectiveTargetAltM);
    }
    if (params.radioStation !== state.currentRadioStation) {
      state.currentRadioStation = params.radioStation;
      audio.setRadioStation?.(state.currentRadioStation);
    }
    if (Math.abs(params.radioVolume - state.currentRadioVolume) > 0.005) {
      state.currentRadioVolume = THREE.MathUtils.clamp(params.radioVolume, 0, 1);
      audio.setRadioVolume?.(state.currentRadioVolume);
    }

    const subject = session.controlled;
    const rebase = terrain.rebaseOrigin(subject.position.x, subject.position.z);
    if (rebase) {
      session.applyOriginShift(rebase.shiftX, rebase.shiftZ, rebase.reproject);
      fleet.action?.rebase(rebase.reproject);
      fleet.cannon?.rebase(rebase.reproject);
      atmosphere.shiftOrigin(rebase.shiftX, rebase.shiftZ);
      camera.position.x -= rebase.shiftX;
      camera.position.z -= rebase.shiftZ;
    }

    // Advance the nozzle before the solver samples it. Airdrops still need
    // the updated aircraft velocity and camera after the flight step.
    const action = fleet.action;
    if (action?.id === 'stovl') action.step(dt, aircraft.velocity, atmosphere.windVelocity, camera);
    const point = session.step(dt, elapsed);
    const acPos = aircraft.position;
    const geo = subject === aircraft ? point : terrain.getGeoAtWorld(acPos.x, acPos.z);
    state.lastTelemetry = flightDynamics.getTelemetry();
    const altState = flightDynamics.getAltitudeState();
    state.lastTelemetry.lat = geo.lat;
    state.lastTelemetry.lon = geo.lon;
    state.lastTelemetry.locationLabel = state.locationLabel;
    state.lastTelemetry.locationTag = state.locationTag;
    state.lastTelemetry.selectedAltM = altState.selectedAltM;
    state.lastTelemetry.msaFloorM = altState.msaFloorM;
    state.lastTelemetry.msaActive = altState.msaActive;
    state.lastTelemetry.altMode = altState.mode;
    terrain.setAltitudeMeters(
      subject === aircraft ? altState.effectiveTargetAltM : subject.position.y,
    );

    const subjectAircraft = subject === aircraft ? params.aircraft : null;
    if (!params.autopilot || !subjectAircraft) releaseView();
    if (action && action.id !== 'stovl') {
      const following = action.following;
      const cut = action.step(dt, aircraft.velocity, atmosphere.windVelocity, camera);
      if (cut || following !== action.following) atmosphere.resetTemporalHistory?.();
    }
    const cameraMode = action?.following ? 'chase' : params.cameraMode;
    fleet.cannon?.step(dt, aircraft.velocity, atmosphere.windVelocity, camera, state.lastTelemetry);
    const clearance = state.lastTelemetry.aglFt * FEET_TO_METERS;
    const groundShadow = subjectAircraft === 'f-35b' && clearance < GROUND_SHADOW_RANGE_M;
    atmosphere.update({
      aircraft: subjectAircraft,
      dt,
      elapsed,
      camera,
      aircraftPos: subject.position,
      shadowFocus: groundShadow ? subject.position : action?.shadowFocus,
      aircraftVel: subject.velocity,
      attitude: subject.attitude,
      cameraMode,
      weather: params.weather,
      sunElevation: params.sunElevation,
      sunAzimuth: params.sunAzimuth,
      cloudCoverage: params.cloudCoverage,
      cloudsVisible: state.cloudsVisible,
      weatherFxVisible: state.weatherFxVisible,
      region: state.currentRegion,
    });

    const lightningFlash = atmosphere.getLightningFlashIntensity();
    const rainIntensity = atmosphere.getRainIntensity();
    const rainWetness = atmosphere.getRainWetness();
    const strike = atmosphere.getStrikeCount();
    if (
      !state.weatherFxVisible ||
      !(params.weather === 'thunderstorm' || params.weather === 'imc-storm')
    )
      audio.clearThunder();
    if (strike !== strikes) {
      const at = atmosphere.uniforms.uLightningPos.value;
      const pan = ear
        .subVectors(at, camera.position)
        .normalize()
        .dot(nose.set(1, 0, 0).applyQuaternion(camera.quaternion));
      audio.triggerThunder(at.distanceTo(subject.position), pan);
      strikes = strike;
    }

    terrain.update({
      attitude: subject.attitude,
      gearClearanceM: groundShadow ? clearance : undefined,
      dt,
      elapsed,
      cameraPos: camera.position,
      cameraDirection: camera.getWorldDirection(nose),
      lens:
        cameraMode === 'survey' || cameraMode === 'formation'
          ? {
              distance: camera.focus,
              width:
                2 *
                camera.focus *
                Math.tan((camera.fov * Math.PI) / 360) *
                Math.max(1, camera.aspect),
            }
          : undefined,
      aircraftPos: subject.position,
      sunDirection: atmosphere.sunDirection,
      sunColor: atmosphere.getSunColor(),
      skyColor: atmosphere.getSkyColor(),
      horizonColor: atmosphere.uniforms.uHorizonColor.value,
      horizonWarmColor: atmosphere.uniforms.uHorizonWarmColor.value,
      rainWetness,
      windStrength: atmosphere.getWindStrength(),
      lightningFlash,
      latitude: point.lat,
      lightningPos: atmosphere.uniforms.uLightningPos.value,
    });

    const radioStatus = audio.getRadioState?.();
    state.lastTelemetry.radioStation = radioStatus?.stationId ?? state.currentRadioStation;
    state.lastTelemetry.radioState =
      radioStatus?.state ?? (state.currentRadioStation === 'off' ? 'off' : 'playing');
    fleet.update(state.lastTelemetry, dt, elapsed, rainWetness, rainIntensity);
    const listener = subjectAircraft
      ? state.lastTelemetry
      : {
          ...state.lastTelemetry,
          iasKt: subject.velocity.length() * MPS_TO_KT,
          inCloud: atmosphere.uniforms.uLocalInCloud.value,
        };
    audio.update(
      dt,
      listener,
      cameraMode,
      state.weatherFxVisible ? rainIntensity : 0,
      subjectAircraft,
      0.5 +
        0.5 *
          ear
            .subVectors(camera.position, acPos)
            .normalize()
            .dot(nose.set(0, 0, -1).applyQuaternion(flightDynamics.aircraftQuaternion)),
      params.flaps,
      subjectAircraft ? action?.sound : undefined,
      camera.position.distanceTo(acPos),
    );

    telemetryNotifyAccum += dt;
    const gun = state.lastTelemetry.cannon;
    const gunChanged = gun?.safe !== lastCannon?.safe || gun?.rounds !== lastCannon?.rounds;
    if (
      telemetryNotifyAccum >= 0.125 ||
      (gunChanged && (dt === 0 || !gun?.shots || !gun.rounds || telemetryNotifyAccum >= 0.05))
    ) {
      lastCannon = gun;
      telemetryNotifyAccum = 0;
      callbacks?.onTelemetry?.({ ...state.lastTelemetry });
      const stats = terrain.getTileStats();
      const totalTiles = stats.baseTilesLoaded + stats.detailTilesLoaded;
      if (totalTiles !== lastReportedTileCount) {
        lastReportedTileCount = totalTiles;
        ctx.setTelemetryExtra({ entities: totalTiles, entityLabel: 'earth tiles' });
      }
    }
  };

  stepSimulation(1 / 60, 0);
  callbacks?.onTelemetry?.({ ...state.lastTelemetry });

  const initialTileStats = terrain.getTileStats();
  lastReportedTileCount = initialTileStats.baseTilesLoaded + initialTileStats.detailTilesLoaded;
  ctx.setTelemetryExtra({ entities: lastReportedTileCount, entityLabel: 'earth tiles' });

  const render = () => {
    terrain.renderCityLighting(renderer, camera);
    atmosphere.updateCloudPass?.(renderer, camera, null);
    renderPipeline.render();
  };
  viewportControls.setLoadingProgress(0.9);
  await precompileSceneAsync(renderer, scene, camera, disposables);
  if (!disposables.isDisposed) {
    render();
    fleet.action?.prepare?.(renderPipeline.drawOffscreen);
    fleet.cannon?.prepare(renderPipeline.drawOffscreen);
  }
  const readyMs = Math.round(performance.now() - setupStartMs);
  viewportControls.setLoadingProgress(null);

  const director = createSceneDirector({
    params,
    state,
    camera,
    renderer,
    isWebGPU: ctx.isWebGPU,
    readyMs,
    atmosphere,
    terrain,
    flightDynamics,
    audio,
    ...(callbacks && { callbacks }),
    stepSimulation,
    resetSession: () => {
      fleet.action?.reset();
      fleet.cannon?.reset();
      session.reset();
    },
    isDisposed: () => disposables.isDisposed,
  });
  directorRef = director;

  registerFlightShortcuts({
    disposables,
    cycleWeather: director.cycleWeather,
    cycleTimeOfDay: director.cycleTimeOfDay,
    cycleRadio: director.cycleRadio,
  });

  const shutter = createFlightShutter(canvas, render, () => disposables.isDisposed);
  const controller: ThreeWebGPUController = {
    observeFrameTime(ms) {
      if (ms > 0.5) state.emaFps = state.emaFps * 0.9 + Math.min(240, 1000 / ms) * 0.1;
      quality.observe(ms);
    },
    update: stepSimulation,
    render() {
      render();
      shutter.present(atmosphere.getLightningFlashIntensity());
    },
    resize: () => {
      atmosphere.resetTemporalHistory?.();
      stepSimulation(0, state.lastElapsed);
    },
    reset: director.reset,
    dispose: () => viewportControls.setLoadingProgress(null),
  };

  async function setAircraft(id: AircraftId) {
    if (!(await fleet.select(id, flightDynamics)) || disposables.isDisposed) return;
    if (params.aircraft !== id) session.reset();
    params.aircraft = id;
    params.cameraMode = resolveCamera(FLEET[id].camera, params.cameraMode);
    callbacks?.onParamsSync?.({ aircraft: id, cameraMode: params.cameraMode });
    atmosphere.resetTemporalHistory?.();
    stepSimulation(0, state.lastElapsed);
    fleet.action?.prepare?.(renderPipeline.drawOffscreen);
    fleet.cannon?.prepare(renderPipeline.drawOffscreen);
    callbacks?.onTelemetry?.({ ...state.lastTelemetry });
  }
  const setReducedFlashes = (reduceFlashes: boolean) => {
    params.reduceFlashes = reduceFlashes;
    callbacks?.onParamsSync?.({ reduceFlashes });
  };
  const setEffectsVolume = (value: number) => {
    const effectsVolume = THREE.MathUtils.clamp(value, 0, 1);
    params.effectsVolume = effectsVolume;
    audio.setEffectsVolume(effectsVolume);
    callbacks?.onParamsSync?.({ effectsVolume });
  };
  return {
    controller,
    ...director,
    setShot(id) {
      releaseView();
      director.setShot(id);
    },
    setCockpitLook(yaw, pitch) {
      releaseView();
      director.setCockpitLook(yaw, pitch);
    },
    triggerAircraftAction,
    getAircraftAction: () => fleet.action?.status() ?? null,
    setActionCamera(enabled) {
      params.actionCamera = enabled;
      if (!enabled) releaseView();
      callbacks?.onParamsSync?.({ actionCamera: enabled });
    },
    setAircraft,
    startCourse: (course) => session.start(createTimedCourse(course, session.point)),
    endActivity: () => session.endActivity(),
    getActivity: () => session.status,
    getFinish: fleet.getFinish,
    applyFinish: fleet.applyFinish,
    inspectAircraft: fleet.inspectAircraft,
    getAircraftCover: fleet.getAircraftCover,
    setReducedFlashes,
    setEffectsVolume,
    setQuality: quality.select,
    getQuality: quality.status,
    getView: flightDynamics.getView,
    ...createFlightCapture(terrain, renderer, render),
    capturePhoto: shutter.capturePhoto,
    onLightningFrame: shutter.onLightningFrame,
  };
}
