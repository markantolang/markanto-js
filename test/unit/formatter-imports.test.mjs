import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

// Mixed block modules also export content parsers. Authorize their local classifiers by name.
const classifiers = {
  'block-id': ['isIdentifier', 'headingSuffixAt', 'splitSameLineId'],
  blocks: ['closingHashes'],
  'code-fence': ['codeLanguageProblem', 'validCodeMeta'],
  containers: ['containerHeader', 'initialContainerProblem'],
  'definition-label': ['labelCloses'],
  grid: ['gridContinuation'],
  'line-facts': ['LineFacts'],
  'line-start': ['lineStart'],
  lists: ['taskState'],
  // The writer asks the reader what begins at a position and how a paragraph line ends; it does not call the reader.
  'inline/brackets': ['OpenBrackets'],
  'inline/lexemes': ['hasUnpairedBracket'],
  'inline/scanner': ['allowsSoftBreak', 'beginsAt', 'readToken'],
  paragraph: ['equalsOnly', 'hardBreakStart'],
  resources: ['bareAttributeCharacter', 'canonicalAttributes', 'hasAttrs', 'isBlockOnlyKind', 'resourceLine', 'startsMOpen', 'validDestinationValue'],
  tables: ['tableHeader'],
};
const lexical = new Set(['inline/boundaries', 'inline/entities', 'inline/markers', 'inline/tokens', 'inline/unicode', 'inline/work']);

const src = new URL('../../src/', import.meta.url);
const dir = new URL('formatter/', src);

function checkImports(file, code) {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest);
  const imported = new Set();
  function check(specifier, names) {
    if (!specifier.startsWith('.')) return;
    const target = new URL(specifier, new URL(file, dir));
    assert.notEqual(target.href, new URL('index.ts', src).href, file + ' imports the public parser');
    const parser = new URL('parser/', src).href;
    if (!target.href.startsWith(parser)) return;
    const module = target.href.slice(parser.length).replace(/\.ts$/u, '');
    for (const name of names ?? []) imported.add(module + '/' + name);
    if (file === 'lines.ts') {
      assert.ok(!names?.some(name => name.startsWith('starts') || name === 'isLinedHeaderIntroducer'), file + ' imports a start predicate');
    }
    if (lexical.has(module)) return;
    assert.ok(names?.length && names.every(name => classifiers[module]?.includes(name)),
      file + ' imports content from ' + specifier);
  }
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (!node.moduleSpecifier || node.isTypeOnly || node.importClause?.isTypeOnly) return;
      const bindings = node.exportClause ?? node.importClause?.namedBindings;
      const names = bindings?.elements?.filter(item => !item.isTypeOnly).map(item => (item.propertyName ?? item.name).text);
      if (node.importClause?.name) check(node.moduleSpecifier.text);
      if (!bindings?.elements?.length || names.length) check(node.moduleSpecifier.text, names);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const specifier = node.arguments[0];
      assert.ok(specifier && ts.isStringLiteralLike(specifier), file + ' uses a computed module path');
      check(specifier.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (file === 'lines.ts') {
    for (const required of ['line-start/lineStart', 'tables/tableHeader', 'resources/resourceLine']) {
      assert.ok(imported.has(required), file + ' must import ' + required);
    }
  }
}

test('formatter imports only lookups and lexical classifiers from the parser', () => {
  for (const file of readdirSync(dir, { recursive: true }).filter(path => path.endsWith('.ts'))) {
    checkImports(file, readFileSync(new URL(file, dir), 'utf8'));
  }
});

test('the formatter import rule covers the public entry point, re-exports and dynamic imports', () => {
  for (const code of [
    "import { parse } from '../index.ts'", "export * from '../index.ts'",
    "export { parseInline as reader } from '../parser/inline/scanner.ts'",
    "function load() { return import('../parser/resources.ts') }",
  ]) assert.throws(() => checkImports('example.ts', code), /imports/);
  checkImports('example.ts', "export type { Document } from '../index.ts'");
  checkImports('example.ts', "import { type Document } from '../index.ts'");
});
