import type { MotionPose } from './flight-model';
import { clamp, wrapAngleRad } from './flight-atmosphere';

export interface UnitQuat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface EulerAttitude {
  yawRad: number;
  pitchRad: number;
  bankRightRad: number;
}

export function createIdentityQuat(): UnitQuat {
  return { x: 0, y: 0, z: 0, w: 1 };
}

export function normalizeQuat(q: UnitQuat): UnitQuat {
  const len = Math.hypot(q.x, q.y, q.z, q.w);
  if (len <= 1e-12) {
    q.x = 0;
    q.y = 0;
    q.z = 0;
    q.w = 1;
    return q;
  }
  const inv = 1 / len;
  q.x *= inv;
  q.y *= inv;
  q.z *= inv;
  q.w *= inv;
  return q;
}

/** Construct a unit quaternion from YXZ Euler angles (yaw left +, pitch up +, right bank +). */
export function setQuatFromEulerYXZ(
  out: UnitQuat,
  yawRad: number,
  pitchRad: number,
  bankRightRad: number,
): UnitQuat {
  const cy = Math.cos(yawRad * 0.5);
  const sy = Math.sin(yawRad * 0.5);
  const cx = Math.cos(pitchRad * 0.5);
  const sx = Math.sin(pitchRad * 0.5);
  const cz = Math.cos(-bankRightRad * 0.5);
  const sz = Math.sin(-bankRightRad * 0.5);

  out.x = sx * cy * cz + cx * sy * sz;
  out.y = cx * sy * cz - sx * cy * sz;
  out.z = cx * cy * sz - sx * sy * cz;
  out.w = cx * cy * cz + sx * sy * sz;
  return normalizeQuat(out);
}

/** Local forward axis (0, 0, -1) transformed into world space. */
export function quatForward(q: Readonly<UnitQuat>, out: Vec3): Vec3 {
  const { x, y, z, w } = q;
  out.x = -2 * (x * z + w * y);
  out.y = 2 * (w * x - y * z);
  out.z = 2 * (x * x + y * y) - 1;
  return out;
}

/** Extract YXZ Euler angles matching Three.js `Euler(pitchRad, yawRad, -bankRightRad, 'YXZ')`. */
export function quatToEulerYXZ(q: Readonly<UnitQuat>, out: EulerAttitude): EulerAttitude {
  const { x, y, z, w } = q;
  const fy = clamp(2 * (w * x - y * z), -1, 1);
  out.pitchRad = Math.asin(fy);
  if (Math.abs(fy) < 0.9999999) {
    const fx = -2 * (x * z + w * y);
    const fz = 2 * (x * x + y * y) - 1;
    const ry = 2 * (x * y + w * z);
    const uy = 1 - 2 * (x * x + z * z);
    out.yawRad = Math.atan2(-fx, -fz);
    out.bankRightRad = Math.atan2(-ry, uy);
  } else {
    const rx = 1 - 2 * (y * y + z * z);
    const rz = 2 * (x * z - w * y);
    out.yawRad = Math.atan2(-rz, rx);
    out.bankRightRad = 0;
  }
  return out;
}

/** Pre-multiply q by a world-Y rotation: q = qWorldY(angleRad) * q. */
export function rotateQuatWorldY(q: UnitQuat, angleRad: number): UnitQuat {
  if (angleRad === 0) return q;
  const s = Math.sin(angleRad * 0.5);
  const c = Math.cos(angleRad * 0.5);
  const { x, y, z, w } = q;
  q.x = c * x + s * z;
  q.y = c * y + s * w;
  q.z = c * z - s * x;
  q.w = c * w - s * y;
  return normalizeQuat(q);
}

/** Post-multiply q by a local body-frame rotation (dx around +X, dy around +Y, dz around +Z). */
export function rotateQuatBody(q: UnitQuat, dx: number, dy: number, dz: number): UnitQuat {
  const angle = Math.hypot(dx, dy, dz);
  if (angle <= 1e-12) return q;
  const half = angle * 0.5;
  const s = Math.sin(half) / angle;
  const bx = dx * s;
  const by = dy * s;
  const bz = dz * s;
  const bw = Math.cos(half);
  const { x, y, z, w } = q;
  q.x = w * bx + x * bw + y * bz - z * by;
  q.y = w * by - x * bz + y * bw + z * bx;
  q.z = w * bz + x * by - y * bx + z * bw;
  q.w = w * bw - x * bx - y * by - z * bz;
  return normalizeQuat(q);
}

/** Post-multiply q by a local +Y rotation into `out` without mutating `q`. */
export function copyQuatRotatedLocalY(
  q: Readonly<UnitQuat>,
  angleRad: number,
  out: UnitQuat,
): UnitQuat {
  if (angleRad === 0) {
    out.x = q.x;
    out.y = q.y;
    out.z = q.z;
    out.w = q.w;
    return out;
  }
  const s = Math.sin(angleRad * 0.5);
  const c = Math.cos(angleRad * 0.5);
  const { x, y, z, w } = q;
  out.x = x * c - z * s;
  out.y = y * c + w * s;
  out.z = z * c + x * s;
  out.w = w * c - y * s;
  return normalizeQuat(out);
}

export function restoreTrack(out: UnitQuat, pose: Readonly<MotionPose>): number {
  // Retain the ground track, not any transient yaw from the old model's pedals.
  const track = pose.vx || pose.vz ? Math.atan2(-pose.vx, -pose.vz) : pose.yawRad;
  const hasQuat =
    pose.qx !== undefined &&
    pose.qy !== undefined &&
    pose.qz !== undefined &&
    pose.qw !== undefined;
  if (
    hasQuat &&
    (Math.abs(pose.pitchRad) >= Math.PI * 0.49 ||
      Math.abs(wrapAngleRad(pose.yawRad - track)) < 1e-12)
  ) {
    out.x = pose.qx!;
    out.y = pose.qy!;
    out.z = pose.qz!;
    out.w = pose.qw!;
    normalizeQuat(out);
  } else {
    setQuatFromEulerYXZ(out, track, pose.pitchRad, pose.bankRightRad);
  }
  return track;
}

// Track and telemetry share one 3D velocity through altitude capture,
// recoil and the transition back to manual pitch.
export function syncTrackVelocity(pose: MotionPose, yawRad: number, speedMps: number): void {
  pose.vy = clamp(pose.vy, -speedMps, speedMps);
  const horizontal = Math.sqrt(Math.max(0, speedMps ** 2 - pose.vy ** 2));
  pose.vx = -Math.sin(yawRad) * horizontal;
  pose.vz = -Math.cos(yawRad) * horizontal;
}
