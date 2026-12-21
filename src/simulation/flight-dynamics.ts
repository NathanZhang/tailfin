import * as THREE from 'three/webgpu';
import { createAircraftRig } from '@/aircraft/aircraft-rig';
import { createCameraRig } from '@/camera/camera-rig';
import { FLIGHT_KEYS } from '@/config/flight-controls';
import { CAMERA_SHOTS, CRUISE_ALTITUDE_METERS, FEET_TO_METERS } from '@/config/constants';
import { DEFAULT_AIRCRAFT, FLEET, supportsCamera } from '@/config/fleet.catalog';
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
  /** Real-DEM terrain height sampler in meters (y = 0 m sea level). */
  sampleElevation: (x: number, z: number) => number;
  sampleGearElevation?: MotionEnvironment['sampleGearElevation'];
  /** Optional fast regional DEM peak lookup for MSA terrain clearance protection. */
  getMaxElevationNear?: (x: number, z: number, radiusM?: number) => number;
  initialRegion?: RegionPreset;
  initialCameraMode?: CameraMode;
  initialAutopilot?: boolean;
  initialTargetAltM?: number;
  onAircraftAction?: () => void;
  getStovlConversion?: () => number;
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
    initialTargetAltM = CRUISE_ALTITUDE_METERS,
    onCameraModeChange,
    onAutopilotChange,
    onFlapsChange,
    onRegionChange,
  } = options;

  const environment: MotionEnvironment = {
    sampleElevation,
    ...(options.sampleGearElevation && { sampleGearElevation: options.sampleGearElevation }),
    ...(getMaxElevationNear && { getMaxElevationNear }),
    initialRegion,
    initialAutopilot,
    initialTargetAltM,
  };
  let aircraft = options.initialAircraft ?? DEFAULT_AIRCRAFT;
  let model = makeModel(FLEET[aircraft].motion, environment);
  let cameraMode: CameraMode = supportsCamera(aircraft, initialCameraMode)
    ? initialCameraMode
    : 'chase';
  let controlled = true;
  let disposed = false;
  let gearDown = !FLEET[aircraft].retractableGear;
  let gearActual = Number(gearDown);

  function resetGear(): void {
    gearDown = !FLEET[aircraft].retractableGear;
    gearActual = Number(gearDown);
    model.telemetry.gearActual = gearActual;
  }

  const aircraftPosition = new THREE.Vector3();
  const aircraftVelocity = new THREE.Vector3();
  const aircraftQuaternion = new THREE.Quaternion();
  const aircraftEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const aircraftRig = createAircraftRig();
  const cameraRig = createCameraRig(FLEET[aircraft].camera);
  const isControlled = () => controlled && (options.isControlled?.() ?? true);

  function syncAircraftTransform(): void {
    if (model.telemetry.onGround) {
      gearDown = true;
      gearActual = 1;
    }
    model.telemetry.gearActual = gearActual;
    const { x, y, z, vx, vy, vz, yawRad, pitchRad, bankRightRad, qx, qy, qz, qw } = model.pose;
    aircraftPosition.set(x, y, z);
    aircraftVelocity.set(vx, vy, vz);
    if (qx !== undefined && qy !== undefined && qz !== undefined && qw !== undefined) {
      aircraftQuaternion.set(qx, qy, qz, qw).normalize();
    } else {
      aircraftEuler.set(pitchRad, yawRad, -bankRightRad, 'YXZ');
      aircraftQuaternion.setFromEuler(aircraftEuler);
    }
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

  function setRegion(region: RegionPreset): void {
    const previous = model.telemetry.region;
    model.setRegion(region);
    syncRegion();
    if (previous !== region) onRegionChange?.(region);
  }

  function teleportToGlobalSpawn(opts: GlobalSpawnOptions): void {
    inputBindings.clear();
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
    if (cameraMode === mode || !supportsCamera(aircraft, mode)) return;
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
    onAutopilotChange?.(model.autopilot);
  }

  function setFlaps(flaps: number): void {
    const previous = model.flapsTarget;
    model.setFlaps(flaps);
    if (previous !== model.flapsTarget) onFlapsChange?.(model.flapsTarget);
  }

  function toggleGear(): void {
    if (!FLEET[aircraft].retractableGear || model.telemetry.onGround) return;
    gearDown = !gearDown;
  }

  function attachAircraft(root: THREE.Object3D, id: AircraftId): void {
    // Validate the new solver before rebinding the scene, then commit both together.
    const next = aircraft === id ? model : makeModel(FLEET[id].motion, environment, model);
    aircraftRig.attach(root, id);
    if (aircraft !== id) {
      aircraft = id;
      model = next;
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
    getCameraMode: () => (options.isActionView?.() ? 'chase' : cameraMode),
    onSelectCameraMode: selectView,
    onAircraftAction: () => options.onAircraftAction?.(),
    onReloadWeapon: () => model.reloadWeapon(),
    onCycleWeapon: () => model.cycleWeapon(),
    onCancelRelease: () => model.cancelRelease(),
    hasWeapons: () => !!model.telemetry.weapons,
    onToggleAutopilot: () => setAutopilot(!model.autopilot),
    onCycleFlaps: () => setFlaps(model.flapsTarget < 0.25 ? 0.5 : model.flapsTarget < 0.75 ? 1 : 0),
    onToggleGear: toggleGear,
    hasRetractableGear: () => FLEET[aircraft].retractableGear,
    onCycleCameraMode: cycleCameraMode,
    onPointerDrag: drag,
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
      setCameraMode(input.cameraMode);
      setAutopilot(input.autopilot);
      model.setFlaps(input.flaps);
      if (input.region !== model.telemetry.region) {
        if (model.headingHoldRad !== null) model.telemetry.region = input.region;
        else setRegion(input.region);
      }
    } else {
      inputBindings.clear();
      model.setAutopilot(true);
    }
    const gamepad = inputBindings.sampleGamepad();
    const keys = inputBindings.sampleKeys(dt);
    const controls = piloted ? readManualFlightAxes(keys, gamepad) : NEUTRAL;
    if (piloted && (gamepad.lookX !== 0 || gamepad.lookY !== 0)) {
      drag(
        gamepad.lookX * GAMEPAD_LOOK_PIXELS_PER_SECOND * dt,
        gamepad.lookY * GAMEPAD_LOOK_PIXELS_PER_SECOND * dt,
      );
    }
    const stovlConversion = options.getStovlConversion?.() ?? 0;
    if (aircraft === 'f-35b' && stovlConversion > 0) {
      const { aglFt, vsiFpm } = model.telemetry;
      const descent = Math.max(0, -vsiFpm / 60);
      if ((aglFt - descent * GEAR_TRANSIT_SECONDS) * FEET_TO_METERS < 15) gearDown = true;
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
    model.step({
      dt,
      elapsed,
      weather,
      inCloud,
      ...controls,
      fireTrigger: piloted && (keys.has(FLIGHT_KEYS.fire) || gamepad.fire),
      stovlConversion,
      gearActual,
      turnResponse: input.turnResponse,
      autoLevel: input.autoLevel,
    });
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
        groundSpeedMps: Math.hypot(model.pose.vx, model.pose.vz),
        clearanceM: model.telemetry.aglFt * FEET_TO_METERS,
        aircraftQuaternion,
        pilotEyeLocal: aircraftRig.pilotEyeLocal,
        yawRad: model.pose.yawRad,
        pitchRad: model.pose.pitchRad,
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
      model.setTargetAltitude(initialTargetAltM);
      setRegion(initialRegion);
      setAutopilot(initialAutopilot);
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
