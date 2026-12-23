import { createHash } from 'node:crypto';
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { readManifest } from './release-manifest.mjs';

async function latest(get, publishedTag, pause) {
  const delays = [0, 2000, 6000];
  for (const wait of delays) {
    if (wait) await pause(wait);
    const response = await get('/latest');
    if (response.status === 404) {
      if (!publishedTag) return;
      continue;
    }
    if (!response.ok) throw new Error('Cannot query latest release: ' + response.status);
    const release = await response.json();
    if (!publishedTag || release.tag_name === publishedTag || wait === delays.at(-1))
      return release;
  }
  throw new Error('No stable release visible after publication');
}

function checkAsset(asset, file, size, sha256) {
  if (
    asset?.state !== 'uploaded' ||
    asset.size !== size ||
    (asset.digest && asset.digest !== 'sha256:' + sha256)
  ) {
    throw new Error('Missing or mismatched asset for ' + file);
  }
}

export async function websiteManifest(
  directory,
  { repository, token, publishedTag, request = fetch, pause = delay },
) {
  const api = 'https://api.github.com/repos/' + repository + '/releases';
  function get(path, accept = 'application/vnd.github+json') {
    return request(api + path, {
      headers: { Accept: accept, Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(20_000),
    });
  }
  const release = await latest(get, publishedTag, pause);
  if (!release) return;
  const { tag_name: tag, draft, prerelease, assets } = release;
  const manifest = assets.find((asset) => asset.name === 'latest.json');
  if (
    draft ||
    prerelease ||
    !Number.isSafeInteger(manifest?.id) ||
    !Number.isSafeInteger(manifest.size) ||
    manifest.size <= 0 ||
    manifest.size > 65536
  ) {
    throw new Error('Expected a published stable release with latest.json');
  }

  const download = await get('/assets/' + manifest.id, 'application/octet-stream');
  if (!download.ok) throw new Error('Cannot download latest.json: ' + download.status);
  const data = await download.bytes();
  checkAsset(manifest, 'latest.json', data.length, createHash('sha256').update(data).digest('hex'));
  const filename = join(directory, 'latest.json');
  writeFileSync(filename, data);
  const { version, platforms } = readManifest(filename);
  if (tag !== 'v' + version) throw new Error('Release tag and manifest disagree');
  for (const { file, size, sha256 } of Object.values(platforms)) {
    checkAsset(
      assets.find((entry) => entry.name === file),
      file,
      size,
      sha256,
    );
  }
  return filename;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const manifest = await websiteManifest(process.env.RUNNER_TEMP, {
    repository: process.env.GITHUB_REPOSITORY,
    token: process.env.GITHUB_TOKEN,
    publishedTag:
      process.env.GITHUB_EVENT_NAME === 'release' ? process.env.GITHUB_REF_NAME : undefined,
  });
  appendFileSync(process.env.GITHUB_OUTPUT, 'available=' + Boolean(manifest) + '\n');
  if (manifest)
    appendFileSync(process.env.GITHUB_ENV, 'TAILFIN_RELEASE_MANIFEST=' + manifest + '\n');
}
