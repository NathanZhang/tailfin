import { architecture, FLOODLIT, type Structure } from '../landmarks/architecture';
import type { Point3 } from './city-geometry';

const aluminium = 0xb6c3c9;
const redLight = 0xff4535;

function bevel(y: number, w: number, d: number, c: number, x = 0): Point3[] {
  return [
    [x - w + c, y, -d],
    [x + w - c, y, -d],
    [x + w, y, -d + c],
    [x + w, y, d - c],
    [x + w - c, y, d],
    [x - w + c, y, d],
    [x - w, y, d - c],
    [x - w, y, -d + c],
  ];
}

function uprights(s: Structure, a: Point3[], b: Point3[], w: number, paint: number) {
  for (let i = 0; i < a.length; i++) s.beam(a[i]!, b[i]!, w, paint);
}

export function taipei101() {
  const s = architecture(0.037, 0, 40, -20);
  const { between, box, spire, finish } = s;
  const glass = 0x28645f,
    edge = 0x649695,
    trim = 0x89b3af;
  const floors = (low: number, high: number, a: number, b: number, n: number) => {
    const section = (i: number) => {
      const r = a + ((b - a) * i) / n;
      return bevel(low + ((high - low) * i) / n, r, r, r * 0.14);
    };
    for (let i = 0; i < n; i++) {
      between(section(i), section(i + 1), i % 2 ? 0x336b69 : glass, 0, i === n - 1);
    }
    uprights(s, section(0), section(n), 1.45, edge);
  };
  floors(-12, 92, 33, 24, 20);
  for (let i = 0; i < 8; i++) {
    const h = 92 + i * 37.25;
    const w = 27.3 - i * 0.19;
    floors(h, h + 34, 21.2, w, 8);
    between(bevel(h + 34, w, w, 4), bevel(h + 35.4, w + 0.85, w + 0.85, 3.6), trim);
    between(bevel(h + 35.4, w, w, 3.6), bevel(h + 37.25, 21.2, 21.2, 3.4), 0x223e40);
    for (const x of [-1, 1])
      for (const z of [-1, 1]) {
        s.beam([x * (w - 3), h + 30, z * (w - 3)], [x * w, h + 39, z * w], 2.3, edge);
        if (!i) box(x * 23.3, z * 23.3, 77, 102, 4.1, 4.1, 0xa78956);
      }
  }
  floors(390, 436, 10, 12, 9);
  box(0, 0, 436, 439, 25, 25, 0xf4d296, FLOODLIT);
  box(0, 0, 439, 449, 15, 15, edge);
  spire(0, 0, [
    [449, 6],
    [461, 5, trim],
    [490, 1.8, edge],
    [506, 1.1, aluminium],
    [508, 0.95, redLight, FLOODLIT],
  ]);
  return finish();
}

export function petronas() {
  const s = architecture(-0.709, 0, -15, -56);
  const { between, box, beam, spire, finish } = s;
  const steel = 0xb9c6c9,
    glass = 0x446174;
  const terraces = [
    [-10, 32],
    [225, 32],
    [228, 29],
    [269, 29],
    [272, 25],
    [311, 25],
    [315, 21],
    [341, 21],
    [344, 18],
    [370, 18],
    [373, 15],
    [386, 15],
    [390, 13],
    [397, 13],
    [402, 11],
    [411, 9],
  ] as const;
  for (const sign of [-1, 1]) {
    const x = sign * 53.4;
    function profile(y: number, r: number) {
      return Array.from({ length: 48 }, (_, i): Point3 => {
        const angle = (Math.PI * i) / 24;
        const rad = r * [1, 0.915, 0.891, 0.936, 0.891, 0.915][i % 6]!;
        return [x + Math.cos(angle) * rad, y, Math.sin(angle) * rad];
      });
    }
    for (let i = 1; i < terraces.length; i++) {
      const [y0, a] = terraces[i - 1]!,
        [y1, b] = terraces[i]!;
      const courses = Math.max(1, Math.round((y1 - y0) / 8.5));
      const level = (j: number) =>
        profile(y0 + ((y1 - y0) * j) / courses, a + ((b - a) * j) / courses);
      for (let j = 0; j < courses; j++) {
        const lo = level(j);
        const hi = level(j + 1);
        if (courses === 1) between(lo, hi, steel, i > 9 ? FLOODLIT : 0, false);
        else {
          const top = profile(hi[0]![1] - 1.28, a);
          between(lo, top, glass, 0, false);
          between(top, hi, 0x9eafb8, 0, false);
        }
      }
      const at = (y: number, r: number) => s.ring(x, 0, y, r, 8);
      uprights(s, at(y0, a), at(y1, b), 1.19, steel);
    }
    const centre = sign * 83;
    spire(
      centre,
      6,
      [
        [-12, 14],
        [190, 14, glass],
        [194, 13, steel],
        [228, 12, glass],
        [233, 11, steel],
        [254, 10, glass],
        [255, 10, steel],
      ],
      16,
    );
    spire(
      x,
      0,
      [
        [410, 9],
        [416, 7, steel],
        [421, 5, aluminium, FLOODLIT],
        [429, 3.4, glass],
        [432, 4.1, steel],
        [439, 1.7, aluminium, FLOODLIT],
        [450, 1.1, steel],
        [451.9, 0.9, redLight, FLOODLIT],
      ],
      16,
    );
    for (const z of [-3, 3]) beam([x * 0.56, 125, z], [sign * 1.2, 169, z], 1.75, steel);
  }
  box(0, 0, 168, 178, 59, 9.6, 0x334e5e);
  for (const h of [168, 173, 178]) box(0, 0, h, h + 1.23, 60, 10.5, aluminium);
  return finish();
}

export function financialCenter() {
  const { box, beam, between, finish } = architecture(-0.884, 0, 0, 52);
  const blue = 0x315574;
  const profile = (y: number, depth: number) => bevel(y, 42.5, depth, Math.min(depth - 0.35, 38));
  const levels = [
    [-10, 42.5],
    [60, 42.5],
    [125, 40],
    [205, 34],
    [294, 25],
    [358, 18],
    [413, 12],
    [438, 10],
  ] as const;
  for (let i = 1; i < levels.length; i++) {
    const [h0, w0] = levels[i - 1]!,
      [h1, w1] = levels[i]!;
    const start = profile(h0, w0),
      end = profile(h1, w1);
    between(start, end, i % 2 ? blue : 0x3a607c, 0, i === levels.length - 1);
    for (let j = 0; j < 8; j++) {
      beam(start[j]!, end[j]!, 0.96, 0x95acbb);
      beam(end[j]!, end[(j + 1) % 8]!, 1.24, 0x657885);
    }
  }
  for (const sign of [-1, 1]) {
    const bottom = bevel(438, 9.6, 9.96, 3, sign * 32.9);
    const top = bevel(478, 5.1, 6.35, 2.8, sign * 37.4);
    between(bottom, top, blue);
    beam([sign * 23.3, 438, 0], [sign * 32.3, 478, 0], 1.5, aluminium, 12.3);
  }
  between(bevel(478, 42.5, 6.35, 2), bevel(492, 42.5, 5.4, 2), 0x527189);
  box(0, 0, 490.4, 492, 82, 11.4, 0xa8d5f6, FLOODLIT);
  return finish();
}

export function jinMao() {
  const s = architecture(-0.1, 0, 49, -26);
  const { between, beam, box, spire, finish } = s;
  const tiers = [-10, 68, 127, 178, 221, 255, 284, 308, 327, 342, 355, 367, 378, 389];
  for (let i = 1; i < tiers.length; i++) {
    const y0 = tiers[i - 1]!,
      y1 = tiers[i]!;
    const w = 28.5 - i * 1.32;
    const bottom = bevel(y0, w, w, w * 0.35);
    const rim = bevel(y1 - 2, w, w, w * 0.35);
    between(bottom, rim, 0x506575);
    between(rim, bevel(y1, w + 0.82, w + 0.82, w * 0.38), aluminium, i > 9 ? FLOODLIT : 0);
    uprights(s, bottom, rim, 1.7, aluminium);
    for (const d of [-1, 1]) {
      box(w * d, 0, y0, y1, 2.1, w * 0.54, 0x9eacb2);
      box(0, w * d, y0, y1, w * 0.54, 2.1, 0x9eacb2);
      for (const side of [-1, 1])
        beam(
          [side * w * 0.61, y1 - 5.5, w * d],
          [side * w * 0.74, y1 + 0.8, w * d],
          1.7,
          aluminium,
        );
    }
  }
  spire(0, 0, [
    [389, 12],
    [403, 6, 0xb9a687, FLOODLIT],
    [407, 5, aluminium],
    [419, 1.3, aluminium],
    [420.5, 1.3, redLight, FLOODLIT],
  ]);
  return finish();
}

export function twoIfc() {
  const s = architecture(0.387, 0, -22, 49);
  const { beam, between, finish } = s;
  const section = (y: number, w: number) => bevel(y, w, w * 1.08, 0.44 * w);
  const levels = [
    [-10, 30],
    [237, 30],
    [310, 29.3],
    [370, 27],
    [389, 24],
    [400, 19.5],
    [406, 14.6],
  ] as const;
  for (let i = 1; i < levels.length; i++) {
    const [y0, w0] = levels[i - 1]!,
      [y1, w1] = levels[i]!;
    const base = section(y0, w0),
      top = section(y1, w1);
    between(base, top, 0x416276);
    uprights(s, base, top, 1.15, 0x9fb8c7);
    for (let k = 0; k < 8; k++) {
      const a = top[k]!,
        b = top[(k + 1) % 8]!;
      beam(a, b, 1.14, aluminium);
    }
  }
  for (let i = 0; i < 8; i++) {
    const a = Math.PI * i * 0.25;
    const point = (h: number, w: number): Point3 => [w * Math.cos(a), h, w * Math.sin(a)];
    beam(point(361, 29.5), point(415.8, 18.5), 2.5, 0xe0f0ff, 2.3, FLOODLIT);
  }
  return finish();
}
