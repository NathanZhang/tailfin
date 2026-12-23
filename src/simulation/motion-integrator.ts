import type { FlightProfile } from '@/config/flight-profiles';
import type {
  GuidanceStep,
  IntegratedDriver,
  MotionDriver,
  MotionOutput,
  MotionPose,
  MotionReset,
} from '@/config/vehicle-motion';
import { createFixedWingDriver, type FixedWingDriver } from './fixed-wing';

type Reset = Omit<MotionReset, 'pose'>;

export interface MotionIntegrator {
  readonly output: MotionOutput & Partial<Pick<FixedWingDriver, 'aero'>>;
  readonly speedMps: number;
  readonly trackYawRad: number;
  verticalMode: MotionReset['verticalMode'];
  reset(state: Reset): void;
  advance(input: GuidanceStep, bank: () => number | null, altitude: () => number): void;
  rebase?(shiftX: number, shiftZ: number): void;
}

export function createMotionIntegrator(
  profile: FlightProfile,
  pose: MotionPose,
  sampleElevation: (x: number, z: number) => number,
): MotionIntegrator {
  if (profile.model === 'integrated') return integrated(profile.create(), pose, sampleElevation);
  if (profile.model === 'custom') return splitTrack(profile.create(), pose);
  const driver = createFixedWingDriver(profile);
  return splitTrack(driver, pose, driver.advanceManual);
}

function splitTrack(
  driver: MotionDriver,
  pose: MotionPose,
  advanceManual?: FixedWingDriver['advanceManual'],
): MotionIntegrator {
  function syncTrack() {
    pose.vx = -Math.sin(driver.trackYawRad) * driver.speedMps;
    pose.vz = -Math.cos(driver.trackYawRad) * driver.speedMps;
    pose.yawRad = driver.yawRad;
    pose.bankRightRad = driver.bankRightRad;
  }
  return {
    output: driver,
    get speedMps() {
      return driver.speedMps;
    },
    get trackYawRad() {
      return driver.trackYawRad;
    },
    get verticalMode() {
      return driver.verticalMode;
    },
    set verticalMode(value) {
      driver.verticalMode = value;
    },
    reset(state) {
      driver.reset({ ...state, pose });
      syncTrack();
    },
    advance(input, bank, altitude) {
      if (advanceManual?.(input, pose)) {
        altitude();
        return;
      }
      const travelYaw = driver.advanceTrack(input, pose, bank);
      pose.x -= Math.sin(travelYaw) * driver.speedMps * input.dt;
      pose.z -= Math.cos(travelYaw) * driver.speedMps * input.dt;
      driver.advanceHeight(input, pose, altitude());
      syncTrack();
    },
  };
}

function integrated(
  driver: IntegratedDriver,
  pose: MotionPose,
  sampleElevation: (x: number, z: number) => number,
): MotionIntegrator {
  if (typeof driver?.advance !== 'function') throw new TypeError('Missing integrated motion step');
  const next = { ...pose };
  const fields = Object.keys(pose) as (keyof MotionPose)[];
  return {
    output: driver,
    get speedMps() {
      return Math.hypot(pose.vx, pose.vy, pose.vz);
    },
    get trackYawRad() {
      return pose.vx || pose.vz ? Math.atan2(-pose.vx, -pose.vz) : pose.yawRad;
    },
    verticalMode: 'altitude',
    reset(state) {
      this.verticalMode = state.verticalMode;
      driver.reset?.({ ...state, pose });
    },
    advance(input, bank, altitude) {
      if (input.level || input.pitchAxis) this.verticalMode = 'pitch';
      Object.assign(next, pose);
      driver.advance(
        {
          ...input,
          targetBankRad: bank(),
          targetAltitudeM: altitude(),
          altitudeHold: this.verticalMode === 'altitude',
          groundM: Math.max(0, sampleElevation(pose.x, pose.z)),
          sampleElevation,
        },
        next,
      );
      for (const field of fields) {
        if (!Number.isFinite(next[field])) throw new RangeError('Invalid integrated motion pose');
      }
      for (const field of fields) pose[field] = next[field];
    },
    rebase(x, z) {
      driver.rebase?.(x, z);
    },
  };
}
