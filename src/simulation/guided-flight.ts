import { captureRange, flightEnvelope, hasAltitudeSelector } from '@/config/flight-envelope';
import { KT_TO_MPS, MPS_TO_KT } from '@/config/units';
import { createMotionIntegrator } from './motion-integrator';
import { hasFlaps, type FlightProfile } from '@/config/flight-profiles';
import { GRAND_TOUR_WAYPOINTS, REGION_SPAWNS } from '@/config/regions.catalog';
import type { AltitudeState, RegionPreset } from '@/contracts';
import {
  clamp,
  flightTimeStep,
  computeAltitudeMode,
  computeMsaFloorM,
  createInitialTelemetry,
  damp,
  DEG_TO_RAD,
  getWeatherTurbulenceScale,
  GRAVITY,
  sampleSurroundingTerrainPeak,
  sampleTurbulence,
  selectNearestTourWaypoint,
  snapTargetAltitudeM,
  waypointIndexForRegion,
  wrapAngleRad,
  writeFlightTelemetry,
  yawRadFromHeadingDeg,
} from './flight-atmosphere';
import type {
  FlightModel,
  MotionEnvironment,
  MotionPose,
  MotionSpawn,
  MotionStep,
} from './flight-model';
const MAX_AUTOPILOT_BANK_RAD = 24 * DEG_TO_RAD;

export function createGuidedFlight(
  profile: FlightProfile,
  environment: MotionEnvironment,
  previous?: FlightModel,
): FlightModel {
  const envelope = flightEnvelope(profile);
  const selectable = hasAltitudeSelector(profile);
  const flapsEnabled = hasFlaps(profile);
  const tour = !profile.guidance || profile.guidance === 'tour';
  const {
    getMaxElevationNear,
    initialRegion = 'swiss-alps',
    initialAutopilot = true,
    initialTargetAltM = envelope.cruiseM,
  } = environment;

  function sampleElevation(x: number, z: number) {
    const height = environment.sampleElevation(x, z);
    return Number.isFinite(height) ? height : 0;
  }

  const pose: MotionPose = previous
    ? { ...previous.pose }
    : {
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        yawRad: 0,
        pitchRad: 0,
        bankRightRad: 0,
      };
  const driver = createMotionIntegrator(profile, pose, sampleElevation);
  const { output } = driver;
  const telemetry = previous
    ? { ...previous.telemetry }
    : createInitialTelemetry(initialRegion, output.throttle ?? 0, profile.cruiseKt, envelope);
  let autopilot = profile.guidance !== 'manual' && (previous?.autopilot ?? initialAutopilot);
  let gLoadSmoothed = telemetry.gLoad;
  let actionBaseM: number | null = null;
  let requestedAltitudeM = previous?.requestedAltitudeM ?? null;
  let selectedAltM = snapTargetAltitudeM(
    previous ? ((selectable ? requestedAltitudeM : null) ?? envelope.cruiseM) : initialTargetAltM,
    envelope,
  );
  let msaFloorM = envelope.minimumM;
  let effectiveTargetAltM = selectedAltM;
  let headingHoldRad = previous?.headingHoldRad ?? null;
  let waypointIndex = telemetry.tourWaypointIndex ?? 0;

  function refreshAltitudeTarget(trackYawRad = driver.trackYawRad): void {
    const sin = Math.sin(trackYawRad);
    const cos = Math.cos(trackYawRad);
    const terrainPeakM = sampleSurroundingTerrainPeak(
      sampleElevation,
      getMaxElevationNear,
      pose.x,
      pose.z,
      -sin,
      -cos,
      cos,
      -sin,
    );
    msaFloorM = computeMsaFloorM(terrainPeakM, envelope);
    effectiveTargetAltM = Math.max(selectedAltM, msaFloorM);
  }

  function setTargetAltitude(meters: number): number {
    if (!selectable) return selectedAltM;
    if (autopilot || !output.aero) driver.verticalMode = 'altitude';
    selectedAltM = snapTargetAltitudeM(meters, envelope);
    requestedAltitudeM = selectedAltM === envelope.cruiseM ? null : selectedAltM;
    effectiveTargetAltM = Math.max(selectedAltM, msaFloorM);
    syncAltitudeTelemetry();
    return selectedAltM;
  }

  function altitudeMode(): AltitudeState['mode'] {
    if (driver.verticalMode === 'altitude')
      return computeAltitudeMode(pose.y, effectiveTargetAltM, pose.vy);
    if (Math.abs(pose.vy) < 0.5) return 'ALT';
    return pose.vy > 0 ? 'CLB' : 'DES';
  }

  function getAltitudeState(): AltitudeState {
    return {
      selectedAltM,
      effectiveTargetAltM,
      currentAltM: pose.y,
      msaFloorM,
      msaActive: (autopilot || !output.aero) && msaFloorM > selectedAltM,
      mode: altitudeMode(),
    };
  }

  function syncAltitudeTelemetry(): void {
    telemetry.selectedAltM = selectedAltM;
    telemetry.msaFloorM = msaFloorM;
    telemetry.msaActive = (autopilot || !output.aero) && msaFloorM > selectedAltM;
    telemetry.altMode = altitudeMode();
  }

  function syncTelemetry(groundY: number, loadFactorBase: number): void {
    const waypoint = GRAND_TOUR_WAYPOINTS[waypointIndex] ?? GRAND_TOUR_WAYPOINTS[0];
    syncAltitudeTelemetry();
    const groundSpeedMps = Math.hypot(pose.vx, pose.vz);
    telemetry.groundSpeedKt = groundSpeedMps * MPS_TO_KT;
    writeFlightTelemetry(telemetry, {
      aero: output.aero,
      posX: pose.x,
      posY: pose.y,
      posZ: pose.z,
      groundY,
      speedMps:
        profile.model === 'fixed-wing' ? Math.hypot(groundSpeedMps, pose.vy) : driver.speedMps,
      verticalSpeedMps: pose.vy,
      yawRad: pose.yawRad,
      pitchRad: pose.pitchRad,
      bankRightRad: pose.bankRightRad,
      throttle: output.throttle ?? 0,
      rpm: output.rpm ?? 0,
      loadFactorBase,
      gLoadSmoothed,
      flapsActual: output.flapsActual ?? 0,
      weather: telemetry.weather,
      inCloud: telemetry.inCloud,
      region: telemetry.region,
      activeWaypoint:
        tour && headingHoldRad === null
          ? (waypoint?.name ?? telemetry.activeWaypoint)
          : telemetry.activeWaypoint,
      tourWaypointIndex: tour && headingHoldRad === null ? waypointIndex : null,
    });
    if (profile.model !== 'fixed-wing') telemetry.stall = output.stalled ?? false;
  }

  function resetKinematics(trackYawRad: number, flaps: number): void {
    pose.pitchRad = 0;
    pose.vy = 0;
    pose.bankRightRad = 0;
    pose.yawRad = trackYawRad;
    pose.vx = -Math.sin(trackYawRad) * profile.cruiseKt * KT_TO_MPS;
    pose.vz = -Math.cos(trackYawRad) * profile.cruiseKt * KT_TO_MPS;
    driver.reset({
      trackYawRad,
      flaps,
      flapsTarget: flaps,
      elevator: 0,
      verticalMode: selectable ? 'altitude' : 'pitch',
    });
    gLoadSmoothed = 1;
    actionBaseM = null;
    telemetry.inCloud = 0;
  }

  function setRegion(region: RegionPreset, altitude: 'selected' | 'cruise' = 'selected'): void {
    if (altitude === 'cruise') {
      selectedAltM = envelope.cruiseM;
      requestedAltitudeM = null;
    }
    const start = REGION_SPAWNS[region];
    telemetry.region = start.id;
    headingHoldRad = null;
    waypointIndex = waypointIndexForRegion(start.id);
    pose.x = start.x;
    pose.z = start.z;
    refreshAltitudeTarget(start.yaw);
    pose.y = effectiveTargetAltM;
    if (!tour) telemetry.activeWaypoint = start.label;
    resetKinematics(start.yaw, flapsEnabled ? start.flaps : 0);
    syncTelemetry(Math.max(0, sampleElevation(pose.x, pose.z)), 1);
  }

  function spawn(options: MotionSpawn): void {
    requestedAltitudeM = null;
    selectedAltM = snapTargetAltitudeM(options.altM, envelope);
    headingHoldRad = yawRadFromHeadingDeg(options.headingDeg);
    telemetry.activeWaypoint = options.label.trim().toUpperCase() || 'GLOBAL';
    pose.x = 0;
    pose.z = 0;
    const ground = Math.max(0, sampleElevation(0, 0));
    const floor = ground + envelope.minimumAglM;
    refreshAltitudeTarget(headingHoldRad);
    if (options.immediate === false) pose.y = Math.max(pose.y, floor);
    else if (options.exactAltitude && Number.isFinite(options.altM)) {
      pose.y = Math.max(floor, Math.min(options.altM, captureRange(envelope)[1]));
    } else pose.y = effectiveTargetAltM;
    resetKinematics(headingHoldRad, 0);
    syncTelemetry(ground, 1);
  }

  function applyOriginShift(shiftX: number, shiftZ: number): void {
    driver.rebase?.(shiftX, shiftZ);
    if (tour && headingHoldRad === null) {
      headingHoldRad = driver.trackYawRad;
      telemetry.activeWaypoint = 'HDG';
      telemetry.tourWaypointIndex = null;
    }
    pose.x -= shiftX;
    pose.z -= shiftZ;
    telemetry.posX = pose.x;
    telemetry.posZ = pose.z;
  }

  function setAutopilot(enabled: boolean): void {
    if (autopilot === enabled || profile.guidance === 'manual') return;
    autopilot = enabled;
    if (!enabled) return;
    if (selectable) driver.verticalMode = 'altitude';
    syncAltitudeTelemetry();
    if (!tour) return;
    if (headingHoldRad !== null) headingHoldRad = driver.trackYawRad;
    else waypointIndex = selectNearestTourWaypoint(pose.x, pose.z, driver.trackYawRad);
  }

  function setFlaps(flaps: number): void {
    if (flapsEnabled) output.setFlaps?.(clamp(flaps, 0, 1));
  }

  function autopilotBank(): number | null {
    if (!autopilot || !tour) return null;
    let desiredYaw = headingHoldRad;
    if (desiredYaw === null) {
      const target = GRAND_TOUR_WAYPOINTS[waypointIndex] ?? GRAND_TOUR_WAYPOINTS[0];
      if (!target) return 0;
      const dx = target.x - pose.x;
      const dz = target.z - pose.z;
      const radius = driver.speedMps ** 2 / (GRAVITY * Math.tan(MAX_AUTOPILOT_BANK_RAD));
      if (Math.hypot(dx, dz) < Math.max(2200, radius * 0.65)) {
        waypointIndex = (waypointIndex + 1) % GRAND_TOUR_WAYPOINTS.length;
      }
      desiredYaw = Math.atan2(-dx, -dz);
    }
    const error = wrapAngleRad(desiredYaw - driver.trackYawRad);
    return clamp(-error * 0.85, -MAX_AUTOPILOT_BANK_RAD, MAX_AUTOPILOT_BANK_RAD);
  }

  function step(input: MotionStep): void {
    const dt = flightTimeStep(input.dt);
    const { elapsed, weather, inCloud, rollAxis, pitchAxis, rudderAxis, level } = input;
    telemetry.weather = weather;
    telemetry.inCloud = inCloud;
    if (dt <= 0) {
      refreshAltitudeTarget();
      syncTelemetry(Math.max(0, sampleElevation(pose.x, pose.z)), output.loadFactor ?? 1);
      return;
    }
    if (rollAxis !== 0 || pitchAxis !== 0 || rudderAxis !== 0 || level) setAutopilot(false);
    const turbulence = (getWeatherTurbulenceScale(weather) + inCloud * 0.58) * profile.turbulence;
    const guidance = {
      ...input,
      dt,
      autopilot,
      gustYawRad: sampleTurbulence(elapsed * 0.85, 0.7) * 1.05 * DEG_TO_RAD * turbulence,
      gustPitchRad: sampleTurbulence(elapsed * 0.92, 3.1) * 0.85 * DEG_TO_RAD * turbulence,
      heaveM:
        sampleTurbulence(elapsed * 0.55, 2.9) * (0.35 * profile.turbulence + turbulence * 0.65),
    };
    const previousY = pose.y;
    const previousVy = pose.vy;
    driver.advance(guidance, autopilotBank, () => {
      refreshAltitudeTarget();
      const climb = autopilot ? Math.max(0, input.actionClimbM ?? 0) : 0;
      actionBaseM = climb > 0 ? (actionBaseM ?? previousY) : null;
      return Math.max(effectiveTargetAltM, actionBaseM ?? effectiveTargetAltM) + climb;
    });
    if (profile.model === 'integrated') refreshAltitudeTarget();
    const groundY = Math.max(0, sampleElevation(pose.x, pose.z));
    const loadFactorBase = output.loadFactor ?? 1;
    const ceiling = Math.max(envelope.manualCeilingM, msaFloorM);
    const hardFloor = groundY + envelope.minimumAglM;
    if (pose.y > ceiling) {
      const returnSpeed = damp(Math.min(previousVy, 0), -envelope.descentMps, 1.65, dt);
      const upper = Math.max(ceiling, previousY + returnSpeed * dt);
      if (pose.y > upper) {
        pose.y = upper;
        pose.vy = Math.min(0, (upper - previousY) / dt);
      }
    }
    if (pose.y < hardFloor) {
      pose.y = hardFloor;
      if (pose.vy < 0) pose.vy = 0;
    }
    const turbG = sampleTurbulence(elapsed * 2.3, 5.4) * 0.065 * turbulence;
    gLoadSmoothed = damp(gLoadSmoothed, loadFactorBase + turbG, 6, dt);
    syncTelemetry(groundY, loadFactorBase);
  }

  if (previous) {
    driver.reset({
      trackYawRad: previous.transferYawRad,
      verticalMode: selectable ? previous.verticalMode : 'pitch',
      flaps: flapsEnabled ? telemetry.flaps : 0,
      flapsTarget: flapsEnabled ? previous.flapsTarget : 0,
      elevator: previous.elevator,
      ...(telemetry.rpm > 0 && { rpm: telemetry.rpm }),
    });
    refreshAltitudeTarget();
    syncTelemetry(Math.max(0, sampleElevation(pose.x, pose.z)), output.loadFactor ?? 1);
  } else {
    setRegion(initialRegion);
  }

  return {
    pose,
    telemetry,
    ...(output.cycle && { cycle: output.cycle }),
    get transferYawRad() {
      return profile.model === 'integrated' ? pose.yawRad : driver.trackYawRad;
    },
    get requestedAltitudeM() {
      return requestedAltitudeM;
    },
    get autopilot() {
      return autopilot;
    },
    get verticalMode() {
      return driver.verticalMode;
    },
    get flapsTarget() {
      return output.flapsTarget ?? 0;
    },
    get headingHoldRad() {
      return headingHoldRad;
    },
    get aileron() {
      return output.aileron ?? 0;
    },
    get rudder() {
      return output.rudder ?? 0;
    },
    get elevator() {
      return output.elevator ?? 0;
    },
    step,
    setRegion,
    spawn,
    applyOriginShift,
    setAutopilot,
    setFlaps,
    setTargetAltitude,
    getAltitudeState,
  };
}
