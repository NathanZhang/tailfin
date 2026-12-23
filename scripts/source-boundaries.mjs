import { strict as assert } from 'node:assert';
import ts from 'typescript';

export function isValueImport(node) {
  if (ts.isExportDeclaration(node)) {
    if (node.isTypeOnly) return false;
    return (
      !node.exportClause ||
      !ts.isNamedExports(node.exportClause) ||
      node.exportClause.elements.length === 0 ||
      node.exportClause.elements.some((entry) => !entry.isTypeOnly)
    );
  }
  const clause = node.importClause;
  if (!clause) return true;
  if (clause.isTypeOnly) return false;
  const bindings = clause.namedBindings;
  return (
    !!clause.name ||
    !bindings ||
    ts.isNamespaceImport(bindings) ||
    bindings.elements.length === 0 ||
    bindings.elements.some((entry) => !entry.isTypeOnly)
  );
}

export function assertAcyclic(graph) {
  const seen = new Set();
  const visiting = new Set();
  function visit(file) {
    if (seen.has(file)) return;
    if (visiting.has(file)) {
      const stack = [...visiting];
      const path = stack.slice(stack.indexOf(file)).concat(file);
      throw new Error('Circular runtime dependency ' + path.join(' → '));
    }
    visiting.add(file);
    for (const target of graph.get(file) ?? []) visit(target);
    visiting.delete(file);
    seen.add(file);
  }
  for (const file of graph.keys()) visit(file);
}

const browserStores = new Set(['localStorage', 'sessionStorage', 'indexedDB', 'caches']);

export function checkStorageAccess(file, node) {
  if (file.startsWith('src/platform/storage/')) return;
  if (
    (ts.isIdentifier(node) && browserStores.has(node.text)) ||
    (ts.isElementAccessExpression(node) &&
      ts.isStringLiteral(node.argumentExpression) &&
      browserStores.has(node.argumentExpression.text))
  ) {
    throw new Error(file + ' should use a typed store from platform/storage');
  }
}

const nativeControls = new Set(['button', 'input', 'select', 'textarea']);
const controlRole = /^(button|checkbox|combobox|listbox|radio|slider|switch|textbox)$/;

export function checkUiControl(node) {
  let control;
  if (ts.isJsxOpeningLikeElement(node)) {
    if (!ts.isIdentifier(node.tagName) || !/^[a-z]/.test(node.tagName.text)) return;
    const tag = node.tagName.text;
    if (nativeControls.has(tag)) control = '<' + tag + '>';
    else {
      const role = node.attributes.properties.find(
        (prop) => ts.isJsxAttribute(prop) && prop.name.text === 'role',
      )?.initializer;
      const value = role && ts.isJsxExpression(role) ? role.expression : role;
      if (value && ts.isStringLiteralLike(value) && controlRole.test(value.text.trim()))
        control = `<${tag} role="${value.text}">`;
    }
  } else if (ts.isCallExpression(node)) {
    const tag = node.arguments[0];
    if (!tag || !ts.isStringLiteralLike(tag) || !nativeControls.has(tag.text)) return;
    const callee = node.expression;
    const name = ts.isPropertyAccessExpression(callee) ? callee.name : callee;
    if (ts.isIdentifier(name) && name.text === 'createElement') control = '<' + tag.text + '>';
  }
  if (control) {
    const source = node.getSourceFile();
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    throw new Error(
      `${source.fileName}:${line} renders ${control}. Use @ui-sdk/react or a shared UI control.`,
    );
  }
}

export function checkPresentationImport(file, target, eager) {
  const from = file.split('/')[1];
  const to = target.split('/')[1];
  if (to === 'i18n') {
    assert(
      ['i18n', 'ui', 'app', 'main.tsx'].includes(from),
      file + ' → ' + target + ' makes domain code depend on the interface language',
    );
    if (eager && target.startsWith('src/i18n/messages/')) {
      assert(target === 'src/i18n/messages/en.ts', file + ' eagerly loads ' + target);
    }
    if (target.startsWith('src/i18n/places/')) {
      assert.equal(
        file,
        target.replace('/places/', '/messages/'),
        file + ' bypasses the language pack for ' + target,
      );
    }
  }
  if (from === 'i18n') {
    assert(
      ['i18n', 'navigation'].includes(to),
      file + ' → ' + target + ' couples localization to a runtime feature',
    );
  }
}

const models = 'src/aircraft/models/';
const adapterFiles = new Set([
  'src/simulation/flight-input.ts',
  'src/simulation/flight-dynamics.ts',
]);
const isAdapter = (path) =>
  adapterFiles.has(path) ||
  path.startsWith('src/simulation/adapters/') ||
  /^src\/simulation\/.*-adapter\.ts$/.test(path);
const solver = (path) => path.startsWith('src/simulation/') && !isAdapter(path);

export function checkFlightImport(file, target) {
  const plugin = /^src\/plugins\/builtin\/[^/]+\//.exec(file)?.[0];
  if (plugin) {
    assert(
      target.startsWith(plugin) ||
        target.startsWith('src/plugins/sdk/') ||
        target === 'three' ||
        target.startsWith('three/'),
      file + ' bypasses the plugin SDK via ' + target,
    );
  }
  if (target.startsWith('src/plugins/builtin/') && !plugin) {
    assert(
      ['src/plugins/catalog.ts', 'src/plugins/extensions.ts'].includes(file) &&
        target.endsWith('/manifest.ts'),
      file + ' bypasses the plugin catalog via ' + target,
    );
  }
  if (target.startsWith(models)) {
    assert(
      file.startsWith(models) || file === 'src/aircraft/registry.ts',
      file + ' bypasses the aircraft registry via ' + target,
    );
  }
  if (file.startsWith('src/gameplay/') || solver(file)) {
    const domain = solver(file) ? solver(target) : target.startsWith('src/gameplay/');
    const data = target.startsWith('src/config/') || target === 'src/contracts.ts';
    const math = target === 'src/engine/core/math.ts';
    assert(
      domain || data || math,
      file + ' pulls a platform dependency into the flight step via ' + target,
    );
  }
}
