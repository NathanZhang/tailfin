import { clamp, damp, wrapAngleRad } from '@engine/core/math';
import { Euler, MathUtils, Vector2, Vector3 } from 'three/webgpu';
import { CHASE_PAN_LIMIT, CHASE_ZOOM, type CameraProfile } from '@/config/camera-profiles';
import type { FlightView } from '@/contracts';

interface ChaseInput {
  profile: CameraProfile;
  camera: { aspect: number };
  dt: number;
  yawRad: number;
  pitchRad: number;
  bankRightRad: number;
}

const length = Math.hypot(5.6, 3.05, 14.2);
const bearing = Math.atan2(-5.6, 14.2);
const elevation = Math.asin(3.05 / length);
const pole = Math.PI / 2 - MathUtils.degToRad(1);
const lens = Math.tan(MathUtils.degToRad(23));
const homePitch = (profile: CameraProfile) =>
  clamp(elevation + (profile.exterior.chase.pitchOffset ?? 0), -0.35, 0.92);

export function createChaseOrbit(initial: CameraProfile) {
  let home = homePitch(initial);
  let yaw = 0,
    pitch = 0,
    zoom = 1;
  let heading = 0,
    bank = 0;
  let azimuth = 0,
    elevationRad = 0,
    scale = 1;
  const aim = new Vector3();
  const lead = new Vector3();
  const pan = new Vector2();
  const offset = new Vector2();
  const shift = new Vector3();
  let spansPerHeight = 1;
  const angles = new Euler(0, 0, 0, 'YXZ');
  function center() {
    yaw = pitch = 0;
    zoom = 1;
    pan.set(0, 0);
  }
  function update(input: ChaseInput, snap: boolean, eye: Vector3, target: Vector3) {
    const { dt, profile, camera, yawRad, pitchRad, bankRightRad } = input;
    const chase = profile.exterior.chase;
    const fit = Math.max(1, (chase.minAspect ?? 0) / Math.max(0.25, camera.aspect));
    heading = snap
      ? yawRad
      : wrapAngleRad(heading + wrapAngleRad(yawRad - heading) * -Math.expm1(-4.2 * dt));
    const followBank = Math.asin(Math.sin(bankRightRad));
    bank = snap ? followBank : damp(bank, followBank, 4.2, dt);

    const free = MathUtils.smoothstep(Math.hypot(yaw, pitch, Math.log(zoom) * 2), 0, 0.93);
    const follow = 1 - free;
    const tilt = pitchRad * (0.3 + 0.34 * MathUtils.smoothstep(Math.abs(pitchRad), 0.18, 0.68));
    angles.set(tilt * follow, heading + yaw, -bank * 0.26 * follow, 'YXZ');
    eye
      .setFromSphericalCoords(1, Math.PI / 2 - home, bearing + (chase.yawOffset ?? 0))
      .applyEuler(angles);
    const horizontal = Math.atan2(eye.x, eye.z);
    const vertical = clamp(Math.asin(clamp(eye.y, -1, 1)) + pitch, -pole, pole);
    const rate = free > 0 ? 29 : 12;
    if (snap) {
      azimuth = horizontal;
      elevationRad = vertical;
      scale = zoom;
    } else {
      azimuth = wrapAngleRad(
        azimuth + wrapAngleRad(horizontal - azimuth) * -Math.expm1(-rate * dt),
      );
      elevationRad = damp(elevationRad, vertical, rate, dt);
      scale = Math.exp(damp(Math.log(scale), Math.log(zoom), 19, dt));
    }
    const desired = length * chase.distance * fit * scale;
    const radius = Math.max(desired, profile.formationSpanM * 0.63);
    eye.setFromSphericalCoords(radius, Math.PI / 2 - elevationRad, azimuth);
    aim
      .set(0.8, -0.55, -5.2)
      .multiplyScalar(chase.lead * follow)
      .applyEuler(angles);
    lead.lerp(aim, snap ? 1 : -Math.expm1(-16 * dt));
    target.copy(lead).multiplyScalar(1 - MathUtils.smoothstep(Math.abs(elevationRad), 0.96, 1.4));

    spansPerHeight = (2 * lens * desired) / profile.formationSpanM;
    offset.lerp(pan, snap ? 1 : -Math.expm1(-29 * dt));
    if (offset.lengthSq() > 0) {
      const x = -offset.x * profile.formationSpanM;
      const y = offset.y * profile.formationSpanM;
      const side = Math.sin(azimuth),
        aft = Math.cos(azimuth);
      const rise = y * Math.sin(elevationRad);
      shift.set(x * aft - rise * side, y * Math.cos(elevationRad), -x * side - rise * aft);
      target.add(shift);
      eye.add(shift);
    }
    return MathUtils.radToDeg(2 * Math.atan((lens * desired) / radius));
  }
  return {
    update,
    center,
    reset(profile: CameraProfile) {
      home = homePitch(profile);
      center();
    },
    restore(view: FlightView, yawRad: number) {
      heading = yawRad;
      yaw = wrapAngleRad(view.yaw);
      pitch = clamp(view.pitch, -pole - home, pole - home);
      zoom = clamp(view.zoom, CHASE_ZOOM.min, CHASE_ZOOM.max);
      pan.set(view.pan?.x ?? 0, view.pan?.y ?? 0).clampScalar(-CHASE_PAN_LIMIT, CHASE_PAN_LIMIT);
    },
    view(): FlightView {
      return { yaw, pitch, zoom, ...(pan.lengthSq() > 0 && { pan: { x: pan.x, y: pan.y } }) };
    },
    orbit(dx: number, dy: number) {
      yaw = wrapAngleRad(yaw - dx * 0.0055);
      pitch = clamp(pitch + dy * 0.0048, -pole - home, pole - home);
    },
    pan(dx: number, dy: number) {
      pan.x = clamp(pan.x + dx * spansPerHeight, -CHASE_PAN_LIMIT, CHASE_PAN_LIMIT);
      pan.y = clamp(pan.y + dy * spansPerHeight, -CHASE_PAN_LIMIT, CHASE_PAN_LIMIT);
    },
    dolly(factor: number) {
      zoom = clamp(zoom * factor, CHASE_ZOOM.min, CHASE_ZOOM.max);
    },
  };
}
