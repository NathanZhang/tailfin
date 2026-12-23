type GlyphBounds = Pick<
  TextMetrics,
  | 'actualBoundingBoxLeft'
  | 'actualBoundingBoxRight'
  | 'actualBoundingBoxAscent'
  | 'actualBoundingBoxDescent'
  | 'width'
>;

export function fitLettering(bounds: GlyphBounds, width: number, height: number, italic: boolean) {
  const {
    actualBoundingBoxLeft: left,
    actualBoundingBoxRight: right,
    actualBoundingBoxAscent: above,
    actualBoundingBoxDescent: below,
  } = bounds;
  const slant = italic ? -0.18 : 0;
  const inkWidth = Math.max(left + right, bounds.width, 1);
  const inkHeight = Math.max(above + below, 72);
  const sx = Math.min(
    width / (inkWidth + Math.abs(slant) * inkHeight),
    (height / inkHeight) * (italic ? 1.45 : 1.35),
  );
  const sy = Math.min(height / inkHeight, sx * (italic ? 1.16 : 1.95));
  return { sx, sy, slant, dx: (left - right) / 2, dy: (above - below) / 2 };
}
