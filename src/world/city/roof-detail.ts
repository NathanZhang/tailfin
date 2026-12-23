import type { CityBuilder, Point3 } from './city-geometry';

const paints: Record<string, number> = {
  beige: 0xddd3b3,
  white: 0xe5e5de,
  brown: 0x80553c,
  red: 0xa85846,
  silver: 0xcbd0d2,
  black: 0x25292b,
  blue: 0x527096,
  green: 0x55816e,
  gray: 0x868888,
  grey: 0x868888,
  orange: 0xc17e4b,
  yellow: 0xdcc788,
};

export function facadeStyle(colour: unknown, seed: number) {
  if (typeof colour !== 'string') return seed;
  const tag = colour.toLowerCase().trim();
  if (/^#[0-9a-f]{6}$/.test(tag)) return -(Number.parseInt(tag.slice(1), 16) + 1);
  return Object.hasOwn(paints, tag) ? -(paints[tag]! + 1) : seed;
}

export function roofSpace(flat: number[], x: number, z: number) {
  let inside = false,
    radius2 = Infinity,
    longest = 0,
    angle = 0;
  for (let i = 0; i < flat.length; i += 2) {
    const j = (i + 2) % flat.length;
    const ax = flat[i]! - x,
      az = flat[i + 1]! - z,
      bx = flat[j]! - x,
      bz = flat[j + 1]! - z;
    const dx = bx - ax,
      dz = bz - az;
    const len2 = dx * dx + dz * dz;
    if (len2 < 1e-4) continue;
    if (az > 0 !== bz > 0 && ax > (az * dx) / dz) inside = !inside;
    const t = Math.min(1, Math.max(0, -(ax * dx + az * dz) / len2));
    radius2 = Math.min(radius2, (ax + t * dx) ** 2 + (az + t * dz) ** 2);
    if (len2 > longest) {
      longest = len2;
      angle = Math.atan2(dz, dx);
    }
  }
  return { radius: inside ? Math.sqrt(radius2) : 0, angle };
}

export function addRoofPlant(
  mesh: CityBuilder,
  flat: number[],
  x: number,
  z: number,
  h: number,
  seed: number,
) {
  const { radius, angle } = roofSpace(flat, x, z);
  if (radius < 8.5) return;
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  const size = Math.min(radius - 1, 21);
  const point = (u: number, y: number, v: number): Point3 => [
    x + (u * cos - v * sin) * size,
    y,
    z + (u * sin + v * cos) * size,
  ];
  function unit(u: number, v: number, w: number, d: number, rise: number, tint: number) {
    const face = (y: number) => [
      point(u - w, y, v - d),
      point(u + w, y, v - d),
      point(u + w, y, v + d),
      point(u - w, y, v + d),
    ];
    const base = face(h - 0.24),
      top = face(h + rise);
    mesh.quad(top[3]!, top[2]!, top[1]!, top[0]!, [0, 1, 0], x, z, h, tint);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const a = angle + ((i - 1) * Math.PI) / 2;
      mesh.quad(base[i]!, top[i]!, top[j]!, base[j]!, [Math.cos(a), 0, Math.sin(a)], x, z, h, tint);
    }
  }
  unit(-0.07, 0, 0.28 + seed * 0.25, 0.26, 2.4 + seed * 2.4, -0x8e9394);
  if (seed > 0.32) {
    const side = seed > 0.7 ? 1 : -1;
    for (const u of [-0.39, 0.04, 0.47]) unit(u, 0.52 * side, 0.168, 0.118, 1.55, -0xceccc4);
  }
}
