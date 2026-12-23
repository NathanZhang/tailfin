import { flightEnvelope } from '@/config/flight-envelope';
import { supportsAdvancedHandling, type FixedWingProfile } from '@/config/flight-profiles';
import type { GuidanceStep, MotionDriver, MotionPose } from '@/config/vehicle-motion';
import { AdvancedLongitudinal, dynamicPressureRatio } from './advanced-flight';
import {
  clamp,
  damp,
  DEG_TO_RAD,
  MPS_TO_KT,
  sampleTurbulence,
  type TelemetryWriteInput,
} from './flight-atmosphere';
import { LateralControl } from './lateral-control';
import { LongitudinalControl } from './longitudinal-control';
import {
  bankLoadFactor,
  cruisePropulsion,
  stepLongitudinalPropulsion,
  stepManualThrottle,
} from './propulsion';

export interface FixedWingDriver extends MotionDriver {
  readonly aero: TelemetryWriteInput['aero'];
  advanceManual(input: GuidanceStep, pose: MotionPose): boolean;
}

export function createFixedWingDriver(profile: FixedWingProfile): FixedWingDriver {
  const envelope = flightEnvelope(profile);
  const lateral = new LateralControl();
  const longitudinal = new LongitudinalControl();
  let engine = cruisePropulsion(profile);
  let flapsTarget = 0;
  let flapsActual = 0;
  let elevator = 0;
  let load = 1;
  const advanced = new AdvancedLongitudinal();
  let direct = false;
  let wingDropRadS = 0;

  function advanceManual(input: GuidanceStep, pose: MotionPose): boolean {
    if (input.autopilot || input.handling !== 'advanced' || !supportsAdvancedHandling(profile)) {
      if (direct) {
        direct = false;
        wingDropRadS = 0;
        engine.targetSpeedKt = engine.speedMps * MPS_TO_KT;
        engine.speedMps = Math.hypot(pose.vx, pose.vz);
        lateral.reset(lateral.trackYawRad, pose.bankRightRad);
        longitudinal.reset(pose, engine.speedMps, input.autopilot ? 'altitude' : 'pitch');
      }
      return false;
    }
    const { dt } = input;
    if (!direct) {
      engine.speedMps = Math.hypot(engine.speedMps, pose.vy);
      advanced.begin(pose, engine.speedMps, profile);
      direct = true;
    }
    longitudinal.mode = 'pitch';
    if (pose.vy === 0) advanced.gammaRad = 0;
    const dropSide = sampleTurbulence(input.elapsed * 0.37, 4.2) >= 0 ? 1 : -1;
    const count = Math.ceil(dt * 120);
    const h = dt / count;
    for (let i = 0; i < count; i++) {
      flapsActual = damp(flapsActual, flapsTarget, 2.8, h);
      stepManualThrottle(profile, engine, input.throttleAxis, pose.vy, h);
      if (advanced.stall) {
        if (wingDropRadS === 0) wingDropRadS = dropSide * 1e-3;
        const target = Math.sign(wingDropRadS) * profile.advanced.rollRate * 0.5 * DEG_TO_RAD;
        wingDropRadS = damp(wingDropRadS, target, 2.5, h);
      } else {
        wingDropRadS = Math.abs(wingDropRadS) < 1e-3 ? 0 : damp(wingDropRadS, 0, 4, h);
      }
      const track = lateral.stepDirect({
        h,
        speedMps: engine.speedMps,
        rollAxis: input.rollAxis,
        rudderAxis: input.rudderAxis,
        level: input.level,
        response: input.turnResponse,
        tuning: profile.lateral,
        advanced: profile.advanced,
        dynamicPressure: dynamicPressureRatio(profile, engine.speedMps, pose.y),
        loadFactor: advanced.loadFactor,
        flightPathRad: advanced.gammaRad,
        stalled: advanced.stall,
        disturbanceRadS: input.gustYawRad * 2 + wingDropRadS,
      });
      advanced.step(pose, engine, profile, {
        h,
        pitchAxis: input.pitchAxis,
        rapidPitch: input.rapidPitch,
        flaps: flapsActual,
        bankRightRad: lateral.bankRightRad,
        response: input.turnResponse,
        gustAoaRad: input.gustPitchRad * 0.7,
      });
      const horizontalMps = engine.speedMps * Math.cos(advanced.gammaRad);
      pose.x -= Math.sin(track) * horizontalMps * h;
      pose.z -= Math.cos(track) * horizontalMps * h;
    }

    const groundSpeed = engine.speedMps * Math.cos(advanced.gammaRad);
    pose.vx = -Math.sin(lateral.trackYawRad) * groundSpeed;
    pose.vz = -Math.cos(lateral.trackYawRad) * groundSpeed;
    pose.yawRad = lateral.yawRad;
    pose.bankRightRad = lateral.bankRightRad;
    elevator = damp(elevator, advanced.elevator, 7.5, dt);
    load = advanced.loadFactor;
    return true;
  }

  return {
    advanceManual,
    get aero() {
      return direct ? advanced : undefined;
    },
    get yawRad() {
      return lateral.yawRad;
    },
    get trackYawRad() {
      return lateral.trackYawRad;
    },
    get bankRightRad() {
      return lateral.bankRightRad;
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
    get throttle() {
      return engine.throttle;
    },
    get speedMps() {
      return engine.speedMps;
    },
    get rpm() {
      return engine.rpm;
    },
    get flapsTarget() {
      return flapsTarget;
    },
    get flapsActual() {
      return flapsActual;
    },
    get loadFactor() {
      return load;
    },
    get verticalMode() {
      return longitudinal.mode;
    },
    set verticalMode(value) {
      longitudinal.mode = value;
    },
    setFlaps(target) {
      if (Math.abs(flapsTarget - target) >= 0.001) flapsTarget = target;
    },
    reset(state) {
      direct = false;
      wingDropRadS = 0;
      engine = cruisePropulsion(profile);
      engine.rpm = state.rpm ?? engine.rpm;
      flapsTarget = state.flapsTarget;
      flapsActual = state.flaps;
      elevator = state.elevator;
      lateral.reset(state.trackYawRad, state.pose.bankRightRad);
      longitudinal.reset(state.pose, engine.speedMps, state.verticalMode);
      load = bankLoadFactor(state.pose.bankRightRad);
    },
    advanceTrack(input, pose, targetBank) {
      const { dt, autopilot, throttleAxis, rollAxis, rudderAxis, level } = input;
      flapsActual = damp(flapsActual, flapsTarget, 2.8, dt);
      load = stepLongitudinalPropulsion(profile, engine, {
        dt,
        autopilot,
        throttleAxis,
        flapsActual,
        bankRightRad: lateral.bankRightRad,
        verticalSpeedMps: pose.vy,
      });
      return lateral.step({
        dt,
        speedMps: engine.speedMps,
        rollAxis,
        rudderAxis,
        tuning: profile.lateral,
        level,
        response: input.turnResponse,
        autoLevel: input.autoLevel,
        autopilotBankRad: targetBank(),
        gustRad: input.gustYawRad,
      });
    },
    advanceHeight(input, pose, targetAltitudeM) {
      const { dt, pitchAxis, level, heaveM } = input;
      const demand = longitudinal.step(pose, {
        dt,
        pitchAxis,
        rapidPitch: input.rapidPitch,
        level,
        speedMps: engine.speedMps,
        targetAltitudeM,
        heaveM,
        pitch: profile.pitch,
        envelope,
        tuning: profile.longitudinal,
        response: input.turnResponse,
        autoLevel: input.autoLevel,
        gustRad: input.gustPitchRad,
      });
      elevator = damp(elevator, clamp(demand + (load - 1) * 0.45, -1, 1), 7.5, dt);
    },
  };
}
