import { TAILFIN_SYMBOL, TAILFIN_TRAIL } from '@/config/brand';
import { CREATOR, TAILFIN_MARKS, type Marking } from '@/config/liveries.catalog';
import { fillGlyph, monogram, nameplate } from './felix-signature';
import { GITHUB_MARK_PATH } from './github-mark';
import { fitLettering } from './lettering';
import { tailLetters } from './finish';

type Pen = CanvasRenderingContext2D;

export function lettering(
  ctx: Pen,
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  ink: string,
  italic = false,
) {
  if (!text) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.font = 'bold 100px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const { sx, sy, slant, dx, dy } = fitLettering(ctx.measureText(text), w, h, italic);
  ctx.scale(sx, sy);
  ctx.transform(1, 0, slant, 1, 0, 0);
  ctx.fillStyle = ink;
  ctx.fillText(text, dx, dy);
  ctx.restore();
}

export function emblem(
  c: Pen,
  mark: Marking,
  x: number,
  y: number,
  w: number,
  h: number,
  ink: string,
  accent: string,
) {
  if (!mark.visible) return;
  const name = mark.text.toUpperCase();
  if (name === CREATOR.airline.text) return monogram(c, x, y, w, h, ink, accent);
  if (name !== TAILFIN_MARKS.airline.text)
    return lettering(c, tailLetters(name), x, y, w, h * 0.76, ink, true);
  c.save();
  c.translate(x, y);
  c.scale(w / 64, h / 46);
  c.translate(-31, -32);
  c.fillStyle = ink;
  fillGlyph(c, TAILFIN_SYMBOL);
  c.fillStyle = accent;
  fillGlyph(c, TAILFIN_TRAIL);
  c.restore();
}

export function title(
  c: Pen,
  mark: Marking,
  x: number,
  y: number,
  w: number,
  h: number,
  ink: string,
  accent: string,
  race = false,
) {
  if (!mark.visible) return;
  const name = mark.text.toUpperCase();
  if (name === CREATOR.airline.text) return nameplate(c, x, y, w, h, ink, accent, race);
  if (name !== TAILFIN_MARKS.airline.text) return lettering(c, mark.text, x, y, w, h, ink, true);

  c.save();
  c.translate(x, y);
  c.scale(w / 88, h / 10);
  c.transform(1, 0, race ? -0.24 : -0.14, 1, -43.5, -5);
  c.fillStyle = ink;
  fillGlyph(
    c,
    'M0 0H10V2.2H6.3V10H3.7V2.2H0Z M12 10L15.95 0H19.5L23.4 10H20.6L19.88 8H15.4L14.7 10Z M16.15 5.95H19.14L17.64 1.94Z M27 0H29.65V10H27Z M35 0H37.6V7.8H43.45V10H35Z M49 0H58V2.15H51.6V4.25H57.35V6.3H51.6V10H49Z M62.5 0H65.15V10H62.5Z M70.5 0H73.6L79 6.3V0H81.6V10H78.8L73.1 3.32V10H70.5Z',
  );
  c.fillStyle = accent;
  fillGlyph(c, 'M85.2 7.5L88.1 4.8V8.7L85.2 10.6Z');
  c.restore();
}

export function sponsor(
  ctx: Pen,
  service: 'github' | 'x',
  mark: Marking,
  x: number,
  y: number,
  w: number,
  h: number,
  surface: 'cirrus' | 'wing' | 'airliner',
  accent: string,
) {
  if (!mark.visible || !mark.text) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w / 6, h);
  const light = surface === 'cirrus';
  const ink = light ? '#f5f8f7' : '#10243e';
  ctx.fillStyle = ink;
  const diameter = { cirrus: 0.74, wing: 0.86, airliner: 0.91 }[surface];
  const label = service === 'x' ? '@' + mark.text : mark.text;
  const showWord = service === 'github' && label.length <= 9;
  ctx.font = 'bold 100px Arial, sans-serif';
  const span = Math.min(
    showWord ? 2.41 : 5.7 - diameter,
    (ctx.measureText(label).width / 100) * 1.09,
  );
  const group = diameter + 0.21 + span + (showWord ? 2.37 : 0);
  ctx.translate(-group / 2, 0);
  ctx.save();
  if (service === 'x') {
    ctx.translate(diameter / 2, 0);
    ctx.scale(diameter, 1);
    fillGlyph(
      ctx,
      'M-.46 -.46H-.17L.48 .46H.19ZM-.44 .46H-.29L.44 -.46H.29Z M-.31 -.38H-.22L.32 .38H.23Z',
    );
  } else {
    ctx.scale(diameter / 23, 1 / 23);
    ctx.translate(-0.5, -12);
    fillGlyph(ctx, GITHUB_MARK_PATH);
  }
  ctx.restore();
  if (showWord) {
    lettering(ctx, 'GitHub', diameter + 1.15, 0, 1.99, 0.74, ink);
    ctx.fillStyle = accent;
    ctx.fillRect(diameter + 2.28, -0.42, 0.056, 0.84);
  }
  lettering(ctx, label, group - span / 2, 0, span, 0.76, ink);
  ctx.restore();
}
