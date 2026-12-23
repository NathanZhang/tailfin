import { ease } from '@engine/core/math';

export const LOAD_COUNT = 12;
const RETENTION_RADIUS_M = 12_000;
const GROUND_HOLD_SECONDS = 30;
export const UNLATCH = 0.05;
export const RAMP_OPEN = 1.76;
export const ROLLER_START = RAMP_OPEN + 0.04;
export const ROLLER_ACCELERATION_TIME = 0.62;
export const ROLLER_SPEED = 6.42;
export const FIRST_RELEASE = ROLLER_START + 1.6;
export const RELEASE_INTERVAL = 0.52;

export function releaseTime(index: number) {
  return FIRST_RELEASE + Math.floor(index / 2) * RELEASE_INTERVAL + (index % 2) * 0.22;
}

export const LAST_RELEASE = releaseTime(LOAD_COUNT - 1);
const cleared = LAST_RELEASE + 0.5;
export const DOOR_CLOSED = cleared + 1.94;
export const ACTION_DURATION = DOOR_CLOSED + 0.24;

export function rampTravel(t: number) {
  return ease(UNLATCH + 0.12, RAMP_OPEN, t) - ease(cleared, DOOR_CLOSED - 0.19, t);
}
export function doorTravel(t: number) {
  return ease(UNLATCH, RAMP_OPEN - 0.14, t) - ease(cleared + 0.17, DOOR_CLOSED, t);
}

export function loadsOnBoard(t: number) {
  let released = 0;
  while (released < LOAD_COUNT && releaseTime(released) <= t) released++;
  return LOAD_COUNT - released;
}

export function distanceToLip(index: number, time: number) {
  const duration = releaseTime(index) - time;
  const acceleration = ROLLER_ACCELERATION_TIME;
  const run =
    FIRST_RELEASE - ROLLER_START - acceleration + Math.floor(index / 2) * RELEASE_INTERVAL;
  if (duration <= run) return Math.max(0, duration) * ROLLER_SPEED;
  const f = Math.min(1, (duration - run) / acceleration);
  return ROLLER_SPEED * (run + acceleration * (f - f * f * f * (1 - 0.5 * f)));
}

export function lineTension(age: number) {
  return ease(1.12, 2.9, age);
}

export function inflation(age: number, index: number) {
  const t = age * (1 + 0.039 * Math.sin(index * 2.73));
  return (
    0.092 * ease(0.13, 0.68, t) +
    0.308 * ease(0.52, 1.25, t) +
    0.652 * ease(1.02, 1.99, t) -
    0.052 * ease(1.95, 2.37, t)
  );
}

function carry(t: number) {
  const delay = 0.515;
  const f = Math.min(t, delay) + 1.241 * Math.tanh(Math.max(0, t - delay) / 1.241);
  return -Math.expm1(-0.061 * f) / 0.061;
}

function descent(t: number, terminal: number) {
  const pull = 1.584;
  const a = Math.min(t, pull);
  const b = t - a;
  return (
    0.5 * 9.81 * a * a + terminal * b + ((9.81 * pull - terminal) * -Math.expm1(-2.1 * b)) / 2.1
  );
}

interface Coordinates {
  x: number;
  y: number;
  z: number;
}

export interface AirMass {
  readonly x: number;
  readonly z: number;
}

export class FallingLoad {
  readonly position: Coordinates = { x: 0, y: 0, z: 0 };
  private readonly velocity: Coordinates = { x: 0, y: 0, z: 0 };
  private readonly wake = { x: 0, z: 0 };
  readonly side: number;
  readonly terminal: number;
  age = 0;
  landedAt: number | null = null;
  released = false;

  constructor(readonly index: number) {
    this.side = index % 2 ? 1 : -1;
    this.terminal = 7.21 + 0.47 * Math.cos(index * 1.33);
  }

  release(point: Coordinates, velocity: Coordinates, right?: AirMass) {
    this.age = 0;
    this.landedAt = null;
    this.released = true;
    Object.assign(this.position, point);
    Object.assign(this.velocity, velocity);
    const spread = this.side * (5.63 + 0.36 * Math.cos(3.79 * this.index));
    this.wake.x = (right?.x ?? 0) * spread;
    this.wake.z = (right?.z ?? 0) * spread;
  }

  canRetire(distanceToAircraftSquared: number) {
    if (!this.released) return false;
    return this.landedAt === null
      ? distanceToAircraftSquared > RETENTION_RADIUS_M ** 2
      : this.age - this.landedAt >= GROUND_HOLD_SECONDS;
  }

  step(dt: number, wind: AirMass, ground: (x: number, z: number) => number) {
    if (!this.released || dt <= 0) return;
    const t = this.age;
    this.age += dt;
    if (this.landedAt !== null) return;
    const p = this.position;
    const v = this.velocity;
    const coast = carry(this.age) - carry(t);
    const drift = dt - coast;
    const wake = ease(0.26, 2.34, this.age) - ease(0.26, 2.34, t);
    p.x += v.x * coast + wind.x * drift + this.wake.x * wake;
    p.z += v.z * coast + wind.z * drift + this.wake.z * wake;
    p.y += v.y * coast + descent(t, this.terminal) - descent(this.age, this.terminal);
    const surface = Math.max(0, ground(p.x, p.z));
    if (p.y <= surface) {
      p.y = surface;
      this.landedAt = this.age;
    }
  }
}
