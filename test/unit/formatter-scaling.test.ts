import assert from 'node:assert/strict';
import test from 'node:test';

import type { Document, Inline } from '../../src/ast.ts';
import { measureInlineWork, measureWork } from '../helpers/measure-work.ts';
import { format, parse, semanticDocumentEquals, validate } from '../../src/index.ts';
import { deeplyNestedList, doc, paragraph, text } from '../helpers/ast-builders.ts';

test('formats a 1000-deep list without recursion or quadratic reprocessing', () => {
  const document = doc([deeplyNestedList(1_000)]);
  assert.equal(validate(document).status, 'ok');
  const result = format(document);
  assert.equal(result.status, 'ok');
});

test('returns resource before traversing a 20000-deep list', () => {
  const result = format(doc([deeplyNestedList(20_000)]));
  assert.equal(result.status, 'resource');
  assert.equal(result.diagnostics[0]?.category, 'resource');
});

test('a wide document is not mistaken for nesting exhaustion', () => {
  const document: Document = {
    type: 'document',
    children: Array.from({ length: 10_000 }, (_, index) => paragraph([text(`p${index}`)])),
    footnotes: [],
  };
  assert.equal(format(document).status, 'ok');
});

test('an explicit formatter frame budget is honoured', () => {
  assert.equal(format(doc([deeplyNestedList(20)]), { maxFrames: 10 }).status, 'resource');
});

test('deep inline image alts use the explicit stack under the parser’s structural frame budget', () => {
  const depth = 12_000;
  const source = 'p ' + '!['.repeat(depth) + 'x' + '](u)'.repeat(depth) + '\n';
  for (const resourceBudget of [{}, { maxFrames: 0 }]) {
    const normal = parse(source, { resourceBudget });
    assert.equal(normal.status, 'ok');
    assert.equal(validate(normal.document, { resourceBudget }).status, 'ok');
    const written = format(normal.document, resourceBudget);
    assert.equal(written.status, 'ok');
    assert.equal(written.source, source);
    const strict = parse(written.source, { strict: true, resourceBudget });
    assert.equal(strict.status, 'ok');
    assert.deepEqual(semanticDocumentEquals(strict.document, normal.document), { status: 'ok', equal: true });
  }
});

test('maxMatrixSlots bounds the Grid occupancy matrix in every stage (M4)', () => {
  const grid2x1 = {
    type: 'document', footnotes: [],
    children: [{
      type: 'container', form: 'fenced', containerType: null, title: null,
      children: [{
        type: 'grid', columns: 2,
        rows: [{
          type: 'gridRow', cells: [
            { type: 'gridCell', column: 1, children: [paragraph([text('a')])] },
            { type: 'gridCell', column: 2, children: [paragraph([text('b')])] },
          ],
        }],
      }],
    }],
  } as unknown as Document;
  assert.equal(format(grid2x1, { maxMatrixSlots: 1 }).status, 'resource');
  assert.equal(validate(grid2x1, { resourceBudget: { maxMatrixSlots: 1 } }).status, 'resource');
  assert.equal(format(grid2x1, { maxMatrixSlots: 2 }).status, 'ok');
});

const gridDoc = (columns: unknown, rows = 1, colSpan?: unknown): Document => ({
  type: 'document', footnotes: [],
  children: [{
    type: 'container', form: 'fenced', containerType: 'X', title: null,
    children: [{
      type: 'grid', columns,
      rows: Array.from({ length: rows }, () => ({
        type: 'gridRow',
        cells: [{
          type: 'gridCell', column: 1, children: [paragraph([text('x')])],
          ...(colSpan === undefined ? {} : { colSpan }),
        }],
      })),
    }],
  }],
}) as unknown as Document;

test('a compact AST cannot name an unbounded Grid matrix without an explicit budget (B1)', () => {
  // ~200 bytes of AST, a multi-million-slot occupancy matrix. Before the default
  // limit `validate()`/`format()` allocated it (seconds of work, then `ok`), or
  // threw a native `RangeError: Invalid array length`. Now every stage rejects
  // it as `resource` with no allocation.
  for (const columns of [2 ** 32, 2 ** 32 - 1, 5_000_000, 2 ** 53, Number.MAX_SAFE_INTEGER]) {
    assert.equal(validate(gridDoc(columns, 1, columns)).status, 'resource', `validate columns=${columns}`);
    assert.equal(format(gridDoc(columns, 1, columns)).status, 'resource', `format columns=${columns}`);
  }
  // rows x columns: each dimension individually well under the limit, product over it
  assert.equal(format(gridDoc(400, 400, 400)).status, 'resource');
  assert.equal(validate(gridDoc(400, 400, 400)).status, 'resource');
  // an explicit budget above the slot count opts back in (a filled 50k-wide row)
  assert.equal(format(gridDoc(50_000, 1, 50_000), { maxMatrixSlots: 1_000_000 }).status, 'ok');
  assert.equal(
    validate(gridDoc(50_000, 1, 50_000), { resourceBudget: { maxMatrixSlots: 1_000_000 } }).status, 'ok',
  );
});

test('an explicit maxMatrixSlots cannot lift the hard matrix ceiling (B1-R1)', () => {
  // A caller may raise the default policy, but never past HARD_MAX_MATRIX_SLOTS.
  // `2**32` is already past the JavaScript array-length maximum; a budget of the
  // same size must not wave it through into an allocation / native RangeError.
  for (const explicit of [2 ** 32, Number.MAX_SAFE_INTEGER]) {
    const budget = { maxMatrixSlots: explicit };
    assert.equal(validate(gridDoc(2 ** 32, 1), { resourceBudget: budget }).status, 'resource');
    assert.equal(format(gridDoc(2 ** 32, 1), budget).status, 'resource');
  }
  // A matrix one slot past the hard ceiling is `resource` even with a budget
  // well above it — and the gate returns before any Array is allocated.
  const overCeiling = { maxMatrixSlots: 2_000_000 };
  assert.equal(validate(gridDoc(1_000_001, 1), { resourceBudget: overCeiling }).status, 'resource');
  const capped = format(gridDoc(1_000_001, 1), overCeiling);
  assert.equal(capped.status, 'resource');
  assert.match(capped.diagnostics[0]!.message!, /hard ceiling for maxMatrixSlots/u);
  // A previously valid opt-in stays valid: slots under the ceiling, budget above.
  assert.equal(format(gridDoc(50_000, 1, 50_000), { maxMatrixSlots: 200_000 }).status, 'ok');
  // An unusable budget value never disables the gate — it falls back to the
  // default policy, so a matrix past the default is still rejected.
  for (const bad of [NaN, Infinity, -1, '999999999' as unknown as number]) {
    assert.equal(format(gridDoc(500_000, 1), { maxMatrixSlots: bad }).status, 'resource', `format bad=${String(bad)}`);
    assert.equal(
      validate(gridDoc(500_000, 1), { resourceBudget: { maxMatrixSlots: bad } }).status, 'resource',
      `validate bad=${String(bad)}`,
    );
  }
});

test('no public API throws for a Grid dimension it cannot represent — resource or invalid, never RangeError', () => {
  const dims: unknown[] = [
    0, 1, -1, 3.5, NaN, Infinity, -Infinity, 2 ** 31, 2 ** 32, 2 ** 53 + 1,
    1e21, 1.8e308, '5', null, undefined, {},
  ];
  for (const columns of dims) {
    for (const colSpan of [undefined, columns]) {
      const doc = gridDoc(columns, 1, colSpan);
      for (const [label, run] of [['validate', () => validate(doc)], ['format', () => format(doc)]] as const) {
        let status: string;
        try { status = (run() as { status: string }).status; }
        catch (error) { assert.fail(`${label} threw for columns=${String(columns)}: ${(error as Error).message}`); }
        assert.ok(status === 'resource' || status === 'invalid', `${label} columns=${String(columns)} -> ${status}`);
      }
    }
  }
});

test('the parser shares the same matrix-budget gate', () => {
  // A parsed Grid is inherently source-bounded (every slot needs its own marker
  // or cell line), so the 100_000 default is only reachable from a very large
  // source; an explicit budget exercises the shared gate on a small one.
  const grid3 = '::: G\na\n--\nb\n--\nc\n:::\n';
  assert.equal(parse(grid3, { resourceBudget: { maxMatrixSlots: 2 } }).status, 'resource');
  assert.equal(parse(grid3, { resourceBudget: { maxMatrixSlots: 3 } }).status, 'ok');
  assert.equal(parse(grid3).status, 'ok');
});

test('formatter source probes stay bounded across hostile text and nested carriers', () => {
  for (const n of [512, 4096]) {
    for (const value of ['[a](('.repeat(n), '!['.repeat(n), '['.repeat(n), '<'.repeat(n) + '>']) {
      const d: Document = { type: 'document', footnotes: [], children: [paragraph([text(value)])] };
      const { result, units } = measureWork(() => format(d));
      assert.equal(result.status, 'ok');
      assert.ok(units <= 60 * value.length, `${value.slice(0, 5)}: ${units} probes for ${value.length} units`);
    }
  }
  for (const types of [['strong', 'em'], ['mark', 'strong', 'em']] as const) {
    for (const depth of [48, 384]) {
      let node: Inline = { type: 'text', value: 'a' };
      for (let i = 0; i < depth; i++) node = { type: types[i % types.length]!, children: [node] };
      const d: Document = { type: 'document', footnotes: [], children: [{ type: 'paragraph', children: [node] }] };
      const { result, units } = measureWork(() => format(d));
      assert.equal(result.status, 'ok');
      assert.ok(units <= 150 * result.source.length, `${depth} nested carriers: ${units} probes for ${result.source.length} units`);
      const strict = parse(result.source, { strict: true });
      assert.equal(strict.status, 'ok', result.source);
      assert.deepEqual(strict.document, d);
    }
  }
});

test('nested metadata text takes bounded source probes', () => {
  for (const depth of [48, 384]) {
    let node: Inline = { type: 'text', value: 'x](u) y' };
    for (let i = 0; i < depth; i += 1) {
      node = { type: 'metadataSpan', attrs: { lang: 'en' }, children: [{ type: 'em', children: [node] }] };
    }
    const document: Document = { type: 'document', footnotes: [], children: [{ type: 'paragraph', children: [node] }] };
    const { result, units } = measureWork(() => format(document));
    assert.equal(result.status, 'ok');
    assert.ok(units <= 32 * result.source.length, `${units} probes for ${result.source.length} units`);
  }
});

test('formatting nested image alts containing angle openers takes linear inline work', () => {
  let child: Inline = { type: 'inlineImage', src: 'u', alt: [] };
  for (let i = 0; i < 384; i++) {
    child = { type: 'inlineImage', src: 'u', alt: [{ type: 'text', value: '<' }, child] };
  }
  const doc: Document = { type: 'document', footnotes: [], children: [{
    type: 'paragraph', children: [{ type: 'text', value: 'see ' }, child],
  }] };
  const { result, units } = measureInlineWork(() => format(doc));
  assert.equal(result.status, 'ok');
  assert.ok(units < 48 * result.source.length, String(units / result.source.length));
});

test('successive definition closes and destination openers take linear writer work', () => {
  for (const count of [8, 32, 96, 384]) {
    const value = '[a' + ']:](u)'.repeat(count);
    const { result, units } = measureInlineWork(() => format(doc([paragraph([text(value)])])));
    assert.equal(result.status, 'ok');
    assert.ok(units < 32 * result.source.length, `${units} steps for ${result.source.length} units`);
  }
});

test('the writer budgets syntax for every empty image in a tight list header', () => {
  const images: Inline[] = Array.from({ length: 800 }, () => ({ type: 'inlineImage', src: '', title: '', alt: [] }));
  const document: Document = { type: 'document', footnotes: [], children: [{ type: 'list', kind: 'unordered', items: [
    { type: 'listItem', children: [{ type: 'paragraph', children: [
      { type: 'metadataSpan', attrs: { lang: 'en' }, children: [{ type: 'em', children: [
        { type: 'text', value: ' x' }, { type: 'strong', children: [{ type: 'text', value: ' x' }, ...images] },
      ] }] }, { type: 'text', value: ' | a' },
    ] }, { type: 'list', kind: 'unordered', items: [{ type: 'listItem', children: [{ type: 'paragraph', children: [{ type: 'text', value: '| ---' }] }] }] }] },
  ] }] };
  assert.equal(validate(document).status, 'ok');
  const result = format(document);
  assert.equal(result.status, 'ok');
  assert.deepEqual(parse(result.source, { strict: true }).document, document);
});
