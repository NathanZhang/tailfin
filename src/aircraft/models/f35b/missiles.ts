import { MathUtils, Quaternion, Vector3 } from 'three/webgpu';
import { GRAVITY, sampleIsaAtmosphere } from '@/simulation/flight-atmosphere';
import { IGNITION_DELAY, type WeaponTelemetry } from '@/simulation/weapon-bay';
import { hitsSurface, type Wind, type Height } from './cannon';
import { stationPosition, TAIL } from './weapon-models';

const { smoothstep } = MathUtils;
const LIFE = 22;
export const IMPACT_LIFE = 2.4;
export const SMOKE_LIFE = 2.2;
const EMISSION_INTERVAL = 1 / 90;
// Roberts R3 low-discrepancy bases for zero-mean, isotropic 3D turbulence.
const R3_A1 = 0.8191725133961644;
const R3_A2 = 0.6710436067037893;
const R3_A3 = 0.5497004779019703;
const TURBULENCE_SPEED = 2.4;
const forward = new Vector3(0, 0, -1);

interface Smoke {
  position: Vector3;
  wake: Vector3;
  drift: Vector3;
  age: number;
  seed: number;
}

interface Missile {
  position: Vector3;
  attitude: Quaternion;
  launchUp: Vector3;
  velocity: Vector3;
  age: number;
  power: number;
  impactAge: number;
  nextSmoke: number;
  smokeCount: number;
}

function turbulentDrift(index: number) {
  const u = ((index * R3_A1) % 1) * 2 - 1;
  const theta = ((index * R3_A2) % 1) * Math.PI * 2;
  const ring = Math.sqrt(1 - u * u);
  const speed = TURBULENCE_SPEED * Math.sqrt((index * R3_A3) % 1);
  return new Vector3(ring * Math.cos(theta) * speed, u * speed, ring * Math.sin(theta) * speed);
}

// Illustrative boost, sustain and coast after a short free drop.
function motor(age: number) {
  const t = age - IGNITION_DELAY;
  return (
    smoothstep(t, 0, 0.055) * (1 - 0.65 * smoothstep(t, 2, 2.6)) * (1 - smoothstep(t, 5.2, 5.8))
  );
}

// After the initial drop, climb smoothly from the lowest point up to a clear
// sightline over the coaming in level flight. Use launch axes so neither camera
// changes nor subsequent pilot inputs steer the missile.
function climbAcceleration(age: number) {
  const t = age - IGNITION_DELAY;
  return 52 * smoothstep(t, 0.2, 0.52) * (1 - smoothstep(t, 0.9, 1.36));
}

export function createMissiles(sample: Height) {
  const flights: Missile[] = [];
  const smoke: Smoke[] = [];
  const lastPosition = new Vector3();
  const lastAttitude = new Quaternion();
  const before = new Vector3();
  const direction = new Vector3();
  const relative = new Vector3();
  const rotation = new Quaternion();
  const aligned = new Quaternion();
  let initialized = false;

  function advance(m: Missile, dt: number, wind: Wind) {
    if (m.impactAge >= 0) {
      m.impactAge += dt;
      return;
    }
    const { position: p, velocity: v } = m;
    if (dt <= 0) return;
    const steps = Math.ceil(dt * 120);
    const h = dt / steps;
    const drag = 0.000041 * sampleIsaAtmosphere(p.y).sigma;
    for (let i = 0; i < steps; i++) {
      before.copy(p);
      relative.set(v.x - wind.x, v.y, v.z - wind.z);
      const speed = relative.length();
      const midAge = m.age + h / 2;
      const power = motor(midAge);
      if (m.age > IGNITION_DELAY && speed > 1) {
        // Aerodynamic alignment preserves roll and follows the air-relative
        // velocity gradually, without snapping the nose down at ejection.
        direction.copy(forward).applyQuaternion(m.attitude);
        rotation.setFromUnitVectors(direction, relative.multiplyScalar(1 / speed));
        aligned.multiplyQuaternions(rotation, m.attitude);
        m.attitude.slerp(aligned, 1 - Math.exp(-2.6 * h));
        relative.multiplyScalar(speed);
      }
      direction.copy(forward).applyQuaternion(m.attitude);
      p.addScaledVector(v, h / 2);
      v.addScaledVector(direction, 205 * power * h);
      v.addScaledVector(m.launchUp, climbAcceleration(midAge) * h);
      v.addScaledVector(relative, -drag * speed * h);
      v.y -= GRAVITY * h;
      p.addScaledVector(v, h / 2);
      m.age += h;
      m.power = motor(m.age);
      if (hitsSurface(sample, before, p)) {
        m.impactAge = (steps - i - 1) * h;
        m.power = 0;
        break;
      }
      if (m.age >= m.nextSmoke && m.nextSmoke < IGNITION_DELAY + 5.8) {
        const lag = m.age - m.nextSmoke;
        const age = lag + (steps - i - 1) * h;
        const position = new Vector3()
          .lerpVectors(p, before, lag / h)
          .addScaledVector(direction, -TAIL - 0.6);
        position.x += age * wind.x;
        position.z += age * wind.z;
        m.smokeCount++;
        smoke.push({
          position,
          wake: relative.clone().multiplyScalar(EMISSION_INTERVAL),
          drift: turbulentDrift(m.smokeCount),
          age,
          seed: m.nextSmoke * 83,
        });
        m.nextSmoke += EMISSION_INTERVAL;
      }
    }
  }

  function step(
    dt: number,
    bay: WeaponTelemetry,
    position: Vector3,
    attitude: Quaternion,
    velocity: Vector3,
    wind: Wind,
  ) {
    if (dt > 0) {
      for (let i = smoke.length - 1; i >= 0; i--) {
        const s = smoke[i]!;
        s.age += dt;
        if (s.age >= SMOKE_LIFE) {
          smoke[i] = smoke[smoke.length - 1]!;
          smoke.pop();
        } else {
          // Stay tight on the flight path right behind the nozzle, then bloom
          // symmetrically in 3D as the wake diffuses with zero net vertical rise.
          const spread = smoothstep(s.age / SMOKE_LIFE, 0.04, 0.72);
          s.position.x += dt * (wind.x + s.drift.x * spread);
          s.position.y += dt * (s.drift.y * spread);
          s.position.z += dt * (wind.z + s.drift.z * spread);
        }
      }
      for (let i = flights.length - 1; i >= 0; i--) {
        const m = flights[i]!;
        advance(m, dt, wind);
        if (m.impactAge >= IMPACT_LIFE || (m.impactAge < 0 && m.age >= LIFE)) flights.splice(i, 1);
      }
      if (bay.releaseAge !== null) {
        const t = initialized ? 1 - bay.releaseAge / dt : 1;
        const q = lastAttitude.clone().slerp(attitude, t);
        const start = new Vector3()
          .lerpVectors(lastPosition, position, t)
          .add(stationPosition(bay.station, 1).applyQuaternion(q));
        const launchUp = new Vector3(0, 1, 0).applyQuaternion(q);
        const m = {
          position: start,
          attitude: q,
          launchUp,
          velocity: velocity.clone().addScaledVector(launchUp, -6),
          age: 0,
          power: 0,
          impactAge: -1,
          nextSmoke: IGNITION_DELAY,
          smokeCount: 0,
        };
        advance(m, bay.releaseAge, wind);
        flights.push(m);
      }
    }
    lastPosition.copy(position);
    lastAttitude.copy(attitude);
    initialized = true;
  }

  return {
    step,
    flights,
    smoke,
    reset() {
      flights.length = smoke.length = 0;
      initialized = false;
    },
    rebase(reproject: (x: number, z: number) => { x: number; z: number }) {
      function shift(p: Vector3) {
        const next = reproject(p.x, p.z);
        p.set(next.x, p.y, next.z);
      }
      if (initialized) shift(lastPosition);
      for (const m of flights) shift(m.position);
      for (const s of smoke) shift(s.position);
    },
  };
}
