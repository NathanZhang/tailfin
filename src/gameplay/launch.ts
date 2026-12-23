import { ease } from '@engine/core/math';

export const IGNITION = 0.32;
export const RELEASE = 1.58;
export const POWER_UP = RELEASE + 0.56;
export const PULL_UP = RELEASE + 1.92;
export const HANDOFF = 9.18;
export const TRAIL_END = 23;
export const SPACE_ALTITUDE_M = 100_000;
const CLIMB_ACCELERATION = 31.2;
export const RESEAT = 0.46;
export const RESTORE_DURATION = 1.04;

type Phase = 'carried' | 'launch' | 'climbing' | 'away' | 'restore';

export class LaunchCycle {
  phase: Phase = 'carried';
  time = 0;
  get busy() {
    return this.phase === 'launch' || this.phase === 'restore';
  }
  get attached() {
    switch (this.phase) {
      case 'carried':
        return true;
      case 'launch':
        return this.time < RELEASE;
      case 'restore':
        return this.time >= RESEAT;
      case 'climbing':
      case 'away':
        return false;
    }
  }
  get airborne() {
    return this.phase === 'climbing' || (this.phase === 'launch' && !this.attached);
  }
  get command() {
    return this.phase === 'carried' || this.phase === 'launch' ? 'launch' : 'restore';
  }
  get climbM() {
    if (this.phase !== 'launch') return 0;
    return 24 * ease(0, 0.89, this.time) * (1 - ease(RELEASE - 0.56, RELEASE + 1.31, this.time));
  }
  get latch() {
    if (this.phase === 'restore') return 1 - ease(RESEAT, RESTORE_DURATION - 0.17, this.time);
    return ease(RELEASE - 0.36, RELEASE, this.time);
  }
  trigger() {
    if (this.busy) return false;
    this.phase = this.phase === 'carried' ? 'launch' : 'restore';
    this.time = 0;
    return true;
  }
  advance(dt: number) {
    if (dt <= 0 || this.phase === 'carried' || this.phase === 'away') return;
    this.time += dt;
    if (this.phase === 'restore' && this.time >= RESTORE_DURATION - 1e-9) this.reset();
    if (this.phase === 'launch' && this.time >= HANDOFF - 1e-9) this.phase = 'climbing';
  }
  observeAltitude(metres: number) {
    if (this.phase === 'climbing' && metres >= SPACE_ALTITUDE_M) this.phase = 'away';
  }
  reset() {
    this.time = 0;
    this.phase = 'carried';
  }
}

export function thrust(t: number) {
  return ease(IGNITION, IGNITION + 0.21, t) * (0.4 + 0.6 * ease(POWER_UP, RELEASE + 1.48, t));
}

export function ignition(t: number, altitudeM: number) {
  return thrust(t) * (1 - ease(SPACE_ALTITUDE_M * 0.8, SPACE_ALTITUDE_M, altitudeM));
}

export function sampleAscent(t: number) {
  const coast = Math.max(0, t - HANDOFF);
  const shot = Math.min(HANDOFF, t);
  const age = Math.max(0, shot - RELEASE);
  const turn = Math.max(0, shot - PULL_UP);
  const straight = age - turn;
  const boost = Math.max(0, shot - POWER_UP);
  const drag = 1 + 0.18 * boost;
  const advanceRate = 2.3 * age + (2.86 * boost * boost * (2 * drag + 1)) / (drag * drag);
  const climbRate = 6 * turn + 5.7 * turn * turn;
  return {
    clearance: 3 * straight * (age + turn + 2 * coast),
    climb: turn * turn * (3 + 1.9 * turn) + coast * (climbRate + 0.5 * CLIMB_ACCELERATION * coast),
    advance: 1.15 * age * age + (2.86 * boost ** 3) / drag + advanceRate * coast,
    verticalSpeed: 6 * straight + climbRate + CLIMB_ACCELERATION * coast,
    advanceRate,
  };
}
