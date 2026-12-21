import type { FlightTelemetry } from '@/contracts';
import { createGunFeed } from './gun-pod';

export const STATIONS = [-1, 1, -1, 1] as const;
export const IGNITION_DELAY = 0.32;

// Choreography for the simulator, in seconds. Doors clear the rack before
// extension. Reverse that same motion on recovery or an aborted release.
const OPEN = 0.54;
const EXTEND = 0.32;
const RELEASE = OPEN + EXTEND;
const DWELL = 0.24;

export interface WeaponTelemetry {
  readonly selected: 'gun' | 'missile';
  readonly remaining: number;
  readonly safe: boolean;
  readonly station: number;
  readonly phase: 'idle' | 'opening' | 'eject' | 'closing';
  readonly door: number;
  readonly rack: number;
  /** Only set on the release frame. Seconds from ejection to end of step. */
  readonly releaseAge: number | null;
}

function ease(x: number) {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

export function createWeaponBay() {
  let selected: WeaponTelemetry['selected'] = 'gun';
  let phase: WeaponTelemetry['phase'] = 'idle';
  let travel = 0;
  let station = 0;
  let remaining: number = STATIONS.length;
  let held = false;
  let safe = false;

  function snapshot(releaseAge: number | null = null): WeaponTelemetry {
    return {
      selected,
      remaining,
      safe,
      phase,
      station,
      releaseAge,
      door: ease(travel / OPEN),
      rack: ease((travel - OPEN) / EXTEND),
    };
  }
  function cancel() {
    if (phase === 'opening') phase = 'closing';
  }

  return {
    cancel,
    reset(unsafe = false) {
      selected = 'gun';
      safe = unsafe;
      held = false;
      phase = 'idle';
      travel = station = 0;
      remaining = STATIONS.length;
      return snapshot();
    },
    cycle() {
      cancel();
      selected = selected === 'gun' ? 'missile' : 'gun';
      return snapshot();
    },
    reload() {
      if (phase === 'idle') remaining = STATIONS.length;
      return snapshot();
    },
    step(dt: number, trigger: boolean, unsafe: boolean) {
      safe = unsafe;
      if (dt <= 0) return snapshot();
      if (safe) cancel();
      if (selected === 'missile' && !safe && trigger && !held && phase === 'idle' && remaining) {
        station = STATIONS.length - remaining;
        phase = 'opening';
      }
      held = trigger;
      let releaseAge = null;
      if (phase === 'opening' || phase === 'eject') {
        travel += dt;
        if (phase === 'opening' && travel >= RELEASE - 1e-9) {
          remaining--;
          phase = 'eject';
          releaseAge = Math.max(0, travel - RELEASE);
        }
        if (travel >= RELEASE + DWELL) {
          travel = RELEASE - (travel - RELEASE - DWELL);
          phase = 'closing';
        }
      } else if (phase === 'closing') {
        travel = Math.max(0, travel - dt);
        if (travel < 1e-9) {
          travel = 0;
          phase = 'idle';
        }
      }
      return snapshot(releaseAge);
    },
  };
}

// The flight model owns ammunition and commands. Rendering can be paused or
// detached without spending ammunition a second time.
export function bindWeapons(telemetry: FlightTelemetry, equipped: boolean) {
  const gun = equipped ? createGunFeed() : null;
  const bay = equipped ? createWeaponBay() : null;
  function reset(onGround = false) {
    telemetry.cannon = gun?.reset(onGround);
    telemetry.weapons = bay?.reset(onGround);
  }
  reset();
  return {
    reset,
    step(dt: number, trigger: boolean, gearUnsafe: boolean, converting: boolean) {
      telemetry.weapons = bay?.step(dt, trigger, gearUnsafe || converting);
      const firing = trigger && telemetry.weapons?.selected === 'gun';
      telemetry.cannon = gun?.step(dt, firing, gearUnsafe);
    },
    cycleWeapon() {
      telemetry.weapons = bay?.cycle();
    },
    cancelRelease() {
      bay?.cancel();
    },
    reloadWeapon() {
      if (telemetry.weapons?.selected === 'missile') telemetry.weapons = bay?.reload();
      else telemetry.cannon = gun?.reload(telemetry.cannon?.safe);
    },
  };
}
