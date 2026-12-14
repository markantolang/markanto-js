import assert from 'node:assert/strict';
import test from 'node:test';

import type { Paragraph } from '../../src/ast.ts';
import type { SourceAnnotations } from '../../src/parser-contract.ts';
import { parse } from '../../src/index.ts';

/**
 * Every object node reachable from a parsed tree (any `{ type: string }` record,
 * plus the arrays that hold them) must be retrievable in the sidecar. This is
 * the recursive form D3 requires; it walks `Document` and `RecoveryDocument`
 * without a hand-written node list, so a future child-bearing node or a missed
 * `annotations.set` is caught.
 *
 * `AnnotatableNode` also covers the typeless `QuoteBlock` helper
 * (`{ level, block }`); the walker picks it up by shape.
 */
function collectNodes(root: unknown): object[] {
  const out: object[] = [];
  const seen = new Set<object>();
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const value = stack.pop();
    if (value === null || typeof value !== 'object' || seen.has(value)) continue;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const item of value) stack.push(item);
      continue;
    }
    const record = value as Record<string, unknown>;
    if (typeof record['type'] === 'string' || ('level' in record && 'block' in record)) out.push(value);
    for (const key of Object.keys(record)) stack.push(record[key]);
  }
  return out;
}

function assertFullyAnnotated(annotations: SourceAnnotations, root: unknown): void {
  const nodes = collectNodes(root);
  assert.ok(nodes.length > 0, 'walker found nodes');
  for (const node of nodes) {
    assert.equal(
      annotations.has(node),
      true,
      `unannotated ${(node as { type?: string }).type ?? 'quoteBlock'} node`,
    );
  }
}

test('virtual list-item / quote subtrees are fully annotated, tables included (M3)', () => {
  for (const source of [
    '- x\n\n  | A | B |\n  | --- | --- |\n  | 1 | 2 |\n',
    '> | A | B |\n> | --- | --- |\n> | 1 | 2 |\n',
    '- item\n\n  > quoted\n  > > deeper\n',
    '- a\n  - b\n    - c\n',
  ]) {
    const result = parse(source);
    assert.equal(result.status, 'ok', source);
    if (result.status === 'ok') assertFullyAnnotated(result.annotations, result.document);
  }
});

test('every node of an ok document is recursively annotated', () => {
  const source =
    '# A {#h}\r\n\r\nBody\r\nnext\\\r\nline\r\n{#p}\r\n\r\n```js\r\nx\r\n```\r\n{#c}\r\n\r\n<!-- a\r\nb -->\r\n\r\n---\r\n';
  const result = parse(source);
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') return;
  assertFullyAnnotated(result.annotations, result.document);
});

test('every nested Phase-2 inline node is annotated at its carrier extent', () => {
  const source = '**a *b* [c](https://example.org) `d` $`e`$ ~~f~~ ++g++ ==h== ^i^ ~j~[^n]**\n\n[^n]: note.\n';
  const result = parse(source);
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') return;
  assertFullyAnnotated(result.annotations, result.document);

  const paragraph = result.document.children[0];
  assert.equal(paragraph?.type, 'paragraph');
  if (paragraph?.type !== 'paragraph') return;
  const strong = paragraph.children[0];
  assert.equal(strong?.type, 'strong');
  if (strong?.type !== 'strong') return;
  const em = strong.children.find((node) => node.type === 'em');
  assert.ok(em);
  const annotation = result.annotations.forNode(em!);
  assert.equal(source.slice(annotation!.range.start.offset, annotation!.range.end.offset), '*b*');
});

test('every node of a recovery document is recursively annotated', () => {
  const source = 'before\n\n```math extra\nbody\n```\n\n<!-- unterminated\n';
  const result = parse(source, { errorRecovery: true });
  assert.equal(result.status, 'invalid');
  if (result.status !== 'invalid' || result.recovery === undefined) {
    assert.fail('expected an annotated recovery document');
    return;
  }
  assertFullyAnnotated(result.annotations, result.recovery);
});

test('block ranges slice back to the raw source (BOM removed, CRLF preserved)', () => {
  const source = '# A {#h}\r\n\r\nBody\r\n';
  const result = parse(source);
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') return;

  const heading = result.document.children[0]!;
  const paragraph = result.document.children[1]!;
  const h = result.annotations.forNode(heading)!;
  const p = result.annotations.forNode(paragraph)!;
  assert.equal(source.slice(h.range.start.offset, h.range.end.offset), '# A {#h}');
  assert.equal(source.slice(p.range.start.offset, p.range.end.offset), 'Body');

  const doc = result.annotations.forNode(result.document)!;
  assert.deepEqual([doc.range.start.offset, doc.range.end.offset], [0, source.length]);
});

test('a next-line {#id} suffix is inside the block range; error ranges exclude the terminator', () => {
  const ok = parse('Paragraph.\n{#p1}\n');
  assert.equal(ok.status, 'ok');
  if (ok.status === 'ok') {
    const p = ok.annotations.forNode(ok.document.children[0]!)!;
    assert.equal('Paragraph.\n{#p1}\n'.slice(p.range.start.offset, p.range.end.offset), 'Paragraph.\n{#p1}');
  }

  const rec = parse('##\n', { errorRecovery: true });
  assert.equal(rec.status, 'invalid');
  if (rec.status === 'invalid' && rec.recovery !== undefined) {
    const err = rec.recovery.children[0]!;
    const a = rec.annotations.forNode(err)!;
    // "##\n" — the error range is [0, 2), not [0, 3): no trailing LF.
    assert.deepEqual([a.range.start.offset, a.range.end.offset], [0, 2]);
  }
});

test('a footnote definition range covers its {#id} postfix (M4)', () => {
  for (const source of ['R.[^a]\n\n[^a]: note.\n{#note-id}\n', 'R.[^a]\n\n[^a]: note.\n{#note-id}']) {
    const result = parse(source);
    assert.equal(result.status, 'ok', source);
    if (result.status !== 'ok') continue;
    const definition = result.document.footnotes[0]!;
    const annotation = result.annotations.forNode(definition)!;
    assert.equal(
      source.slice(annotation.range.start.offset, annotation.range.end.offset),
      '[^a]: note.\n{#note-id}',
      source,
    );
  }
});

test('a Grid, its rows and its cells run from their first to their last content, without the blank lines beside it', () => {
  const source = ':::\n\nA\n\n--\n\nB\n\n==\n\n^\n\n--\n\nC\n\n:::\n';
  const result = parse(source);
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') return;
  const container = result.document.children[0];
  assert.ok(container?.type === 'container');
  const grid = container.children[0];
  assert.ok(grid?.type === 'grid');
  const slice = (node: object): string => {
    const { start, end } = result.annotations.forNode(node)!.range;
    return source.slice(start.offset, end.offset);
  };
  assert.equal(slice(grid), 'A\n\n--\n\nB\n\n==\n\n^\n\n--\n\nC');
  assert.deepEqual(grid.rows.map(slice), ['A\n\n--\n\nB', '^\n\n--\n\nC']);
  assert.deepEqual(grid.rows.map(row => row.cells.map(slice)), [['A', 'B'], ['C']]);
});

test('a footnote reference starts at its bracket, and the blanks before it belong to neither inline leaf beside them', () => {
  const source = 'Text  [^n] more.\n\n[^n]: Note.\n';
  const result = parse(source);
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') return;
  const paragraph = result.document.children[0];
  assert.equal(paragraph?.type, 'paragraph');
  if (paragraph?.type !== 'paragraph') return;
  const slices = paragraph.children.map((node) => {
    const { start, end } = result.annotations.forNode(node)!.range;
    return [node.type, source.slice(start.offset, end.offset), start.column, end.column];
  });
  assert.deepEqual(slices, [['text', 'Text', 1, 5], ['footnoteReference', '[^n]', 7, 11], ['text', ' more.', 11, 17]]);

  // A span around the text and the reference holds the blanks between them.
  const spanned = '*x [^n]*\n\n[^n]: Note.\n';
  const emphasised = parse(spanned);
  assert.equal(emphasised.status, 'ok');
  if (emphasised.status !== 'ok') return;
  const [emphasis] = (emphasised.document.children[0] as Paragraph).children;
  assert.equal(emphasis?.type, 'em');
  if (emphasis?.type !== 'em') return;
  const columns = [emphasis, ...emphasis.children].map((node) => {
    const { start, end } = emphasised.annotations.forNode(node)!.range;
    return [node.type, start.column, end.column];
  });
  assert.deepEqual(columns, [['em', 1, 9], ['text', 2, 3], ['footnoteReference', 4, 8]]);
});

test('a block starts at its first character that is no space or tab, after the prefixes of the blocks around it', () => {
  const cases: [source: string, blocks: string[]][] = [
    ['  # Title  \n', ['# Title  ']],
    [' ***\n', ['***']],
    ['  ```\n  code\n  ```\n', ['```\n  code\n  ```']],
    ['  ```math\nx\n ```\n', ['```math\nx\n ```']],
    ['  <!-- c -->\n', ['<!-- c -->']],
    ['   Text\n  more\n', ['Text\n  more']],
    ['\ta\n', ['a']],
    ['  a\n', [' a']],
    ['  | A |\n | --- |\n   | 1 |\n', ['| A |\n | --- |\n   | 1 |', '| A |', ' A ', '| 1 |', ' 1 ']],
    ['- Item\n\n    Deeper\n', ['- Item\n\n    Deeper', '- Item\n\n    Deeper', 'Item', 'Deeper']],
    ['>   Deep\n>  more\n', ['>   Deep\n>  more', 'Deep\n>  more', 'Deep\n>  more']],
    ['___\n\n  Text\n___\n', ['___\n\n  Text\n___', 'Text']],
    [':::\n  A\n--\n   B\n:::\n', [':::\n  A\n--\n   B\n:::', 'A\n--\n   B', 'A\n--\n   B', 'A', 'A', 'B', 'B']],
  ];
  for (const [source, blocks] of cases) {
    const result = parse(source);
    assert.equal(result.status, 'ok', source);
    if (result.status !== 'ok') continue;
    const inline = new Set(['text', 'softBreak']);
    const ranges = collectNodes(result.document.children)
      .filter(node => !inline.has((node as { type?: string }).type ?? ''))
      .map(node => result.annotations.forNode(node)!.range)
      .sort((a, b) => a.start.offset - b.start.offset || b.end.offset - a.end.offset);
    assert.deepEqual(ranges.map(range => source.slice(range.start.offset, range.end.offset)), blocks, source);
  }
});

test('an error starts where its block starts, and its error block keeps the lines from their first character', () => {
  const cases: [source: string, line: number, column: number][] = [
    ['  ##\n', 1, 3],
    ['  ```\ncode\n', 1, 3],
    ['Text.\n\n  <!-- c\n', 3, 3],
    ['   `a\n', 1, 4],
    ['    |a|b|\n|-|-|\n', 1, 5],
    ['___\n\n  ##\n___\n', 3, 3],
    ['- Item\n\n    ##\n', 1, 1],
  ];
  for (const [source, line, column] of cases) {
    const result = parse(source, { errorRecovery: true });
    assert.equal(result.status, 'invalid', source);
    if (result.status !== 'invalid' || result.recovery === undefined) continue;
    const first = result.diagnostics[0]?.range?.start;
    assert.deepEqual([first?.line, first?.column], [line, column], source);
    const error = result.recovery.children.find(child => child.type === 'errorBlock');
    assert.equal(result.annotations.forNode(error!)!.range.start.column, 1, source);
  }
});
