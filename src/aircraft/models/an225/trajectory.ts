import * as THREE from 'three/webgpu';
import { ease } from '@engine/core/math';
import { PULL_UP, RELEASE, sampleAscent } from '@/gameplay/launch';

const X = new THREE.Vector3(1, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);

export class AscentTrack {
  readonly origin = new THREE.Vector3();
  readonly heading = new THREE.Quaternion();
  private readonly velocity = new THREE.Vector3();
  private readonly attitude = new THREE.Quaternion();
  private readonly normal = new THREE.Vector3();
  private readonly path = new THREE.Vector3();
  private readonly pitch = new THREE.Quaternion();
  private readonly orientation = new THREE.Euler(0, 0, 0, 'YXZ');
  private speed = 0;
  private height = 0;
  private coastAt = RELEASE;
  private coastY = 0;

  release(aircraft: THREE.Object3D, mount: THREE.Object3D, velocity: THREE.Vector3, age: number) {
    this.attitude.copy(aircraft.quaternion);
    this.velocity.copy(velocity);
    this.origin
      .copy(mount.position)
      .applyQuaternion(this.attitude)
      .add(aircraft.position)
      .addScaledVector(this.velocity, -age);
    this.orientation.setFromQuaternion(this.attitude, 'YXZ');
    this.heading.setFromAxisAngle(UP, this.orientation.y);
    this.normal.copy(UP).applyQuaternion(this.attitude);
    this.path.set(0, 0, -1).applyQuaternion(this.heading);
    this.speed = Math.max(1, Math.hypot(velocity.x, velocity.z));
    this.height = this.origin.y - aircraft.position.y + age * velocity.y;
    this.coastAt = RELEASE;
    this.coastY = this.origin.y;
  }

  private recoveryTime(t: number) {
    return Math.max(0, t - Math.max(PULL_UP, this.coastAt));
  }

  private altitude(t: number) {
    const dt = t - this.coastAt;
    const descent = Math.min(0, this.velocity.y);
    const turn = this.recoveryTime(t);
    return (
      this.coastY + dt * this.velocity.y + descent * ((1 - Math.exp(-1.4 * turn)) / 1.4 - turn)
    );
  }

  separate(t: number, aircraftY: number, vy: number) {
    const height = this.height + aircraftY;
    if (t > PULL_UP + 3.5 || height <= this.altitude(t) + 1e-6) return;
    this.coastAt = t;
    this.coastY = height;
    this.velocity.y = vy;
  }

  sample(t: number, target: THREE.Vector3, rotation?: THREE.Quaternion) {
    const p = sampleAscent(t);
    const age = Math.max(0, t - RELEASE);
    target.copy(this.origin).addScaledVector(this.velocity, age);
    target.y = this.altitude(t);
    target
      .addScaledVector(this.normal, p.clearance)
      .addScaledVector(this.path, p.advance)
      .addScaledVector(UP, p.climb);
    if (rotation) {
      const turn = this.recoveryTime(t);
      const inherited =
        this.velocity.y < 0 ? this.velocity.y * Math.exp(-1.4 * turn) : this.velocity.y;
      const speed = this.speed + p.advanceRate;
      const relative = this.orientation.x + Math.atan2(p.verticalSpeed, speed);
      const path = Math.atan2(inherited + p.verticalSpeed, speed);
      const pitch = THREE.MathUtils.lerp(relative, path, ease(PULL_UP + 1.42, PULL_UP + 5.59, t));
      const lead = 0.097 * (1 - ease(PULL_UP + 3.17, PULL_UP + 8.68, t));
      this.pitch.setFromAxisAngle(X, pitch + lead).premultiply(this.heading);
      rotation.copy(this.attitude).slerp(this.pitch, ease(PULL_UP, PULL_UP + 1.98, t));
    }
    return target;
  }

  rebase(reproject: (x: number, z: number) => { x: number; z: number }) {
    const { x, z } = reproject(this.origin.x, this.origin.z);
    this.origin.x = x;
    this.origin.z = z;
  }
}
