import * as THREE from 'three/webgpu';
import { createAircraftRig } from '@/aircraft/aircraft-rig';
import { createCameraRig } from '@/camera/camera-rig';
import { CAMERA_SHOTS } from '@/config/constants';
import { KT_TO_MPS } from '@/config/units';
import {
  DEFAULT_AIRCRAFT,
  FLEET,
  flightSystems,
  supportsCamera,
  vehicleSpec,
  ridersEnabled,
} from '@/config/fleet.catalog';
import type {
  AircraftId,
  AltitudeState,
  CameraMode,
  FlightDynamicsHandle,
  FlightDynamicsUpdateInput,
  FlightTelemetry,
  FlightView,
  GearState,
  RegionPreset,
  SurveyTarget,
} from '@/contracts';
import { flightTimeStep, getWeatherTurbulenceScale, sampleTurbulence } from './flight-atmosphere';
import { bindFlightInputListeners, readManualFlightAxes } from './flight-input';
import {
  createFlightModel,
  type FlightModelFactory,
  type MotionEnvironment,
  type MotionPose,
} from './flight-model';

export interface CreateFlightDynamicsOptions {
  initialAircraft?: AircraftId;
  isControlled?: () => boolean;
  domElement: HTMLElement;
  isPaused: () => boolean;
  sampleElevation: (x: number, z: number) => number;
  getMaxElevationNear?: (x: number, z: number, radiusM?: number) => number;
  initialRegion?: RegionPreset;
  initialCameraMode?: CameraMode;
  initialAutopilot?: boolean;
  initialTargetAltM?: number;
  onAircraftAction?: () => void;
  onWave?: () => void;
  getActionClimbM?: () => number;
  isActionView?: () => boolean;
  onSelectView?: () => void;
  onActionDrag?: (dx: number, dy: number) => boolean;
  onActionZoom?: (delta: number) => boolean;
  onCameraModeChange?: (mode: CameraMode) => void;
  onAutopilotChange?: (enabled: boolean) => void;
  onFlapsChange?: (flaps: number) => void;
  onRegionChange?: (region: RegionPreset) => void;
}

export interface GlobalSpawnOptions {
  readonly exactAltitude?: boolean;
  readonly target?: SurveyTarget;
  readonly view?: FlightView;
  readonly frameDestination?: boolean;
  readonly altM: number;
  readonly headingDeg: number;
  readonly label: string;
  readonly lat: number;
  readonly lon: number;
  readonly immediate?: boolean;
}

export interface ExtendedFlightDynamicsHandle extends FlightDynamicsHandle {
  setTargetAltitude(meters: number): number;
  getAltitudeState(): AltitudeState;
  teleportToGlobalSpawn(opts: GlobalSpawnOptions): void;
  applyOriginShift(shiftX: number, shiftZ: number): void;
  getView(): FlightView;
  getMotion(): Readonly<MotionPose>;
  getGearState(): GearState;
  toggleGear(): void;
  releaseControls(): void;
}

const GEAR_TRANSIT_SECONDS = 4;
const GAMEPAD_LOOK_PIXELS_PER_SECOND = 320;

const NEUTRAL = {
  rollAxis: 0,
  pitchAxis: 0,
  rudderAxis: 0,
  throttleAxis: 0,
  level: false,
} as const;

export function createFlightDynamics(
  options: CreateFlightDynamicsOptions,
  makeModel: FlightModelFactory = createFlightModel,
): ExtendedFlightDynamicsHandle {
  const {
    domElement,
    sampleElevation,
    getMaxElevationNear,
    initialRegion = 'swiss-alps',
    initialCameraMode = 'chase',
    initialAutopilot = true,
    initialTargetAltM,
    onCameraModeChange,
    onAutopilotChange,
    onFlapsChange,
    onRegionChange,
  } = options;

  const environment: MotionEnvironment = {
    sampleElevation,
    ...(getMaxElevationNear && { getMaxElevationNear }),
    initialRegion,
    initialAutopilot,
    ...(initialTargetAltM !== undefined && { initialTargetAltM }),
  };
  let aircraft = options.initialAircraft ?? DEFAULT_AIRCRAFT;
  let model = makeModel(FLEET[aircraft].motion, environment);
  let cameraMode: CameraMode = supportsCamera(aircraft, initialCameraMode)
    ? initialCameraMode
    : 'chase';
  let pitchRateRadS = 0;
  let controlled = true;
  let disposed = false;
  let systems = flightSystems(aircraft);
  let gearDown = !systems.retractableGear;
  let gearActual = Number(gearDown);

  function resetGear(): void {
    gearDown = !systems.retractableGear;
    gearActual = Number(gearDown);
  }

  const aircraftPosition = new THREE.Vector3();
  const aircraftVelocity = new THREE.Vector3();
  const aircraftQuaternion = new THREE.Quaternion();
  const aircraftEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const aircraftRig = createAircraftRig();
  const cameraRig = createCameraRig(FLEET[aircraft].camera);
  const isControlled = () => controlled && (options.isControlled?.() ?? true);

  function syncAircraftTransform(): void {
    const { x, y, z, vx, vy, vz, yawRad, pitchRad, bankRightRad } = model.pose;
    aircraftPosition.set(x, y, z);
    aircraftVelocity.set(vx, vy, vz);
    aircraftEuler.set(pitchRad, yawRad, -bankRightRad, 'YXZ');
    aircraftQuaternion.setFromEuler(aircraftEuler);
    aircraftRig.syncTransform(aircraftPosition, aircraftQuaternion);
  }

  function syncRegion(): void {
    inputBindings.clear();
    const jungfrau =
      model.telemetry.region === 'swiss-alps'
        ? { x: -1320, z: 4820, elevation: 4158, fov: 42 }
        : undefined;
    cameraRig.resetForRegion(model.pose.yawRad, false, jungfrau);
    syncAircraftTransform();
    onFlapsChange?.(model.flapsTarget);
  }

  function setRegion(region: RegionPreset, altitude: 'selected' | 'cruise' = 'selected'): void {
    const previous = model.telemetry.region;
    pitchRateRadS = 0;
    model.setRegion(region, altitude);
    syncRegion();
    if (previous !== region) onRegionChange?.(region);
  }

  function teleportToGlobalSpawn(opts: GlobalSpawnOptions): void {
    inputBindings.clear();
    pitchRateRadS = 0;
    model.spawn({
      altM: opts.altM,
      headingDeg: opts.headingDeg,
      label: opts.label,
      immediate: opts.immediate ?? true,
      exactAltitude: opts.exactAltitude ?? !!opts.view,
    });
    cameraRig.resetForRegion(model.pose.yawRad, opts.frameDestination, opts.target, opts.view);
    syncAircraftTransform();
  }

  function applyOriginShift(shiftX: number, shiftZ: number): void {
    model.applyOriginShift(shiftX, shiftZ);
    cameraRig.shift(shiftX, shiftZ);
    syncAircraftTransform();
  }

  function setCameraMode(mode: CameraMode): void {
    if (cameraMode === mode) {
      if (mode === 'chase') cameraRig.centerChase();
      return;
    }
    if (!supportsCamera(aircraft, mode)) return;
    cameraMode = mode;
    cameraRig.onCameraModeChanged(mode, FLEET[aircraft].camera);
    onCameraModeChange?.(mode);
  }

  function cycleCameraMode(): void {
    const shots = CAMERA_SHOTS.filter(({ mode }) => supportsCamera(aircraft, mode));
    if (!shots.length) return;
    const index = shots.findIndex(({ mode }) => mode === cameraMode);
    const next = shots[(index + 1) % shots.length];
    if (next) selectView(next.mode);
  }

  function selectView(mode: CameraMode) {
    options.onSelectView?.();
    setCameraMode(mode);
  }

  function drag(dx: number, dy: number) {
    if ((dx || dy) && !options.onActionDrag?.(dx, dy))
      cameraRig.applyPointerDrag(cameraMode, dx, dy);
  }

  function setAutopilot(enabled: boolean): void {
    if (model.autopilot === enabled) return;
    model.setAutopilot(enabled);
    if (model.autopilot === enabled) onAutopilotChange?.(enabled);
  }

  function setFlaps(flaps: number): void {
    if (!systems.flaps) return;
    const previous = model.flapsTarget;
    model.setFlaps(flaps);
    if (previous !== model.flapsTarget) onFlapsChange?.(model.flapsTarget);
  }

  function toggleGear(): void {
    if (!systems.retractableGear) return;
    gearDown = !gearDown;
  }

  function attachAircraft(root: THREE.Object3D, id: AircraftId): void {
    const next = aircraft === id ? model : makeModel(FLEET[id].motion, environment, model);
    aircraftRig.attach(root, id);
    if (aircraft !== id) {
      const previous = model;
      aircraft = id;
      systems = flightSystems(id);
      model = next;
      if (previous.autopilot !== next.autopilot) onAutopilotChange?.(next.autopilot);
      if (previous.flapsTarget !== next.flapsTarget) onFlapsChange?.(next.flapsTarget);
      pitchRateRadS = 0;
      resetGear();
      inputBindings.clear();
      if (!supportsCamera(id, cameraMode)) setCameraMode('chase');
      else cameraRig.onCameraModeChanged(cameraMode, FLEET[id].camera);
    }
    syncAircraftTransform();
  }

  const inputBindings = bindFlightInputListeners({
    domElement,
    isPaused: options.isPaused,
    isDisposed: () => disposed,
    isControlled,
    getCameraMode: () => (options.isActionView?.() ? 'action' : cameraMode),
    onSelectCameraMode: selectView,
    onAircraftAction: () => options.onAircraftAction?.(),
    onWave: () => options.onWave?.(),
    onToggleAutopilot: () => setAutopilot(!model.autopilot),
    onCycleFlaps: () => setFlaps(model.flapsTarget < 0.25 ? 0.5 : model.flapsTarget < 0.75 ? 1 : 0),
    onToggleGear: toggleGear,
    hasRetractableGear: () => systems.retractableGear,
    onCycleCameraMode: cycleCameraMode,
    onPointerDrag: drag,
    onPointerPan: cameraRig.panChase,
    onWheelZoom: (deltaY) => {
      if (!options.onActionZoom?.(deltaY)) cameraRig.applyWheelZoom(cameraMode, deltaY);
    },
  });

  function update(input: FlightDynamicsUpdateInput): FlightTelemetry {
    const dt = flightTimeStep(input.dt);
    const { elapsed, camera, weather, inCloud } = input;
    controlled = input.controlled ?? true;
    const piloted = isControlled();
    if (piloted) {
      if (input.cameraMode !== cameraMode) setCameraMode(input.cameraMode);
      setAutopilot(input.autopilot);
      if (systems.flaps) model.setFlaps(input.flaps);
      if (input.region !== model.telemetry.region) {
        if (model.headingHoldRad !== null) model.telemetry.region = input.region;
        else setRegion(input.region);
      }
    } else {
      inputBindings.clear();
      model.setAutopilot(true);
    }
    const gamepad = inputBindings.sampleGamepad();
    const controls = piloted
      ? readManualFlightAxes(inputBindings.sampleKeys(dt), gamepad)
      : NEUTRAL;
    if (piloted && (gamepad.lookX !== 0 || gamepad.lookY !== 0)) {
      drag(
        gamepad.lookX * GAMEPAD_LOOK_PIXELS_PER_SECOND * dt,
        gamepad.lookY * GAMEPAD_LOOK_PIXELS_PER_SECOND * dt,
      );
    }
    const distance = Number(gearDown) - gearActual;
    if (dt > 0 && distance !== 0) {
      const step = dt / GEAR_TRANSIT_SECONDS;
      gearActual =
        Math.abs(distance) <= step + 1e-12
          ? Number(gearDown)
          : gearActual + Math.sign(distance) * step;
    }
    const previousAutopilot = model.autopilot;
    const previousLoad = model.telemetry.gLoad;
    const previousPitch = model.pose.pitchRad;
    model.step({
      dt,
      elapsed,
      weather,
      inCloud,
      ...controls,
      actionClimbM: piloted ? (options.getActionClimbM?.() ?? 0) : 0,
      turnResponse: input.turnResponse,
      autoLevel: input.autoLevel,
      handling: piloted ? input.handling : 'assisted',
    });
    if (dt > 0) pitchRateRadS = (model.pose.pitchRad - previousPitch) / dt;
    if (piloted && model.autopilot !== previousAutopilot) onAutopilotChange?.(model.autopilot);
    syncAircraftTransform();
    const { rpm, throttle, flaps } = model.telemetry;
    aircraftRig.updateArticulated({
      dt,
      elapsed,
      weather,
      cameraMode,
      rpm,
      throttle,
      flapsActual: flaps,
      aileronDeflection: model.aileron,
      elevatorDeflection: model.elevator,
      rudderDeflection: model.rudder,
      gearActual,
      ...((vehicleSpec(aircraft) || ridersEnabled(aircraft)) && {
        motion: {
          dt,
          elapsed,
          weather,
          cameraMode,
          throttle,
          flapsActual: flaps,
          gearActual,
          cycle: model.cycle,
          gLoad: model.telemetry.gLoad,
          speedMps: model.telemetry.tasKt * KT_TO_MPS,
          verticalSpeedMps: model.pose.vy,
          pitchRad: model.pose.pitchRad,
          pitchRateRadS,
          bankRightRad: model.pose.bankRightRad,
          roll: model.aileron,
          pitch: model.elevator,
          yaw: model.rudder,
        },
      }),
    });
    if (piloted)
      cameraRig.update({
        profile: FLEET[aircraft].camera,
        camera,
        cameraMode,
        dt,
        elapsed,
        turbScale: getWeatherTurbulenceScale(weather),
        inCloud,
        aircraftPosition,
        aircraftQuaternion,
        pilotEyeLocal: aircraftRig.pilotEyeLocal,
        soloPortrait: aircraftRig.soloPortrait,
        yawRad: model.pose.yawRad,
        pitchRad: model.pose.pitchRad,
        pitchRateRadS,
        bankRightRad: model.pose.bankRightRad,
        gLoadSmoothed: previousLoad,
        throttle,
        sampleTurbulence,
        sampleElevation,
      });
    return model.telemetry;
  }

  syncRegion();

  return {
    aircraftPosition,
    aircraftVelocity,
    aircraftQuaternion,
    attachAircraft,
    setRegion,
    setCameraMode,
    setAutopilot,
    setFlaps,
    setCockpitLook: cameraRig.setCockpitLook,
    setTargetAltitude: (meters) => model.setTargetAltitude(meters),
    getAltitudeState: () => model.getAltitudeState(),
    teleportToGlobalSpawn,
    applyOriginShift,
    getView: () => cameraRig.getView(cameraMode, aircraftPosition),
    getTelemetry: () => model.telemetry,
    getMotion: () => model.pose,
    getGearState: () => ({ down: gearDown, position: gearActual }),
    toggleGear,
    releaseControls: inputBindings.clear,
    update,
    reset: () => {
      setRegion(initialRegion, 'cruise');
      setAutopilot(
        aircraft === (options.initialAircraft ?? DEFAULT_AIRCRAFT)
          ? initialAutopilot
          : systems.autopilot,
      );
      setCameraMode(initialCameraMode);
      resetGear();
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      inputBindings.dispose();
      aircraftRig.dispose();
    },
  };
}
