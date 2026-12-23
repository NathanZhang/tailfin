import type { Vector3 } from 'three/webgpu';
import type { AtmosphereCloudsHandle } from '@/contracts';

export function sampleStormFlash(elapsed: number) {
  const id = Math.floor(elapsed / 11);
  const onset = 3.2 + 2.1 * Math.sin(id * 7.321);
  const age = elapsed - id * 11 - onset;
  if (age < -0.064 || age > 1.6) return { id, age, intensity: 0, channel: 0, soft: 0 };
  const t = Math.max(0, age);
  const leader = Math.max(0, 1 + age / 0.064);
  const rise = age < 0 ? 0 : Math.min(1, 0.59 + t * 43);
  const first = rise * Math.exp(-Math.max(0, t - 0.033) * 7.9);
  const returnAge = Math.abs(t - 0.148);
  const second = Math.exp(-returnAge * 19) * 0.425;
  const intensity = age < 0 ? 0.12 * leader ** 1.84 : Math.min(1, first + second);
  const channel =
    age < 0
      ? 0.102 * leader
      : Math.min(
          1,
          rise * Math.exp(-Math.max(0, t - 0.031) * 16) + Math.exp(-returnAge * 31) * 0.79,
        );
  const soft = 0.067 * Math.min(1, leader * 0.28) * Math.exp(-Math.max(0, t - 0.21) * 4.9);
  return { id, age, intensity, channel, soft };
}

export function aircraftLightTransmission(
  origin: Vector3,
  direction: Vector3,
  cloudTop: number,
  density: AtmosphereCloudsHandle['sampleCloudDensityCPU'],
  elapsed: number,
) {
  const reach = 36_000;
  const headroom = cloudTop + 160 - origin.y;
  if (headroom <= Math.min(0, direction.y * reach)) return 1;
  const distance = direction.y > 0 ? Math.min(reach, headroom / direction.y) : reach;
  let opticalDepth = 0;
  let start = 0;
  for (let i = 1; i <= 12; i++) {
    const end = distance * (i / 12) ** 2;
    const t = (start + end) * 0.5;
    opticalDepth +=
      (density(
        origin.x + t * direction.x,
        origin.y + t * direction.y + (t * t * (1 - direction.y ** 2)) / (2 * 6371000),
        origin.z + t * direction.z,
        elapsed,
      ) *
        (end - start)) /
      780;
    if (opticalDepth >= 4) break;
    start = end;
  }
  return 0.08 + 0.92 * Math.exp(-opticalDepth);
}
