import { Quaternion, Vector3 } from 'three/webgpu';
import { GRAVITY, sampleIsaAtmosphere } from '@/simulation/flight-atmosphere';
import { MUZZLE_SPEED, SHOT_INTERVAL, type CannonTelemetry } from '@/simulation/gun-pod';

export const MUZZLE = new Vector3(0, -1.36, -1.56);
const LIFE = 5;
const IMPACT_LIFE = 0.85;
// Reloading can leave more than one magazine in flight at once.
export const MAX_LIVE_ROUNDS = Math.ceil((LIFE + IMPACT_LIFE) / SHOT_INTERVAL) + 1;

export type Wind = { readonly x: number; readonly z: number };
export type Height = (x: number, z: number) => number;

// Refine the first terrain crossing of a short segment for both guns and missiles.
// Missing terrain data must not turn into a spurious surface at the aircraft.
export function hitsSurface(sample: Height, before: Vector3, p: Vector3) {
  let height = Math.max(0, sample(p.x, p.z));
  if (!Number.isFinite(height) || p.y > height) return false;
  for (let j = 0; j < 6; j++) {
    const x = (before.x + p.x) * 0.5;
    const z = (before.z + p.z) * 0.5;
    const y = (before.y + p.y) * 0.5;
    const mid = Math.max(0, sample(x, z));
    if (Number.isFinite(mid) && y <= mid) {
      height = mid;
      p.set(x, y, z);
    } else before.set(x, y, z);
  }
  p.y = height;
  return true;
}

interface Round {
  position: Vector3;
  velocity: Vector3;
  smoke: Vector3;
  wake: Vector3;
  age: number;
  impactAge: number;
  water: boolean;
  seed: number;
}

// Retain detached rounds through tracer burnout for delayed impacts.
export function createCannon(sample: Height) {
  const rounds: Round[] = [];
  const lastPosition = new Vector3();
  const lastAttitude = new Quaternion();
  const rotation = new Quaternion();
  const offset = new Vector3();
  const relative = new Vector3();
  const before = new Vector3();
  let initialized = false;
  let flashAge = Infinity;

  function advance(r: Round, dt: number, wind: Wind) {
    r.age += dt;
    r.smoke.x += wind.x * dt;
    r.smoke.y += dt * 1.8;
    r.smoke.z += wind.z * dt;
    if (r.impactAge >= 0) {
      r.impactAge += dt;
      return;
    }
    const { position: p, velocity: v } = r;
    // Short segments catch rising terrain even when the render loop stalls.
    // Approximate quadratic drag relative to the moving air, varying with ISA density.
    const steps = Math.max(1, Math.ceil((v.length() * dt) / 18));
    const h = dt / steps;
    const drag = 0.00019 * sampleIsaAtmosphere(p.y).sigma;
    for (let i = 0; i < steps; i++) {
      before.copy(p);
      relative.set(v.x - wind.x, v.y, v.z - wind.z);
      const loss = drag * relative.length() * h;
      p.addScaledVector(v, h * 0.5);
      v.addScaledVector(relative, -loss / (1 + loss));
      v.y -= GRAVITY * h;
      p.addScaledVector(v, h * 0.5);
      if (!hitsSurface(sample, before, p)) continue;
      r.water = p.y === 0;
      r.impactAge = (steps - i - 1) * h;
      break;
    }
  }

  function step(
    dt: number,
    feed: CannonTelemetry,
    position: Vector3,
    attitude: Quaternion,
    velocity: Vector3,
    wind: Wind,
  ) {
    if (dt > 0) {
      flashAge += dt;
      for (let i = rounds.length - 1; i >= 0; i--) {
        const r = rounds[i]!;
        advance(r, dt, wind);
        if (r.impactAge >= IMPACT_LIFE || (r.impactAge < 0 && r.age >= LIFE)) {
          rounds[i] = rounds[rounds.length - 1]!;
          rounds.pop();
        }
      }
      // Time within the simulation step, independent of render cadence.
      for (let i = 0; i < feed.shots; i++) {
        const time = feed.firstShot + i * SHOT_INTERVAL;
        const t = initialized ? time / dt : 1;
        rotation.copy(lastAttitude).slerp(attitude, t);
        const start = new Vector3()
          .lerpVectors(lastPosition, position, t)
          .add(offset.copy(MUZZLE).applyQuaternion(rotation));
        const remaining = feed.rounds + feed.shots - i;
        const seed = remaining * 2.399963;
        const spread = 0.001 * Math.sqrt((remaining * 0.75487766) % 1);
        const v = new Vector3(Math.cos(seed) * spread, Math.sin(seed) * spread, -1)
          .normalize()
          .applyQuaternion(rotation)
          .multiplyScalar(MUZZLE_SPEED)
          .add(velocity);
        const round = {
          position: start,
          velocity: v,
          smoke: start.clone(),
          wake: new Vector3(velocity.x - wind.x, velocity.y, velocity.z - wind.z),
          age: 0,
          impactAge: -1,
          water: false,
          seed,
        };
        flashAge = dt - time;
        advance(round, flashAge, wind);
        rounds.push(round);
      }
    }
    lastPosition.copy(position);
    lastAttitude.copy(attitude);
    initialized = true;
  }

  return {
    rounds,
    get flashAge() {
      return flashAge;
    },
    step,
    reset() {
      rounds.length = 0;
      flashAge = Infinity;
      initialized = false;
    },
    rebase(reproject: (x: number, z: number) => { x: number; z: number }) {
      function shift(p: Vector3) {
        const next = reproject(p.x, p.z);
        p.set(next.x, p.y, next.z);
      }
      if (initialized) shift(lastPosition);
      for (const r of rounds) {
        shift(r.position);
        shift(r.smoke);
      }
    },
  };
}
