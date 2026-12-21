import { Quaternion, Vector3, Box3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { createCannon, MAX_LIVE_ROUNDS, MUZZLE } from '@/aircraft/models/f35b/cannon';
import { CAPACITY, createGunFeed, SHOT_IMPULSE } from '@/simulation/gun-pod';
import { createFlightModel, type MotionStep } from '@/simulation/flight-model';
import { FIGHTER_B_CRUISE, FIGHTER_CRUISE } from '@/config/flight-profiles';
import { createGunPod } from '@/aircraft/models/f35b/gun-pod';
import { loadTestModel } from './glb';

const position = new Vector3(0, 3000, 0);
const attitude = new Quaternion();
const velocity = new Vector3(0, 0, -200);
const wind = { x: 0, z: 0 };

describe('F-35B gun pod', () => {
  it('fits between both sets of belly doors and keeps the bore clear of the skin', async () => {
    const root = await loadTestModel('f-35b');
    const pod = createGunPod();
    root.getObjectByName('Airframe')!.add(pod);
    root.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(pod, true);
    expect(bounds.min.z).toBeCloseTo(MUZZLE.z, 2);
    for (const name of ['DoorFanL', 'DoorFanR', 'DoorEngineL', 'DoorEngineR']) {
      expect(
        bounds.intersectsBox(new Box3().setFromObject(root.getObjectByName(name)!, true)),
      ).toBe(false);
    }
    expect(MUZZLE.y).toBeLessThan(
      new Box3().setFromObject(root.getObjectByName('F35B_Airframe')!, true).min.y,
    );
    expect(bounds.min.y).toBeGreaterThan(-2);
  });

  it.each([10, 30, 60, 144])(
    'meters 50 rounds a second at %i Hz and cannot overdraw the magazine',
    (hz) => {
      const feed = createGunFeed();
      const tick = () => feed.step(1 / hz, true, false);
      for (let i = 0; i < hz; i++) tick();
      expect(feed.step(0, true, false)).toMatchObject({ rounds: 170, shots: 0 });
      for (let i = 0; i < hz * 4; i++) tick();
      expect(tick()).toMatchObject({ rounds: 0, shots: 0 });
      feed.reset();
      expect(feed.step(0.01, false, false).rounds).toBe(220);
    },
  );

  it('reloads without bypassing the firing interval or the gear interlock', () => {
    const feed = createGunFeed();
    expect(feed.step(0.005, true, false).shots).toBe(1);
    expect(feed.reload()).toMatchObject({ rounds: CAPACITY, shots: 0 });
    expect(feed.step(0.005, true, false).shots).toBe(0);
    const locked = feed.step(0.1, true, true);
    expect(feed.reload(locked.safe).safe).toBe(true);
    expect(feed.step(0.1, true, false)).toMatchObject({ rounds: CAPACITY, safe: true });
    feed.step(0.01, false, false);
    expect(feed.step(0.1, true, false).shots).toBe(5);
  });

  it('keeps detached rounds alive across an empty reload and bounds continuous fire', () => {
    const feed = createGunFeed();
    const gun = createCannon(() => Number.NaN);
    const tick = () =>
      gun.step(0.1, feed.step(0.1, true, false), position, attitude, velocity, wind);
    for (let i = 0; i < 44; i++) tick();
    expect(feed.step(0, false, false).rounds).toBe(0);
    const first = gun.rounds[0];
    expect(feed.reload().rounds).toBe(CAPACITY);
    tick();
    expect(gun.rounds).toContain(first);
    expect(gun.rounds).toHaveLength(CAPACITY + 5);
    for (let i = 0; i < 30; i++) tick();
    expect(gun.rounds.length).toBeLessThanOrEqual(MAX_LIVE_ROUNDS);
    expect(gun.rounds).not.toContain(first);
  });

  it('keeps cadence across taps and requires release after the gear interlock', () => {
    const feed = createGunFeed();
    expect(feed.step(0.003, true, false).shots).toBe(1);
    feed.step(0.003, false, false);
    expect(feed.step(0.003, true, false).shots).toBe(0);
    expect(feed.step(0.1, true, true).safe).toBe(true);
    expect(feed.step(0.1, true, false)).toMatchObject({ shots: 0, safe: true });
    feed.step(0.01, false, false);
    expect(feed.step(0.1, true, false)).toMatchObject({ shots: 5, safe: false });
  });

  it('applies axial recoil only to an equipped aircraft and clears the previous armament on swap', () => {
    const env = { sampleElevation: () => 0 };
    const normal = createFlightModel(FIGHTER_B_CRUISE, env);
    const firing = createFlightModel(FIGHTER_B_CRUISE, env);
    const step: MotionStep = {
      dt: 0.1,
      elapsed: 0.1,
      weather: 'sky-clear',
      inCloud: 0,
      turnResponse: 'standard',
      autoLevel: true,
      rollAxis: 0,
      pitchAxis: 0,
      rudderAxis: 0,
      throttleAxis: 0,
      level: false,
    };
    normal.step(step);
    firing.step({ ...step, cannonTrigger: true });
    expect(firing.telemetry.cannon?.rounds).toBe(CAPACITY - 5);
    const speed = ({ vx, vy, vz }: typeof normal.pose) => Math.hypot(vx, vy, vz);
    expect(speed(normal.pose) - speed(firing.pose)).toBeCloseTo((5 * SHOT_IMPULSE) / 20000, 4);
    const carrier = createFlightModel(FIGHTER_CRUISE, env, firing);
    carrier.step({ ...step, cannonTrigger: true });
    expect(carrier.telemetry.cannon).toBeUndefined();
    firing.spawn({ altM: 5000, headingDeg: 0, label: 'ocean' });
    expect(firing.telemetry.cannon?.rounds).toBe(CAPACITY);
    firing.step({ ...step, gearActual: 0.01, cannonTrigger: true });
    expect(firing.telemetry.cannon).toMatchObject({ safe: true, shots: 0 });
  });

  it('inherits velocity, interpolates release points, freezes on pause and rebases detached rounds', () => {
    const gun = createCannon(() => Number.NaN);
    const feed = createGunFeed();
    gun.step(0, feed.step(0, false, false), position, attitude, velocity, wind);
    gun.step(0.1, feed.step(0.1, true, false), new Vector3(0, 3000, -20), attitude, velocity, wind);
    expect(gun.rounds).toHaveLength(5);
    const first = gun.rounds[0]!;
    expect(first.velocity.z).toBeLessThan(-1200);
    expect(first.velocity.z).toBeGreaterThan(-1300);
    expect(first.smoke.z).toBeCloseTo(MUZZLE.z);
    expect(gun.rounds[4]!.smoke.z).toBeCloseTo(MUZZLE.z - 16);
    const start = first.position.clone();
    gun.step(0, feed.step(0, true, false), position, attitude, velocity, wind);
    expect(first.position.equals(start)).toBe(true);
    gun.rebase((x, z) => ({ x: x - 300, z: z + 1000 }));
    expect(first.position.z).toBeCloseTo(start.z + 1000);
    expect(first.smoke.x).toBeCloseTo(-300);
    for (let i = 0; i < 11; i++)
      gun.step(0.1, feed.step(0.1, false, false), position, attitude, velocity, { x: 40, z: 0 });
    expect(first.position.y).toBeLessThan(start.y - 4);
    expect(first.smoke.x).toBeCloseTo(-256);
    gun.reset();
    expect(gun.rounds).toHaveLength(0);
  });

  it.each([0, 13])(
    'detects the first crossing at elevation %i m and retires the impact',
    (height) => {
      const feed = createGunFeed();
      const gun = createCannon(() => height);
      const dive = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 4);
      gun.step(0.1, feed.step(0.1, true, false), new Vector3(0, 50, 0), dive, velocity, wind);
      const first = gun.rounds[0]!;
      expect(first.position.y).toBe(height);
      expect(first.water).toBe(height === 0);
      expect(first.impactAge).toBeGreaterThanOrEqual(0);
      for (let i = 0; i < 12; i++)
        gun.step(0.1, feed.step(0.1, false, false), position, attitude, velocity, wind);
      expect(gun.rounds).toHaveLength(0);
    },
  );
});
