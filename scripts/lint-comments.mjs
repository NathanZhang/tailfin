import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isTokenComment, tokenize } from '@csstools/css-tokenizer';
import { parse } from 'parse5';
import ts from 'typescript';
import { goComments } from './lint-go-comments.mjs';

const license =
  /^(?:\/\/|\/\*+!?|<!--)\s*(?:SPDX-(?:FileCopyrightText|License-Identifier):\s*\S|Copyright\s+(?:\(c\)\s*)?\d{4})/i;

function directive(path, text, start) {
  if (license.test(text)) return true;
  if (path === 'website/index.html')
    return /^<!-- (?:version|edition|highlights|size:(?:darwin-(?:amd|arm)64|windows-amd64)) -->$/.test(
      text,
    );
  if (path === 'src/vite-env.d.ts')
    return start === 0 && text === '/// <reference types="vite/client" />';
  if (path.startsWith('tests/')) return start === 0 && text === '// @vitest-environment jsdom';
  return (
    path === 'src/aircraft/felix-signature.ts' &&
    text === '// oxlint-disable-next-line unicorn/no-array-fill-with-reference-type'
  );
}

function scriptComments(path, source) {
  if (!source.includes('//') && !source.includes('/*')) return [];
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest);
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false);
  const ranges = [];
  function visit(node) {
    if (ts.isJsxText(node) || ts.isJSDoc(node)) return;
    if (!ts.isToken(node)) return node.getChildren(file).forEach(visit);
    const length = node.getStart(file) - node.pos;
    if (!length) return;
    scanner.setText(source, node.pos, length);
    for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scanner.scan()) {
      if (
        kind === ts.SyntaxKind.SingleLineCommentTrivia ||
        kind === ts.SyntaxKind.MultiLineCommentTrivia
      )
        ranges.push({ start: scanner.getTokenPos(), end: scanner.getTextPos() });
    }
  }
  visit(file);
  return ranges;
}

function cssComments(css) {
  return tokenize({ css })
    .filter(isTokenComment)
    .map(([, , start, end]) => ({ start, end: end + 1 }));
}

function htmlComments(source) {
  const ranges = [];
  function visit(node) {
    const location = node.sourceCodeLocation;
    if (node.nodeName === '#comment')
      ranges.push({ start: location.startOffset, end: location.endOffset });
    if (node.tagName === 'script' || node.tagName === 'style') {
      const start = location.startTag.endOffset;
      const content = source.slice(start, location.endTag?.startOffset);
      const nested =
        node.tagName === 'script' ? scriptComments('inline.js', content) : cssComments(content);
      for (const range of nested)
        ranges.push({ start: start + range.start, end: start + range.end });
    }
    node.childNodes?.forEach(visit);
    if (node.content) visit(node.content);
  }
  visit(parse(source, { sourceCodeLocationInfo: true }));
  return ranges;
}

export function sourceComments(path, source) {
  let ranges;
  if (path.endsWith('.go')) ranges = goComments(source);
  else if (path.endsWith('.css')) ranges = cssComments(source);
  else if (path.endsWith('.html')) ranges = htmlComments(source);
  else ranges = scriptComments(path, source);
  return ranges.filter(({ start, end }) => !directive(path, source.slice(start, end), start));
}

function lint() {
  const files = execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    { encoding: 'utf8' },
  );
  for (const path of files.split('\0')) {
    if (!/\.(?:[cm]?[jt]sx?|css|html|go)$/.test(path)) continue;
    if (
      /(?:^|\/)(?:docs|vendor|assets|generated|dist|coverage|node_modules|\.worktrees|\.agents)\//.test(
        path,
      ) ||
      !existsSync(path)
    )
      continue;
    const source = readFileSync(path, 'utf8');
    for (const { start } of sourceComments(path, source)) {
      const lines = source.slice(0, start).split(/\r\n?|\n/);
      console.error(
        `${path}:${lines.length}:${lines.at(-1).length + 1}: Source comments are not allowed.`,
      );
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) lint();
