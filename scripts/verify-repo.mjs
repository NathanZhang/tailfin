#!/usr/bin/env node
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, normalize, join, relative, resolve, isAbsolute } from 'node:path';
import ts from 'typescript';
import { uiCopyIssues } from './ui-copy.mjs';
import {
  assertAcyclic,
  checkFlightImport,
  checkPresentationImport,
  checkStorageAccess,
  checkUiControl,
  isValueImport,
} from './source-boundaries.mjs';

const root = resolve(import.meta.dirname, '..');
const sourceOnly = process.argv[2] === '--source-root';
process.chdir(sourceOnly ? resolve(process.argv[3]) : root);
const read = (file) => readFileSync(file, 'utf8');
const files = (folder) =>
  readdirSync(folder, { recursive: true })
    .map((file) => join(folder, file).replaceAll('\\', '/'))
    .filter((file) => statSync(file).isFile());

const src = files('src').filter((file) => /\.tsx?$/.test(file));
const project = JSON.parse(read('package.json'));
const inside = (folder, path) => {
  const part = relative(folder, path);
  return part !== '..' && !part.startsWith('../') && !part.startsWith('..\\') && !isAbsolute(part);
};
const moduleOf = (file) => file.split('/')[1];
const packages = new Set(Object.keys(project.dependencies));
const graph = new Map();
const runtimeImports = new Map();
const untranslated = [];

function checkImport(file, specifier, eager = false) {
  const match = /^(@[^/]+\/[^/]+|[^./][^/]*)/.exec(specifier);
  if (!specifier.startsWith('@/') && !specifier.startsWith('@engine/') && match) {
    if (['i18next', 'react-i18next'].includes(match[1]))
      assert.equal(moduleOf(file), 'i18n', file + ' should use the interface language provider');
    checkFlightImport(file, specifier);
    assert(packages.has(match[1]), file + ' imports undeclared package ' + specifier);
    return;
  }
  const local = specifier.split('?')[0];
  const target = normalize(
    local.startsWith('@/')
      ? 'src/' + local.slice(2)
      : local.startsWith('@engine/')
        ? 'src/' + local.slice(1)
        : join(dirname(file), local),
  ).replaceAll('\\', '/');
  assert(inside('src', target), file + ' depends on an external source tree via ' + specifier);
  const to = ['', '.ts', '.tsx', '/index.ts', '/index.tsx']
    .map((suffix) => target + suffix)
    .find((path) => existsSync(path) && statSync(path).isFile());
  assert(to, file + ' cannot resolve ' + specifier);
  const fromModule = moduleOf(file);
  const toModule = moduleOf(to);

  checkFlightImport(file, to);
  checkPresentationImport(file, to, eager);
  if (!file.startsWith('src/platform/storage/'))
    assert(
      !['src/platform/storage/catalog.ts', 'src/platform/storage/json-slot.ts'].includes(to),
      file + ' should use a domain store',
    );
  if (toModule === 'app' || toModule === 'ui') {
    assert(
      ['app', 'main.tsx', toModule].includes(fromModule),
      file + ' → ' + specifier + ' reverses the application boundary',
    );
  }
  if (fromModule === 'engine')
    assert.equal(toModule, 'engine', file + ' pulls flight policy into the renderer');
  if (fromModule === 'config')
    assert(
      ['contracts.ts', 'config'].includes(toModule) ||
        (file === 'src/config/fleet.catalog.ts' &&
          ['src/plugins/catalog.ts', 'src/riders/catalog.ts'].includes(to)),
      file + ' should depend only on data and contracts',
    );
  if (fromModule === 'world')
    assert(
      ['world', 'engine', 'config', 'contracts.ts'].includes(toModule) ||
        to.startsWith('src/platform/storage/'),
      file + ' → ' + to + ' bypasses world composition',
    );
  if (to.endsWith('.css')) return;
  graph.get(file).add(to);
  if (eager) runtimeImports.get(file).add(to);
}

for (const path of src) {
  graph.set(path, new Set());
  runtimeImports.set(path, new Set());
  const source = ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true);
  if (path.endsWith('.tsx')) untranslated.push(...uiCopyIssues(source));
  function visit(node) {
    checkStorageAccess(path, node);
    checkUiControl(node);
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      checkImport(path, node.moduleSpecifier.text, isValueImport(node));
    }
    if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      checkImport(path, node.argument.literal.text);
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      assert(ts.isStringLiteral(node.arguments[0]), path + ' uses an unbounded dynamic import');
      checkImport(path, node.arguments[0].text);
    }
    if (
      ts.isNewExpression(node) &&
      node.expression.getText() === 'URL' &&
      node.arguments?.[1]?.getText() === 'import.meta.url'
    ) {
      checkImport(path, node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}
assertAcyclic(runtimeImports);
assert.deepEqual(untranslated, [], 'Translate visible text and accessibility labels with useUi()');
const reached = new Set();
function follow(node) {
  if (reached.has(node)) return;
  reached.add(node);
  for (const dep of graph.get(node) ?? []) follow(dep);
}
follow('src/main.tsx');
assert.deepEqual(
  src.filter((f) => !f.endsWith('.d.ts') && !reached.has(f)),
  [],
  'Remove unused source modules',
);
console.log('Checked ' + src.length + ' TypeScript files and their dependency boundaries.');

if (sourceOnly) process.exit(0);

for (const file of files('studio').filter((p) => p.endsWith('.py'))) {
  for (const [, module] of read(file).matchAll(/^\s*from _shared\.(\w+) import /gm)) {
    assert(
      existsSync('studio/_shared/' + module + '.py'),
      file + ' imports missing studio module ' + module,
    );
  }
}

const titles = ['README.md', 'README.zh-CN.md'];
const referenced = new Set();
function verifyLinks(file) {
  const content = read(file);
  const links = [...content.matchAll(/(?:\]\(|(?:src|srcset|href)=")([^)"\s]+)/g)].map((m) => m[1]);
  for (const link of links) {
    if (/^(?:https?:|mailto:|#)/.test(link)) continue;
    const path = join(dirname(file), link.split(/[?#]/)[0]);
    assert(inside('.', path) && existsSync(path), file + ' points at missing ' + link);
    referenced.add(path.replaceAll('\\', '/'));
  }
  return links
    .filter((link) => !titles.includes(link) && !link.startsWith('#'))
    .toSorted((a, b) => a.localeCompare(b, 'en'));
}
const checks = titles.map(verifyLinks);
for (const title of titles) {
  const doc = read(title);
  const badges = [...doc.matchAll(/<img [^>]*img\.shields\.io\/[^>]*>/g)];
  for (const [img] of badges)
    assert.match(img, /height="20"/, title + ' has inconsistent badge heights');
}
for (const file of [
  'CHANGELOG.md',
  'SECURITY.md',
  'CODE_OF_CONDUCT.md',
  'CONTRIBUTING.md',
  ...files('docs').filter((path) => path.endsWith('.md')),
])
  verifyLinks(file);
for (const asset of files('docs')) {
  if (/\.(?:avif|webp|gif|png|jpe?g|svg)$/i.test(asset))
    assert(referenced.has(asset), 'Unreferenced documentation image ' + asset);
}
for (const link of checks[0]) {
  const form = link.match(/\/issues\/new\?template=([\w-]+\.yml)$/);
  if (form) assert(existsSync('.github/ISSUE_TEMPLATE/' + form[1]), 'Missing form ' + form[1]);
}
assert.deepEqual(checks[1], checks[0], 'Keep README links and media consistent across languages');
function verifyMotionPreview(data) {
  const u24 = (offset) => data.readUIntLE(offset, 3);
  assert.equal(data.toString('ascii', 12, 16), 'VP8X');
  const width = u24(24);
  const height = u24(27);
  let frames = 0;
  for (let offset = 12; offset < data.length;) {
    const bytes = data.readUInt32LE(offset + 4);
    const frame = offset + 8;
    assert(frame + bytes <= data.length, 'Truncated WebP chunk');
    if (data.toString('ascii', offset, offset + 4) === 'ANMF') {
      frames++;
      assert.deepEqual(
        [u24(frame), u24(frame + 3), u24(frame + 6), u24(frame + 9)],
        [0, 0, width, height],
        'Use complete frames in the README preview',
      );
      assert(data[frame + 15] & 2, 'Disable frame blending in the README preview');
    }
    offset = frame + bytes + (bytes & 1);
  }
  assert(frames > 1, 'Expected an animated README preview');
  return { width: width + 1, height: height + 1, frames };
}

function avifPreview(data) {
  assert.equal(data.toString('ascii', 4, 12), 'ftypavis', 'Expected an animated AVIF preview');
  const dimensions = data.indexOf('ispe');
  const samples = data.indexOf('stsz');
  assert(
    dimensions > 0 && samples > 0 && samples < data.indexOf('mdat'),
    'Missing AVIF dimensions or frame table',
  );
  return {
    width: data.readUInt32BE(dimensions + 8),
    height: data.readUInt32BE(dimensions + 12),
    frames: data.readUInt32BE(samples + 12),
  };
}

const html = read('index.html');
assert.equal(
  html.split(project.description).length,
  3,
  'Keep the package and both page descriptions in sync',
);
const loops = {};
for (const media of [
  'docs/media/tailfin.avif',
  'docs/media/tailfin.webp',
  'docs/media/tailfin-still.webp',
]) {
  const data = readFileSync(media);
  assert(data.length < 10_000_000, media + ' exceeds the README media budget');
  if (media.endsWith('.avif')) {
    loops.avif = avifPreview(data);
  } else {
    assert.equal(data.toString('ascii', 8, 12), 'WEBP');
    if (media.endsWith('/tailfin.webp')) loops.webp = verifyMotionPreview(data);
    else assert(!data.includes('ANMF'), 'Reduced-motion preview should be a still image');
  }
}
assert.deepEqual(loops.avif, loops.webp, 'Keep both README loops at the same size and frame count');
for (const match of html.matchAll(/(?:href|content)="%BASE_URL%([^"]+)"/g)) {
  const asset = join('public', match[1]);
  assert(inside('public', asset) && existsSync(asset), 'Missing ' + asset);
}
for (const path of files('public')) {
  assert(
    !/\.(?:blend\d*|mov|mp4|log|psd|env|tmp|DS_Store)$/i.test(path),
    'Unexpected public file ' + path,
  );
}
console.log('Checked localized guides, entry metadata and public files.');
execFileSync(process.execPath, ['scripts/check-webgpu.mjs', 'src', '--strict'], {
  stdio: 'inherit',
});
