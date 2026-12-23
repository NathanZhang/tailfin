import ts from 'typescript';

const copyProps = new Set([
  'title',
  'label',
  'alt',
  'placeholder',
  'aria-label',
  'aria-description',
  'aria-valuetext',
  'detail',
  'description',
  'display',
]);
const constants = new Set([
  'Tailfin',
  'Felix Yang',
  'Esri World Imagery',
  'AWS Terrain',
  'NASA VIIRS',
  'OpenFreeMap',
  '© OpenMapTiles',
  '© OpenStreetMap contributors',
  'Photon · OpenStreetMap',
  'WebGPU',
  'WebGL',
  'WebP',
  'AVIF',
]);
const keyLegend =
  /^(?:\((?:(?:Shift|Ctrl|Alt|Cmd|Meta) \+ )*(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|Esc|Tab|Space|Enter|Backspace|Delete|Home|End|PgUp|PgDn)\)|(?:(?:Shift|Ctrl|Alt|Cmd|Meta) \+ )*(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|Esc|Tab|Space|Enter|Backspace|Delete|Home|End|PgUp|PgDn))$/;
const technicalToken =
  /^(?:[A-Z0-9]{2,5}|[A-Z0-9]{1,3}\/[A-Z0-9]{1,3}|(?:m|km|ft|kt|kts|fpm|nm|px|ms|fps|Hz|kHz|dB)(?:\s*·)?)$/;

function* fragments(node) {
  if (!node) return;
  if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) yield node;
  else if (
    ts.isJsxExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node)
  )
    yield* fragments(node.expression);
  else if (ts.isConditionalExpression(node)) {
    yield* fragments(node.whenTrue);
    yield* fragments(node.whenFalse);
  } else if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if (
      [
        ts.SyntaxKind.BarBarToken,
        ts.SyntaxKind.QuestionQuestionToken,
        ts.SyntaxKind.PlusToken,
      ].includes(op)
    ) {
      yield* fragments(node.left);
      yield* fragments(node.right);
    } else if (op === ts.SyntaxKind.AmpersandAmpersandToken) yield* fragments(node.right);
  } else if (ts.isTemplateExpression(node)) {
    yield node.head;
    for (const span of node.templateSpans) {
      yield* fragments(span.expression);
      yield span.literal;
    }
  }
}

export function uiCopyIssues(file) {
  const issues = [];
  function visit(node) {
    const child =
      ts.isJsxText(node) || (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent));
    const prop = ts.isJsxAttribute(node) && copyProps.has(node.name.getText(file));
    if (child || prop) {
      for (const piece of fragments(prop ? node.initializer : node)) {
        const value = piece.text.trim().replace(/\s+/g, ' ');
        if (
          !/\p{L}/u.test(value) ||
          constants.has(value) ||
          keyLegend.test(value) ||
          technicalToken.test(value)
        )
          continue;
        const line = file.getLineAndCharacterOfPosition(piece.getStart(file)).line + 1;
        issues.push(file.fileName + ':' + line + ' — ' + value);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return issues;
}
