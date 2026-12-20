import { F35B_GEAR } from '@/config/flight-profiles';
import { clamp, DEG_TO_RAD } from './flight-atmosphere';
import type { MotionEnvironment, MotionPose } from './flight-model';

const { height, halfTrack, noseForward, mainAft } = F35B_GEAR;
const wheelbase = noseForward + mainAft;
const limit = Math.sin(30 * DEG_TO_RAD);

/** Fit the three tire contact patches to the ground in the aircraft's heading frame. */
export function gearContact(pose: MotionPose, sample: MotionEnvironment['sampleElevation']) {
  const sin = Math.sin(pose.yawRad);
  const cos = Math.cos(pose.yawRad);
  const center = sample(pose.x, pose.z);
  const ground = Number.isFinite(center) ? Math.max(0, center) : 0;
  if (pose.y - ground > 50) return { floor: ground + height, pitch: 0, bank: 0 };
  function elevation(right: number, aft: number) {
    const y = sample(pose.x + right * cos + aft * sin, pose.z - right * sin + aft * cos);
    return Number.isFinite(y) ? Math.max(0, y) : ground;
  }

  let pitch = 0;
  let bank = 0;
  let floor = 0;
  // Tilting the fuselage also moves the tires horizontally. Re-sample the
  // rotated footprint before solving the final origin height.
  for (let pass = 0; pass < 6; pass++) {
    const previousPitch = pitch;
    const previousBank = bank;
    const right = -height * Math.sin(bank);
    const aft = -height * Math.cos(bank) * Math.sin(pitch);
    const halfWidth = halfTrack * Math.cos(bank);
    const skew = halfTrack * Math.sin(bank) * Math.sin(pitch);
    const main = aft + mainAft * Math.cos(pitch);
    const leftY = elevation(right - halfWidth, main + skew);
    const rightY = elevation(right + halfWidth, main - skew);
    const noseY = elevation(right, aft - noseForward * Math.cos(pitch));
    const mainY = (leftY + rightY) * 0.5;
    pitch = Math.asin(clamp((noseY - mainY) / wheelbase, -limit, limit));
    bank = Math.asin(clamp((leftY - rightY) / (2 * halfTrack * Math.cos(pitch)), -limit, limit));
    const drop = height * Math.cos(pitch) * Math.cos(bank);
    const roll = halfTrack * Math.sin(bank) * Math.cos(pitch);
    floor =
      drop +
      Math.max(
        noseY - noseForward * Math.sin(pitch),
        Math.max(leftY - roll, rightY + roll) + mainAft * Math.sin(pitch),
      );
    if (Math.abs(previousPitch - pitch) + Math.abs(previousBank - bank) < 0.0001) break;
  }
  return { floor, pitch, bank };
}
