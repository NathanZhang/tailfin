import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { draft, git } from './changelog.mjs';
import { assertVersion, extractNotes } from './release-manifest.mjs';

function nextVersion(current, target) {
  const index = ['major', 'minor', 'patch'].indexOf(target);
  if (index === -1) return assertVersion(target);
  const parts = current.split('-')[0].split('.').map(Number);
  parts[index]++;
  parts.fill(0, index + 1);
  return assertVersion(parts.join('.'));
}

function newer(version, previous) {
  const parts = (v) => v.split(/\.|-beta\./).map(Number);
  const a = parts(version);
  const b = parts(previous);
  for (let i = 0; i < 4; i++) {
    if (a[i] !== b[i]) return (a[i] ?? Infinity) > (b[i] ?? Infinity);
  }
  return false;
}

const { values, positionals } = parseArgs({
  options: { 'dry-run': { type: 'boolean' } },
  allowPositionals: true,
});
if (positionals.length !== 1) {
  throw new Error('Usage: pnpm release:prepare <patch|minor|major|X.Y.Z[-beta.N]> [--dry-run]');
}

const original = readFileSync('package.json', 'utf8');
const project = JSON.parse(original);
const current = assertVersion(project.version);
const next = nextVersion(current, positionals[0]);
const changelog = draft(readFileSync('CHANGELOG.md', 'utf8'));
const initial = changelog.versions.length === 0 && next.split('-')[0] === current;
if (git('tag', '--list', 'v' + next).trim()) throw new Error('Tag already exists: v' + next);
if (
  (!initial && !newer(next, current)) ||
  changelog.versions.some((version) => !newer(next, version))
) {
  throw new Error('Choose a version newer than the package and its existing release tags.');
}
const updated = changelog.promote(next);
extractNotes(updated, next);
if (values['dry-run']) {
  process.stdout.write(updated);
} else {
  project.version = next;
  const manifest = JSON.stringify(project, null, 2) + '\n';
  if (manifest !== original) writeFileSync('package.json', manifest);
  try {
    writeFileSync('CHANGELOG.md', updated);
  } catch (error) {
    if (manifest !== original) writeFileSync('package.json', original);
    throw error;
  }
  console.log('Review package.json and CHANGELOG.md before tagging v' + next + '.');
}
