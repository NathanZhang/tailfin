type Pen = CanvasRenderingContext2D;

export function fillGlyph(c: Pen, path: string) {
  const outline = new Path2D(path);
  // oxlint-disable-next-line unicorn/no-array-fill-with-reference-type
  c.fill(outline, 'evenodd');
}

export const FY_WING = 'M2 8H54L60 21H12ZM16 26H53L46 37H34L28 57L12 68L24 37H20Z';
export const FY_FORK = 'M59 8H73L78 23L95 6H115L83 37L78 53L59 65L69 36Z';
export const FY_TIP = 'M34 62L58 46L55 56L30 72Z';

export function monogram(
  c: Pen,
  x: number,
  y: number,
  w: number,
  h: number,
  primary: string,
  accent: string,
) {
  c.save();
  c.translate(x, y);
  c.scale(w / 116, h / 72);
  c.translate(-58, -36);
  c.fillStyle = primary;
  fillGlyph(c, FY_WING);
  c.fillStyle = accent;
  fillGlyph(c, FY_FORK);
  fillGlyph(c, FY_TIP);
  c.restore();
}

const glyphs: Record<string, string> = {
  F: 'M0 0H8V2H2.45V4.2H7.05V6.2H2.45V10H0Z',
  E: 'M0 0H8V2H2.45V4.01H7.07V5.94H2.45V8H8V10H0Z',
  L: 'M0 0H2.45V8H7.9V10H0Z',
  I: 'M2.72 0H5.28V10H2.72Z',
  X: 'M0 0H2.78L4.38 3.18L6.37 0H9.13L5.79 4.91L8.78 10H6.02L4.37 6.74L2.41 10H-.32L2.96 4.97Z',
  Y: 'M-.37 0H2.24L4.3 3.91L6.45 0H9.05L5.47 6.07V10H3.06V6.07Z',
  A: 'M-.41 10L2.91 0H6.17L9.39 10H6.84L6.3 8H2.7L2.13 10ZM3.28 6H5.69L4.54 1.98Z',
  N: 'M0 0H2.85L6.45 6.08V0H8.7V10H5.93L2.33 3.84V10H0Z',
  G: 'M8.56 2.07H2.99L2.43 2.65V7.42L2.99 7.94H6.39V6.02H4.53V4.18H8.72V10H1.54L0 8.42V1.66L1.65 0H8.56Z',
};
export function nameplate(
  c: Pen,
  x: number,
  y: number,
  w: number,
  h: number,
  ink: string,
  accent: string,
  race = false,
) {
  c.save();
  c.translate(x, y);
  c.scale(w / 99, h / 10);
  c.transform(1, 0, race ? -0.245 : -0.09, 1, -49, -5);
  for (const [ch, dx] of [
    ['F', 0],
    ['E', 10.4],
    ['L', 20.85],
    ['I', 28.3],
    ['X', 36.68],
    ['Y', 55.45],
    ['A', 66.29],
    ['N', 77.98],
    ['G', 89.54],
  ] as const) {
    c.save();
    c.translate(dx, 0);
    c.fillStyle = ink;
    fillGlyph(c, glyphs[ch]!);
    c.restore();
  }
  c.fillStyle = accent;
  fillGlyph(c, 'M47.1 6.43L54.61 2.24L51.61 6.28L46.34 8.28Z');
  c.restore();
}
