import type { MotionPose } from './flight-model';
import type { Propulsion } from './propulsion';

export interface CannonTelemetry {
  readonly rounds: number;
  readonly safe: boolean;
  readonly shots: number;
  /** Time from the start of this step to the first discharge, in seconds. */
  readonly firstShot: number;
}

// A/A49E-21, OPNAV M-8000.16 vol II §3.2.12. PGU-32/U projectile
// mass and speed from the Nammo Ammunition Handbook (2018, p. 91).
export const CAPACITY = 220;
export const SHOT_INTERVAL = 60 / 3000;
export const MUZZLE_SPEED = 1100;
export const SHOT_IMPULSE = 0.185 * MUZZLE_SPEED;

export function createGunFeed() {
  let rounds = CAPACITY;
  let cooldown = 0;
  let blocked = false;

  function reload(safe = false): CannonTelemetry {
    rounds = CAPACITY;
    return { rounds, safe, shots: 0, firstShot: cooldown };
  }

  return {
    reload,
    reset(gearUnsafe = false) {
      cooldown = 0;
      blocked = false;
      return reload(gearUnsafe);
    },
    step(dt: number, trigger: boolean, gearUnsafe: boolean): CannonTelemetry {
      // The nose leg crosses the bore. Raising it with the trigger held
      // must not initiate a burst without a fresh press.
      if (dt > 0) blocked = trigger && (gearUnsafe || blocked);
      const safe = gearUnsafe || blocked;
      const firstShot = cooldown;
      let shots = 0;
      if (trigger && !safe) {
        while (rounds > 0 && cooldown < dt - 1e-9) {
          shots++;
          rounds--;
          cooldown += SHOT_INTERVAL;
        }
      }
      cooldown = Math.max(0, cooldown - dt);
      return { rounds, safe, shots, firstShot };
    },
  };
}

// The wing solver owns airspeed, while powered lift integrates horizontal
// velocity directly. Account for projectile momentum in either mode.
export function applyGunRecoil(
  pose: MotionPose,
  engine: Propulsion,
  massKg: number,
  shots: number,
  powered: boolean,
) {
  const recoil = (shots * SHOT_IMPULSE) / massKg;
  if (powered) {
    pose.vx += Math.sin(pose.yawRad) * recoil;
    pose.vz += Math.cos(pose.yawRad) * recoil;
  } else engine.speedMps = Math.max(0, engine.speedMps - recoil);
}
