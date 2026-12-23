import type { DisposableBag } from '@engine/core/disposable';
import { createPaint } from '@engine/three/canvas-texture';
import type { FlightTelemetry } from '@/contracts';
import { clamp } from '@engine/core/math';
import { drawHorizonBackground } from './attitude';
import { dial, label, stroke, id } from './jet-displays';

type Pen = CanvasRenderingContext2D;
const tau = 2 * Math.PI;
const enamel = '#e2deca',
  black = '#12161b',
  ochre = '#ffa334';

function needle(c: Pen, angle: number, len = 93, ink = enamel) {
  c.save();
  c.rotate(angle);
  c.fillStyle = ink;
  c.beginPath();
  c.moveTo(-5, 24);
  c.lineTo(-3, -len + 8);
  c.lineTo(0, -len);
  c.lineTo(3, -len + 8);
  c.lineTo(5, 24);
  c.fill();
  dial(c, 0, 0, 7, black, 0, tau, 8);
  dial(c, 0, 0, 6, '#837872', 0, tau, 3);
  c.restore();
}

function gauge(
  c: Pen,
  title: string,
  n: number,
  from: number,
  to: number,
  value: number,
  unit: string,
  full = false,
) {
  const angle = (x: number) => tau * (full ? x : (x - 0.5) * 0.77);
  dial(c, 0, 0, 115, '#4d5154', 0, tau, 3);
  for (let i = 0; i < (full ? n * 5 : n * 5 + 1); i++) {
    const a = angle(i / (n * 5)),
      x = Math.sin(a),
      y = -Math.cos(a);
    const r = i % 5 ? 99 : 87;
    stroke(c, x * r, y * r, x * 109, y * 109, enamel, i % 5 ? 1.7 : 4.1);
    if (!(i % 5))
      label(
        c,
        Math.round(from + ((to - from) * i) / (5 * n)).toString(),
        70 * x,
        70 * y,
        enamel,
        18,
      );
  }
  label(c, title, 0, -33, '#c0c8bf', 13);
  label(c, unit, 0, 37, enamel, 13);
  needle(c, angle(clamp((value - from) / (to - from), 0, 1)));
}

function artificialHorizon(c: Pen, f: FlightTelemetry) {
  c.save();
  c.beginPath();
  c.arc(0, 0, 100, 0, tau);
  c.clip();
  c.rotate((-f.rollDeg * Math.PI) / 180);
  drawHorizonBackground(c, f.pitchDeg * 2.82, 105, '#44749a', '#634130');
  for (let i = -6; i <= 6; i++) {
    const w = i === 0 ? 137 : i % 2 ? 13 : 28;
    stroke(c, -w, i * 14.1, w, i * 14.1, enamel, i ? 1.5 : 3);
    if (i && i % 2 === 0) label(c, String(-i * 5), -46, i * 14.1, enamel, 12);
  }
  c.restore();
  dial(c, 0, 0, 101, '#151b21', 0, tau, 7);
  for (let i = -6; i <= 6; i++) {
    const a = (i * tau) / 36;
    stroke(
      c,
      Math.sin(a) * 104,
      -Math.cos(a) * 104,
      Math.sin(a) * 114,
      -Math.cos(a) * 114,
      enamel,
      i % 3 === 0 ? 4 : 2,
    );
  }
  for (const d of [-1, 1]) {
    stroke(c, d * 17, 0, d * 95, 0, ochre, 5);
    stroke(c, d * 19, 0, d * 26, 12, ochre, 5);
    stroke(c, 0, -10, d * 12, 7, ochre, 4);
  }
  dial(c, 0, 0, 4, ochre);
}

function compass(c: Pen, h: number) {
  for (let i = 0; i < 72; i++) {
    const a = ((5 * i - h) * tau) / 360;
    const x = Math.sin(a),
      y = -Math.cos(a);
    stroke(
      c,
      x * 110,
      y * 110,
      x * (i % 2 ? 104 : 95),
      y * (i % 2 ? 104 : 95),
      enamel,
      i % 2 ? 2 : 3,
    );
    if (!(i % 6))
      label(c, ['С', 'В', 'Ю', 'З'][i / 18] ?? String(i / 2), x * 78, y * 78, enamel, 21);
  }
  stroke(c, 0, -55, 0, 54, ochre, 6);
  stroke(c, -46, -9, 46, -9, ochre, 6);
  stroke(c, -15, 42, 15, 42, ochre, 6);
  stroke(c, 0, -116, 0, -99, ochre, 8);
}

function tapes(c: Pen, f: FlightTelemetry) {
  c.save();
  c.scale(1, 0.6);
  for (let k = 0; k < 2; k++) {
    c.save();
    c.translate(k * 256, 0);
    label(c, k ? 'УТ' : 'УПРТ', 0, -175, enamel, 22);
    for (let j = 0; j < 6; j++) {
      const x = (j - 2.5) * 35;
      const v = f.throttle * (0.994 + 0.004 * Math.sin(j * 2.634));
      stroke(c, x, -143, x, 146, '#303438', 16);
      for (let i = 0; i < 40; i++) {
        const y = 141 - 7.1 * i;
        stroke(c, x - 8, y, x + 8, y, i / 40 < v ? '#d8d2b1' : '#515861', 4.2);
      }
      label(c, String(j + 1), x, 172, enamel, 16);
    }
    for (let j = 0; j < 6; j++) label(c, String(j * 20), 0, 137 - 56 * j, enamel, 13);
    stroke(c, -113, 140 - 281 * f.throttle, 113, 140 - 281 * f.throttle, ochre, 3);
    c.restore();
  }
  c.restore();
  for (let k = 0; k < 2; k++) {
    const x = 256 * (k + 2);
    label(c, k ? 'ВЫСОТА' : 'СКОРОСТЬ', x, -63, enamel, 23);
    label(c, k ? id(f.altFt, 5) : id(f.iasKt), x, 1, '#d4e59b', 57);
    label(c, k ? 'FEET' : 'KNOTS', x, 69, '#c9db8e', 25);
  }
}

function engravings(bag: DisposableBag, tag: string) {
  const { ctx: c, texture } = createPaint(2048, 1024, bag);
  c.fillStyle = '#648fa2';
  c.fillRect(0, 0, 2048, 1024);
  for (let i = 0; i < 3200; i++) {
    c.fillStyle = i % 3 ? '#13100010' : '#ffeec414';
    c.fillRect((i * 37.681) % 2048, (i * 61.371) % 1024, 4 + (i % 7), (i % 3) + 1);
  }
  for (const [x, w] of [
    [1, 1020],
    [1036, 496],
    [1536, 509],
  ] as const) {
    c.strokeStyle = '#324752';
    c.lineWidth = 5;
    c.strokeRect(x + 3, 6, w - 9, 752);
    for (const j of [x + 19, x + w - 18])
      for (const y of [22, 232, 566, 737]) {
        dial(c, j, y, 8, '#284351', 0, tau, 5);
        stroke(c, j - 7, y + 4, j + 7, y - 4, '#37454c', 5);
      }
  }
  const labels = ['СКОРОСТЬ', 'АГР', 'ВЫСОТА', 'МЕТРЫ', 'ПИТАНИЕ', 'ДАВЛЕНИЕ', 'КУРС', 'РЕЗЕРВ'];
  for (let i = 0; i < 8; i++) {
    const x = 128 + (i % 4) * 236;
    label(c, labels[i]!, x, i < 4 ? 52 : 548, '#e3e6d9', 18);
  }
  for (let i = 0; i < 12; i++) {
    const x = 1117 + (i % 4) * 106;
    label(
      c,
      ['СЕТЬ', 'ФАРЫ', 'ОБОГРЕВ', 'СВЕТ'][i % 4]!,
      x,
      29 + Math.floor(i / 4) * 82,
      enamel,
      16,
    );
  }
  c.strokeStyle = '#efc135';
  c.lineWidth = 6;
  c.strokeRect(1677, 19, 261, 316);
  label(c, 'ШАССИ', 1976, 119, enamel, 18);
  label(c, 'ВЫПУСК', 1976, 311, enamel, 17);
  c.fillStyle = '#161c23';
  c.fillRect(0, 798, 2048, 226);
  for (let i = 0; i < 10; i++) {
    const x = 79 + i * 151;
    c.fillStyle = '#30363a';
    c.fillRect(x - 71, 808, 141, 61);
    label(
      c,
      ['КРЕН', 'ТАНГАЖ', 'ВЫС', 'ВЕРТ СК', 'КУРС', 'ПОСАДКА', 'ТЯГА', 'СТАБ', 'АВТ', 'РЕЖИМ'][i]!,
      x,
      837,
      enamel,
      18,
    );
  }
  for (let i = 0; i < 7; i++)
    label(
      c,
      ['БАЛ', 'ЗАХОД', 'ВЫС', 'ПУТЬ', 'КУРС', 'СНОС', 'СВЕТ'][i]!,
      99 + 205 * i,
      915,
      enamel,
      21,
    );
  label(c, tag, 1789, 850, enamel, 42);
  label(c, 'АНТОНОВ', 1789, 925, '#d7d3c4', 29);
  label(c, 'АН-225', 1789, 972, '#b1b5ac', 21);
  return texture;
}

function placards(bag: DisposableBag) {
  const { ctx: c, texture } = createPaint(1024, 1024, bag, false);
  const systems = [
    ['ОСВЕЩЕНИЕ', 'ЛЕВЫЙ БОРТ', 'ОБОГРЕВ', 'СТЕКЛО', 'ПРИБОРЫ', 'БАНО'],
    ['СИГНАЛИЗАЦИЯ', 'УПРАВЛЕНИЕ', 'ГИДРОСИСТЕМА', 'ПИТАНИЕ', 'ТОПЛИВО', 'СВЯЗЬ'],
    ['РАДИО', 'ПИТАНИЕ', 'КАНАЛЫ', 'ГРОМКОСТЬ', 'СЕТЬ', 'АВАР'],
    ['СВЕТ', 'ФАРЫ', 'РУЛЕНИЕ', 'КОНТРОЛЬ', 'ОБОГРЕВ', 'ЯРКОСТЬ'],
  ];
  systems.forEach((list, i) => {
    const x = i * 256;
    c.fillStyle = i === 1 ? '#425967' : '#69919f';
    c.fillRect(x, 0, 256, 768);
    c.strokeStyle = '#324854';
    c.lineWidth = 3;
    c.strokeRect(x + 2, 3, 252, 762);
    list.forEach((title, j) => {
      const y = j * 128;
      if (j) stroke(c, x + 12, y, x + 244, y, '#42606b', 2);
      label(c, title, x + 128, y + 20, enamel, 17);
      if (i === 1) return;
      if ((i + j) % 3 === 0) {
        for (const side of [-1, 1]) {
          const u = x + 128 + side * 55;
          dial(c, u, y + 77, 38, '#3d585e', 0, tau, 5);
          for (let k = -4; k <= 4; k++) {
            const a = 0.584 * k;
            stroke(
              c,
              u + 40 * Math.sin(a),
              y + 77 - 40 * Math.cos(a),
              u + 47 * Math.sin(a),
              y + 77 - 47 * Math.cos(a),
              enamel,
              3,
            );
          }
        }
      } else {
        for (const k of [-1, 0, 1]) {
          const u = x + 128 + 76 * k;
          dial(c, u, y + 77, 19, '#243036', 0, tau, 3);
          label(c, String(k + 2), u, y + 43, enamel, 15);
          stroke(c, u - 17, y + 108, u + 17, y + 108, enamel, 3);
        }
      }
      for (const u of [x + 12, x + 244]) {
        dial(c, u, y + 12, 5, '#223840', 0, tau, 4);
        stroke(c, u - 6, y + 15, u + 6, y + 9, '#0e1722', 2);
      }
    });
  });
  c.fillStyle = '#ffbd27';
  c.fillRect(0, 768, 1024, 256);
  for (let i = 0; i < 6; i++) {
    label(c, 'РУД', i * 128 + 64, 855, black, 37);
    label(c, String(i + 1), i * 128 + 64, 903, black, 46);
  }
  return texture;
}

export function createMriyaDisplays(bag: DisposableBag, tag: string) {
  const { ctx: c, texture } = createPaint(1024, 768, bag, false);
  let last = -Infinity;
  return {
    stencils: engravings(bag, tag),
    placards: placards(bag),
    gauges: texture,
    update(f: FlightTelemetry, time: number) {
      if (time >= last && time - last < 1 / 24) return;
      last = time;
      c.fillStyle = black;
      c.fillRect(0, 0, 1024, 768);
      for (let i = 0; i < 8; i++) {
        c.save();
        c.translate(128 + (i % 4) * 256, 128 + 256 * Math.floor(i / 4));
        if (i === 0) gauge(c, 'ПРИБОР', 10, 0, 10, 0.01852 * f.iasKt, '×100 КМ/Ч');
        if (i === 1) artificialHorizon(c, f);
        if (i === 2) {
          const alt = f.altFt * 0.3048;
          gauge(c, 'ВЫС', 10, 0, 10, (alt % 1000) / 100, '×100 М', true);
          needle(c, tau * ((alt % 10000) / 10000), 54, ochre);
        }
        if (i === 3) gauge(c, 'ВАР', 8, -40, 40, f.vsiFpm * 0.00508, 'М/С');
        if (i === 4) compass(c, f.headingDeg);
        if (i === 5) gauge(c, 'АТМ', 8, -80, 80, f.oatC, '°C');
        if (i === 6) gauge(c, 'УА', 8, -5, 15, f.aoaDeg, 'ГРАД');
        if (i === 7) gauge(c, 'ОБ', 10, 0, 100, f.rpm / 25.18, '%');
        c.restore();
      }
      c.save();
      c.translate(128, 640);
      tapes(c, f);
      c.restore();
      texture.needsUpdate = true;
    },
  };
}
