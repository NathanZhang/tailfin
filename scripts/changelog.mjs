import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import conventionalCommits from 'conventional-changelog-conventionalcommits';
import { CommitParser } from 'conventional-commits-parser';
import { isVersion } from './release-manifest.mjs';

const { repository } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
);
const github = repository.url.replace(/\.git$/, '');
const parser = new CommitParser((await conventionalCommits()).parser);
const maintenance = new Set(['ci', 'docs', 'test', 'tests', 'deps']);
const sections = new Map([
  ['breaking', 'Breaking changes'],
  ['feat', 'Features'],
  ['fix', 'Fixes'],
  ['perf', 'Performance'],
  ['revert', 'Reverts'],
]);

export function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function plain(text) {
  return text
    .replace(/\p{Bidi_Control}/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/[&<>"@\\`*_[\]~|]/gu, (ch) => '&#' + ch.codePointAt(0) + ';');
}

function releaseTags() {
  if (git('rev-parse', '--is-shallow-repository').trim() !== 'false') {
    throw new Error('A full Git history is required. Run git fetch --unshallow first.');
  }

  return git('tag', '--merged', 'HEAD', '--list', 'v*', '--sort=-version:refname')
    .split('\n')
    .map((tag) => tag.slice(1))
    .filter(isVersion);
}

function candidates(base) {
  const fields = git(
    'log',
    '--no-show-signature',
    '--no-merges',
    '--min-parents=1',
    '-z',
    '--format=%H%x00%B',
    base ? 'refs/tags/v' + base + '..HEAD' : 'HEAD',
    '--',
  ).split('\0');
  const groups = new Map();
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const hash = fields[i];
    const message = fields[i + 1].trim();
    if (!message) continue;
    const { type, scope, subject, notes, revert } = parser.parse(message);
    const group = notes.length ? 'breaking' : revert ? 'revert' : type;
    const title = subject || revert?.header;
    if (!title || !sections.has(group) || (group !== 'breaking' && maintenance.has(scope)))
      continue;

    if (!groups.has(group)) groups.set(group, []);
    const prefix = scope ? '**' + plain(scope) + '** · ' : '';
    const link = '[`' + hash.slice(0, 7) + '`](' + github + '/commit/' + hash + ')';
    groups.get(group).push('- ' + prefix + plain(title) + ' (' + link + ')');
  }
  const blocks = [];
  for (const [key, label] of sections) {
    const entries = groups.get(key);
    if (entries) blocks.push('### ' + label, entries.join('\n'));
  }
  return blocks.join('\n\n');
}

const start = '<!-- commits:start -->';
const end = '<!-- commits:end -->';
const heading = '## Unreleased';

export function draft(text) {
  const markers = text.match(/<!-- commits:(?:start|end) -->/g);
  const first = text.indexOf(start);
  const after = text.indexOf(end) + end.length;
  if (markers?.length !== 2 || markers[0] !== start || markers[1] !== end) {
    throw new Error('Expected one pair of commit markers in CHANGELOG.md');
  }
  const headings = [...text.matchAll(/^##[ \t]+.+$/gm)];
  const from = (headings[0]?.index ?? 0) + heading.length;
  const to = headings[1]?.index ?? text.length;
  if (
    headings[0]?.[0] !== heading ||
    headings.slice(1).some(([h]) => h === heading) ||
    first < from ||
    after > to
  ) {
    throw new Error('Keep commit markers in the first section, ## Unreleased');
  }
  const curated = (text.slice(from, first) + text.slice(after, to)).trim();
  const versions = releaseTags();
  const generated = candidates(versions.find((v) => !v.includes('-')));
  const block = [start, generated, end].filter(Boolean).join('\n\n');
  return {
    versions,
    preview: text.slice(0, first) + block + text.slice(after),
    promote(version) {
      const notes = curated || generated;
      if (!notes) throw new Error('Write release notes under ## Unreleased first.');
      const pending = text.slice(first + start.length, after - end.length).trim();
      if (pending && pending !== generated) {
        throw new Error(
          'Save edits outside the commit markers and refresh the draft with pnpm changelog.',
        );
      }
      const section = [text.slice(0, from), start, end, '## ' + version, notes].join('\n\n');
      return section + (to === text.length ? '\n' : '\n\n' + text.slice(to));
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean' } } });
  const file = 'CHANGELOG.md';
  const current = readFileSync(file, 'utf8');
  const { preview } = draft(current);
  if (values['dry-run']) process.stdout.write(preview);
  else if (current !== preview) writeFileSync(file, preview);
}
