import { LIVERIES, type AircraftFinish } from '@/config/liveries.catalog';
import { emblem, title } from './markings';
type Pen = CanvasRenderingContext2D;

export function racingColors(c: Pen, port: boolean, v: number, finish: AircraftFinish) {
  const { base, shadow, stripe, trim, foil, motif } = LIVERIES[finish.livery];
  c.save();
  c.translate(port ? 0 : 1, 1 - v + 0.31 * (1 - 0.54 / 2.15));
  const vertical = 0.31 / 2.15;
  c.scale(port ? 1 : -1, -vertical);
  const colors = c.createLinearGradient(0, -0.32, 0, 1.45);
  colors.addColorStop(0, shadow);
  colors.addColorStop(0.34, base);
  colors.addColorStop(0.63, base);
  colors.addColorStop(1, shadow);
  c.beginPath();
  c.rect(0, -0.54, 1, 2.15);
  c.clip();
  function arc(k: number, fill: string | CanvasGradient) {
    c.beginPath();
    c.moveTo(0, -0.52);
    c.lineTo(0, k - 0.019);
    c.bezierCurveTo(0.237, k + 0.035, 0.453, k - 0.079, 0.73, k + 0.184);
    c.bezierCurveTo(0.84, k + 0.285, 0.818, k + 1.21, 0.947, k + 1.59);
    c.lineTo(1, 1.6);
    c.lineTo(1, -0.54);
    c.closePath();
    c.fillStyle = fill;
    c.fill();
  }
  arc(0.034, trim);
  arc(0.012, foil);
  arc(-0.018, '#f6f4ed');
  arc(-0.031, colors);
  c.fillStyle = stripe;
  c.beginPath();
  c.moveTo(0.162, -0.34);
  if (motif === 'chevron') {
    c.lineTo(0.64, -0.13);
    c.lineTo(0.913, 0.761);
  } else c.bezierCurveTo(0.555, motif === 'ribbon' ? -0.24 : -0.05, 0.777, -0.213, 0.913, 0.761);
  c.bezierCurveTo(0.791, -0.21, 0.68, -0.33, 0.61, -0.347);
  c.lineTo(0.162, -0.34);
  c.fill();
  c.fillStyle = trim;
  c.beginPath();
  c.moveTo(0.495, -0.16);
  c.bezierCurveTo(0.71, -0.11, 0.824, 0.26, 0.952, 1.42);
  c.lineTo(0.982, 1.45);
  c.bezierCurveTo(0.83, 0.196, 0.802, -0.17, 0.495, -0.16);
  c.fill();
  c.fillStyle = foil;
  c.beginPath();
  c.moveTo(0.784, 0.171);
  c.lineTo(0.985, 1.489);
  c.lineTo(0.985, 1.625);
  c.fill();
  c.fillStyle = '#f3f5f7';
  c.fillRect(0.85, 1.29, 0.132, 0.022);
  c.fillStyle = trim;
  c.fillRect(0.85, 1.326, 0.13, 0.119);
  c.fillStyle = base;
  c.beginPath();
  c.moveTo(0.853, 0.715);
  c.lineTo(0.91, 1.29);
  c.lineTo(0.993, 1.29);
  c.lineTo(0.942, 0.715);
  c.fill();
  c.restore();
  const u = (t: number) => (port ? t : 1 - t);
  const y = (h: number) => 1 - v + 0.31 * (1 - (h + 0.54) / 2.15);
  const anchor = u(0.891);
  c.save();
  c.translate(anchor, y(0.943));
  c.transform(1, 0, port ? -0.4 : 0.4, 1, 0, 0);
  emblem(c, finish.airline, 0, 0, 0.087, 0.07, '#ffffff', foil);
  c.restore();
  title(c, finish.airline, u(0.352), y(0.112), 0.256, 0.0159, base, trim, true);
  emblem(c, finish.airline, u(port ? 0.197 : 0.51), y(0.113), 0.037, 0.024, base, trim);
  if (port) {
    c.save();
    c.beginPath();
    c.rect(0, 0.671, 1, 0.325);
    c.clip();
    c.transform(1, 0, -0.44, 1, 0.377, 0);
    c.fillStyle = base;
    c.fillRect(0.838, 0.67, 0.32, 0.33);
    c.fillStyle = stripe;
    c.fillRect(0.849, 0.67, 0.016, 0.33);
    c.fillStyle = trim;
    c.fillRect(0.792, 0.67, 0.033, 0.33);
    c.fillStyle = foil;
    c.fillRect(0.783, 0.67, 0.005, 0.33);
    c.restore();
  }
}

export function airlinerFin(c: Pen, finish: AircraftFinish) {
  const { base, shadow, stripe, trim, foil, motif } = LIVERIES[finish.livery];
  for (const port of [true, false]) {
    c.save();
    c.translate(port ? 0 : 2048, 1024);
    c.scale(port ? 1024 / 21 : -1024 / 21, -1024 / 11.2);
    c.beginPath();
    c.rect(0, 0, 21, 11.2);
    c.clip();
    const navy = c.createLinearGradient(0, 0, 0, 11.2);
    navy.addColorStop(0, stripe);
    navy.addColorStop(1, shadow);
    c.fillStyle = navy;
    c.fillRect(0, 0, 21, 11.2);
    for (const [delta, ink] of [
      [0, trim],
      [0.095, foil],
      [0.48, base],
      [0.69, stripe],
      [0.77, base],
    ] as const) {
      c.beginPath();
      c.moveTo(0, -2);
      c.lineTo(1, 1 - delta);
      if (motif === 'chevron') {
        c.lineTo(14, 2.7 - delta);
        c.lineTo(22, 8 - delta);
      } else c.bezierCurveTo(16, 1.73 - delta, 15, 4 - delta, 22, 7.84 - delta);
      c.lineTo(22, -2);
      c.fillStyle = ink;
      c.fill();
    }
    c.fillStyle = foil;
    c.fillRect(0, 10.688, 21, 0.139);
    c.save();
    c.translate(13.7, 6.6);
    c.transform(port ? 1 : -1, 0, -0.448, -1, 0, 0);
    emblem(c, finish.airline, 0, 0, 6.17, 3.95, '#f9f8ec', foil);
    c.restore();
    c.restore();
  }
}
