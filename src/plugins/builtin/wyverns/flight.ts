import {
  KT_TO_MPS,
  type FlightEnvelope,
  type MotionDriver,
  type VehicleMotion,
} from '@/plugins/sdk';

const KNOT = KT_TO_MPS;
const TAU = Math.PI * 2;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const relax = (value: number, target: number, rate: number, dt: number) =>
  value + (target - value) * -Math.expm1(-rate * dt);
const response = { gentle: 0.72, standard: 1, quick: 1.32 };
const minimumKt = 37,
  cruiseKt = 488,
  maximumKt = 555;

const envelope: FlightEnvelope = {
  minimumM: 1000,
  cruiseM: 6000,
  maximumM: 15_000,
  stepM: 500,
  manualCeilingM: 20_000,
  terrainClearanceM: 650,
  minimumAglM: 65,
  climbMps: 43,
  descentMps: 55,
  captureM: 85,
};

export const soaring: VehicleMotion = {
  envelope,
  instruments: { speed: 'km/h', altitude: 'm', verticalSpeed: 'm/s' },
  model: 'custom',
  minimumKt,
  cruiseKt,
  maximumKt,
  turbulence: 1.24,
  create: createSoaringDriver,
};

function createSoaringDriver(): MotionDriver {
  const cycle = { phaseRad: 0, angularSpeedRadS: TAU * 0.51, intensity: 0.74 };
  let track = 0,
    bank = 0,
    rollRate = 0,
    pitchRate = 0;
  let roll = 0,
    pitch = 0,
    yaw = 0,
    thrust = 1;
  let speed = cruiseKt * KNOT,
    load = 1;
  let time = 0;
  return {
    cycle,
    verticalMode: 'altitude',
    get trackYawRad() {
      return track;
    },
    get yawRad() {
      return track - yaw * 0.137;
    },
    get bankRightRad() {
      return bank;
    },
    get speedMps() {
      return speed;
    },
    get throttle() {
      return thrust;
    },
    get loadFactor() {
      return load;
    },
    get aileron() {
      return roll;
    },
    get elevator() {
      return pitch;
    },
    get rudder() {
      return yaw;
    },
    reset(state) {
      track = state.trackYawRad;
      this.verticalMode = state.verticalMode;
      bank = state.pose.bankRightRad;
      speed = cruiseKt * KNOT;
      pitch = state.elevator;
      load = 1;
      thrust = 1;
      rollRate = pitchRate = roll = yaw = time = 0;
      cycle.phaseRad = 0.36;
      cycle.angularSpeedRadS = TAU * 0.51;
      cycle.intensity = 0.73;
    },
    advanceTrack(input, pose, targetBank) {
      const { dt, rollAxis, rudderAxis, throttleAxis, level, autoLevel, turnResponse } = input;
      const steps = Math.max(1, Math.ceil(dt * 120));
      const h = dt / steps;
      const assist = targetBank();
      const start = track;
      const rate = response[turnResponse];
      for (let i = 0; i < steps; i++) {
        time += h;
        if (throttleAxis) thrust = clamp(thrust + h * 0.72 * throttleAxis, 0, 1);
        yaw = relax(yaw, rudderAxis, 6.8, h);
        const demand = assist ?? (level || (autoLevel && !rollAxis) ? 0 : null);
        const desiredRate =
          demand === null ? rollAxis * 0.79 * rate : clamp((demand - bank) * 2.62, -0.72, 0.72);
        rollRate = relax(rollRate, desiredRate + input.gustYawRad * 0.39 + yaw * 0.184, 6.85, h);
        bank = clamp(bank + rollRate * h, -1.039, 1.039);
        roll = relax(roll, clamp(rollRate * 1.49, -1, 1), 9, h);
        const fast = clamp((speed - 52) / (cruiseKt * KNOT - 52), 0, 1);
        const lateral = Math.tan(bank) * (input.autopilot ? 1 : 1 + 1.13 * fast);
        track -= ((9.80665 * lateral) / speed + yaw * (0.192 - fast * 0.097)) * h;

        const climb = clamp(pose.vy / (16 + 0.105 * speed), -1, 1);
        const up = (input.pitchAxis > 0 && !level) || pitchRate > 0.11;
        const tuck = !up && (climb < -0.308 || (input.pitchAxis < 0 && input.rapidPitch && !level));
        const effort = clamp(
          0.286 + thrust * 0.57 + climb * 0.72 + Math.abs(bank) * 0.39,
          up ? 0.94 : 0,
          1,
        );
        const resting = time % 10.86 > 6.557 && climb < 0.23 && Math.abs(bank) < 0.423;
        const glide = !up && (resting || tuck || (thrust < 0.185 && climb < 0.199));
        cycle.intensity = relax(
          cycle.intensity,
          glide ? 0.025 : effort,
          tuck ? 5.2 : glide ? 3.38 : 3.77,
          h,
        );
        const cadence = TAU * (0.377 + effort * 0.16 + climb * 0.056);
        const toCrest = (2 * TAU - 1.05 - cycle.phaseRad) % TAU;
        cycle.angularSpeedRadS =
          tuck && cycle.intensity < 0.09 ? Math.min(7, toCrest * 8) : cadence;
        cycle.phaseRad = (cycle.phaseRad + cycle.angularSpeedRadS * h) % TAU;
        const impulse = Math.sin(cycle.phaseRad - 0.34) * cycle.intensity;
        const target = (minimumKt + (cruiseKt - minimumKt) * thrust) * KNOT;
        const g = Math.hypot(1, lateral);
        const drag = (g - 1) * 3.12 + climb * 12.15;
        speed = clamp(
          speed + ((target - speed) * 0.64 - drag + impulse * 2.47) * h,
          minimumKt * KNOT,
          maximumKt * KNOT,
        );
        load = g + impulse * 0.097;
      }
      const mean = (start + track) * 0.5;
      track = Math.atan2(Math.sin(track), Math.cos(track));
      return mean;
    },
    advanceHeight(input, pose, altitudeM) {
      const { dt, pitchAxis, level, autoLevel, gustPitchRad, heaveM, turnResponse } = input;
      if (level || pitchAxis) this.verticalMode = 'pitch';
      const guided = this.verticalMode === 'altitude';
      const steps = Math.max(1, Math.ceil(dt * 120)),
        h = dt / steps;
      const rapid = input.rapidPitch && pitchAxis !== 0 && !level;
      const lift = cycle.intensity * Math.sin(cycle.phaseRad - 0.54);
      for (let i = 0; i < steps; i++) {
        const desiredVy = clamp(
          (altitudeM + heaveM - pose.y) * (envelope.descentMps / envelope.captureM),
          -envelope.descentMps,
          envelope.climbMps,
        );
        const target = guided
          ? Math.atan2(desiredVy, speed) * 0.69
          : level || (!pitchAxis && autoLevel)
            ? 0
            : null;
        const demand =
          target === null
            ? pitchAxis * (rapid ? 0.79 : 0.482) * response[turnResponse]
            : clamp((target - pose.pitchRad) * 2.54, -0.463, 0.463);
        pitchRate = relax(pitchRate, demand + gustPitchRad * 0.39, rapid ? 9.5 : 6.43, h);
        pose.pitchRad = clamp(pose.pitchRad + pitchRate * h, -0.719, 0.562);
        pitch = relax(pitch, clamp(pitchRate * 2, -1, 1), 7, h);
        const previous = pose.vy;
        const climb = guided ? desiredVy : Math.tan(pose.pitchRad) * speed;
        pose.vy = relax(previous, climb + lift * 0.812, 2.45, h);
        pose.y += (pose.vy + previous) * 0.5 * h;
      }
    },
  };
}
