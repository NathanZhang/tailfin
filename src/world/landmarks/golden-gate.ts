import { architecture, BEACON, SEA_LEVEL } from './architecture';
import type { Point3 } from '../city/city-geometry';
import { BRIDGES, gateSection, HALF_SUSPENSION } from './landmark-sites';

const VERMILION = 0xc7472f;
const CABLE = 0xdd6142;
const CONCRETE = 0xa99a83;
const HALF_MAIN = 640;

export function goldenGate() {
  const { face, beam, box, finish } = architecture(BRIDGES.gate.angle, SEA_LEVEL);
  const half = BRIDGES.gate.span / 2;
  for (let i = -75; i < 73; i++) {
    const a = (i * half) / 72,
      b = ((i + 1) * half) / 72;
    const ribbon = (x0: number, y0: number, x1: number, y1: number, color: number) =>
      face(
        gateSection(a, x0, y0),
        gateSection(b, x0, y0),
        gateSection(b, x1, y1),
        gateSection(a, x1, y1),
        color,
      );
    ribbon(-9.6, 0, 9.6, 0, 0x595755);
    ribbon(-0.19, 0.1, 0.19, 0.1, 0xe1b259);
    for (const x of [-6.4, -3.2, 3.2, 6.4]) {
      const tip = a + (b - a) * 0.38;
      face(
        gateSection(a, x - 0.09, 0.05),
        gateSection(tip, x - 0.09, 0.05),
        gateSection(tip, x + 0.09, 0.05),
        gateSection(a, x + 0.09, 0.05),
        0xd9d8d1,
      );
    }
    ribbon(13.5, -1.4, -13.5, -1.4, 0x713321);
    for (const side of [-1, 1]) {
      const x = 13.5 * side;
      ribbon(9.6 * side, 0, x, 0.24, 0xb69c87);
      ribbon(x, -1.4, x, 1.65, VERMILION);
      beam(gateSection(a, x, -8.8), gateSection(b, x, -8.8), 1.1, VERMILION);
      const diagonal = i % 2 ? -8.8 : -1.1;
      beam(gateSection(a, x, diagonal), gateSection(b, x, -9.9 - diagonal), 0.94, VERMILION);
      beam(gateSection(a, x, -8.8), gateSection(a, x, 0.15), 0.82, VERMILION);
      if (i % 3 === 0) {
        const [px, py, pz] = gateSection(a, x, 0);
        box(px, pz, py, py + 4.2, 0.35, 0.35, VERMILION);
        box(px, pz, py + 4.2, py + 5.1, 1.3, 1.4, 0xffcf91, BEACON);
      }
    }
  }
  for (const side of [-1, 1]) {
    const z = side * HALF_MAIN;
    box(0, z, -15, 15, 61, 37, 0x938d83);
    for (const x of [-15, 15]) {
      box(x, z, 10, 75, 8, 15, VERMILION);
      box(x, z, 75, 226.6, 6, 10, VERMILION);
      box(x, z, 226, 229, 3, 4, 0xfe3a1b, BEACON);
    }
    for (const y of [24, 49, 66, 102, 131, 163, 193, 222])
      box(0, z, y - 2.6, y + 2.6, 30, 6, VERMILION);

    const end = side * HALF_SUSPENSION;
    const h = gateSection(end, 0, 0)[1];
    box(0, end, -7, h - 2, 35, 19, CONCRETE);
    for (const x of [-15.6, 15.6]) {
      box(x, end, h - 6, h + 11, 4, 17, CONCRETE);
      box(x, end, h + 11, h + 13, 4.6, 18, 0xcbb89d);
    }
    for (const x of [-13.6, 13.6]) {
      const cable = (d: number): Point3 => [
        x,
        d <= HALF_MAIN
          ? 87 + 139 * (d / HALF_MAIN) ** 2
          : h + 9 + (217 - h) * ((HALF_SUSPENSION - d) / 343) ** 1.73,
        side * d,
      ];
      for (let j = 0; j < 52; j++) {
        const a = j < 34 ? (j * 640) / 34 : 640 + ((j - 34) * 343) / 18;
        const b = j < 34 ? ((j + 1) * 640) / 34 : 640 + ((j - 33) * 343) / 18;
        beam(cable(a), cable(b), 1.03, CABLE);
        if (j !== 34 && (j > 0 || side > 0))
          beam(gateSection(a * side, x, 0), cable(a), 0.36, VERMILION);
      }
    }
    const spans =
      side < 0 ? [1030, 1080, 1132, 1185, 1238, 1291, 1344, 1377] : [1187, 1240, 1293, 1335];
    for (const d of spans) {
      const at = (x: number, y: number): Point3 => gateSection(side * d, x, y);
      const base = side < 0 ? -61 : -67;
      for (const x of [-11, 11]) {
        beam(at(x, base), at(x, -7), 2.4, VERMILION, 4);
        beam(at(x, base), at(-x, -7), 1.2, VERMILION);
      }
      beam(at(-14, -8), at(14, -8), 3, VERMILION, 7);
    }
  }
  box(0, 1133, -2, 50, 30, 97, CONCRETE);
  box(0, 1133, 49, 52, 34, 101, 0xb5aa97);
  box(0, 1081, -3, 61, 35, 13, CONCRETE);
  for (const x of [-15, 15]) {
    for (let i = 0; i < 7; i++) {
      box(x, 1093 + i * 14, -2, 49, 2.4, 2.6, 0xb4a894);
      box(x, 1093 + i * 14, 47, 52.5, 3.6, 4, 0xbeb29e);
    }
  }
  for (const x of [-11.6, 11.6]) {
    const arch = (i: number): Point3 => [x, 55 - 31 * ((i - 8) / 8) ** 2, 983 + (98 * i) / 16];
    for (let i = 0; i < 16; i++) {
      const a = arch(i);
      beam(a, arch(i + 1), 2.4, VERMILION);
      if (i % 2 === 0) beam(a, gateSection(a[2], x, -7), 1.2, VERMILION);
    }
  }
  return finish();
}
