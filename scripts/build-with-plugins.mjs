#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';
import { catalogModule } from './catalog-module.mjs';
import { parseGlb } from './parse-glb.mjs';

const host = resolve(import.meta.dirname, '..');
const usage = 'node scripts/build-with-plugins.mjs gliders=../gliders crew=../flight-crew';

export function sources(args) {
  assert(args.length, usage);
  const packs = new Map();
  for (const arg of args) {
    const match = /^([a-z][a-z0-9]*(?:-[a-z0-9]+)*)=(.+)$/.exec(arg);
    assert(match, usage);
    const [, id, source] = match;
    assert(
      !packs.has(id) && !existsSync(join(host, 'src/plugins/builtin', id)),
      'Duplicate package ' + id,
    );
    packs.set(id, resolve(source));
  }
  return packs;
}

async function copyTree(source, target, format) {
  await mkdir(target, { recursive: true });
  for (const file of await readdir(source, { withFileTypes: true })) {
    if (file.name.startsWith('.')) continue;
    const path = join(source, file.name),
      out = join(target, file.name);
    if (file.isDirectory()) await copyTree(path, out, format);
    else {
      assert(file.isFile() && format.test(file.name), 'Unexpected package file ' + path);
      await cp(path, out, { errorOnExist: true, force: false });
    }
  }
}

export async function assemble(root, packs) {
  const modules = [];
  for (const [id, repo] of packs) {
    const src = join(root, 'src/plugins/builtin', id);
    assert(existsSync(join(repo, 'src/manifest.ts')), 'Missing manifest for ' + id);
    await copyTree(join(repo, 'src'), src, /\.ts$/);
    await copyTree(
      join(repo, 'assets'),
      join(root, 'public/assets/plugins', id),
      /\.(?:glb|webp)$/,
    );
    modules.push('import pack' + modules.length + " from './builtin/" + id + "/manifest';");
  }
  const tuple = modules.map((_, i) => 'pack' + i).join(', ');
  const entry = join(root, 'src/plugins/extensions.ts');
  await writeFile(
    entry,
    modules.join('\n') + '\nexport const extensions = [' + tuple + '] as const;\n',
  );
}

async function validate(root, packs) {
  const run = (...args) => execFileSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
  run(join(host, 'scripts/verify-repo.mjs'), '--source-root', root);
  run(join(host, 'node_modules/typescript/bin/tsc'), '--noEmit');
  run(join(host, 'scripts/check-webgpu.mjs'), 'src', '--strict');
  const {
    module: { extensions },
  } = await catalogModule(root, 'plugins/extensions.ts');
  assert.deepEqual(
    extensions.map((p) => p.id),
    [...packs.keys()],
    'Package IDs must match their manifests',
  );
  await catalogModule(root, 'config/fleet.catalog.ts');
  await validateMedia(root, extensions);
}

export function requiredMedia(extensions) {
  const models = new Map();
  const covers = new Set();
  function addPhotos({ exterior, cockpit }) {
    covers.add(exterior + '.webp');
    covers.add(cockpit + '.webp');
  }
  for (const { vehicles, riders } of extensions) {
    for (const v of Object.values(vehicles)) {
      covers.add(v.art + '/hangar.webp');
      if (v.camera.cockpit) covers.add(v.art + '/cockpit.webp');
      for (const livery of v.liveries ?? []) if (livery.photos) addPhotos(livery.photos);
    }
    for (const spec of [...Object.values(vehicles), ...Object.values(riders)]) {
      const { model, requiredNodes } = spec.assets;
      if (!models.has(model)) models.set(model, new Set());
      for (const name of requiredNodes) models.get(model).add(name);
      for (const art of Object.values(spec.covers ?? {})) {
        if (typeof art === 'string') covers.add(art + '.webp');
        else {
          addPhotos(art);
          for (const photos of Object.values(art.liveries ?? {})) addPhotos(photos);
        }
      }
    }
  }
  return { models, covers };
}

export async function validateMedia(root, extensions) {
  const assets = join(root, 'public/assets');
  const { models, covers } = requiredMedia(extensions);
  for (const [path, required] of models) {
    const bytes = await readFile(join(assets, path));
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF', 'Invalid GLB ' + path);
    const scene = await parseGlb(bytes, async (uri) => {
      throw new Error(path + ' references an unpackaged resource ' + uri);
    });
    for (const name of required)
      assert(name && scene.getObjectByName(name), path + ' is missing ' + name);
  }
  for (const path of covers) {
    const bytes = await readFile(join(assets, path));
    assert(
      bytes.toString('ascii', 0, 4) === 'RIFF' &&
        bytes.toString('ascii', 8, 12) === 'WEBP' &&
        bytes.readUInt32LE(4) === bytes.length - 8,
      'Invalid WebP ' + path,
    );
  }
}

async function bundle(args) {
  const packs = sources(args);
  process.env.NODE_ENV = 'production';
  const base = join(host, '.local');
  await mkdir(base, { recursive: true });
  const output = await mkdtemp(join(base, 'flight-'));
  const root = join(output, 'source');
  let built = false;
  try {
    await mkdir(root);
    for (const file of [
      'src',
      'public',
      'package.json',
      'CHANGELOG.md',
      'index.html',
      'tsconfig.json',
      'vite.config.ts',
    ])
      await cp(join(host, file), join(root, file), { recursive: true });
    await assemble(root, packs);
    await validate(root, packs);
    const outDir = join(output, 'dist');
    await build({ root, build: { outDir, emptyOutDir: false } });
    built = true;
    console.log('Preview with pnpm preview ' + relative(host, output));
  } finally {
    await rm(built ? root : output, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--help')) console.log(usage);
  else await bundle(process.argv.slice(2));
}
