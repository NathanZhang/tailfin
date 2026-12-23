import type { DisposableBag } from '@engine/core/disposable';
import { createPaint } from '@engine/three/canvas-texture';
import { dial, label, stroke } from './jet-displays';

const ink = '#e5e3d4';
const keys = [
  ['NAV', 'FPL', 'DIR', 'POS', 'PERF', 'IDX'],
  ['A', 'B', 'C', 'D', 'E', 'F'],
  ['G', 'H', 'I', 'J', 'K', 'L'],
  ['M', 'N', 'O', 'P', 'Q', 'R'],
  ['S', 'T', 'U', 'V', 'W', 'X'],
  ['Y', 'Z', 'SP', '.', '/', 'CLR'],
  ['PREV', 'NEXT', '+', '−', 'DEL', 'ENT'],
];
const modes = [
  ['IN', 'IAS', 'SEL', 'AP', 'SEL', 'V/S', 'ALT'],
  ['HPA', 'MACH', 'HDG', 'FD', 'ARM', 'FPA', 'NAV'],
];

export function transportLegends(bag: DisposableBag) {
  const { ctx: c, texture } = createPaint(1024, 1024, bag);
  c.fillStyle = '#262a30';
  c.fillRect(0, 0, 1024, 1024);
  function screw(x: number, y: number) {
    dial(c, x, y, 7, '#090f15', 0, 2 * Math.PI, 4);
    dial(c, x, y, 6, '#b1adb0', 0.7, 3.2, 3);
    stroke(c, x - 5, y - 3, x + 5, y + 3, '#090f15', 3);
  }
  for (const [i, titles] of [
    ['BRT', 'SYM', 'CONT'],
    ['PANEL', 'FLOOD', 'CONSOLE'],
  ].entries()) {
    const start = i * 512;
    c.fillStyle = i ? '#30343a' : '#20252b';
    c.fillRect(start, 0, 512, 156);
    for (const x of [start + 18, start + 494]) for (const y of [16, 140]) screw(x, y);
    for (const [j, name] of titles.entries()) {
      const x = start + 256 + (j - 1) * (i ? 171 : 130);
      label(c, name, x, 18, ink, 21);
      for (let k = -5; k <= 5; k++) {
        const a = k * 0.419;
        const v = Math.sin(a),
          u = -Math.cos(a);
        const r = k % 5 ? 59 : 65;
        stroke(c, x + v * 51, 90 + u * 51, x + v * r, 90 + u * r, ink, 3);
      }
    }
  }
  for (const [j, row] of keys.entries())
    for (const [i, key] of row.entries()) {
      const x = i * 64;
      const y = 164 + j * 64;
      c.fillStyle = j === 0 ? '#646661' : '#343740';
      c.fillRect(x, y, 64, 64);
      label(c, key, x + 32, y + 32, ink, key.length > 2 ? 19 : 32);
    }
  for (const [j, row] of modes.entries())
    for (const [i, name] of row.entries()) {
      label(c, name, 429 + 90 * i, 192 + j * 56, ink, 26);
    }
  for (let i = 0; i < 4; i++) label(c, String(i + 1), 424 + i * 80, 336, ink, 66);
  for (const [i, name] of ['AIR', 'FUEL', 'ELEC', 'ICE', 'LTS'].entries()) {
    const x = 446 + i * 124;
    c.strokeStyle = '#c5c4bc';
    c.lineWidth = 2;
    c.strokeRect(x - 56, 392, 112, 199);
    label(c, name, x, 411, ink, 20);
    for (const d of [-1, 1]) {
      const u = x + d * 27;
      label(c, 'ON', u, 453, ink, 13);
      label(c, 'OFF', u, 540, ink, 13);
      dial(c, u, 492, 17, '#080d13', 0, 2 * Math.PI, 4);
      screw(x + d * 40, 575);
    }
  }
  return texture;
}
