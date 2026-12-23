import { architecture, FLOODLIT } from './architecture';
import type { Point3 } from '../city/city-geometry';

export function marinaBaySands() {
  const { beam, box, between, finish } = architecture(0.415, 0, -12, 16);
  const cream = 0xdcd9ca,
    glass = 0x3a6075,
    deck = 0x907b65;
  const centre = (z: number) => 24 - 0.0008 * (z + 2) ** 2;
  for (let wing = -1; wing <= 1; wing++) {
    const z = wing * 91 + 28;
    const front = centre(z) - 17;
    const angle = 0.0016 * (z + 2);
    function point(x: number, y: number, d: number): Point3 {
      return [
        front + x * Math.cos(angle) - d * Math.sin(angle),
        y,
        z + d * Math.cos(angle) + x * Math.sin(angle),
      ];
    }
    for (let side = 0; side < 2; side++) {
      const offset = (t: number) =>
        side === 0 ? 0 : 17 + (14 + wing * 5) * (1 - Math.min(1, t * 1.94)) ** 2;
      const section = (j: number): Point3[] => {
        const t = j / 56;
        const left = offset(t);
        const y = -9 + 202 * t;
        return [
          point(left, y, -32),
          point(left + 17, y, -32),
          point(left + 17, y, 32),
          point(left, y, 32),
        ];
      };
      for (let j = 0; j < 56; j++) {
        const a = section(j),
          b = section(j + 1);
        between(a, b, side ? 0x54757e : glass, 0, j === 55);
        if (j % 4 === 0) {
          for (const k of [0, 1, 2, 3]) beam(a[k]!, section(j + 4)[k]!, 1.9, cream);
        }
        beam(b[side ? 1 : 0]!, b[side ? 2 : 3]!, 0.86, cream);
      }
      for (const end of [-1, 1]) {
        for (let j = 0; j < 14; j++) {
          const a = section(j * 4),
            b = section(j * 4 + 4);
          const k = end > 0 ? 2 : 0;
          const mid = (x: Point3, y: Point3): Point3 => [
            (x[0] + y[0]) / 2,
            x[1],
            (x[2] + y[2]) / 2,
          ];
          beam(mid(a[k]!, a[k + 1]!), mid(b[k]!, b[k + 1]!), 14.3, cream, 1.4);
        }
      }
    }
  }
  const width = (z: number) => Math.min(20, 4 + Math.sqrt(Math.max(0, 175 - Math.abs(z))) * 2.69);
  function rim(z: number, lo: number, hi: number, k: number): Point3[] {
    const x = centre(z),
      w = width(z) * k;
    return [
      [x - w, lo, z],
      [x - w, hi, z],
      [x + w, hi, z],
      [x + w, lo, z],
    ];
  }
  for (let i = 0; i < 43; i++) {
    const a = i * 8 - 174,
      b = a + 8;
    const y = (z: number) => 193 + Math.max(0, -109 - z) * 0.14;
    between(rim(a, y(a), 206, 1), rim(b, y(b), 206, 1), cream, 0, i === 0 || i === 42);
    between(rim(a, 206, 207, 0.96), rim(b, 206, 207, 0.96), deck);
    if (a >= -78 && a < 72) {
      const x = centre(a);
      box(x - 12, a + 4, 207, 207.48, 9.8, 8.13, 0x1898a9);
      beam([centre(a) - 17, 207, a], [centre(b) - 17, 207, b], 0.67, 0xaef3fa, 0.8, FLOODLIT);
    }
    if (a > -109 && a < 138) {
      box(centre(a) + 10, a + 4, 207, 208.4, 11, 8.1, 0x3c5a36);
      if (i % 3 === 0) box(centre(a) + 2, a, 207, 210, 6, 9, cream);
    }
  }
  for (const z of [-75, 28, 117]) box(centre(z) + 7, z, 207, 213, 9, 19, 0xaaa497);
  return finish();
}

export function tajMahal() {
  const { spire, between, box, beam, finish } = architecture(-0.029, 0, 0, 64);
  const white = 0xf5ecdd,
    shade = 0xccbdaa,
    arch = 0x614f43,
    finial = 0xc19042;
  const plinth = 6;
  box(0, 0, -9, 5.7, 95, 95, shade);
  box(0, 0, 5.7, plinth, 96, 96, white);
  const base = (y: number): Point3[] => [
    [-16, y, -28.5],
    [16, y, -28.5],
    [28.5, y, -16],
    [28.5, y, 16],
    [16, y, 28.5],
    [-16, y, 28.5],
    [-28.5, y, 16],
    [-28.5, y, -16],
  ];
  between(base(plinth), base(31), white);
  const dome = (x: number, z: number, y: number, r: number) => {
    spire(
      x,
      z,
      [
        [y, r * 0.75],
        [y + 0.14 * r, r * 0.82, shade],
        [y + 0.28 * r, r * 0.98, white],
        [y + 0.56 * r, r, white],
        [y + 0.83 * r, r * 0.92, white],
        [y + 1.07 * r, r * 0.77, white],
        [y + 1.26 * r, r * 0.54, white],
        [y + 1.52 * r, r * 0.19, white],
        [y + 1.57 * r, r * 0.12, shade],
        [y + 1.66 * r, r * 0.13, finial],
        [y + 1.73 * r, r * 0.07, finial],
        [y + 2 * r, Math.max(0.1, r * 0.02), finial],
      ],
      24,
    );
  };
  spire(
    0,
    0,
    [
      [31, 13.4],
      [39, 13.4, white],
      [40, 13.65, shade],
      [41, 13.5, white],
    ],
    32,
  );
  dome(0, 0, 41, 16);
  for (const i of [-1, 1])
    for (const j of [-1, 1]) {
      const x = i * 47.5,
        z = j * 47.5;
      spire(x, z, [
        [-5, 4],
        [6, 4.1, white],
        [18.6, 3.3, white],
        [19, 3.96, shade],
        [19.7, 3.96, white],
        [20, 3.2, white],
        [31.4, 2.8, white],
        [31.9, 3.27, shade],
        [32.4, 3.27, white],
        [33, 2.64, white],
        [41, 2.14, white],
        [42, 2.85, shade],
        [42.8, 2.85, white],
        [43, 2.5, white],
        [45, 2.3, arch],
      ]);
      dome(x, z, 45, 2.46);
      const a = i * 16.5,
        b = j * 16.5;
      spire(a, b, [
        [31, 4.99],
        [33, 4.85, white],
        [38, 4.4, arch],
        [39, 5.2, white],
      ]);
      for (let k = 0; k < 8; k++) {
        const dx = a + 4.41 * Math.cos((k * Math.PI) / 4),
          dz = b + 4.41 * Math.sin((k * Math.PI) / 4);
        box(dx, dz, 33, 38.5, 0.97, 0.97, white);
      }
      dome(a, b, 39, 5.3);
      for (const [xx, zz] of [
        [i * 27.8, j * 15.6],
        [i * 15.6, j * 27.8],
      ] as const)
        spire(
          xx,
          zz,
          [
            [6, 1.2],
            [36, 1.05, shade],
            [37, 1.32, white],
            [39, 0.19, finial],
          ],
          8,
        );
    }
  for (let i = 0; i < 4; i++) {
    const ca = Math.round(Math.cos((i * Math.PI) / 2)),
      sa = Math.round(Math.sin((i * Math.PI) / 2));
    const point = (x: number, y: number, d: number): Point3 => [
      ca * x - sa * d,
      y,
      sa * x + ca * d,
    ];
    const facade = (x: number, w: number, y: number, h: number, d: number, paint: number) => {
      const [a, , b] = point(x, y, d);
      box(a, b, y, y + h, i % 2 === 0 ? w : 0.74, i % 2 === 0 ? 0.74 : w, paint);
    };
    facade(0, 19.5, 6, 31, 29, white);
    function archway(x: number, w: number, y: number, h: number, d: number) {
      facade(x, w, y, h * 0.69, d, arch);
      for (let k = 0; k < 10; k++) {
        const scale = Math.sqrt(1 - (k / 10) ** 1.4);
        facade(x, w * scale, y + h * (0.69 + 0.031 * k), h * 0.031, d, arch);
      }
    }
    archway(0, 14, 6, 26, 29.55);
    for (const s of [-1, 1]) {
      for (const y of [6, 18.5]) archway(s * 13, 4.7, y, 10.8, 28.6);
      beam(point(s * 9.28, 6, 29.5), point(s * 9.28, 39, 29.5), 1.13, shade);
      const [x, , z] = point(s * 9.28, 39, 29.5);
      dome(x, z, 39, 0.94);
    }
  }
  return finish();
}
