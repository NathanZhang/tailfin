import type { DisposableBag } from '@engine/core/disposable';
import { createPaint } from '@engine/three/canvas-texture';
import type { FlightTelemetry } from '@/contracts';
import { doorTravel, loadsOnBoard, rampTravel } from '@/gameplay/airdrop';
import type { AircraftActionStatus } from '@/gameplay/aircraft-action';
import { drawHorizonBackground, panelScaleY, trackAttitude } from './attitude';
import { compass, cyan, dial, green, horizon, id, label, stroke, white } from './jet-displays';

type Pen = CanvasRenderingContext2D;
const radians = Math.PI / 180;
const projection = panelScaleY(279, 273, 512, 384);

function enginePage(c: Pen, f: FlightTelemetry) {
  label(c, 'ENG', 33, 21);
  label(c, 'SAT ' + f.oatC.toFixed(0) + '°C', 459, 21, green);
  label(c, 'N1     %', 256, 35, cyan);
  label(c, 'EGT    °C', 256, 147, cyan);
  for (let i = 0; i < 4; i++) {
    const x = 66 + i * 126;
    for (const row of [0, 1]) {
      const value = (row ? 346 + 465 * f.throttle : 25 + 68 * f.throttle) * (1 + 0.0014 * i);
      const angle = (Math.PI * value) / (row ? 950 : 103);
      const y = 99 + row * 114;
      dial(c, x, y, 49, white, Math.PI, Math.PI * 2, 2.8);
      dial(c, x, y, 49, '#f56635', Math.PI * 1.921, Math.PI * 2, 4);
      stroke(c, x, y, x - 47 * Math.cos(angle), y - 47 * Math.sin(angle), green, 3.7);
      label(c, value.toFixed(1 - row), x, y + 14, green, 22);
    }
    label(c, (63 + f.throttle * 31 + i * 0.2).toFixed(1), x, 283, green, 18);
    label(c, id(788 + f.throttle * 2021 + i * 12), x, 332, green, 18);
    label(c, String(i + 1), x, 368);
  }
  label(c, 'N2     %', 256, 255, cyan);
  label(c, 'FF   KG/H', 256, 306, cyan);
  stroke(c, 17, 351, 495, 351, '#67717c');
}

function combiner(c: Pen, f: FlightTelemetry) {
  c.clearRect(0, 0, 512, 512);
  const beam = '#74ff89';
  for (const d of [-1, 1]) {
    const x = 256 + d * 124;
    stroke(c, x, 126, x, 329, beam);
    for (let j = 0; j < 13; j++) {
      const y = 131 + j * 15.8;
      stroke(c, x, y, x + d * (j % 3 ? 6 : 12), y, beam, 1.79);
    }
    c.strokeStyle = beam;
    c.strokeRect(d < 0 ? 26 : 401, 141, 85, 34);
  }
  label(c, id(f.iasKt), 68, 159, beam, 22);
  label(c, id(f.altFt, 5), 444, 159, beam, 21);
  const center = Math.round(f.headingDeg / 10) * 10;
  for (let k = -5; k <= 5; k++) {
    const heading = center + k * 5;
    const x = 256 + (heading - f.headingDeg) * 6.9;
    if (x < 98 || x > 414) continue;
    stroke(c, x, 379, x, k % 2 ? 385 : 392, beam, 2);
    if (!(k % 2)) label(c, id(((heading + 360) % 360) / 10, 2), x, 407, beam, 18);
  }
  stroke(c, 249, 357, 256, 372, beam, 2);
  stroke(c, 263, 357, 256, 372, beam, 2);
  stroke(c, 249, 357, 263, 357, beam, 2);
  c.save();
  c.translate(256, 256);
  dial(c, 0, 0, 9, beam);
  stroke(c, -32, 0, -9, 0, beam);
  stroke(c, 9, 0, 32, 0, beam);
  stroke(c, 0, -18, 0, -9, beam);
  c.rotate(-f.rollDeg * radians);
  for (let i = -9; i <= 9; i++) {
    const y = (f.pitchDeg - i * 5) * 21;
    if (Math.abs(y) > 106) continue;
    const w = i === 0 ? 118 : 79;
    for (const d of [-1, 1]) {
      c.setLineDash(i < 0 ? [10, 5] : []);
      stroke(c, d * w, y, d * 35, y, beam, 2);
      if (i !== 0) label(c, String(i * 5), d * 99, y, beam, 14);
    }
  }
  c.restore();
}

function placards(bag: DisposableBag, tag: string) {
  const plate = createPaint(3072, 624, bag);
  const c = plate.ctx;
  const tones = c.createLinearGradient(0, 0, 0, 624);
  tones.addColorStop(0, '#333c48');
  tones.addColorStop(0.43, '#a2a9ae');
  tones.addColorStop(1, '#787e85');
  c.fillStyle = tones;
  c.fillRect(0, 0, 3072, 624);
  for (const x of [86, 300, 866, 1108, 1971, 2205, 2772, 2993]) {
    stroke(c, x, 5, x, 623, '#20232b94', 3);
    for (const y of [61, 176, 360, 556]) {
      dial(c, x + 9, y, 6, '#505761', 0, Math.PI * 2, 4);
      stroke(c, x + 6, y + 2, x + 12, y - 2, '#303844', 2);
    }
  }
  const font = '#182027';
  for (const x of [185, 1536, 2885]) {
    label(c, 'C-17A    ' + tag, x, 549, font, 21);
    stroke(c, x - 86, 569, x + 86, 569, font, 2.3);
  }
  for (const x of [952, 2119]) {
    label(c, 'STANDBY', x, 47, font, 18);
    label(c, 'PRESS ALT', x, 524, font, 17);
    label(c, 'BARO SET', x, 552, font, 16);
  }
  return plate.texture;
}

function doorState(travel: number) {
  return travel === 0 ? 'CLOSED' : travel === 1 ? 'OPEN' : 'TRANSIT';
}

function cargoReadout({ busy, elapsedSeconds: t }: AircraftActionStatus) {
  if (!busy) return;
  return {
    door: doorState(doorTravel(t)),
    ramp: doorState(rampTravel(t)),
    remaining: loadsOnBoard(t),
  };
}

function cargoPage(c: Pen, cargo: NonNullable<ReturnType<typeof cargoReadout>>, ap: boolean) {
  label(c, 'AIRDROP', 26, 42, cyan, 40, 'left');
  label(c, ap ? 'AP' : 'MAN', 482, 42, green, 36, 'right');
  stroke(c, 28, 84, 484, 84, '#436977', 3);
  const indicator = (name: string, y: number, state: string) => {
    label(c, name, 26, y, white, 39, 'left');
    label(c, state, 482, y, state === 'TRANSIT' ? '#ffb843' : green, 39, 'right');
  };
  indicator('DOOR', 140, cargo.door);
  indicator('RAMP', 228, cargo.ramp);
  label(c, 'ON BOARD', 26, 326, white, 39, 'left');
  label(c, id(cargo.remaining, 2), 482, 326, green, 46, 'right');
}

export function createTransportDisplays(bag: DisposableBag, tag: string) {
  const screen = createPaint(3072, 384, bag, false);
  const combinerGlass = createPaint(512, 512, bag, false);
  const guidance = createPaint(1400, 318, bag, false);
  const gauges = createPaint(1024, 256, bag, false);
  const attitude = trackAttitude();
  let last = -Infinity;
  let previous: ReturnType<typeof cargoReadout>;
  const update = (f: FlightTelemetry, time: number, ap: boolean, action: AircraftActionStatus) => {
    const cargo = cargoReadout(action);
    const full =
      time < last ||
      time - last >= 0.06 ||
      cargo?.remaining !== previous?.remaining ||
      cargo?.door !== previous?.door ||
      cargo?.ramp !== previous?.ramp;
    if (!attitude(f) && !full) return;
    previous = cargo;
    const c = screen.ctx;
    for (let i = 0; i < 6; i++) {
      const primary = i === 0 || i === 3;
      if (!primary && !full) continue;
      c.save();
      c.translate(i * 512, 0);
      c.beginPath();
      c.rect(0, 0, 512, 384);
      c.clip();
      c.fillStyle = '#050a0d';
      c.fillRect(0, 0, 512, 384);
      if (primary) horizon(c, f, ap, projection);
      else if (i === 1) enginePage(c, f);
      else if (i === 2) compass(c, f);
      else if (i === 5 && cargo) cargoPage(c, cargo, ap);
      else {
        const data =
          i === 4
            ? [
                'F-PLN',
                f.locationTag,
                f.activeWaypoint.slice(0, 18),
                'HDG   ' + id(f.headingDeg),
                'TAS   ' + id(f.tasKt),
                'GPS   NAV',
              ]
            : [
                'FLIGHT',
                ap ? 'AP ENGAGED' : 'MANUAL',
                'SAT   ' + Math.round(f.oatC) + '°C',
                'ALT   ' + id(f.altFt, 5),
                'FLAPS   ' + Math.round(f.flaps * 100) + '%',
                f.altMode,
              ];
        data.forEach((v, k) => label(c, v, 38, 38 + k * 59, k ? green : cyan, 31, 'left'));
      }
      c.restore();
    }
    screen.texture.needsUpdate = true;
    combiner(combinerGlass.ctx, f);
    combinerGlass.texture.needsUpdate = true;
    if (!full) return;
    last = time;
    standby(gauges.ctx, f);
    gauges.texture.needsUpdate = true;
    const g = guidance.ctx;
    g.fillStyle = '#272b34';
    g.fillRect(0, 0, 1400, 318);
    const values = [
      f.baroInHg.toFixed(2),
      id(f.iasKt),
      id(f.headingDeg),
      ap ? 'AP' : 'FD',
      id(f.selectedAltM / 0.3048, 5),
      String(Math.round(f.vsiFpm / 100) * 100),
      f.altMode,
    ];
    ['BARO', 'SPEED', 'HDG', 'MODE', 'ALT', 'V/S', 'HOLD'].forEach((name, i) => {
      const x = i * 200 + 100;
      g.fillStyle = '#0a0f14';
      g.fillRect(x - 89, 14, 178, 68);
      label(g, values[i]!, x, 49, i === 3 ? green : '#ffdfb5', 40);
      label(g, name, x, 109, white, 21);
      for (let j = -4; j < 5; j++) {
        const a = (j * Math.PI) / 10;
        stroke(
          g,
          x + 49 * Math.sin(a),
          206 - 49 * Math.cos(a),
          x + 58 * Math.sin(a),
          206 - 58 * Math.cos(a),
        );
      }
    });
    guidance.texture.needsUpdate = true;
  };
  return {
    update,
    log: flightLog(bag, tag),
    gauges: gauges.texture,
    screen: screen.texture,
    glass: combinerGlass.texture,
    guidance: guidance.texture,
    plate: placards(bag, tag),
  };
}

function standby(c: Pen, f: FlightTelemetry) {
  for (let i = 0; i < 4; i++) {
    c.save();
    c.translate(i * 256 + 128, 128);
    c.fillStyle = '#111316';
    c.fillRect(-128, -128, 256, 256);
    if (i === 1) {
      c.save();
      c.beginPath();
      c.arc(0, 0, 106, 0, 2 * Math.PI);
      c.clip();
      c.rotate(-f.rollDeg * radians);
      drawHorizonBackground(c, f.pitchDeg * 3, 112, '#658a9c', '#79503a');
      for (let j = -3; j <= 3; j++) {
        const w = j === 0 ? 151 : j % 2 ? 28 : 46;
        stroke(c, -w, j * 30, w, j * 30, white, 3);
      }
      c.restore();
      dial(c, 0, 0, 110, '#141414', 0, Math.PI * 2, 29);
      for (const d of [-1, 1]) {
        stroke(c, d * 88, 0, d * 39, 0, '#ffc552', 8);
        stroke(c, d * 39, 0, d * 39, 13, '#ffc552', 8);
      }
    } else {
      const heading = i === 3;
      const ticks = heading ? 36 : i === 0 ? 50 : 60;
      for (let j = 0; j < ticks; j++) {
        const a = (2 * Math.PI * j) / ticks;
        const x = Math.sin(a),
          y = -Math.cos(a);
        const big = j % (heading ? 3 : 5) === 0;
        stroke(c, x * 118, y * 118, x * (big ? 96 : 107), y * (big ? 96 : 107), white, big ? 4 : 2);
        if (big) label(c, String(heading ? j : j / 5), x * 78, y * 78, white, 20);
      }
      const value = i === 0 ? f.altFt / 1000 : i === 2 ? f.iasKt / 600 : f.headingDeg / 360;
      label(c, i === 0 ? 'ALT' : i === 2 ? 'KT × 50' : 'HDG', 0, -37, white, 16);
      label(
        c,
        i === 0 ? f.baroInHg.toFixed(2) : i === 2 ? id(f.iasKt) : id(f.headingDeg),
        0,
        45,
        '#d5cea1',
        19,
      );
      c.rotate(value * Math.PI * 2);
      stroke(c, 0, 24, 0, -95, white, 6);
      stroke(c, 0, 0, 0, -68, white, 11);
      dial(c, 0, 0, 8, '#8e8576', 0, Math.PI * 2, 9);
    }
    c.restore();
  }
}

function flightLog(bag: DisposableBag, tag: string) {
  const { ctx: c, texture } = createPaint(536, 720, bag);
  const sheet = c.createLinearGradient(0, 0, 536, 720);
  sheet.addColorStop(0, '#a9a79a');
  sheet.addColorStop(0.32, '#eceade');
  sheet.addColorStop(0.65, '#d1cdbd');
  sheet.addColorStop(1, '#eeede1');
  c.fillStyle = sheet;
  c.fillRect(0, 0, 536, 720);
  c.save();
  c.translate(24, 51);
  const ink = '#2d3937';
  c.fillStyle = ink;
  c.fillRect(0, 0, 488, 42);
  label(c, 'FLIGHT LOG', 12, 22, '#efede2', 23, 'left');
  label(c, 'C-17A   ' + tag, 478, 22, '#efede2', 21, 'right');
  for (const [x, word] of [
    [9, 'FIX'],
    [131, 'TIME'],
    [210, 'HDG'],
    [282, 'GS'],
    [367, 'ALT'],
    [436, 'FUEL'],
  ] as const) {
    label(c, word, x, 63, ink, 16, 'left');
    stroke(c, x - 9, 41, x - 9, 407, ink, 1.5);
  }
  stroke(c, 488, 41, 488, 407, ink);
  for (let j = 0; j < 12; j++) stroke(c, 0, 77 + j * 30, 488, 77 + j * 30, ink, j % 4 ? 0.9 : 2);
  label(c, 'NOTES', 1, 438, ink, 18, 'left');
  for (let j = 0; j < 6; j++) stroke(c, 0, 463 + j * 30, 488, 463 + j * 30, ink, 0.91);
  c.restore();
  return texture;
}
