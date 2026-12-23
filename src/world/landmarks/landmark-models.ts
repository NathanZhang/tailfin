import type { Point3 } from '../city/city-geometry';
import { architecture, BEACON, FLOODLIT, SEA_LEVEL } from './architecture';
import { eiffel, pyramid, harbourBridge } from './monuments';
import { goldenGate } from './golden-gate';
import { taipei101, petronas, financialCenter, jinMao, twoIfc } from '../city/skyline';
import { cnTower, spaceNeedle, singaporeFlyer, skytree } from './observatories';
import { marinaBaySands, tajMahal } from './landmark-architecture';
import { brooklynBridge, towerBridge } from './river-crossings';
import { empireState, willisTower } from './american-towers';
import type { Site } from './landmark-sites';

function worldTradeCenter() {
  const { box, ring, spire, face, finish } = architecture(-0.23, 0, 40, 1);
  box(0, 0, -8, 57, 61, 61, 0x73878d);
  const base = ring(0, 0, 57, 43.1, 4, Math.PI * 0.25);
  const top = ring(0, 0, 417, 34.8, 4, Math.PI * 0.5);
  for (let i = 0; i < 4; i++) {
    const next = (i + 1) % 4;
    face(base[i]!, top[i]!, base[next]!, undefined, 0x47748d);
    face(top[i]!, top[next]!, base[next]!, undefined, 0x628aa2);
    face(top[i]!, [0, 417, 0], top[next]!, undefined, 0xa4b4bb);
  }
  spire(0, 0, [
    [417, 20],
    [424, 19, 0x7a8f97],
    [429, 20, 0xc2cfe4, FLOODLIT],
    [432, 4, 0x6b818c],
    [518, 1.9, 0xadb4b9],
    [537, 1.2, 0xeed6cf],
    [541, 1.3, 0xff5143, FLOODLIT],
  ]);
  return finish();
}

function shanghaiTower() {
  const { between, finish } = architecture(0, 0, 63, -8);
  const levels = 120;
  const section = (t: number): Point3[] =>
    Array.from({ length: 24 }, (_, i) => {
      const a = (i * Math.PI) / 12;
      const r = (54 - 25 * t) * (1 + 0.128 * Math.cos(3 * a));
      const rot = a - 2.0944 * t;
      return [r * Math.cos(rot), 632 * t + (t === 1 ? Math.sin(a) * 6 - 6 : 0), r * Math.sin(rot)];
    });
  for (let i = 0; i < levels; i++) {
    const band = i % 13 === 12;
    between(
      section(i / levels),
      section((i + 1) / levels),
      band ? 0x324451 : i % 2 ? 0x3b596a : 0x456371,
      0,
      i === levels - 1,
    );
  }
  return finish();
}
function orientalPearl() {
  const { beam, spire, finish } = architecture();
  const pearl = (cy: number, r: number, color: number) => {
    const band = Array.from({ length: 13 }, (_, i) => {
      const a = ((i - 6) * Math.PI) / 12;
      return [
        cy + r * Math.sin(a),
        Math.max(0.8, r * Math.cos(a)),
        i === 6 ? 0x26324e : color,
        i === 6 ? 0 : FLOODLIT,
      ];
    });
    spire(0, 0, band, 16);
  };
  const metal = 0xbfc3bb;
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    const x = 9 * Math.cos(a),
      z = 9 * Math.sin(a);
    beam([x, -5, z], [x, 267, z], 8, metal);
    beam([x * 6, -5, z * 6], [x, 89, z], 9, metal);
  }
  pearl(91, 25, 0xc9506e);
  pearl(267, 22.5, 0x9f425a);
  for (let y = 127; y <= 228; y += 25) pearl(y, 6.6, 0xad496b);
  spire(0, 0, [
    [273, 7],
    [350, 4, metal],
    [382, 4, 0xa64652],
    [399, 2, metal],
    [420, 2, 0xb03543],
    [448, 1, metal],
    [468, 0.7, 0xff3438, FLOODLIT],
  ]);
  pearl(350, 9, 0xce6277);
  return finish();
}

function operaHouse() {
  const { box, face, finish } = architecture(0.19, SEA_LEVEL);
  box(0, 0, -4, 13, 109, 167, 0xab8263);
  box(0, 0, 13, 16, 106, 145, 0xc49c79);
  const sail = (x: number, z: number, width: number, length: number, h: number, sign: number) => {
    const point = (t: number, u: number): Point3 => {
      const arch = Math.sin(t * 1.22) / Math.sin(1.22);
      const curve = (1 - Math.cos(t * 1.22)) / (1 - Math.cos(1.22));
      return [
        x + width * u * (1 - 0.56 * t),
        16 + h * (arch * (1 - 0.68 * Math.abs(u) ** 1.62)),
        z + sign * length * (curve - 0.24 * u * u),
      ];
    };
    for (let i = 0; i < 8; i++) {
      for (let j = -6; j < 6; j++) {
        const a = point(i / 8, j / 6),
          b = point((i + 1) / 8, j / 6),
          c = point((i + 1) / 8, (j + 1) / 6),
          d = point(i / 8, (j + 1) / 6);
        if (sign > 0) face(a, b, c, d, 0xf5f0df);
        else face(d, c, b, a, 0xe0dfd4);
        if (i === 7) face(b, [b[0], 16, b[2]], [c[0], 16, c[2]], c, 0x3a5267);
        if (j === -6 || j === 5) {
          const [l, r] = j < 0 ? ([a, b] as const) : ([d, c] as const);
          face(l, r, [r[0], 16, r[2]], i ? [l[0], 16, l[2]] : undefined, 0xebe9d7);
        }
      }
    }
  };
  for (const s of [-1, 1]) {
    const x = 24 * s,
      t = s > 0 ? 0.8 : 1;
    sail(x, -32, 24, 35, 51 * t, -1);
    sail(x, 5, 24, 40, 45 * t, -1);
    sail(x, 28, 23, 35, 32 * t, -1);
    sail(x, 30, 22, 30, 26 * t, 1);
  }
  sail(0, 51, 16, 20, 19, 1);
  box(0, -77, 13, 14, 85, 2, 0xffc481, BEACON);
  return finish();
}

function burjKhalifa() {
  const { between, ring, spire, beam, finish } = architecture(-0.36, 0, -66, 35);
  const glass = 0x41647e,
    steel = 0xbcc6ce,
    band = 0x536e83;
  between(ring(0, 0, -12, 66, 18), ring(0, 0, 14, 66, 18), 0xa6a7a3);
  const heights = [79, 155, 232, 313, 391, 462, 532, 596, 651];
  for (let j = 0; j < 3; j++) {
    const a = (j * Math.PI * 2) / 3;
    const point = (x: number, y: number, z: number): Point3 => [
      x * Math.cos(a) - z * Math.sin(a),
      y,
      z * Math.cos(a) + x * Math.sin(a),
    ];
    let bottom = 9;
    for (let i = 0; i < heights.length; i++) {
      const top = heights[i]! + (j - 1) * (i < 2 ? 21 : 16);
      const w = 13.6 - i * 0.78,
        end = 57.4 - i * 6.62;
      const rim = (y: number, lip = 0): Point3[] => {
        const width = w + lip;
        const shape: Point3[] = [point(-4, y, -width), point(end * 0.7, y, -width)];
        for (let k = -4; k <= 4; k++) {
          const angle = (k * Math.PI) / 8;
          shape.push(
            point(end + Math.cos(angle) * width * 0.78, y, Math.sin(angle) * width * 0.77),
          );
        }
        shape.push(point(end * 0.7, y, width), point(-4, y, width));
        return shape;
      };
      between(rim(bottom), rim(top - 2), i % 2 ? glass : band);
      between(rim(top - 2, 0.55), rim(top, 0.55), steel, FLOODLIT);
      for (const side of [-1, 1]) {
        const z = side * (w + 0.15);
        beam(point(end * 0.67, bottom, z), point(end * 0.67, top, z), 1.12, steel);
        if (i < 7) beam(point(end * 0.34, bottom, z), point(end * 0.34, top, z), 0.85, 0xacb9be);
      }
      bottom = top;
    }
  }
  spire(0, 0, [
    [580, 11],
    [676, 10.5, band],
    [678, 11.1, steel, FLOODLIT],
    [713, 8.8, glass],
    [718, 7.8, steel],
    [742, 4.3, band],
    [764, 3, steel],
    [824, 1.2, steel],
    [828, 1.1, 0xff4b32, FLOODLIT],
  ]);
  return finish();
}

export const SITE_BUILDERS = {
  taipei: taipei101,
  petronas,
  finance: financialCenter,
  jinMao,
  ifc: twoIfc,
  taj: tajMahal,
  marina: marinaBaySands,
  flyer: singaporeFlyer,
  towerBridge,
  brooklyn: brooklynBridge,
  needle: spaceNeedle,
  skytree,
  cnTower,
  willis: willisTower,
  empire: empireState,
  burj: burjKhalifa,
  harbour: harbourBridge,
  gate: goldenGate,
  giA: () => pyramid(47, 30, 0),
  giB: () => pyramid(49, 30, 0),
  giC: () => pyramid(46, 28, 0),
  giiiA: () => pyramid(41, 22, 0),
  giiiB: () => pyramid(33, 18, 0),
  giiiC: () => pyramid(32, 16, 0),
  eiffel,
  oneWorld: worldTradeCenter,
  shanghai: shanghaiTower,
  pearl: orientalPearl,
  opera: operaHouse,
  khufu: () => pyramid(230, 139, 0),
  khafre: () => pyramid(215, 136, 24),
  menkaure: () => pyramid(105, 62, 0),
} satisfies Record<Site, () => ReturnType<typeof goldenGate>>;
