import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { sourceComments } from '../scripts/lint-comments.mjs';

function comments(path, source) {
  return sourceComments(path, source).map(({ start, end }) => source.slice(start, end));
}

it.each(['js', 'mjs', 'cjs', 'ts', 'cts', 'mts', 'd.ts'])(
  'reports line, block and doc comments in %s',
  (extension) => {
    const source =
      '/** docs */\nconst url = /* block */ "https://example.com"; // trailing\n// end';
    expect(comments('sample.' + extension, source)).toEqual([
      '/** docs */',
      '/* block */',
      '// trailing',
      '// end',
    ]);
  },
);

it.each(['jsx', 'tsx'])(
  'distinguishes %s text, strings, regex and template expressions',
  (extension) => {
    const source = [
      'const value = /[/*]/.test("//") ? "/* text */" : "ok";',
      'const label = `/* text */ ${value /* expression */}`;',
      'const view = <div> // text /* text */ { /* child */ } {label}</div>;',
    ].join('\n');
    expect(comments('sample.' + extension, source)).toEqual(['/* expression */', '/* child */']);
  },
);

it('scans CSS declaration values without treating quoted text or URLs as comments', () => {
  const css =
    'p { content: "/* literal */"; background: url(https://x/*file*/y); color: /* note */ red; }';
  expect(comments('site.css', css)).toEqual(['/* note */']);
});

it('checks HTML, templates and embedded code without interpreting data as markup', () => {
  const source = [
    '<div title="<!-- literal -->"></div><template><!-- note --></template>',
    '<script>const x = "<!-- string -->"; // script\n</script>',
    '<style>p { color: /* style */ blue; }</style>',
  ].join('\n');
  expect(comments('index.html', source)).toEqual(['<!-- note -->', '// script', '/* style */']);
});

it('recognizes Go build and embed directives and skips literal contents', () => {
  const source = [
    '//go:build windows',
    'package main',
    '//go:embed assets/*',
    'var url = "https://example.org" // note',
    'var raw = `/* text */`',
    "var quote = '\\'' /* block */",
  ].join('\n');
  expect(comments('main.go', source)).toEqual(['// note', '/* block */']);
});

it('preserves machine input and license notices and rejects extra prose', () => {
  expect(
    comments(
      'tool.mjs',
      '#!/usr/bin/env node\n// SPDX-License-Identifier: MIT\n/* Copyright 2026 Example */',
    ),
  ).toEqual([]);
  expect(comments('src/vite-env.d.ts', '/// <reference types="vite/client" />')).toEqual([]);
  const environment = ['//', '@vitest-environment', 'jsdom'].join(' ');
  expect(comments('tests/view.test.tsx', environment + '\n// note')).toEqual(['// note']);
  expect(
    comments('website/index.html', '<!-- version --><!-- size:darwin-arm64 --><!-- notes -->'),
  ).toEqual(['<!-- notes -->']);
  expect(comments('index.html', '<!-- version -->')).toEqual(['<!-- version -->']);
  expect(comments('sample.ts', environment)).toEqual([environment]);
});

it('fails on new source files with exact locations and skips ignored and vendored files', ({
  onTestFinished,
}) => {
  const cwd = mkdtempSync(join(tmpdir(), 'tailfin-comments-'));
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: '1' };
  execFileSync('git', ['init', '-q'], { cwd, env });
  writeFileSync(join(cwd, '.gitignore'), 'cache.ts\n');
  writeFileSync(join(cwd, 'cache.ts'), '// ignored');
  mkdirSync(join(cwd, 'vendor'));
  writeFileSync(join(cwd, 'vendor', 'lib.js'), '// vendored');
  writeFileSync(join(cwd, 'new file.ts'), 'const x = 1;\r\n  /* note */\r\n');
  const script = join(import.meta.dirname, '../scripts/lint-comments.mjs');
  const result = spawnSync(process.execPath, [script], { cwd, env, encoding: 'utf8' });
  expect(result.status).toBe(1);
  expect(result.stderr.trim()).toBe('new file.ts:2:3: Source comments are not allowed.');
});
