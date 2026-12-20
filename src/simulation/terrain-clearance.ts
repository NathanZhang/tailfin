import { clamp } from './flight-atmosphere';
import type { MotionEnvironment, MotionPose } from './flight-model';

type Surface = MotionEnvironment['sampleElevation'];

// Look along the actual track. Fade in the longer probes so a ridge entering
// the look-ahead range doesn't instantly command its full climb gradient.
export function clearanceClimb(pose: MotionPose, surface: Surface, clearance: number) {
  const horizontal = Math.hypot(pose.vx, pose.vz);
  if (horizontal < 1) return 0;
  let slope = 0;
  // Sample by distance so a fast jet cannot skip a narrow crest between probes.
  const probes = Math.max(2, Math.ceil((horizontal * 2) / 10));
  for (let i = 1; i <= probes; i++) {
    const t = (i * 2) / probes;
    const rise = surface(pose.x + pose.vx * t, pose.z + pose.vz * t) + clearance - pose.y;
    const weight = Math.min(1, (2 - t) / 0.8);
    if (rise > 0) slope = Math.max(slope, (rise * weight) / (horizontal * t));
  }
  // Leave time for a smooth round-out instead of reaching the crest at full climb.
  slope *= 1.25;
  return slope / Math.hypot(1, slope);
}

// For an unexpected crest, rotate the remaining displacement towards up.
// Find the lowest safe point on the same travel sphere, so the ground cannot
// supply extra speed. This also lets the pilot slide along a level floor.
export function constrainTravel(
  pose: MotionPose,
  x: number,
  y: number,
  z: number,
  dt: number,
  surface: Surface,
  clearance: number,
  travelM?: number,
) {
  const dx = pose.x - x;
  const dz = pose.z - z;
  const run = Math.hypot(dx, dz);
  const length = travelM ?? Math.hypot(run, pose.y - y);
  const speed = Math.hypot(pose.vx, pose.vy, pose.vz);
  const ground = Math.max(0, surface(x, z));
  if (y <= ground) {
    // A replacement DEM can put the *starting* point underground. Recover
    // clearance there before resuming normal movement, even at zero airspeed.
    pose.y = ground + clearance;
    pose.x = x;
    pose.z = z;
    pose.vy = 0;
    return;
  }
  if (run < 1e-8) {
    pose.y = Math.min(y + length, Math.max(y, ground + clearance));
    pose.vy = Math.max(0, (pose.y - y) / dt);
    return;
  }
  const ux = dx / run;
  const uz = dz / run;
  let low = Math.max(-length, pose.y - y);
  let high = length;
  const remaining = (rise: number) => Math.sqrt(Math.max(0, length * length - rise * rise));
  for (let i = 0; i < 20; i++) {
    const rise = (low + high) * 0.5;
    const forward = remaining(rise);
    const floor = Math.max(0, surface(x + ux * forward, z + uz * forward)) + clearance;
    if (y + rise < floor) low = rise;
    else high = rise;
  }
  const forward = remaining(high);
  pose.x = x + ux * forward;
  pose.z = z + uz * forward;
  const floor = Math.max(0, surface(pose.x, pose.z)) + clearance;
  // A discontinuous edge has no exact intersection. Stay above the edge
  // instead of dropping to the much lower floor on its near side.
  pose.y = Math.abs(y + high - floor) < 1e-5 ? floor : y + high;
  pose.vy = clamp((pose.y - y) / dt, 0, speed);
  const horizontal = Math.sqrt(Math.max(0, speed * speed - pose.vy * pose.vy));
  pose.vx = ux * horizontal;
  pose.vz = uz * horizontal;
}
