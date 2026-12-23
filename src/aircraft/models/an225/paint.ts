import type { AircraftFinish } from '@/config/liveries.catalog';
import { LIVERIES } from '@/config/liveries.catalog';
import { emblem, lettering, sponsor, title } from '../../markings';
import { line, joint, hatch, stains } from '../../panel-markings';
import type { PaintRig, Surface } from '../../flight-livery';

type Pen = CanvasRenderingContext2D;
const ink = '#18212d';
const porcelain = '#e3e3df';

export function flag(c: Pen, x: number, y: number, w: number, h: number) {
  c.save();
  c.translate(x - w / 2, y - h / 2);
  c.scale(w / 2, h);
  c.fillStyle = '#ab241e';
  c.fillRect(0, 0, 2, 1);
  c.strokeStyle = '#ecc46c';
  c.lineWidth = 0.02;
  c.beginPath();
  c.arc(0.286, 0.25, 0.121, -1.44, 2.94);
  c.stroke();
  line(c, 0.181, 0.138, 0.376, 0.388, 0.035, '#efc26b');
  line(c, 0.143, 0.202, 0.262, 0.106, 0.049, '#efc26b');
  line(c, 0.093, 0.443, 0.203, 0.312, 0.027, '#efc26b');
  c.restore();
}

function sides(
  c: Pen,
  width: number,
  height: number,
  length: number,
  depth: number,
  paint: (sign: number) => void,
) {
  for (const sign of [1, -1]) {
    c.save();
    c.translate(sign === 1 ? 0 : width, sign === 1 ? height / 4 : (3 * height) / 4);
    c.scale((sign * width) / length, height / (2 * depth));
    c.beginPath();
    c.rect(0, -depth / 2, length, depth);
    c.clip();
    paint(sign);
    c.restore();
  }
}

function stripes(c: Pen, finish: AircraftFinish) {
  const { base, trim, stripe } = LIVERIES[finish.livery];
  const historic = finish.livery === 'bourget';
  c.fillStyle = historic ? '#c3c4c1' : '#b9bfc3';
  c.beginPath();
  c.moveTo(0, 1.74);
  c.bezierCurveTo(12, 3.17, 26, 2.88, 47.83, 2.747);
  c.bezierCurveTo(59, 2.6, 66, -0.427, 78, -3.55);
  c.lineTo(80, 6);
  c.lineTo(0, 6);
  c.fill();
  c.beginPath();
  if (historic) {
    c.moveTo(0, 0.717);
    c.bezierCurveTo(4.372, 0.327, 6.74, 0.246, 12.05, 0.246);
    c.lineTo(48.986, 0.246);
    c.bezierCurveTo(61, 0.246, 69.19, -1.568, 75.7, -3.31);
    c.bezierCurveTo(62.07, 0.28, 58.27, 0.482, 49, 0.516);
    c.lineTo(11.86, 0.516);
    c.bezierCurveTo(4.814, 0.516, 3.54, 0.635, 0, 0.717);
    c.fillStyle = stripe;
    c.fill();
  } else {
    c.moveTo(0, 0.709);
    c.bezierCurveTo(9, -0.79, 17, 1.5, 32, 1.288);
    c.bezierCurveTo(55, 0.86, 57.434, 2.51, 73.67, -2.941);
    c.bezierCurveTo(50.52, 3.169, 43.136, 3.1, 27.16, 2.892);
    c.bezierCurveTo(9, 2.12, 3.64, 3.23, 0, 2.56);
    c.fillStyle = base;
    c.fill();
    c.beginPath();
    c.moveTo(0, 0.209);
    c.bezierCurveTo(14, -0.572, 34, 1.421, 53.65, 1.411);
    c.bezierCurveTo(29, 2.141, 21, 0.032, 0, 1.179);
    c.fillStyle = trim;
    c.fill();
    c.strokeStyle = porcelain;
    c.lineWidth = 0.093;
    c.stroke();
  }
}

function crewAccess(c: Pen, port: boolean, outline: string) {
  c.save();
  c.strokeStyle = outline;
  c.lineWidth = 0.046;
  if (port) {
    c.beginPath();
    c.roundRect(9.13, -0.269, 1.26, 2.18, [0.237, 0.237, 0.617, 0.617]);
    c.stroke();
    for (const x of [9.13, 10.39]) {
      line(c, x, 0.233, x, 0.528, 0.085, porcelain);
      line(c, x, 0.233, x, 0.528, 0.027, outline);
    }
    for (const y of [0.087, 1.24]) line(c, 9.082, y, 9.181, y, 0.056, ink);
    hatch(c, 13.599, 1.669, 1.29, 2.144, 0.192);
    line(c, 13.493, 1.116, 13.732, 1.116, 0.047, ink);
  } else {
    hatch(c, 11.137, -2.801, 0.928, 1.499, 0.188);
    c.strokeStyle = outline;
    c.lineWidth = 0.033;
    c.stroke();
    for (const y of [-3.178, -2.402]) line(c, 10.653, y, 10.789, y, 0.061, ink);
    line(c, 11.028, -2.743, 11.22, -2.743, 0.044, ink);
  }
  c.restore();
}

function skin(c: Pen, finish: AircraftFinish, tag: string) {
  const classic = finish.livery === 'bourget';
  const modern = finish.livery === 'antonov';
  const scheme = LIVERIES[finish.livery];
  const letteringInk = classic ? scheme.stripe : scheme.base;
  c.fillStyle = porcelain;
  c.fillRect(0, 0, 4096, 1152);
  sides(c, 4096, 1152, 80, 10.4, (sign) => {
    stripes(c, finish);
    c.save();
    c.globalAlpha = 0.64;
    for (let s = 1.998; s < 78; s += 1.288) joint(c, s, -5, s, 5, 0.009);
    for (const y of [-3.89, -2.94, -1.875, -0.947, 0.235, 1.309, 2.62, 3.506])
      joint(c, 6.81, y, 78, y, 0.009);
    for (const s of [
      5.112, 11.16, 15.245, 21.293, 25.15, 31.357, 44.192, 49.63, 56.765, 62.875, 71.186, 75.65,
    ])
      joint(c, s, -4.87, s, 4.1, 0.019);
    c.restore();
    joint(c, 8.97, -3.07, 8.074, 0.91, 0.033);
    joint(c, 8.074, 0.91, 8.776, 3.79, 0.036);
    joint(c, 5.933, -2.853, 8.962, -2.884, 0.036);
    joint(c, 8.865, -2.869, 20, -2.852);
    joint(c, 20, -2.852, 24.41, -3.853, 0.022);
    crewAccess(c, sign === 1, classic ? '#7e211f' : '#435262');
    for (const [x, y, w, h] of [
      [51.292, -2.613, 0.731, 0.954],
      [53.21, 0.478, 1.416, 2.143],
      [60.102, -1.64, 0.584, 0.592],
    ] as const) {
      hatch(c, x, y, w, h, 0.244);
      c.strokeStyle = '#372522ac';
      c.lineWidth = 0.023;
      c.stroke();
      for (const dy of [-0.273, 0.273])
        line(c, x - w / 2 - 0.038, y + dy, x - w / 2 + 0.139, y + dy, 0.069, ink);
      c.fillStyle = '#313b40';
      c.fillRect(x - 0.162, y - 0.141, 0.323, 0.054);
      c.fillStyle = '#ac2c17';
      c.fillRect(x - 0.052, y - 0.187, 0.109, 0.028);
    }
    for (const s of [17.277, 22.134, 45.319, 48.372, 58.994, 64.224]) {
      const y = s > 45 ? -1.886 : 0.358;
      hatch(c, s, y, 0.832, 0.571, 0.11);
      for (let j = 0; j < 8; j++)
        line(
          c,
          s - 0.22 + j * 0.071,
          y - 0.176,
          s - 0.269 + j * 0.071,
          y + 0.129,
          0.035,
          '#263743bb',
        );
    }
    for (let i = 0; i < 27; i++) {
      const x = 5.108 + i * 2.035;
      const y = Math.cos(x * 8.4) < 0 ? 2.341 : -1.732;
      c.fillStyle = '#24313c9d';
      c.fillRect(x, y, 0.171, 0.052);
      c.fillRect(x, y + 0.091, 0.127, 0.019);
    }
    stains(c, 263422, 80, 10.4, 1932);
    c.scale(sign, 1);
    if (classic) {
      lettering(c, '387', 6.934 * sign, 1.188, 1.566, 0.682, ink);
      if (sign === 1) {
        lettering(c, 'МРІЯ', 13.599, -0.365, 2.733, 0.631, letteringInk, true);
        lettering(c, 'АН-225', 13.599, 0.374, 1.845, 0.208, '#f7f3e8');
      }
    } else {
      lettering(c, 'ANTONOV 225', 6.11 * sign, -0.362, 3.331, 0.412, letteringInk);
      lettering(c, 'МРІЯ', 13.699 * sign, -0.388, 2.457, 0.629, letteringInk, true);
      if (modern) {
        c.fillStyle = '#1b62a4';
        c.fillRect(15.619 * sign - 0.613, -0.696, 1.226, 0.331);
        c.fillStyle = '#efbe29';
        c.fillRect(15.619 * sign - 0.613, -0.367, 1.226, 0.331);
      }
    }
    lettering(c, modern ? 'UR-82060' : tag, 59.273 * sign, -0.918, 5.543, 0.601, ink);
    const tone = classic ? '#303946' : scheme.shadow;
    title(c, finish.airline, 19.947 * sign, -1.549, 6.774, 0.843, tone, scheme.trim);
    sponsor(
      c,
      'github',
      finish.github,
      18.273 * sign,
      -0.754,
      3.916,
      0.342,
      'airliner',
      scheme.trim,
    );
    sponsor(c, 'x', finish.x, 21.9 * sign, -0.754, 3.426, 0.356, 'airliner', scheme.trim);
  });
}

function fin(c: Pen, f: AircraftFinish) {
  const s = LIVERIES[f.livery];
  c.fillStyle = porcelain;
  c.fillRect(0, 0, 1280, 1024);
  c.save();
  c.scale(1280 / 14, 1024 / 12);
  if (f.livery === 'bourget') flag(c, 9.091, 3.107, 1.992, 1.007);
  else {
    for (const [k, col] of [
      [0, s.base],
      [1, s.trim],
    ] as const) {
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(3.223, 9.033);
      c.bezierCurveTo(6.31, 7.474 + k, 9.896, 5.81 + k * 1.43, 12.023, 3.416 + k * 2.073);
      c.lineTo(11.777, 5.426 + 1.179 * k);
      c.closePath();
      c.fill();
    }
    emblem(c, f.airline, 8.389, 4.217, 2.575, 2.392, s.base, s.trim);
  }
  for (let x = 1; x < 13; x += 0.864) joint(c, x, 0, x - 2.098, 11);
  for (let y = 1.673; y < 11; y += 1.395) joint(c, 0, y, 13, y);
  joint(c, 10.08, 0.763, 7.846, 7.341, 0.035);
  joint(c, 7.846, 7.341, 8.395, 11.191, 0.027);
  joint(c, 0.921, 7.888, 8.873, 0.573, 0.021);
  for (let i = 0; i < 5; i++) hatch(c, 7.315 + i * 0.355, 6.567 - i * 1.11, 0.467, 0.327, 0.053);
  c.translate(0, 6);
  stains(c, 394552, 14, 12, 372);
  c.restore();
}

function wings(c: Pen, f: AircraftFinish) {
  c.fillStyle = '#dbddda';
  c.fillRect(0, 0, 3584, 1344);
  c.save();
  c.scale(3584 / 90, 1344 / 34);
  c.translate(45, -21);
  for (const side of [-1, 1]) {
    c.save();
    c.scale(side, 1);
    const front = (x: number) => 21.684 + 0.598 * x;
    const back = (x: number) => 42.72 + Math.max(0, x - 13.28) * 0.335;
    const at = (x: number, t: number) => front(x) * (1 - t) + back(x) * t;
    for (let x = 2; x < 45; x += 1.315) {
      joint(c, x, front(x), x, back(x));
      if (x % 3 < 1.24) hatch(c, x + 0.562, at(x, 0.252), 0.648, 0.423);
      if (x % 4.0 < 1.731) {
        c.fillStyle = '#383d4011';
        c.fillRect(x, at(x, 0.663), 1.265, 0.481);
      }
    }
    for (const t of [0.065, 0.151, 0.288, 0.515, 0.601, 0.742, 0.791, 0.976]) {
      joint(c, 1, at(1, t), 13.28, at(13.28, t), t === 0.742 ? 0.045 : 0.017);
      joint(c, 13.28, at(13.28, t), 45, at(45, t), t === 0.742 ? 0.045 : 0.017);
    }
    for (const x of [5.37, 9.244, 13.59, 17.797, 21.948, 26.153, 30.322, 34.6, 39.76]) {
      joint(c, x, at(x, 0.609), x, back(x), 0.042);
      joint(c, x, front(x), x, at(x, 0.117), 0.029);
    }
    c.fillStyle = LIVERIES[f.livery].trim;
    c.fillRect(43.3, 46, 2, 9);
    c.translate(0, 38);
    stains(c, 38113, 45, 34, 901);
    c.restore();
  }
  for (const side of [-1, 1]) {
    c.save();
    c.translate(side * 29.343, 43.544);
    c.transform(1, 0.32 * side, 0, 1, 0, 0);
    lettering(
      c,
      side < 0 ? (f.livery === 'antonov' ? 'UR' : 'CCCP') : '82060',
      0,
      0,
      5.901,
      1.558,
      ink,
    );
    c.restore();
  }
  c.restore();
}

function tailplane(c: Pen) {
  c.fillStyle = '#e2e3df';
  c.fillRect(0, 0, 1024, 1024);
  c.save();
  c.scale(1024 / 17, 1024 / 18);
  for (let i = 0; i < 14; i++) joint(c, 0, i * 1.048, 17, i * 1.048 + 7);
  for (let x = 1.925; x < 17; x += 1.517) joint(c, x, 0, x, 18);
  joint(c, 0, 9.338, 17, 15.053, 0.049);
  c.translate(0, 9);
  stains(c, 4711, 17, 18, 306);
  c.restore();
}

function nacelle(c: Pen, f: AircraftFinish) {
  c.fillStyle = porcelain;
  c.fillRect(0, 0, 768, 1536);
  sides(c, 768, 1536, 5, 5.027, (sign) => {
    const s = LIVERIES[f.livery];
    if (f.livery === 'bourget') line(c, 0, 0.093, 5, 0.093, 0.133, s.stripe);
    else {
      c.fillStyle = s.base;
      c.beginPath();
      c.moveTo(0.684, -1.079);
      c.lineTo(1.487, 0.195);
      c.lineTo(4.489, 0.362);
      c.closePath();
      c.fill();
      c.fillStyle = s.trim;
      c.beginPath();
      c.moveTo(2.038, -0.336);
      c.lineTo(2.574, 0.03);
      c.lineTo(3.579, 0.039);
      c.closePath();
      c.fill();
    }
    for (const x of [0.387, 1.205, 2.703, 3.633, 4.616]) joint(c, x, -2.522, x, 2.52);
    for (const y of [-1.84, -0.584, 0.993, 1.552, 2.3]) joint(c, 0.206, y, 4.86, y, 0.008);
    hatch(c, 1.63, 0.588, 0.332, 0.314, 0.033);
    hatch(c, 3.863, -0.848, 0.424, 0.222, 0.027);
    for (let x = 0.68; x < 2.4; x += 0.216) line(c, x, 1.721, x + 0.113, 1.721, 0.037, ink);
    stains(c, 14989, 5, 5, 120);
    c.scale(sign, 1);
    lettering(c, 'Д-18Т', 0.785 * sign, 0.522, 0.511, 0.118, ink, true);
  });
}

export function wheelFinish(c: Pen) {
  c.save();
  c.translate(256, 256);
  const rubber = c.createRadialGradient(0, 0, 0, 0, 0, 254);
  rubber.addColorStop(0, '#c6c4be');
  rubber.addColorStop(0.27, '#adaca6');
  rubber.addColorStop(0.49, '#1b1b1c');
  rubber.addColorStop(0.61, '#373638');
  rubber.addColorStop(0.72, '#3d3c3d');
  rubber.addColorStop(0.933, '#353336');
  rubber.addColorStop(1, '#494544');
  c.fillStyle = rubber;
  c.fillRect(-256, -256, 512, 512);
  const ring = (r: number, width: number, color: string) => {
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.lineWidth = width;
    c.strokeStyle = color;
    c.stroke();
  };
  for (const r of [144, 151, 162, 204, 231]) {
    ring(r, 1.86, '#17161877');
    ring(r + 2, 1.02, '#9188898f');
  }
  for (let j = 0; j < 142; j++) {
    c.rotate(Math.PI / 71);
    line(c, 0, 212, 1, 228, 1.37, '#19191a47');
    if (j % 12 === 0) line(c, 0, 215, 0, 229, 2.28, '#88868844');
  }
  c.save();
  c.translate(-256, 0);
  c.scale(22, 22);
  stains(c, 793, 23, 23, 654);
  c.restore();
  for (const [r, count] of [
    [23, 12],
    [38, 18],
  ] as const) {
    for (let j = 0; j < count; j++) {
      c.rotate((Math.PI * 2) / count);
      c.beginPath();
      c.arc(r, 0, 5.16, 0, Math.PI * 2);
      c.fillStyle = '#151618';
      c.fill();
      c.strokeStyle = '#666768';
      c.lineWidth = 1.6;
      c.stroke();
    }
  }
  c.restore();
}

export function mriyaRig(tag: string): PaintRig {
  return {
    surfaces: new Map<string, Surface>([
      ['Skin', { width: 4096, height: 1152, draw: (c, f) => skin(c, f, tag) }],
      ['Fins', { width: 1280, height: 1024, draw: fin, field: 'airline' }],
      ['Wings', { width: 3584, height: 1344, draw: wings, field: 'paint' }],
      ['Stabilizer', { width: 1024, height: 1024, draw: tailplane, field: 'paint' }],
      ['Nacelles', { width: 768, height: 1536, draw: nacelle, field: 'paint' }],
    ]),
  };
}
