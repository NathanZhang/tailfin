import { join, resolve } from 'node:path';
import { runnerImport } from 'vite';

export function catalogModule(root, entry) {
  const src = resolve(root, 'src');
  const alias = { '@': src, '@engine': join(src, 'engine') };
  return runnerImport(join(src, entry), { root, resolve: { alias } });
}
