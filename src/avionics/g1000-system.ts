import type {
  AtmosphereCloudsHandle,
  FlightTelemetry,
  G1000AvionicsHandle,
  RadioPlaybackState,
  RadioStationId,
  SatelliteMapSource,
} from '@/contracts';
import {
  buildFallbackTopoCanvas,
  computeActiveNavSolution,
  createScreenCanvas,
  UPDATE_INTERVAL_SEC,
} from './canvas-primitives';
import { trackAttitude } from './attitude';
import { createInstrumentFaces } from './instrument-faces';
import { createSyntheticVision, createWeatherSweep } from './synthetic-vision';
import { renderMfd } from './mfd-renderer';
import { renderPfd } from './pfd-renderer';

export interface CreateG1000AvionicsOptions {
  isAutopilotActive?: () => boolean;
  sampleCloudDensity?: AtmosphereCloudsHandle['sampleCloudDensityCPU'];
  sampleElevation?: (x: number, z: number) => number;
  initialSatelliteMapSource?: SatelliteMapSource | null;
}

export interface FlightDeckAvionics extends G1000AvionicsHandle {
  readonly instrumentFaces: ReturnType<typeof createInstrumentFaces>['mesh'];
}

export function createG1000Avionics(options: CreateG1000AvionicsOptions = {}): FlightDeckAvionics {
  const faces = createInstrumentFaces();
  const terrainView = options.sampleElevation && createSyntheticVision(options.sampleElevation);
  const radar = options.sampleCloudDensity && createWeatherSweep(options.sampleCloudDensity);
  const pfd = createScreenCanvas();
  const mfd = createScreenCanvas();
  let fallbackTopoCanvas: HTMLCanvasElement | null = null;
  const getFallbackTopoCanvas = (): HTMLCanvasElement => {
    if (!fallbackTopoCanvas) {
      fallbackTopoCanvas = buildFallbackTopoCanvas(options.sampleElevation);
    }
    return fallbackTopoCanvas;
  };

  let satelliteMapSource: SatelliteMapSource | null = options.initialSatelliteMapSource ?? null;
  let forceRedraw = true;
  let accumulator = 0;
  const attitudeChanged = trackAttitude();
  let wasCockpitView = false;
  let disposed = false;

  let lastRadioStation: RadioStationId | undefined;
  let lastRadioState: RadioPlaybackState | undefined;

  function setSatelliteMapSource(source: SatelliteMapSource): void {
    if (disposed) return;
    satelliteMapSource = source;
    forceRedraw = true;
  }

  function update(
    dt: number,
    elapsed: number,
    telemetry: FlightTelemetry,
    isCockpitView = true,
  ): void {
    if (disposed) return;

    if (isCockpitView && !wasCockpitView) {
      forceRedraw = true;
    }
    wasCockpitView = isCockpitView;

    if (telemetry.radioStation !== lastRadioStation || telemetry.radioState !== lastRadioState) {
      lastRadioStation = telemetry.radioStation;
      lastRadioState = telemetry.radioState;
      forceRedraw = true;
    }

    const interval = isCockpitView ? UPDATE_INTERVAL_SEC : 1.0;
    accumulator += Math.max(0, dt);
    const refreshMap = forceRedraw || accumulator >= interval;
    const refreshAttitude = isCockpitView && attitudeChanged(telemetry);
    if (!refreshMap && !refreshAttitude) return;

    const nav = computeActiveNavSolution(telemetry);
    const autopilot = options.isAutopilotActive?.() ?? false;
    faces.update(telemetry, nav, autopilot);
    renderPfd(pfd.ctx, elapsed, telemetry, nav, autopilot, isCockpitView ? terrainView : undefined);
    pfd.texture.needsUpdate = true;
    if (!refreshMap) return;
    accumulator %= interval;
    forceRedraw = false;
    renderMfd(
      mfd.ctx,
      elapsed,
      telemetry,
      nav,
      satelliteMapSource,
      getFallbackTopoCanvas,
      isCockpitView ? radar : undefined,
    );
    mfd.texture.needsUpdate = true;
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    satelliteMapSource = null;
    faces.dispose();
    terrainView?.dispose();
    radar?.dispose();
    pfd.texture.dispose();
    mfd.texture.dispose();
    pfd.canvas.width = 0;
    pfd.canvas.height = 0;
    mfd.canvas.width = 0;
    mfd.canvas.height = 0;
    if (fallbackTopoCanvas) {
      fallbackTopoCanvas.width = 0;
      fallbackTopoCanvas.height = 0;
      fallbackTopoCanvas = null;
    }
  }

  return {
    instrumentFaces: faces.mesh,
    pfdTexture: pfd.texture,
    mfdTexture: mfd.texture,
    setSatelliteMapSource,
    update,
    dispose,
  };
}
