import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { REPOSITORY_URL as github } from '../src/platform/paths.ts';
import { releaseHighlights } from '../src/platform/release.ts';
import { describeAsset } from './release-assets.mjs';
import { readManifest } from './release-manifest.mjs';

const root = resolve(import.meta.dirname, '..');
const source = join(root, 'website');

function escapeHtml(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
}

export function homePage(template, { release, changelog = '', local = false } = {}) {
  const version = release ? 'v' + release.version + (local ? ' preview' : '') : '';
  const notes = releaseHighlights(changelog, release?.version ?? 'Unreleased');
  const highlights = notes.length
    ? '<ul>' + notes.map((line) => '<li>' + escapeHtml(line) + '</li>').join('') + '</ul>'
    : '';
  let html = template;
  if (release) {
    const directory = local ? './downloads' : github + '/releases/download/v' + release.version;
    html = html.replaceAll(github + '/releases/latest/download/', directory + '/');
    if (!local) {
      html = html.replace(
        github + '/archive/refs/heads/main.zip',
        github + '/archive/refs/tags/v' + release.version + '.zip',
      );
    }
  }
  return html
    .replace(/<!-- size:([a-z0-9-]+) -->/g, (_, key) =>
      release ? (release.platforms[key].size / 1e6).toFixed(1) + ' MB ' : '',
    )
    .replace('<!-- version -->', version)
    .replace('<!-- edition -->In development', version || 'In development')
    .replace('<!-- highlights -->', () => highlights);
}

export async function copyInstallers(directory, output, release) {
  const destination = join(output, 'downloads');
  await mkdir(destination, { recursive: true });
  for (const { file, size, sha256 } of Object.values(release.platforms)) {
    await copyFile(join(directory, file), join(destination, file));
    const asset = await describeAsset(destination, file);
    if (asset.size !== size || asset.sha256 !== sha256) throw new Error('Mismatched file ' + file);
  }
}

async function build() {
  const { values } = parseArgs({ options: { local: { type: 'boolean', default: false } } });
  const { local } = values;
  const desktop = join(root, '.local/desktop');
  const manifest = local ? join(desktop, 'latest.json') : process.env.TAILFIN_RELEASE_MANIFEST;
  const template = await readFile(join(source, 'index.html'), 'utf8');
  const release = manifest ? readManifest(manifest) : null;
  const changelog = local
    ? '## ' + release.version + '\n' + (await readFile(join(desktop, 'notes.md'), 'utf8'))
    : await readFile(join(root, 'CHANGELOG.md'), 'utf8');
  const html = homePage(template, { release, changelog, local });
  const output = join(root, '.local/website');
  await rm(output, { recursive: true, force: true });
  await mkdir(join(output, 'photos'), { recursive: true });
  if (local) await copyInstallers(desktop, output, release);
  for (const file of ['style.css', 'site.js', 'flight.mp4', 'tailfin.svg']) {
    await copyFile(join(source, file), join(output, file));
  }
  for (const photo of await readdir(join(source, 'photos'), { withFileTypes: true })) {
    if (!photo.isFile() || !/^[a-z0-9-]+\.(webp|jpg)$/.test(photo.name)) continue;
    await copyFile(join(source, 'photos', photo.name), join(output, 'photos', photo.name));
  }
  await writeFile(join(output, 'index.html'), html);
  console.log('Static website built in .local/website');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await build();
