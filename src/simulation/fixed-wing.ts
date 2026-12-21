import { CRUISE_ALTITUDE_METERS } from '@/config/constants';
import { applyGunRecoil } from './gun-pod';
import { bindWeapons } from './weapon-bay';
import type { FixedWingProfile } from '@/config/flight-profiles';
import { GRAND_TOUR_WAYPOINTS, REGION_SPAWNS } from '@/config/regions.catalog';
import type { AltitudeState, RegionPreset } from '@/contracts';
import {
  ALTITUDE_MIN_M,
  clamp,
  flightTimeStep,
  computeAltitudeMode,
  computeEffectiveAltitudeTarget,
  createInitialTelemetry,
  damp,
  DEG_TO_RAD,
  getWeatherTurbulenceScale,
  GRAVITY,
  HARD_TERRAIN_FLOOR_M,
  MANUAL_CEILING_M,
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
import {
  copyQuatRotatedLocalY,
  createIdentityQuat,
  restoreTrack,
  quatForward,
  quatToEulerYXZ,
  rotateQuatBody,
  rotateQuatWorldY,
  setQuatFromEulerYXZ,
  syncTrackVelocity,
} from './attitude-quat';
import { bankTurnFactor, LateralControl, type LateralStep } from './lateral-control';
import { LongitudinalControl, type LongitudinalStep } from './longitudinal-control';
import { clearanceClimb, constrainTravel } from './terrain-clearance';
import { GEAR_HEIGHT_M, PoweredLift } from './powered-lift';
import {
  bankLoadFactor,
  cruisePropulsion,
  stepLongitudinalPropulsion,
  validateFixedWingProfile,
} from './propulsion';

const MAX_AUTOPILOT_BANK_RAD = 24 * DEG_TO_RAD;
const TERRAIN_CLEARANCE_M = 220;
const AT_REST = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yawRad: 0, pitchRad: 0, bankRightRad: 0 };

export function createFixedWingModel(
  profile: FixedWingProfile,
  environment: MotionEnvironment,
  previous?: FlightModel,
): FlightModel {
  validateFixedWingProfile(profile);
  const {
    sampleElevation,
    getMaxElevationNear,
    initialRegion = 'swiss-alps',
    initialAutopilot = true,
    initialTargetAltM = CRUISE_ALTITUDE_METERS,
  } = environment;

  const lateral = new LateralControl();
  const trackQuat = createIdentityQuat();
  const airframeQuat = createIdentityQuat();
  const forwardVec = { x: 0, y: 0, z: -1 };
  const trackEuler = { yawRad: 0, pitchRad: 0, bankRightRad: 0 };
  const airframeEuler = { yawRad: 0, pitchRad: 0, bankRightRad: 0 };
  let engine = cruisePropulsion(profile, previous?.pose.y);
  const surface = (profile.jet?.vectored && environment.sampleGearElevation) || sampleElevation;
  const lift = profile.jet?.vectored ? new PoweredLift(surface) : null;
  const minimumHeight = lift ? GEAR_HEIGHT_M : HARD_TERRAIN_FLOOR_M;
  const pose: MotionPose = { ...(previous?.pose ?? AT_REST) };
  const telemetry = previous
    ? { ...previous.telemetry }
    : createInitialTelemetry(initialRegion, engine.throttle, profile.cruiseKt);
  const armament = bindWeapons(telemetry, !!profile.weapons);
  let autopilot = previous?.autopilot ?? initialAutopilot;
  let flapsTarget = previous?.flapsTarget ?? 0;
  let flapsActual = telemetry.flaps;
  let elevator = previous?.elevator ?? 0;
  let gLoadSmoothed = telemetry.gLoad;
  const longitudinal = new LongitudinalControl();
  let terrainClimb = 0;

  const altitude = previous?.getAltitudeState();
  let selectedAltM = altitude?.selectedAltM ?? snapTargetAltitudeM(initialTargetAltM);
  let msaFloorM = altitude?.msaFloorM ?? ALTITUDE_MIN_M;
  let effectiveTargetAltM = altitude?.effectiveTargetAltM ?? selectedAltM;
  let headingHoldRad = previous?.headingHoldRad ?? null;
  let waypointIndex = telemetry.tourWaypointIndex ?? 0;

  function refreshAltitudeTarget(): void {
    const sin = Math.sin(lateral.trackYawRad);
    const cos = Math.cos(lateral.trackYawRad);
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
    const target = computeEffectiveAltitudeTarget(selectedAltM, terrainPeakM);
    msaFloorM = target.msaFloorM;
    effectiveTargetAltM = Math.max(target.effectiveTargetAltM, terrainPeakM + TERRAIN_CLEARANCE_M);
  }

  function setTargetAltitude(meters: number): number {
    longitudinal.mode = 'altitude';
    selectedAltM = snapTargetAltitudeM(meters);
    effectiveTargetAltM = Math.max(selectedAltM, msaFloorM);
    syncAltitudeTelemetry();
    return selectedAltM;
  }

  function altitudeMode(): AltitudeState['mode'] {
    if (longitudinal.mode === 'altitude')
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
      msaActive: msaFloorM > selectedAltM,
      mode: altitudeMode(),
    };
  }

  function syncAltitudeTelemetry(): void {
    telemetry.selectedAltM = selectedAltM;
    telemetry.msaFloorM = msaFloorM;
    telemetry.msaActive = msaFloorM > selectedAltM;
    telemetry.altMode = altitudeMode();
  }

  function syncTelemetry(groundY: number, loadFactorBase: number): void {
    quatToEulerYXZ(trackQuat, trackEuler);
    lateral.trackYawRad = trackEuler.yawRad;
    lateral.setBankAngle(trackEuler.bankRightRad);
    const { yawRad, pitchRad, bankRightRad } = trackEuler;
    const pitch = pitchRad + longitudinal.roundOutRad;
    const body = longitudinal.roundOutRad
      ? setQuatFromEulerYXZ(airframeQuat, yawRad, pitch, bankRightRad)
      : trackQuat;
    copyQuatRotatedLocalY(body, -lateral.noseRightRad, airframeQuat);
    quatToEulerYXZ(airframeQuat, airframeEuler);
    if (!lift?.active) syncTrackVelocity(pose, trackEuler.yawRad, engine.speedMps);
    pose.yawRad = airframeEuler.yawRad;
    pose.pitchRad = airframeEuler.pitchRad;
    pose.bankRightRad = airframeEuler.bankRightRad;
    pose.qx = airframeQuat.x;
    pose.qy = airframeQuat.y;
    pose.qz = airframeQuat.z;
    pose.qw = airframeQuat.w;
    const waypoint = GRAND_TOUR_WAYPOINTS[waypointIndex] ?? GRAND_TOUR_WAYPOINTS[0];
    syncAltitudeTelemetry();
    telemetry.jet = engine.jet;
    telemetry.forwardMps = engine.jet?.conversion
      ? -Math.sin(pose.yawRad) * pose.vx - Math.cos(pose.yawRad) * pose.vz
      : undefined;
    writeFlightTelemetry(telemetry, {
      posX: pose.x,
      posY: pose.y,
      posZ: pose.z,
      groundY: lift?.onGround ? pose.y : lift ? groundY + GEAR_HEIGHT_M : groundY,
      speedMps: lift?.active ? Math.hypot(pose.vx, pose.vy, pose.vz) : engine.speedMps,
      onGround: lift?.onGround ?? false,
      verticalSpeedMps: pose.vy,
      yawRad: pose.yawRad,
      pitchRad: pose.pitchRad,
      bankRightRad: pose.bankRightRad,
      throttle: engine.throttle,
      rpm: engine.rpm,
      loadFactorBase,
      gLoadSmoothed,
      flapsActual,
      weather: telemetry.weather,
      inCloud: telemetry.inCloud,
      region: telemetry.region,
      activeWaypoint:
        headingHoldRad === null
          ? (waypoint?.name ?? telemetry.activeWaypoint)
          : telemetry.activeWaypoint,
      tourWaypointIndex: headingHoldRad === null ? waypointIndex : null,
    });
  }

  function resetKinematics(flaps: number): void {
    terrainClimb = 0;
    engine = cruisePropulsion(profile, pose.y);
    const groundY = Math.max(0, surface(pose.x, pose.z));
    pose.yawRad = lateral.trackYawRad;
    pose.pitchRad = pose.bankRightRad = 0;
    pose.vy = 0;
    lift?.reset(pose, engine, profile, groundY);
    armament.reset(!!lift?.onGround);
    if (lift?.onGround) autopilot = false;
    setQuatFromEulerYXZ(trackQuat, pose.yawRad, pose.pitchRad, pose.bankRightRad);
    flapsTarget = flaps;
    flapsActual = flaps;
    elevator = 0;
    gLoadSmoothed = 1;
    longitudinal.reset(pose, engine.speedMps, lift?.onGround ? 'pitch' : 'altitude');
    telemetry.inCloud = 0;
    syncTelemetry(groundY, 1);
  }

  function setRegion(region: RegionPreset): void {
    const start = REGION_SPAWNS[region];
    telemetry.region = start.id;
    headingHoldRad = null;
    waypointIndex = waypointIndexForRegion(start.id);
    lateral.reset(start.yaw);
    pose.x = start.x;
    pose.z = start.z;
    refreshAltitudeTarget();
    pose.y = effectiveTargetAltM;
    resetKinematics(start.flaps);
  }

  function spawn(options: MotionSpawn): void {
    selectedAltM = snapTargetAltitudeM(options.altM);
    lateral.reset(yawRadFromHeadingDeg(options.headingDeg));
    headingHoldRad = lateral.trackYawRad;
    telemetry.activeWaypoint = options.label.trim().toUpperCase() || 'GLOBAL';
    pose.x = 0;
    pose.z = 0;
    const floor = Math.max(0, surface(0, 0)) + minimumHeight;
    refreshAltitudeTarget();
    // A shared flight can be outside the autopilot's selectable altitude range.
    if (options.immediate === false) pose.y = Math.max(pose.y, floor);
    else if (options.exactAltitude && Number.isFinite(options.altM)) {
      pose.y = Math.max(floor, Math.min(options.altM, MANUAL_CEILING_M));
    } else pose.y = effectiveTargetAltM;
    resetKinematics(0);
  }

  function applyOriginShift(shiftX: number, shiftZ: number): void {
    if (headingHoldRad === null) {
      headingHoldRad = lateral.trackYawRad;
      telemetry.activeWaypoint = 'HDG';
      telemetry.tourWaypointIndex = null;
    }
    pose.x -= shiftX;
    pose.z -= shiftZ;
    telemetry.posX = pose.x;
    telemetry.posZ = pose.z;
  }

  function setAutopilot(enabled: boolean): void {
    if (enabled && (lift?.onGround || engine.jet?.conversion)) return;
    if (autopilot === enabled) return;
    autopilot = enabled;
    if (!enabled) return;
    longitudinal.mode = 'altitude';
    syncAltitudeTelemetry();
    if (headingHoldRad !== null) headingHoldRad = lateral.trackYawRad;
    else waypointIndex = selectNearestTourWaypoint(pose.x, pose.z, lateral.trackYawRad);
  }

  function setFlaps(flaps: number): void {
    const target = clamp(flaps, 0, 1);
    if (Math.abs(flapsTarget - target) >= 0.001) flapsTarget = target;
  }

  function autopilotBank(): number | null {
    if (!autopilot) return null;
    let desiredYaw = headingHoldRad;
    if (desiredYaw === null) {
      const target = GRAND_TOUR_WAYPOINTS[waypointIndex] ?? GRAND_TOUR_WAYPOINTS[0];
      if (!target) return 0;
      const dx = target.x - pose.x;
      const dz = target.z - pose.z;
      const radius = engine.speedMps ** 2 / (GRAVITY * Math.tan(MAX_AUTOPILOT_BANK_RAD));
      if (Math.hypot(dx, dz) < Math.max(2200, radius * 0.65)) {
        waypointIndex = (waypointIndex + 1) % GRAND_TOUR_WAYPOINTS.length;
      }
      desiredYaw = Math.atan2(-dx, -dz);
    }
    const error = wrapAngleRad(desiredYaw - lateral.trackYawRad);
    return clamp(-error * 0.85, -MAX_AUTOPILOT_BANK_RAD, MAX_AUTOPILOT_BANK_RAD);
  }

  function syncLiftPose() {
    lateral.reset(pose.yawRad, pose.bankRightRad);
    setQuatFromEulerYXZ(trackQuat, pose.yawRad, pose.pitchRad, pose.bankRightRad);
    // Match the full wing speed at handover, including any remaining descent.
    const speed = Math.hypot(pose.vx, pose.vy, pose.vz);
    longitudinal.reset(pose, speed, autopilot ? 'altitude' : 'pitch');
    if (lift?.protectionM && !engine.jet?.conversion && pose.vy === 0)
      longitudinal.arrestDive(trackQuat, pose);
  }

  function step(input: MotionStep): void {
    const dt = flightTimeStep(input.dt);
    const { elapsed, weather, inCloud, rollAxis, pitchAxis, rudderAxis, level, throttleAxis } =
      input;
    telemetry.weather = weather;
    telemetry.inCloud = inCloud;
    const unsafe = !!lift?.onGround || (input.gearActual ?? 0) > 0;
    const converting = !!lift && (input.stovlConversion ?? 0) > 0;
    armament.step(dt, !!input.fireTrigger, unsafe, converting);
    if (dt <= 0) {
      // Captures can receive better terrain between redraws without advancing the flight.
      if (lift?.onGround) {
        lift.touchDown(pose, engine);
        syncLiftPose();
      }
      refreshAltitudeTarget();
      syncTelemetry(Math.max(0, surface(pose.x, pose.z)), bankLoadFactor(pose.bankRightRad));
      return;
    }
    if (
      rollAxis !== 0 ||
      pitchAxis !== 0 ||
      rudderAxis !== 0 ||
      level ||
      converting ||
      (lift && throttleAxis !== 0)
    )
      setAutopilot(false);
    flapsActual = damp(flapsActual, flapsTarget, 2.8, dt);
    lift?.prepare(pose, engine, input, autopilot, telemetry.aglFt);
    const initialSpeed = engine.speedMps;
    const loadFactorBase = stepLongitudinalPropulsion(profile, engine, {
      dt,
      altitudeM: pose.y,
      stovlConversion: input.stovlConversion ?? 0,
      autopilot,
      throttleAxis,
      flapsActual,
      bankRightRad: lateral.bankRightRad,
      verticalSpeedMps: lift?.active ? 0 : pose.vy,
      onGround: lift?.onGround ?? false,
    });
    if (telemetry.cannon?.shots && profile.jet)
      applyGunRecoil(pose, engine, profile.jet.massKg, telemetry.cannon.shots, converting);
    if (lift?.active) {
      terrainClimb = 0;
      const groundY = lift.step(pose, engine, input, dt);
      if (lift.onGround) setAutopilot(false);
      syncLiftPose();
      elevator = damp(elevator, pitchAxis, 7.5, dt);
      gLoadSmoothed = damp(gLoadSmoothed, 1, 6, dt);
      refreshAltitudeTarget();
      syncTelemetry(groundY, 1);
      return;
    }
    const turbulence = (getWeatherTurbulenceScale(weather) + inCloud * 0.58) * profile.turbulence;
    const heave = sampleTurbulence(elapsed * 0.55, 2.9) * (0.35 + turbulence * 0.65);
    const rollGust = sampleTurbulence(elapsed * 0.85, 0.7) * 1.05 * DEG_TO_RAD * turbulence;
    const pitchGust = sampleTurbulence(elapsed * 0.92, 3.1) * 0.85 * DEG_TO_RAD * turbulence;
    refreshAltitudeTarget();

    const lateralInput: LateralStep = {
      dt,
      speedMps: engine.speedMps,
      rollAxis,
      rudderAxis,
      tuning: profile.lateral,
      level,
      response: input.turnResponse,
      autoLevel: input.autoLevel,
      autopilotBankRad: autopilotBank(),
      gustRad: rollGust,
    };
    const longitudinalInput: LongitudinalStep = {
      dt,
      pitchAxis,
      level,
      speedMps: engine.speedMps,
      targetAltitudeM: effectiveTargetAltM,
      heaveM: heave,
      pitch: profile.pitch,
      tuning: profile.longitudinal,
      response: input.turnResponse,
      autoLevel: input.autoLevel,
      gustRad: pitchGust,
    };

    const protectedFlight = !lift || lift.protectionM > 0;
    const clearance = minimumHeight + (lift?.protectionM ?? 0);
    const climbDemand = protectedFlight ? clearanceClimb(pose, surface, clearance) : 0;
    if (!protectedFlight) terrainClimb = 0;
    const count = Math.ceil(dt * 120);
    const h = dt / count;
    // Interpolate delivered speed across the attitude substeps so
    // a long rendered frame does not apply the final speed to the whole path.
    const speedStep = (engine.speedMps - initialSpeed) / count;
    let pitchDemandSum = 0;
    for (let i = 0; i < count; i++) {
      const { pitchRad, bankRightRad } = quatToEulerYXZ(trackQuat, trackEuler);
      if (
        longitudinal.mode === 'altitude' &&
        (pitchAxis !== 0 || level || (!autopilot && Math.cos(bankRightRad) < 0.5))
      ) {
        longitudinal.takePitch(pose, engine.speedMps, Math.sin(pitchRad));
      }

      const { x, y, z, vx: prevVx, vy: prevVy, vz: prevVz } = pose;

      const lat = lateral.stepSubstep(h, lateralInput, bankRightRad);
      const lon = longitudinal.stepSubstep(h, pose, longitudinalInput, pitchRad, bankRightRad);
      pitchDemandSum += lon.demand;

      const meanRollRate = (lat.previousRate + lat.rate) * 0.5;
      const meanPitchRate = (lon.previousRate + lon.rate) * 0.5;
      const nextBankEst = bankRightRad + meanRollRate * h;
      const meanTurn = 0.5 * (bankTurnFactor(bankRightRad) + bankTurnFactor(nextBankEst));
      const turnDeltaYaw =
        -(GRAVITY * meanTurn * Math.cos(pitchRad) * h) / Math.max(45, engine.speedMps);

      rotateQuatWorldY(trackQuat, turnDeltaYaw);
      rotateQuatBody(trackQuat, meanPitchRate * h, 0, -meanRollRate * h);

      quatToEulerYXZ(trackQuat, trackEuler);
      quatForward(trackQuat, forwardVec);
      const speedMps = engine.speedMps - (count - 1 - i) * speedStep;
      if (longitudinal.mode === 'pitch') {
        longitudinal.dampTransfer(h);
        pose.vy = forwardVec.y * speedMps + longitudinal.transferMps;
      }
      terrainClimb = damp(terrainClimb, climbDemand, climbDemand > terrainClimb ? 8 : 4, h);
      const avoiding = terrainClimb > 0.0001 && pose.vy < speedMps * terrainClimb;
      if (avoiding) pose.vy = speedMps * terrainClimb;
      syncTrackVelocity(pose, trackEuler.yawRad, speedMps);
      pose.x += (prevVx + pose.vx) * 0.5 * h;
      pose.y += (prevVy + pose.vy) * 0.5 * h;
      pose.z += (prevVz + pose.vz) * 0.5 * h;
      const blocked = protectedFlight && pose.y < Math.max(0, surface(pose.x, pose.z)) + clearance;
      if (blocked) {
        constrainTravel(pose, x, y, z, h, surface, clearance, (speedMps - speedStep * 0.5) * h);
      }
      if (blocked || avoiding) longitudinal.arrestDive(trackQuat, trackEuler);
    }

    const pitchDemand = pitchDemandSum / count;
    const groundY = Math.max(0, surface(pose.x, pose.z));
    lateral.trackYawRad = trackEuler.yawRad;
    lateral.setBankAngle(trackEuler.bankRightRad);
    refreshAltitudeTarget();

    if (pose.y > MANUAL_CEILING_M) {
      pose.y = MANUAL_CEILING_M;
      if (pose.vy > 0) pose.vy = 0;
    }
    if (lift && !protectedFlight && pose.y <= groundY + minimumHeight) {
      pose.yawRad = trackEuler.yawRad;
      lift.touchDown(pose, engine);
      syncLiftPose();
    }
    elevator = damp(elevator, clamp(pitchDemand + (loadFactorBase - 1) * 0.45, -1, 1), 7.5, dt);
    const turbG = sampleTurbulence(elapsed * 2.3, 5.4) * 0.065 * turbulence;
    gLoadSmoothed = damp(gLoadSmoothed, loadFactorBase + turbG, 6, dt);
    syncTelemetry(groundY, loadFactorBase);
  }

  if (previous) {
    const track = restoreTrack(trackQuat, pose);
    quatForward(trackQuat, forwardVec);
    lateral.reset(track, pose.bankRightRad);
    longitudinal.reset(pose, engine.speedMps, previous.verticalMode, forwardVec.y);
    if (!profile.jet) engine.rpm = telemetry.rpm;
    syncTelemetry(Math.max(0, surface(pose.x, pose.z)), bankLoadFactor(pose.bankRightRad));
  } else {
    setRegion(initialRegion);
  }

  return {
    pose,
    telemetry,
    get autopilot() {
      return autopilot;
    },
    get verticalMode() {
      return longitudinal.mode;
    },
    get flapsTarget() {
      return flapsTarget;
    },
    get headingHoldRad() {
      return headingHoldRad;
    },
    get aileron() {
      return lateral.aileron;
    },
    get rudder() {
      return lateral.rudder;
    },
    get elevator() {
      return elevator;
    },
    step,
    cycleWeapon: armament.cycleWeapon,
    cancelRelease: armament.cancelRelease,
    reloadWeapon: armament.reloadWeapon,
    setRegion,
    spawn,
    applyOriginShift,
    setAutopilot,
    setFlaps,
    setTargetAltitude,
    getAltitudeState,
  };
}
