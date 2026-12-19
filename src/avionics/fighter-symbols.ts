import { stroke } from './jet-displays';

export type Context = CanvasRenderingContext2D;
export const rad = Math.PI / 180;
export const black = '#02040a',
  white = '#effaff',
  cyan = '#57e9ff',
  green = '#70ff72',
  amber = '#ffbb31',
  edge = '#92bfc6';

// Single-stroke lettering on a 6 x 9 grid. Each pair is a pen position,
// spaces lift the pen. Fixed advance keeps moving scales and counters aligned.
const glyphs: Record<string, string> = {
  '0': '204062674919070220 0762',
  '1': '123039 1959',
  '2': '02204062630969',
  '3': '012040626344 24446567491907',
  '4': '49400666',
  '5': '600004446567491907',
  '6': '51200207194967654404',
  '7': '00606119',
  '8': '204062635414030220 1405071949676554',
  '9': '18496762402002031464',
  A: '090320406369 0565',
  B: '090040626344046465674909',
  C: '6140200207194968',
  D: '09004062674909',
  E: '60000969 0454',
  F: '090060 0454',
  G: '61402002071949676434',
  H: '0009 0464 6069',
  I: '1050 3039 1959',
  J: '206067491907',
  K: '0009 0660 2469',
  k: '0009 0753 2569',
  L: '000969',
  M: '0900356069',
  N: '09006960',
  O: '204062674919070220',
  P: '09004062634404',
  Q: '204062674919070220 4669',
  R: '09004062634404 3469',
  S: '614020020314546567491908',
  T: '0060 3039',
  U: '000719496760',
  V: '003960',
  W: '0019345960',
  X: '0069 6009',
  Y: '003560 3539',
  Z: '00600969',
  '.': '3839',
  '-': '1454',
  '+': '143454 3137',
  '/': '0960',
  '%': '0960 0020220200 4767694947',
  '°': '2030413324121120',
};
export function text(
  c: Context,
  s: string,
  x: number,
  y: number,
  color = white,
  size = 14,
  align: 'left' | 'center' | 'right' = 'center',
) {
  const unit = size / 9;
  let pen = x + (align === 'left' ? 0 : align === 'right' ? -1 : -0.5) * (s.length * 9 - 3) * unit;
  const top = y - size / 2;
  c.beginPath();
  for (const char of s) {
    const glyph = glyphs[char] ?? '';
    for (let i = 0; i < glyph.length;) {
      if (glyph[i] === ' ') {
        i++;
        continue;
      }
      const u = pen + Number(glyph[i]) * unit;
      const v = top + Number(glyph[i + 1]) * unit;
      if (i === 0 || glyph[i - 1] === ' ') c.moveTo(u, v);
      else c.lineTo(u, v);
      i += 2;
    }
    pen += size;
  }
  c.lineWidth = Math.max(1.95, size * 0.136);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.strokeStyle = color;
  c.stroke();
}

export function path(c: Context, color: string, line: number, ...points: number[]) {
  c.strokeStyle = color;
  c.lineWidth = line;
  c.beginPath();
  c.moveTo(points[0]!, points[1]!);
  for (let i = 2; i < points.length; i += 2) c.lineTo(points[i]!, points[i + 1]!);
  c.stroke();
}
export function box(
  c: Context,
  x: number,
  y: number,
  w: number,
  h: number,
  color = edge,
  width = 1.6,
) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.strokeRect(x, y, w, h);
}
export function value(n: number, digits = 0) {
  return Number.isFinite(n) ? n.toFixed(digits) : '---';
}
export function bearing(heading: number) {
  return Number.isFinite(heading)
    ? String(((Math.round(heading) % 360) + 360) % 360).padStart(3, '0') + '°'
    : '---';
}
export function pointer(c: Context, x: number, y: number, height: number, color: string) {
  path(c, color, 2, x, y, x - height * 0.63, y + height, x + height * 0.63, y + height, x, y);
}
export function tick(
  c: Context,
  x: number,
  y: number,
  a: number,
  r: number,
  end: number,
  color: string,
  width = 1.6,
) {
  const dx = Math.sin(a),
    dy = -Math.cos(a);
  stroke(c, x + r * dx, y + r * dy, x + end * dx, y + end * dy, color, width);
}
