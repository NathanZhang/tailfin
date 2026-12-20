import type { DisposableBag } from '@engine/core/disposable';
import { createPaint } from '@engine/three/canvas-texture';
import { METERS_TO_FEET } from '@/config/constants';
import { MILITARY_DETENT } from '@/config/flight-profiles';
import type { FlightTelemetry } from '@/contracts';
import { trackAttitude } from './attitude';
import { primary, standby } from './fighter-attitude';
import {
  bearing,
  white,
  green,
  amber,
  edge,
  cyan,
  box,
  text,
  path,
  rad,
  pointer,
  tick,
  value,
  type Context,
} from './fighter-symbols';
import { dial, stroke } from './jet-displays';

function gearLabel(position: number) {
  if (!Number.isFinite(position)) return '---';
  return position === 0 ? 'UP' : position === 1 ? 'DOWN' : 'TRANS';
}

function gearSymbols(c: Context, f: FlightTelemetry, x: number, y: number, size: number) {
  const color = f.gearActual === 0 ? edge : f.gearActual === 1 ? green : amber;
  for (const i of [-1, 0, 1]) {
    const u = x + i * size * 1.55,
      v = y + (i ? 1.05 : -1.3) * size;
    dial(c, u, v, size, color, 0, 2 * Math.PI, 2);
    if (f.gearActual === 1) {
      c.fillStyle = color;
      c.fill();
    } else if (f.gearActual !== 0) {
      stroke(c, u - size, v + size, u + size, v - size, color, 2);
    }
  }
}

function readout(
  c: Context,
  label: string,
  val: string,
  x: number,
  y: number,
  w: number,
  size = 12,
) {
  text(c, label, x, y, cyan, size, 'left');
  text(c, val, x + w, y, green, size, 'right');
}

function status(c: Context, f: FlightTelemetry, ap: boolean, conversion: number | null) {
  const angle = 1.4 * Math.PI;
  const start = 0.8 * Math.PI;
  dial(c, 44, 34, 27, edge, start, start + angle);
  const detent = start + angle * MILITARY_DETENT;
  const burn = f.jet?.afterburner ?? 0;
  const lit = burn >= 0.005;
  if (Number.isFinite(f.throttle)) {
    dial(c, 44, 34, 27, green, start, start + angle * f.throttle, 3);
    tick(c, 44, 34, detent + Math.PI / 2, 24, 32, cyan, 2);
    if (lit) dial(c, 44, 34, 31, amber, detent, detent + angle * (1 - MILITARY_DETENT) * burn, 3);
    tick(c, 44, 34, start + angle * f.throttle + Math.PI / 2, 17, 31, white, 2.7);
  }
  text(c, value(f.throttle * 100), 44, 32, green, 15);
  text(c, lit ? 'A/B' : 'THR', 44, 54, lit ? amber : white, 10);
  readout(c, 'TAS', value(f.tasKt), 89, 15, 105);
  readout(c, 'AOA', value(f.aoaDeg, 1), 89, 34, 105);
  readout(c, 'G', value(f.gLoad, 1), 89, 53, 105);
  gearSymbols(c, f, 240, 33, 8);
  text(c, 'GEAR', 281, 20, white, 11, 'left');
  text(
    c,
    gearLabel(f.gearActual),
    281,
    45,
    f.gearActual === 0 || f.gearActual === 1 ? green : amber,
    13,
    'left',
  );
  if (f.stall) {
    c.fillStyle = '#dd1711';
    c.fillRect(364, 7, 150, 25);
    text(c, 'STALL', 439, 20, white, 15);
  } else if (f.msaActive) {
    text(c, 'MSA', 439, 20, amber, 15);
  }
  if (f.gearActual > 0 && f.gearActual < 1) text(c, 'GEAR TRANS', 439, 48, amber, 13);
  else if (conversion !== null && conversion > 0 && conversion < 1)
    text(c, 'CONVERSION', 439, 48, amber, 13);
  text(c, 'AP', 567, 18, cyan, 12);
  text(c, ap ? f.altMode : 'OFF', 567, 46, ap ? green : white, 13);
  for (const side of [-1, 1]) {
    const x = 640 + side * 21;
    path(c, cyan, 2, x + side * 12, 12, x - side * 12, 34, x + side * 12, 56, x + side * 12, 12);
  }
  for (const [x, label, n] of [
    [725, 'PITCH', f.pitchDeg],
    [808, 'BANK', f.rollDeg],
  ] as const) {
    text(c, label, x, 14, cyan, 11);
    box(c, x - 35, 27, 70, 29, edge);
    text(c, value(n, 1), x, 42, green, 13);
  }
  readout(c, 'OAT', value(f.oatC) + '°C', 874, 21, 120, 13);
  readout(c, 'BARO', value(f.baroInHg, 2), 874, 47, 120, 13);
  for (const [x, label, n] of [
    [1044, 'HDG', bearing(f.headingDeg)],
    [1131, 'SEL ALT', value(f.selectedAltM * METERS_TO_FEET)],
    [1229, 'MSA', value(f.msaFloorM * METERS_TO_FEET)],
  ] as const) {
    text(c, label, x, 14, cyan, 11);
    box(c, x - 39, 27, 78, 29, edge);
    text(c, n, x, 42, label === 'MSA' && f.msaActive ? amber : green, 13);
  }
}

function navigation(c: Context, f: FlightTelemetry) {
  text(c, 'HSI', 17, 88, cyan, 13, 'left');
  text(c, 'HDG UP', 304, 88, cyan, 12, 'right');
  const x = 160,
    y = 257;
  if (!Number.isFinite(f.headingDeg)) {
    text(c, 'HDG ---', x, y, amber, 16);
    return;
  }
  // A heading-up 10 NM rose. Meridians converge with latitude.
  if (Number.isFinite(f.lat) && Number.isFinite(f.lon) && Math.abs(f.lat) < 89) {
    c.save();
    c.beginPath();
    c.arc(x, y, 113, 0, Math.PI * 2);
    c.clip();
    c.translate(x, y);
    c.rotate(-f.headingDeg * rad);
    const scale = Math.cos(f.lat * rad);
    const interval = 5 * 2 ** Math.round(-Math.log2(scale));
    const east = (f.lon * 60) % interval;
    const north = (f.lat * 60) % 5;
    for (let k = -3; k <= 3; k++) {
      const a = (interval * k - east) * scale * 11.4,
        b = (5 * k + north) * 11.4;
      stroke(c, a, -114, a, 114, '#234750', 1.2);
      stroke(c, -114, b, 114, b, '#234750', 1.2);
    }
    c.restore();
  }
  for (const r of [57, 114]) dial(c, x, y, r, edge, 0, Math.PI * 2, 1.6);
  for (let i = 0; i < 360; i += 5) {
    const a = (i - f.headingDeg) * rad;
    tick(c, x, y, a, 114, i % 30 === 0 ? 98 : i % 10 === 0 ? 103 : 108, white);
    if (i % 30 === 0) {
      const cardinal = ['N', 'E', 'S', 'W'][i / 90];
      text(
        c,
        cardinal ?? String(i / 10),
        x + Math.sin(a) * 130,
        y - Math.cos(a) * 130,
        cardinal ? cyan : white,
        cardinal ? 15 : 12,
      );
    }
  }
  text(c, bearing(f.headingDeg), x, 95, green, 17);
  pointer(c, x, 139, 11, green);
  stroke(c, x, 152, x, 231, green, 1.7);
  path(
    c,
    white,
    2.5,
    x,
    y - 21,
    x + 4,
    y - 5,
    x + 21,
    y + 3,
    x + 21,
    y + 6,
    x + 3,
    y + 5,
    x + 5,
    y + 17,
    x - 5,
    y + 17,
    x - 3,
    y + 5,
    x - 21,
    y + 6,
    x - 21,
    y + 3,
    x - 4,
    y - 5,
    x,
    y - 21,
  );
  text(c, '10 NM', 17, 384, green, 11, 'left');
  text(c, '5', x + 46, y + 37, green, 10);
}

function controls(c: Context, f: FlightTelemetry, conversion: number | null) {
  const x = 1120;
  text(c, 'FCS', 978, 89, cyan, 13, 'left');
  text(c, conversion === null ? 'F-35C' : 'F-35B', 1262, 89, cyan, 13, 'right');
  // Side and plan projections. The wing outline widens on the carrier variant.
  path(
    c,
    edge,
    1.7,
    1007,
    135,
    1041,
    123,
    1092,
    118,
    1155,
    118,
    1191,
    105,
    1210,
    105,
    1196,
    124,
    1236,
    134,
    1191,
    142,
    1054,
    142,
    1007,
    135,
  );
  path(c, edge, 1.6, 1041, 123, 1054, 114, 1070, 114, 1092, 118);
  const span = conversion === null ? 101 : 70;
  for (const side of [-1, 1]) {
    const u = (d: number) => x + side * d;
    path(
      c,
      edge,
      2.3,
      x,
      158,
      u(14),
      188,
      u(20),
      205,
      u(31),
      214,
      u(31),
      229,
      u(span),
      283,
      u(span),
      306,
      u(40),
      293,
      u(37),
      315,
      u(span * 0.67),
      341,
      u(span * 0.67),
      359,
      u(18),
      350,
      u(13),
      357,
      x,
      357,
    );
    path(c, edge, 1.6, u(37), 315, u(46), 278, u(24), 315, u(23), 336);
    path(c, edge, 1.6, u(15), 323, u(15), 347, u(8), 352, x, 352);
    path(c, cyan, 1.6, u(47), 292, u(49), 283, u(span - 5), 294, u(span - 5), 304);
    if (Number.isFinite(f.flaps) && f.flaps > 0)
      stroke(c, u(50), 288, u(50 + (span - 55) * f.flaps), 288 + 11 * f.flaps, green, 5);
    box(c, u(32) - 7, 262, 14, 21, white);
  }
  if (conversion !== null) {
    dial(c, x, 237, 16, edge);
    if (conversion > 0)
      dial(c, x, 237, 16, green, -Math.PI / 2, 2 * Math.PI * conversion - Math.PI / 2, 4);
  }
  box(c, x - 7, 184, 14, 22, white);
  for (const i of [-1, 0, 1]) {
    const y = i ? 272 : 194;
    if (f.gearActual > 0)
      stroke(c, x + i * 32, y - 8, x + i * 32, y + 8, f.gearActual === 1 ? green : amber, 9);
  }
  text(c, 'FLAP', 980, 190, cyan, 12, 'left');
  text(c, value(f.flaps * 100) + '%', 980, 210, green, 14, 'left');
  text(c, 'GEAR', 1264, 190, cyan, 12, 'right');
  text(
    c,
    gearLabel(f.gearActual),
    1264,
    210,
    f.gearActual === 0 || f.gearActual === 1 ? green : amber,
    13,
    'right',
  );
  if (conversion !== null) readout(c, 'STOVL', value(conversion * 100) + '%', 1043, 382, 154, 14);
  else text(c, 'CV', x, 382, green, 12);
}

function miniatures(c: Context, f: FlightTelemetry) {
  // Four lower portal strips for navigation, loads, vertical speed and controls.
  for (const x of [320, 640, 960]) stroke(c, x, 402, x, 512, edge);
  for (const [i, labels] of [
    ['HSI', 'NAV'],
    ['AOA', 'G'],
    ['VSI', 'ALT'],
    ['FCS', 'ENG'],
  ].entries()) {
    for (const [j, label] of labels.entries()) {
      const x = i * 320 + 105 + j * 108;
      text(c, label, x, 494, cyan, 13);
      path(c, edge, 1.6, x - 47, 511, x - 38, 478, x + 38, 478, x + 47, 511);
    }
    pointer(c, i * 320 + 20, 506, -14, cyan);
    path(
      c,
      cyan,
      1.8,
      i * 320 + 294,
      480,
      i * 320 + 308,
      493,
      i * 320 + 294,
      506,
      i * 320 + 294,
      480,
    );
  }
  readout(c, 'LAT', value(f.lat, 4) + '°', 24, 424, 182, 14);
  readout(c, 'LON', value(f.lon, 4) + '°', 24, 452, 182, 14);
  if (Number.isFinite(f.headingDeg)) {
    const a = -f.headingDeg * rad;
    dial(c, 266, 439, 28, edge);
    for (let i = 0; i < 8; i++) tick(c, 266, 439, a + (i * Math.PI) / 4, 23, 28, edge);
    tick(c, 266, 439, a, -19, 6, white, 2.4);
    text(c, 'N', 266 + 17 * Math.sin(a), 439 - 17 * Math.cos(a), green, 11);
  }
  for (const [x, name, n, end] of [
    [382, 'AOA', f.aoaDeg, 15],
    [526, 'G', f.gLoad, 9],
  ] as const) {
    dial(c, x, 445, 30, edge, Math.PI * 0.85, Math.PI * 2.15, 2);
    if (Number.isFinite(n))
      tick(c, x, 445, rad * (-117 + 234 * Math.min(1, Math.max(0, n / end))), 24, 34, green, 3.4);
    text(c, value(n, 1), x, 445, green, 11);
    text(c, name, x + 48, 437, cyan, 13, 'left');
  }
  readout(c, 'VS', value(f.vsiFpm), 666, 420, 122, 13);
  readout(c, 'AGL', value(f.aglFt), 810, 420, 126, 13);
  stroke(c, 668, 457, 932, 457, edge);
  for (let i = -5; i <= 5; i++)
    stroke(c, 800 + i * 26, 457, 800 + i * 26, i % 5 ? 450 : 443, white);
  if (Number.isFinite(f.vsiFpm)) {
    const amount = 130 * Math.max(-1, Math.min(1, f.vsiFpm / 10000));
    stroke(c, 800, 447, 800 + amount, 447, green, 4);
    pointer(c, 800 + amount, 452, -10, green);
  }
  const thrust = (f.jet?.axialThrustN ?? Number.NaN) / 1000;
  const augmented = (f.jet?.afterburner ?? 0) >= 0.005;
  function bar(y: number, label: string, fraction: number, reading: string, color = green) {
    const left = f.jet?.liftCommand ? 1078 : 1048;
    text(c, label, 979, y, cyan, label.length > 5 ? 12 : 13, 'left');
    box(c, left, y - 6, 1184 - left, 12, edge);
    if (Number.isFinite(fraction)) {
      c.fillStyle = color;
      c.fillRect(left + 3, y - 3, (1178 - left) * Math.min(1, Math.max(0, fraction)), 6);
    }
    text(c, reading, 1260, y, color, 13, 'right');
  }
  if (f.jet?.liftCommand) {
    bar(425, 'THR ' + f.jet.liftCommand, f.throttle, value(f.throttle * 100) + '%');
  } else bar(425, 'FLAP', f.flaps, value(f.flaps * 100) + '%');
  bar(452, 'AXIAL', thrust / 200, value(thrust) + 'kN', augmented ? amber : green);
}

export function createFighterDisplays(bag: DisposableBag) {
  const pcd = createPaint(2560, 1024, bag);
  const sfd = createPaint(480, 480, bag);
  const c = pcd.ctx;
  c.scale(2, 2);
  const glass = c.createLinearGradient(0, 0, 1280, 512);
  glass.addColorStop(0, '#040910');
  glass.addColorStop(0.3, '#111624');
  glass.addColorStop(0.47, '#080914');
  glass.addColorStop(0.85, '#030a0b');
  glass.addColorStop(1, '#080a15');
  const changed = trackAttitude();
  let stamp = -Infinity,
    previousMode = '',
    previousGear = '',
    previousConversion = -1;
  let heading = NaN,
    ias = NaN,
    alt = NaN,
    baro = NaN;
  function update(
    f: FlightTelemetry,
    elapsed: number,
    ap: boolean,
    conversion: number | null,
    entering = false,
  ) {
    const mode = f.stall ? 'STALL' : ap ? f.altMode : 'MAN';
    const gear = gearLabel(f.gearActual);
    const percent = conversion === null ? -1 : Math.round(conversion * 100);
    const systemsDue =
      entering ||
      elapsed < stamp ||
      elapsed - stamp >= 1 / 15 ||
      mode !== previousMode ||
      gear !== previousGear ||
      percent !== previousConversion;
    const moved =
      changed(f) ||
      heading !== f.headingDeg ||
      ias !== f.iasKt ||
      alt !== f.altFt ||
      baro !== f.baroInHg;
    if (!systemsDue && !moved) return false;
    if (systemsDue) {
      stamp = elapsed;
      previousMode = mode;
      previousGear = gear;
      previousConversion = percent;
      c.fillStyle = glass;
      c.fillRect(0, 0, 1280, 512);
      controls(c, f, conversion);
      stroke(c, 320, 68, 320, 402, edge, 2.2);
      stroke(c, 960, 68, 960, 402, edge, 2.2);
      for (const y of [68, 402]) stroke(c, 0, y, 1280, y, edge, 2.2);
    } else {
      c.fillStyle = glass;
      c.fillRect(0, 0, 1280, 66);
      c.fillRect(0, 404, 1280, 108);
    }
    // Repeat numerical data from the same frame as the horizon and the visor.
    status(c, f, ap, conversion);
    miniatures(c, f);
    if (systemsDue || heading !== f.headingDeg) {
      c.fillStyle = glass;
      c.fillRect(0, 70, 318, 330);
      navigation(c, f);
    }
    primary(c, f, glass);
    pcd.texture.needsUpdate = true;
    if (moved || entering) {
      heading = f.headingDeg;
      ias = f.iasKt;
      alt = f.altFt;
      baro = f.baroInHg;
      standby(sfd.ctx, f);
      sfd.texture.needsUpdate = true;
    }
    return true;
  }
  return { primary: pcd.texture, standby: sfd.texture, update };
}
