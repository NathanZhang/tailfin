import * as THREE from 'three/webgpu';
import type { DisposableBag } from '@engine/core/disposable';
import { createPaint } from '@engine/three/canvas-texture';
import { lettering } from '../../markings';
import { fillGlyph } from '../../felix-signature';
import { hatch, joint, line, stains } from '../../panel-markings';
import { flag } from './paint';

type Pen = CanvasRenderingContext2D;
const ink = '#323339';
const edging = '#bec3c3';

function tiles(c: Pen, w: number, h: number, size: number, windward = false) {
  const cols = Math.ceil(w / size),
    rows = Math.ceil(h / size);
  c.fillStyle = windward ? '#8b9295' : '#bab8b3';
  c.fillRect(0, 0, w, h);
  let seed = 271705;
  const unit = () => (seed = Math.imul(seed, 48271) >>> 0) / 4294967296;
  for (let j = 0; j < rows; j++) {
    const y = j * size;
    const shift = (j % 2) * size * 0.5;
    const band = (unit() - 0.5) * 4;
    for (let i = 0; i <= cols; i++) {
      const s = i * size - shift;
      const x = Math.round((windward ? 197 : 230) + band + (unit() - 0.5) * (windward ? 16 : 10));
      c.fillStyle = windward
        ? 'rgb(' + x + ',' + (x + 4) + ',' + (x + 4) + ')'
        : 'rgb(' + x + ',' + (x - 2) + ',' + (x - 8) + ')';
      c.fillRect(s, y, size - 0.005, size - 0.006);
      if (unit() > 0.81)
        line(
          c,
          s + 0.016,
          y + size - 0.015,
          s + size - 0.008,
          y + size - 0.015,
          0.008,
          windward ? '#edeeda80' : '#6d686b3b',
        );
    }
  }
}

function nameplate(c: Pen, x: number, y: number) {
  c.save();
  c.translate(x, y);
  c.scale(0.065, 0.065);
  c.transform(1, 0, -0.164, 1, -23, -8);
  c.fillStyle = ink;
  fillGlyph(
    c,
    'M0 0H9V3H3.7V5H9V17H0Z M3.7 8V14H5.5V8Z ' +
      'M10.3 3H14V14H15.8V3H19.4V20.4H11.8V17.8H15.8V16.8H10.3Z ' +
      'M20.7 3H29.7V17H24.3V21H20.7Z M24.3 6V14H26.1V6Z ' +
      'M31 3H40V17H31V8H36.4V6H31Z M34.6 11V14H36.4V11Z ' +
      'M41.3 3H44.9V8H46.7V3H50.3V17H46.7V11H44.9V17H41.3Z',
  );
  c.restore();
}

function flank(c: Pen, sign: number) {
  const w = 34,
    h = 7.1;
  c.save();
  c.translate(sign === 1 ? 0 : 3072, sign === 1 ? 0 : 640);
  c.scale((sign * 3072) / w, 640 / h);
  c.beginPath();
  c.rect(0, 0, w, h);
  c.clip();
  tiles(c, w, h, 0.31);
  const y = (height: number) => 6.55 - height;
  const lip = c.createLinearGradient(0, y(1.36), 0, y(0.32));
  lip.addColorStop(0, '#c5c9c900');
  lip.addColorStop(1, '#c5c9c9bd');
  c.fillStyle = lip;
  c.fillRect(0, y(1.36), w, 1.91);
  const nose = c.createLinearGradient(0, 0, 1.71, 0);
  nose.addColorStop(0, '#cdcfcd');
  nose.addColorStop(0.54, '#d6d7d4ed');
  nose.addColorStop(1, '#d6d7d400');
  c.fillStyle = nose;
  c.fillRect(0, 0, 1.71, h);
  for (const s of [8.68, 13.299, 17.94, 22.586, 27.217]) {
    joint(c, s, 0, s, y(3.846), 0.024);
    line(c, s + 0.038, 0, s + 0.038, y(3.846), 0.034, '#e1dbce');
  }
  joint(c, 8.659, y(3.824), 27.27, y(3.824), 0.024);
  for (let j = 0; j < 44; j++) {
    const x = 8.79 + j * 0.416;
    line(c, x, y(3.851), x + 0.191, y(3.851), 0.042, '#605d59');
  }
  for (const x of [9.044, 11.534, 14.643, 18.839, 21.76, 23.92, 26.71, 28.433]) {
    const v = x === 9.044 ? y(2.192) : y(3.242);
    c.fillStyle = '#434341';
    c.fillRect(x, v, 0.307, 0.146);
    c.fillStyle = '#c6b193';
    c.fillRect(x + 0.019, v + 0.028, 0.261, 0.036);
  }
  for (const s of [7.517, 9.798, 26.983, 30.365]) joint(c, s, y(4.117), s, y(0.746));
  hatch(c, 28.326, y(2.216), 0.519, 0.694);
  hatch(c, 16.382, y(2.887), 0.731, 0.333, 0.044);
  line(c, 16.16, y(2.89), 16.6, y(2.89), 0.141, '#292728');
  c.fillStyle = '#383531';
  c.fillRect(26.69, y(5.927), 0.048, 2.39);
  c.fillStyle = '#4d4c4882';
  c.fillRect(7.721, y(1.235), 17.3, 0.162);
  c.save();
  c.translate(0, 3.45);
  stains(c, 86739, 34, 7, 981);
  c.restore();
  c.scale(sign, 1);
  nameplate(c, 23.503 * sign, y(2.562));
  flag(c, 26.602 * sign, y(3.341), 1.196, 0.621);
  lettering(c, 'СССР', 26.602 * sign, y(2.839), 1.08, 0.158, '#80241e');
  for (const [s, height, r] of [
    [8.992, 1.957, 0.093],
    [27.419, 3.171, 0.123],
    [28.835, 3.037, 0.102],
  ] as const) {
    c.beginPath();
    c.arc(s * sign, y(height), r, 0, Math.PI * 2);
    c.fillStyle = '#932519';
    c.fill();
  }
  c.fillStyle = '#22262b';
  c.fillRect(21.138 * sign - 0.244, y(2.697), 0.501, 0.213);
  c.fillRect(25.789 * sign - 0.214, y(2.707), 0.432, 0.211);
  c.restore();
}

function wing(c: Pen) {
  c.save();
  c.scale(1536 / 24.4, 1536 / 24);
  tiles(c, 24.4, 24, 0.257);
  c.translate(12.2, -8);
  for (const sign of [-1, 1]) {
    c.save();
    c.scale(sign, 1);
    for (const x of [3.005, 4.3, 5.57, 7.164, 9.145, 10.577, 11.781]) joint(c, x, 10, x, 31);
    for (let i = 0; i < 6; i++) joint(c, 3.035, 20.842 + i * 1.341, 11.99, 28.121 + i * 0.225);
    line(c, 2.687, 29.369, 11.981, 29.094, 0.524, edging);
    line(c, 2.892, 30.793, 11.957, 29.612, 0.071, '#797976');
    line(c, 7.296, 29.298, 7.296, 30.423, 0.046, ink);
    for (let j = 0; j < 13; j++)
      line(c, 3.302 + j * 0.642, 29.164, 3.302 + j * 0.642, 29.412, 0.082, '#dbd4c5');
    c.restore();
  }
  flag(c, 7.484, 26.779, 1.938, 1.16);
  lettering(c, 'СССР', -7.523, 26.797, 2.997, 0.971, '#9e211d');
  c.translate(-12.2, 20);
  stains(c, 79283, 24.4, 24, 1541);
  c.restore();
}

function rudder(c: Pen) {
  c.save();
  c.scale(1024 / 11, 896 / 9);
  tiles(c, 11, 9, 0.254);
  c.translate(-26, 14);
  c.scale(1, -1);
  const stroke = (a: number, b: number, x: number, y: number, r = 0.27) =>
    line(c, a, b, x, y, r, edging);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  stroke(26.981, 5.54, 27.261, 7.437, 0.319);
  stroke(27.261, 7.437, 33.984, 13.781, 0.338);
  stroke(33.905, 13.702, 36.477, 13.718, 0.357);
  stroke(36.369, 13.174, 35.115, 13.211);
  stroke(35.115, 13.211, 31.117, 7.702, 0.392);
  stroke(31.117, 7.702, 31.548, 7.323);
  stroke(31.548, 7.323, 33.296, 7.317);
  stroke(33.019, 10.194, 34.62, 9.251, 0.241);
  stroke(33.202, 7.412, 36.514, 13.376, 0.334);
  for (const [a, b, x, y] of [
    [31.17, 7.74, 35.14, 13.2],
    [33.08, 10.16, 34.62, 9.25],
    [31.59, 7.32, 33.01, 7.32],
  ] as const)
    line(c, a, b, x, y, 0.041, '#727477');
  stroke(30.871, 6.148, 32.889, 6.62);
  stroke(32.889, 6.62, 33.31, 7.337, 0.164);
  for (const y of [8.557, 10.798, 12.156]) joint(c, 27.104, y, 35.828, y, 0.01);
  c.translate(26, 9.5);
  stains(c, 7171, 11, 9, 415);
  c.restore();
}

function belly(bag: DisposableBag, mat: THREE.MeshStandardMaterial) {
  const { ctx: c, texture } = createPaint(1536, 2048, bag);
  c.scale(1536 / 24.4, 2048 / 34);
  tiles(c, 24.4, 34, 0.158, true);
  c.translate(12.2, 0);
  for (const sign of [-1, 1]) {
    c.save();
    c.scale(sign, 1);
    for (const [x, s, w, h] of [
      [0, 4.839, 0.815, 2.903],
      [3.061, 20.846, 1.702, 5.063],
    ] as const) {
      c.beginPath();
      c.roundRect(x, s, w, h, 0.094);
      c.lineWidth = 0.057;
      c.strokeStyle = '#605e5c';
      c.stroke();
      c.translate(0.022, 0.018);
      c.strokeStyle = '#eeeee6cd';
      c.lineWidth = 0.019;
      c.stroke();
      for (let k = 0; k < 6; k++) {
        c.fillStyle = '#6f7173';
        c.fillRect(x + w - 0.063, s + 0.186 + (k * (h - 0.451)) / 5, 0.061, 0.119);
      }
    }
    for (const x of [3.02, 7.275]) line(c, x, 29.266, x, 31.473, 0.046, ink);
    line(c, 2.74, 27.997, 11.969, 29.27, 0.043, '#625d5a');
    line(c, 0, 30.862, 2.451, 30.862, 0.063, '#635e59');
    c.restore();
  }
  c.translate(-12.2, 17);
  stains(c, 113970, 24.4, 34, 2600);
  const { ctx: bump, texture: surface } = createPaint(768, 1024, bag);
  surface.colorSpace = THREE.NoColorSpace;
  bump.scale(768 / 24.4, 1024 / 34);
  bump.fillStyle = '#46de44';
  bump.fillRect(0, 0, 24.4, 34);
  let seed = 194185;
  const unit = () => (seed = Math.imul(seed, 48271) >>> 0) / 4294967296;
  for (let i = 0; i < 216; i++) {
    for (let j = -1; j < 155; j++) {
      const a = Math.round(157 + 31 * unit());
      const b = Math.round(165 + 62 * unit());
      bump.fillStyle = 'rgb(' + a + ',' + b + ',0)';
      bump.fillRect((j + (i % 2) * 0.5) * 0.158, i * 0.158, 0.149, 0.149);
    }
  }
  mat.color.set(0xffffff);
  mat.map = texture;
  mat.roughness = 1;
  mat.roughnessMap = mat.bumpMap = surface;
  mat.bumpScale = 0.0021;
  mat.envMapIntensity = 0.567;
}

function blankets(bag: DisposableBag, mat: THREE.MeshStandardMaterial) {
  const { ctx: c, texture } = createPaint(512, 512, bag);
  c.scale(512 / 3.78, 512 / 3.78);
  tiles(c, 3.78, 3.78, 0.189);
  for (let i = 0; i < 4; i++) {
    const d = 0.945 * i;
    joint(c, d, 0, d, 3.78, 0.008);
    joint(c, 0, d, 3.78, d, 0.008);
  }
  c.translate(0, 1.89);
  stains(c, 573, 3.78, 3.78, 185);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  mat.map = mat.bumpMap = texture;
  mat.bumpScale = 0.008;
  mat.color.set(0xf3f1ef);
}

export function heatShield(bag: DisposableBag, mat: THREE.MeshStandardMaterial) {
  const { name } = mat;
  if (name === 'Belly') return belly(bag, mat);
  if (name === 'Blanket') return blankets(bag, mat);
  const [w, h] =
    name === 'Thermal'
      ? ([3072, 1280] as const)
      : name === 'Delta'
        ? ([1536, 1536] as const)
        : ([1024, 896] as const);
  const { ctx, texture } = createPaint(w, h, bag);
  if (name === 'Thermal') {
    flank(ctx, 1);
    flank(ctx, -1);
  } else if (name === 'Delta') wing(ctx);
  else rudder(ctx);
  mat.color.set(0xffffff);
  mat.map = texture;
  mat.bumpMap = texture;
  mat.bumpScale = 0.0076;
  mat.envMapIntensity = 0.396;
}

export function duralumin(bag: DisposableBag, mat: THREE.MeshStandardMaterial) {
  const { ctx: c, texture } = createPaint(2048, 576, bag);
  texture.colorSpace = THREE.NoColorSpace;
  c.fillStyle = '#86c189';
  c.fillRect(0, 0, 2048, 576);
  for (const y of [144, 432]) {
    c.save();
    c.translate(0, y);
    c.scale(25.6, 576 / 20.8);
    for (let i = 0; i < 60; i++)
      for (let j = -4; j < 4; j++) {
        const s = 1.998 + i * 1.288;
        const x = y === 144 ? s : 80 - s - 1.288;
        const z = 1.09 * j + 0.219;
        const r = Math.round(183 + 18 * Math.sin(7.91 * i + 31.222 * j));
        const well = c.createRadialGradient(
          x + 0.658,
          z + 0.543,
          0.004,
          x + 0.658,
          z + 0.543,
          0.807,
        );
        well.addColorStop(0, 'rgb(149,' + r + ',128)');
        well.addColorStop(1, 'rgb(114,' + (r + 13) + ',142)');
        c.fillStyle = well;
        c.fillRect(x, z, 1.287, 1.09);
        c.strokeStyle = '#308fa1';
        c.lineWidth = 0.029;
        c.strokeRect(x, z, 1.287, 1.09);
        c.fillStyle = '#92afbf';
        for (let k = 0; k < 10; k++) c.fillRect(x + 0.047, z + 0.063 + k * 0.106, 0.026, 0.026);
      }
    c.restore();
  }
  mat.roughnessMap = mat.metalnessMap = mat.bumpMap = texture;
  mat.bumpScale = 0.097;
  mat.metalness = 0.239;
}
