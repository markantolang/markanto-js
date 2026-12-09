import assert from 'node:assert/strict';
import test from 'node:test';

import { checkCanonical, format, parse } from '../../src/index.ts';
import type { Document, List } from '../../src/ast.ts';
import { checkParsedCanonical } from '../../src/parser/canonical.ts';
import { createSourceAnnotationBuilder } from '../../src/parser-contract.ts';
import { openSource } from '../../src/source/index.ts';
import { loadCorpus } from '../helpers/corpus.ts';

test('accepts canonical source', () => {
  assert.deepEqual(checkCanonical('# Title\n'), { status: 'canonical', diagnostics: [] });
});

test('returns the canonical target for a tolerated surface', () => {
  const result = checkCanonical('## Title ##\n');
  assert.equal(result.status, 'noncanonical');
  if (result.status !== 'noncanonical') return;
  assert.equal(result.canonical, '## Title\n');
  assert.equal(result.diagnostics[0]?.message, 'surface differs from the canonical form');
});

for (const [name, source, message] of [
  ['BOM', '\ufeff# Title\n', 'input has a UTF-8 BOM'],
  ['CRLF', '# Title\r\n', 'input uses CRLF line endings'],
  ['missing final LF', '# Title', 'input does not end with exactly one newline'],
] as const) {
  test(`reports ${name}`, () => {
    const result = checkCanonical(source);
    assert.equal(result.status, 'noncanonical');
    assert.equal(result.diagnostics.some((entry) => entry.message === message), true);
  });
}

test('lone CR remains invalid Markanto transport', () => {
  const result = checkCanonical('# Title\r');
  assert.equal(result.status, 'invalid');
  assert.equal(result.diagnostics.some((entry) => entry.message?.includes('lone CR') === true), true);
});

test('semantic syntax errors remain invalid rather than noncanonical', () => {
  assert.equal(checkCanonical('##\n').status, 'invalid');
});

test('strict parsing uses the same specific canonicality diagnostics', () => {
  const result = parse('# Title\r\n', { strict: true });
  assert.equal(result.status, 'invalid');
  assert.equal(result.diagnostics[0]?.message, 'input uses CRLF line endings');
});

test('all canonical corpus targets are classified canonical', () => {
  let checked = 0;
  for (const fixture of loadCorpus().fixtures.values()) {
    if (!fixture.expect.normal.valid) continue;
    assert.equal(checkCanonical(fixture.expect.normal.canonical).status, 'canonical', fixture.id);
    checked += 1;
  }
  assert.ok(checked > 250, `expected all normally valid corpus cases, got ${checked}`);
});

test('a source whose tree could not be written is refused by every reader, with a range', () => {
  // A space written as a character reference is content before the footnote reference (§11.7).
  const source = 'x&#32;[^n]\n\n[^n]: y\n';
  const read = parse(source);
  assert.equal(read.status, 'invalid');
  assert.deepEqual(read.diagnostics.map(({ category, severity, range }) => [category, severity, range?.start.line, range?.start.column]),
    [['semantic', 'error', 1, 1]]);
  for (const options of [{ strict: true }, { readBack: true }, { strict: true, readBack: true }]) {
    assert.deepEqual(parse(source, options), read);
  }
  assert.deepEqual(checkCanonical(source), { status: 'invalid', diagnostics: read.diagnostics });
});

test('readBack accepts a tolerated spelling with its original annotations and advisories', () => {
  const source = '\ufeff>p\r\nq\r\n';
  const normal = parse(source);
  const checked = parse(source, { readBack: true });
  assert.equal(normal.status, 'ok');
  assert.equal(checked.status, 'ok');
  assert.deepEqual(checked.document, normal.document);
  assert.deepEqual(checked.diagnostics, normal.diagnostics);
  for (const [i, block] of checked.document.children.entries()) {
    assert.deepEqual(checked.annotations.forNode(block), normal.annotations.forNode(normal.document.children[i]!));
  }
  const written = format(checked.document);
  assert.equal(written.status, 'ok');
  assert.deepEqual(parse(written.source, { strict: true, readBack: true }).document, checked.document);
  assert.deepEqual(parse(source, { strict: true, readBack: true }).diagnostics, parse(source, { strict: true }).diagnostics);
});

test('readBack applies the source budget to the canonical spelling', () => {
  const resourceBudget = { maxSourceBytes: 1 };
  assert.equal(parse('a', { resourceBudget }).status, 'ok');
  const checked = parse('a', { resourceBudget, readBack: true, errorRecovery: true });
  assert.equal(checked.status, 'resource');
  assert.equal(checked.diagnostics[0]?.category, 'resource');
  assert.equal(checked.recovery, undefined);
});

test('a tree without a canonical spelling is reported at the block that has none, in strict mode and with readBack', () => {
  // The heading's `}` is written as a character reference. Written plainly after the code span, the line would end in
  // a malformed ID suffix, so the tree has no spelling. Normal mode without `readBack` does not ask for one.
  for (const [source, line] of [
    ['prefix\n\n# `a {#b`&#125;\n', 3],
    ['note Title\n___\n\nA\n\n# `a {#b`&#125;\n___\n', 6],
    [':::\nA\n--\nB\n\n# `a {#b`&#125;\n:::\n', 6],
  ] as const) {
    assert.equal(parse(source).status, 'ok', source);
    const starts = (options: Parameters<typeof parse>[1]) => {
      const result = parse(source, options);
      assert.equal(result.status, 'invalid', source);
      return result.diagnostics.map(({ category, severity, range }) => [category, severity, range?.start.line, range?.start.column]);
    };
    assert.deepEqual(starts({ strict: true }), [['semantic', 'error', line, 1]], source);
    assert.deepEqual(starts({ readBack: true }), [['semantic', 'error', line, 1]], source);
    assert.deepEqual(starts({ strict: true, readBack: true }), [['semantic', 'error', line, 1]], source);
    const checked = checkCanonical(source);
    assert.equal(checked.status, 'invalid', source);
    assert.deepEqual(checked.diagnostics.map(({ range }) => [range?.start.line, range?.start.column]), [[line, 1]], source);
  }
  const read = parse('prefix\n\n# `a {#b`&#125;\n', { readBack: true });
  assert.equal(read.diagnostics[0]?.message, 'source has no canonical form: the written source fails to parse: invalid block id suffix');
  // With recovery, one error block owns the document, and the diagnostic keeps the heading's range.
  const recovered = parse('prefix\n\n# `a {#b`&#125;\n', { readBack: true, errorRecovery: true });
  assert.equal(recovered.status, 'invalid');
  if (recovered.status !== 'invalid' || recovered.recovery === undefined) return;
  assert.deepEqual(recovered.recovery.children.map(child => child.type), ['errorBlock']);
  assert.deepEqual(recovered.diagnostics.map(({ range }) => range?.start.line), [3]);
});

test('a tree whose fault lies between its blocks is reported at the document', () => {
  // Two lists of one kind have no written boundary. Each alone has a spelling. The source is no witness of the
  // tree: it differs from what the writer gives.
  const source = '- a\n\n\n- b\n';
  const list = (value: string): List => ({ type: 'list', kind: 'unordered',
    items: [{ type: 'listItem', children: [{ type: 'paragraph', children: [{ type: 'text', value }] }] }] });
  const document: Document = { type: 'document', children: [list('a'), list('b')], footnotes: [] };
  const annotations = createSourceAnnotationBuilder(openSource(source));
  annotations.set(document, 0, source.length);
  const checked = checkParsedCanonical(source, document, annotations);
  assert.equal(checked.status, 'invalid');
  assert.deepEqual(checked.diagnostics.map(({ category, message, range }) => [category, message, range?.start.line, range?.start.column, range?.end.line]),
    [['semantic', 'unrepresentable document boundary', 1, 1, 5]]);
});
