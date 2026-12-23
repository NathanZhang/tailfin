import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, readdir, realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

async function read(...parts) {
  const file = join(...parts);
  const text = (await readFile(file, 'utf8')).trim().replaceAll('\r\n', '\n');
  assert(text, 'Empty notice or manifest at ' + file);
  return text;
}

async function dependencyNotices(root, project) {
  const licenses = new Map();
  async function visit(parent, name) {
    const paths = createRequire(join(parent, 'package.json')).resolve.paths(name);
    const modules = paths?.find((dir) => existsSync(join(dir, name, 'package.json')));
    assert(modules, 'Missing desktop dependency ' + name);
    const dir = await realpath(join(modules, name));
    const pkg = JSON.parse(await read(dir, 'package.json'));
    const label = name + '@' + pkg.version;
    if (licenses.has(label)) return;

    const files = (await readdir(dir)).toSorted();
    const license = files.filter((file) => /^(licen[cs]e|copying)(\..*)?$/i.test(file));
    assert(license.length, 'Missing license text for ' + label);
    const notices = files.filter((file) => /^notice(\..*)?$/i.test(file));
    const texts = await Promise.all([...license, ...notices].map((file) => read(dir, file)));
    licenses.set(label, ['## ' + label + ' (' + pkg.license + ')', ...texts].join('\n\n'));
    for (const child of Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies })) {
      if (child.startsWith('@types/') || pkg.peerDependenciesMeta?.[child]?.optional) continue;
      await visit(dir, child);
    }
  }

  for (const name of Object.keys(project.dependencies)) await visit(root, name);
  await visit(root, 'tailwindcss');
  return [...licenses.values()].toSorted();
}

export async function desktopNotices(root, goRoot) {
  root = resolve(root);
  const project = JSON.parse(await read(root, 'package.json'));
  const three = join(root, 'node_modules/three');
  const meshopt = await read(three, 'examples/jsm/libs/meshopt_decoder.module.js');
  const copyright = meshopt.match(/^\/\/ (Copyright .+)$/m)?.[1];
  assert(copyright, 'Missing meshoptimizer copyright');
  const repo = project.repository.url.replace(/\.git$/, '');
  const credits = (await read(root, 'docs/third-party.md')).replace(
    /\]\(((?:\.\.\/)?[\w./#-]+)\)/g,
    (_, path) => {
      const kind = /(?:\.\w+|LICENSE)(?:#.*)?$/.test(path) ? 'blob' : 'tree';
      return '](' + new URL(path, repo + '/' + kind + '/main/docs/').href + ')';
    },
  );
  const dependencies = await dependencyNotices(root, project);
  return (
    [
      '# Tailfin ' + project.version + ' • ' + repo,
      await read(root, 'LICENSE'),
      credits,
      await read(root, 'public/assets/audio/audio-credits.txt'),
      '## Go standard library • https://go.dev',
      await read(goRoot, 'LICENSE'),
      '## Libraries bundled with Three.js',
      'meshoptimizer • https://github.com/zeux/meshoptimizer\n' + copyright + '\nMIT License',
      'Draco • https://github.com/google/draco\nGoogle Draco Team\nApache License 2.0',
      'Earcut • https://github.com/mapbox/earcut\nCopyright Mapbox\nISC License',
      'The MIT, Apache 2.0 and ISC license texts are included below.',
      ...dependencies,
    ].join('\n\n') + '\n'
  );
}
