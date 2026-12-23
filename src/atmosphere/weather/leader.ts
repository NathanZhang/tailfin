import { Vector3 } from 'three/webgpu';

export interface ChannelPoint {
  position: Vector3;
  energy: number;
  progress: number;
  depth: number;
}

export type Channel = ChannelPoint[];
export interface Discharge {
  center: Vector3;
  paths: Channel[];
  range: number;
}

function source(seed: number) {
  let value = (seed + 127193) >>> 0;
  return () => {
    value ^= value << 13;
    value ^= value >>> 17;
    value ^= value << 5;
    return (value >>> 0) / 4294967296;
  };
}

export function buildDischarge(
  id: number,
  aircraft: Vector3,
  fwdX: number,
  fwdZ: number,
  imc: boolean,
  base: number,
  top: number,
): Discharge {
  const random = source(id * 432139 + 61);
  const noise = () => random() * 2 - 1;
  const range = imc ? 385 + random() * 414 : 2360 + random() * 1810;
  const center = aircraft.clone();
  const lateral = [-0.056, 0.595, 0.35, -0.42, 0.74, 0.195][id % 6] ?? 0;
  center.x += range * (fwdX - fwdZ * lateral);
  center.z += range * (fwdZ + fwdX * lateral);
  center.y = Math.min(
    top - 160,
    Math.max(base + 200, aircraft.y + range * (0.066 + 0.08 * noise())),
  );
  const right = new Vector3(-fwdZ, 0, fwdX);
  const forward = new Vector3(fwdX, 0, fwdZ);
  function locate(x: number, y: number, z: number) {
    return new Vector3(0, y * range, 0)
      .addScaledVector(right, x * range)
      .addScaledVector(forward, z * range);
  }
  const side = id % 2 === 0 ? 1 : -1;
  const across = id % 3 === 2;
  const ground = !imc && aircraft.y < 6600 && id % 3 !== 2;
  const start = locate(
    side * (across ? 0.83 : 0.12 + 0.29 * random()),
    across ? 0.22 : 0.72 + 0.34 * random(),
    0.23 * noise(),
  );
  const tip = locate(
    -side * (across ? 0.84 : 0.12 + 0.46 * random()),
    across ? -0.16 : -0.76 - 0.36 * random(),
    0.36 * noise(),
  );
  start.y = Math.min(start.y, top + 240 - center.y);
  if (ground) tip.y = -center.y;
  else tip.y = Math.max(tip.y, base - 290 - center.y);
  const paths: Channel[] = [];
  function branch(anchors: Vector3[], energy: number, depth: number, phase: number, span: number) {
    const points = [anchors[0]!];
    function divide(a: Vector3, b: Vector3, n: number) {
      if (n === 0) {
        points.push(b);
        return;
      }
      const t = 0.5 + 0.124 * noise();
      const mid = a.clone().lerp(b, t);
      const amplitude = a.distanceTo(b) * (0.139 + 0.118 * random());
      mid.x += noise() * amplitude;
      mid.y += noise() * amplitude * 0.82;
      mid.z += noise() * amplitude;
      divide(a, mid, n - 1);
      divide(mid, b, n - 1);
    }
    for (let i = 1; i < anchors.length; i++)
      divide(anchors[i - 1]!, anchors[i]!, [8, 6, 4][depth]!);
    const path: Channel = points.map((position, i) => {
      const t = i / (points.length - 1);
      const envelope =
        depth === 0 ? Math.min(1, 0.16 + t * 9, ground ? 1 : 0.08 + (1 - t) * 7) : (1 - t) ** 0.84;
      return {
        position,
        energy: energy * envelope * (0.87 + 0.21 * random()),
        progress: phase + t * span,
        depth,
      };
    });
    paths.push(path);
    if (depth === 2) return;
    const count = depth ? 2 + Math.floor(random() * 3) : 17 + Math.floor(random() * 7);
    for (let i = 0; i < count; i++) {
      const u = 0.08 + (0.81 * (i + random())) / count;
      const ix = Math.floor(u * (path.length - 1));
      const node = path[ix]!;
      const v = node.position;
      const direction = path[ix + 1]!.position.clone().sub(v).normalize();
      const length = depth === 0 ? 0.049 + 0.49 * random() ** 2 : 0.016 + 0.058 * random();
      const variation = locate(
        (random() > 0.5 ? 1 : -1) * (0.63 + 0.29 * random()),
        noise() * 0.55 - 0.27,
        noise() * 0.45,
      );
      const end = v
        .clone()
        .addScaledVector(variation, length)
        .addScaledVector(direction, range * length * 0.51);
      const power = depth === 0 ? 0.243 + 0.54 * random() : 0.34 + 0.42 * random();
      branch([v, end], node.energy * power, depth + 1, node.progress, length * 0.72);
    }
  }
  const a = locate(side * (across ? 0.37 : 0.1), across ? 0.069 : 0.215, noise() * 0.079);
  const b = locate(-side * (across ? 0.22 : 0.048), -0.096 + noise() * 0.085, noise() * 0.072);
  branch([start, a, b, tip], 1, 0, 0, 1);
  return { center, paths, range };
}
