import { architecture, FLOODLIT } from './architecture';
import type { Point3 } from '../city/city-geometry';

const truss = 0xc9ced1,
  windowBand = 0x264657,
  beacon = 0xff3826,
  gilded = 0xfedea4;
const tau = Math.PI * 2;

export function spaceNeedle() {
  const { spire, beam, ring, between, finish } = architecture(-0.17, 0, 17, 25);
  const white = 0xe8e5dd;
  spire(0, 0, [
    [-5, 8],
    [8, 7.5, white],
    [10, 8.5, windowBand],
    [12, 5.4, white],
    [137, 4.4, windowBand],
    [144, 8, white],
  ]);
  for (let k = 0; k < 3; k++) {
    const a = (k * tau) / 3;
    const point = (y: number, r: number, w: number): Point3 => [
      r * Math.cos(a) - w * Math.sin(a),
      y,
      r * Math.sin(a) + w * Math.cos(a),
    ];
    for (const side of [-1, 1]) {
      const leg = (j: number) =>
        point(
          j * 9 - 3,
          6.5 + 0.0013 * (j * 9 - 84) ** 2,
          side * (1.4 + 0.024 * Math.abs(84 - j * 9)),
        );
      for (let j = 0; j < 16; j++) {
        beam(leg(j), leg(j + 1), 1.35, white, 1.65);
        if (j > 0 && j % 2 === 0) beam(leg(j), point(j * 9 - 3, 4, 0), 0.92, white);
      }
    }
    beam(point(-4, 4.6, 0), point(143, 4.6, 0), 1.6, white);
  }
  for (const h of [32, 98]) between(ring(0, 0, h, 9.5, 12), ring(0, 0, h + 1.4, 9.5, 12), white);
  spire(
    0,
    0,
    [
      [135, 7],
      [143, 20, white],
      [144, 22, truss],
      [146.8, 22.9, windowBand],
      [148.3, 23, white],
      [152, 18, truss],
      [154, 20, windowBand],
      [155, 21, gilded, FLOODLIT],
      [158, 13, white],
      [162, 8, white],
      [167, 7.5, windowBand],
      [169, 4, white],
      [182.5, 0.6, truss],
      [184.4, 0.65, beacon, FLOODLIT],
    ],
    36,
  );
  for (let i = 0; i < 24; i++) {
    const a = (i * tau) / 24;
    beam(
      [7 * Math.cos(a), 135, 7 * Math.sin(a)],
      [22 * Math.cos(a), 144, 22 * Math.sin(a)],
      0.6,
      truss,
    );
  }
  return finish();
}

export function skytree() {
  const { beam, spire, ring, finish } = architecture(-0.12, 0, -40, 15);
  const radius = (t: number) => 15 + 24 * (1 - t) ** 2.28;
  function section(j: number, k: number): Point3 {
    const t = j / 22,
      angle = (k * tau) / 12;
    const a = (Math.floor(k / 4) * tau) / 3;
    const s = (k % 4) / 4;
    const p = Math.min(1, t * 1.6);
    return [
      radius(t) *
        (p * Math.cos(angle) + (1 - p) * ((1 - s) * Math.cos(a) + s * Math.cos(a + tau / 3))),
      450 * t - 3 * (1 - t),
      radius(t) *
        (p * Math.sin(angle) + (1 - p) * ((1 - s) * Math.sin(a) + s * Math.sin(a + tau / 3))),
    ];
  }
  for (let j = 0; j < 22; j++)
    for (let k = 0; k < 12; k++) {
      const p = section(j, k);
      beam(p, section(j + 1, k), k % 4 === 0 ? 2.3 : 1.15, truss);
      beam(p, section(j, k + 1), 0.87, truss);
      beam(section(j, k + (j % 2)), section(j + 1, k + 1 - (j % 2)), 0.92, truss);
      if (j % 5 === 0 && k % 4 === 0) beam(p, section(j + 1, k), 0.97, 0x82d6ee, 2.62, FLOODLIT);
    }
  spire(
    0,
    0,
    [
      [-12, 9.2],
      [330, 8.5, 0x778695],
      [350, 8.5, truss],
      [458, 7.5, 0x718798],
    ],
    18,
  );
  spire(
    0,
    0,
    [
      [317, 16],
      [336, 30, truss],
      [340, 31, windowBand],
      [342, 31.5, truss],
      [345, 32, windowBand],
      [346, 32.5, gilded, FLOODLIT],
      [350, 33.7, windowBand],
      [352, 34, truss],
      [356, 17, truss],
    ],
    32,
  );
  spire(
    0,
    0,
    [
      [428, 14],
      [439, 21.8, truss],
      [447, 23, windowBand],
      [451, 23.8, 0x93cee5, FLOODLIT],
      [454, 20, truss],
      [456, 15, truss],
      [470, 13, 0x7a898e],
      [481, 9.6, truss],
      [495, 9, windowBand],
      [515, 8.7, truss],
      [527, 7.4, 0x8e9ca0],
      [558, 5.6, truss],
      [602, 3.7, truss],
      [625, 2.8, truss],
      [631, 2.1, 0x8598a6],
      [634, 1.9, beacon, FLOODLIT],
    ],
    24,
  );
  for (const y of [504, 526, 543, 563, 581, 600]) {
    const r = 10.1 - (y - 500) * 0.055;
    for (const p of ring(0, 0, y, r, 12)) beam(p, [p[0], y + 3, p[2]], 1.6, truss);
  }
  return finish();
}

export function cnTower() {
  const { beam, spire, finish } = architecture(0.17, 0, 20, 20);
  const stone = 0xbbb7ad;
  spire(
    0,
    0,
    [
      [-8, 16],
      [313, 8.7, stone],
      [379, 8.7, stone],
      [444, 6.21, stone],
    ],
    16,
  );
  for (let i = 0; i < 3; i++) {
    const a = (tau * i) / 3;
    const point = (y: number, r: number): Point3 => [r * Math.cos(a), y, r * Math.sin(a)];
    beam(point(-8, 15), point(315, 8.6), 10.2, stone);
    const c = a + Math.PI / 3;
    beam(
      [16 * Math.cos(c), 0, 16 * Math.sin(c)],
      [8.2 * Math.cos(c), 313, 8.2 * Math.sin(c)],
      3.4,
      windowBand,
    );
  }
  spire(
    0,
    0,
    [
      [313, 12],
      [329, 23, 0xadb6ba],
      [340, 26, truss],
      [343, 28, windowBand],
      [345, 28, 0xf95d46, FLOODLIT],
      [352, 28.2, windowBand],
      [354, 28.5, truss],
      [356, 24, truss],
      [363, 23, 0x677780],
      [369, 25, truss],
      [371, 12, truss],
    ],
    36,
  );
  spire(
    0,
    0,
    [
      [438, 6.8],
      [445, 11.6, truss],
      [448, 12.2, windowBand],
      [451, 12.6, 0xe57559, FLOODLIT],
      [455, 6.1, stone],
      [479, 5.8, truss],
      [501, 4.4, 0xce4e3f],
      [521, 3.7, truss],
      [536, 2.8, 0xce4e3f],
      [551, 1.4, truss],
      [553.33, 1.3, beacon, FLOODLIT],
    ],
    20,
  );
  return finish();
}

export function singaporeFlyer() {
  const { beam, box, finish } = architecture(0.59, 0, 0, 39);
  const hub = (z: number): Point3 => [0, 87.5, z];
  const rim = (i: number, z: number, r = 75): Point3 => [
    r * Math.cos((i * tau) / 112),
    87.5 + r * Math.sin((i * tau) / 112),
    z,
  ];
  beam(hub(-13), hub(13), 6, windowBand);
  for (const z of [-1, 1]) {
    for (const x of [-1, 1]) beam([x * 36, -3, z * 18], hub(z * 12), 3.14, truss);
    for (let j = 0; j < 112; j++) {
      beam(rim(j, 2 * z), rim(j + 1, 2 * z), 0.94, truss);
      if (j % 2 === 0) beam(hub(8 * z), rim(j, 2 * z), 0.17, truss);
    }
  }
  for (let i = 0; i < 28; i++) {
    const [x, y] = rim(i * 4, 0);
    box(x, 0, y - 1.88, y + 1.66, 3.9, 7.16, 0x38627b);
    box(x, 0, y + 1.66, y + 2.5, 3.94, 7.2, 0xaccde3, FLOODLIT);
  }
  return finish();
}
