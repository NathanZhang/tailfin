import type { FlightTelemetry } from '@/contracts';
import {
  black,
  white,
  cyan,
  green,
  amber,
  edge,
  rad,
  text,
  box,
  pointer,
  tick,
  path,
  bearing,
  value,
  type Context,
} from './fighter-symbols';
import { stroke } from './jet-displays';

// Move the ladder normal to the banked horizon. Both screens have square texels.
function horizon(c: Context, f: FlightTelemetry, x: number, centerY: number, w: number, h: number) {
  c.save();
  c.translate(x, centerY);
  c.beginPath();
  c.rect(-w / 2, -h / 2, w, h);
  c.clip();
  if (!Number.isFinite(f.rollDeg) || !Number.isFinite(f.pitchDeg)) {
    for (const sign of [-1, 1])
      stroke(c, -w / 2, (sign * h) / 2, w / 2, (-sign * h) / 2, '#ff3a21', 5);
    c.fillStyle = black;
    c.fillRect(-50, -23, 100, 46);
    text(c, 'ATT', 0, 0, amber, 23);
    c.restore();
    return;
  }
  const bank = -f.rollDeg * rad;
  c.save();
  c.rotate(bank);
  const scale = 6;
  c.translate(0, f.pitchDeg * scale);
  const sky = c.createLinearGradient(0, -180, 0, 180);
  sky.addColorStop(0, '#153580');
  sky.addColorStop(0.499, '#1472c9');
  sky.addColorStop(0.5, '#a05a22');
  sky.addColorStop(1, '#542c0e');
  c.fillStyle = sky;
  c.fillRect(-300, -900, 600, 1800);
  stroke(c, -300, 0, 300, 0, white, 2.6);
  for (let k = -90; k <= 90; k += 5) {
    if (k === 0 || Math.abs(k - f.pitchDeg) > 42) continue;
    const y = -k * scale;
    if (k % 10) {
      stroke(c, -15, y, 15, y, white, 1.9);
      continue;
    }
    for (const sign of [-1, 1]) {
      if (k < 0) c.setLineDash([8, 4]);
      path(c, white, 2, sign * 11, y, sign * 58, y, sign * 58, y + Math.sign(k) * 7);
      c.setLineDash([]);
      const labelX = sign * 79 * Math.cos(bank) - y * Math.sin(bank);
      const labelY = sign * 79 * Math.sin(bank) + y * Math.cos(bank);
      if (Math.abs(labelX) < w / 2 - 16 && Math.abs(labelY) < h / 2 - 16)
        text(c, String(Math.abs(k)), sign * 79, y, white, 14);
    }
  }
  c.restore();
  const r = h / 2 - 25;
  for (const mark of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60])
    tick(c, 0, 0, mark * rad, r, r + (mark % 30 ? 7 : 13), white, 2.6);
  c.save();
  c.rotate(bank);
  pointer(c, 0, -r + 2, 14, white);
  c.restore();
  // Fixed waterline, outlined so it remains visible against the zero-pitch line.
  for (const [ink, width] of [
    [black, 7],
    [white, 3.1],
  ] as const) {
    path(c, ink, width, -77, 0, -40, 0, -31, -9, -15, 7, 0, -8, 15, 7, 31, -9, 40, 0, 77, 0);
  }
  c.restore();
}

function tape(c: Context, side: -1 | 1, input: number, step: number) {
  const x = 640 + side * 180;
  stroke(c, x, 139, x, 381, edge);
  if (Number.isFinite(input)) {
    const center = Math.round(input / step);
    for (let i = center - 6; i <= center + 6; i++) {
      const mark = i * step,
        y = 260 - ((mark - input) / step) * 23;
      if (y < 142 || y > 378 || (side < 0 && mark < 0) || Math.abs(y - 260) < 34) continue;
      stroke(c, x, y, x + side * (i % 2 ? 9 : 18), y, white, 2.3);
      if (i % 2 === 0)
        text(c, String(mark), x + side * 24, y, white, 14, side < 0 ? 'right' : 'left');
    }
  }
  const width = side < 0 ? 102 : 138;
  const end = x + side * (width - 10);
  path(
    c,
    white,
    2.5,
    x - side * 14,
    260,
    x,
    250,
    x,
    239,
    end,
    239,
    end,
    281,
    x,
    281,
    x,
    270,
    x - side * 14,
    260,
  );
  const digits = value(input);
  text(c, digits, (x + end) / 2, 261, green, Math.min(26, (width - 14) / digits.length));
}

function headingTape(c: Context, hdg: number) {
  if (Number.isFinite(hdg)) {
    const base = Math.round(hdg / 5);
    for (let i = base - 5; i <= base + 5; i++) {
      const x = 640 + (i * 5 - hdg) * 7;
      if (Math.abs(x - 640) > 171 || Math.abs(x - 640) < 62) continue;
      stroke(c, x, 118, x, i % 2 ? 111 : 106, white, 2);
      if (i % 2 === 0) text(c, String(((i + 72) % 72) / 2).padStart(2, '0'), x, 94, white, 14);
    }
  }
  box(c, 596, 77, 88, 32, white, 2.2);
  text(c, bearing(hdg), 640, 94, green, 19);
  pointer(c, 640, 120, -10, white);
}

export function primary(c: Context, f: FlightTelemetry, glass: CanvasGradient) {
  c.fillStyle = glass;
  c.fillRect(322, 70, 636, 331);
  horizon(c, f, 640, 260, 338, 266);
  box(c, 471, 127, 338, 266, edge);
  headingTape(c, f.headingDeg);
  tape(c, -1, f.iasKt, 10);
  tape(c, 1, f.altFt, 100);
  text(c, 'PFD', 339, 90, cyan, 14, 'left');
  text(c, 'KIAS', 418, 117, cyan, 13);
  text(c, 'BARO', 861, 90, cyan, 13);
  text(c, value(f.baroInHg, 2), 861, 114, green, 14);
  text(c, 'FT', 927, 114, cyan, 13);
  text(c, 'M', 338, 313, cyan, 13, 'left');
  // TAS in knots, local speed of sound from the simulated outside air temperature.
  text(
    c,
    value((f.tasKt * 0.514444) / Math.sqrt(1.4 * 287.05 * (f.oatC + 273.15)), 2),
    338,
    337,
    green,
    15,
    'left',
  );
}

export function standby(c: Context, f: FlightTelemetry) {
  c.fillStyle = black;
  c.fillRect(0, 0, 480, 480);
  horizon(c, f, 240, 240, 286, 366);
  box(c, 97, 57, 286, 366, edge, 2.4);
  text(c, bearing(f.headingDeg), 240, 29, white, 26);
  text(c, 'IAS', 48, 82, cyan, 19);
  text(c, 'ALT', 432, 82, cyan, 19);
  for (const side of [-1, 1]) {
    const x = 240 + side * 169;
    c.fillStyle = black;
    c.fillRect(x - 68, 212, 136, 56);
    box(c, x - 68, 212, 136, 56, white, 3.5);
    const reading = value(side < 0 ? f.iasKt : f.altFt);
    text(c, reading, x, 242, white, Math.min(30, 126 / reading.length));
  }
  text(c, 'BARO ' + value(f.baroInHg, 2), 240, 452, white, 22);
}
