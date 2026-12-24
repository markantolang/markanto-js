// What `format` reports of a tree that cannot be written (spec §7.2): the first block, in document order, that reads
// otherwise and none of whose child blocks does, with the indexes that lead to it.
import assert from 'node:assert/strict';
import test from 'node:test';

import type { Block, DefinitionList, Document, Inline, Table } from '../../src/ast.ts';
import { format, parse } from '../../src/index.ts';
import { firstDifference } from '../../src/writer/first-difference.ts';
import { deeplyNestedList, doc, listItem, paragraph, text, unorderedList } from '../helpers/ast-builders.ts';

// The four `=` between two highlights that touch are one run, which is no delimiter (§4.2).
const highlight = (value: string): Inline => ({ type: 'mark', children: [text(value)] });
const touching = (): Inline[] => [highlight('a'), highlight('b')];
const unwritable = () => paragraph(touching());
const quote = (children: Block[], attribution?: Inline[]): Block =>
  ({ type: 'blockQuote', children, ...(attribution !== undefined && { attribution }) });

/** The report about a tree: the type of its block and its path. The block is one of the tree itself. */
function reportOf(document: Document): { type: string; path: readonly number[] } | string {
  const result = format(document);
  return result.status === 'differs' ? { type: result.block.type, path: result.path } : result.status;
}

test('two highlights that touch have no writing: the report names their paragraph', () => {
  const block = unwritable();
  assert.deepEqual(format(doc([paragraph([text('a')]), block])), { status: 'differs', block, path: [1] });
});

test('the first of the blocks that differ, in document order', () => {
  assert.deepEqual(reportOf(doc([quote([paragraph([text('a')]), unwritable()]), unwritable()])),
    { type: 'paragraph', path: [0, 1] });
});

test('a block none of whose child blocks differs, inside every block that holds blocks', () => {
  assert.deepEqual(reportOf(doc([unorderedList([listItem([paragraph([text('a')])]), listItem([unwritable()])])])),
    { type: 'paragraph', path: [0, 1, 0] });
  assert.deepEqual(reportOf(doc([{ type: 'container', form: 'fenced', children: [unwritable()] }])),
    { type: 'paragraph', path: [0, 0] });
  const list: DefinitionList = { type: 'definitionList', children: [{ type: 'definitionItem', tight: true, term: [text('a')],
    children: [{ type: 'definitionDetails', children: [unwritable()] }] }] };
  assert.deepEqual(reportOf(doc([list])), { type: 'paragraph', path: [0, 0, 0, 0] });
});

test('the rows of a table count from its head on, and a cell is a block', () => {
  const row = (children: Inline[]): Table['head'] => ({ type: 'tableRow', children: [{ type: 'tableCell', children }] });
  const table = (head: Inline[], body: Inline[]): Document =>
    doc([{ type: 'table', align: ['none'], head: row(head), body: [row([text('a')]), row(body)] }]);
  assert.deepEqual(reportOf(table(touching(), [text('a')])), { type: 'tableCell', path: [0, 0, 0] });
  assert.deepEqual(reportOf(table([text('a')], touching())), { type: 'tableCell', path: [0, 2, 0] });
});

test('a block whose own inlines differ: a heading, a term, an attribution, a caption', () => {
  assert.deepEqual(reportOf(doc([{ type: 'heading', level: 1, children: touching() }])), { type: 'heading', path: [0] });
  assert.deepEqual(reportOf(doc([quote([paragraph([text('a')])], touching())])), { type: 'blockQuote', path: [0] });
  assert.deepEqual(reportOf(doc([{ type: 'imageBlock', url: 'u', alt: [], caption: touching() }])),
    { type: 'imageBlock', path: [0] });
  const list: DefinitionList = { type: 'definitionList', children: [{ type: 'definitionItem', tight: true, term: touching(),
    children: [{ type: 'definitionDetails', children: [] }] }] };
  assert.deepEqual(reportOf(doc([list])), { type: 'definitionItem', path: [0, 0] });
});

test('a block that is not read, and one that has more or fewer children than were written', () => {
  const [a, b] = [paragraph([text('a')]), paragraph([text('b')])];
  assert.deepEqual(firstDifference(doc([a, b]), doc([a])), { block: b, path: [1] });
  assert.deepEqual(firstDifference(doc([a]), doc([{ type: 'heading', level: 1, children: a.children }])), { block: a, path: [0] });
  assert.deepEqual(firstDifference(doc([quote([a])]), doc([quote([a, b])])), { block: quote([a]), path: [0] });
  // The document has the empty path.
  assert.deepEqual(firstDifference(doc([a]), doc([a, b])), { block: doc([a]), path: [] });
  assert.deepEqual(firstDifference(doc([]), doc([a])), { block: doc([]), path: [] });
});

test('trees are equal by the values of their fields: an absent title is an empty one, and attributes have an order', () => {
  const image = (fields: object): Document => doc([{ type: 'imageBlock', url: 'u', alt: [text('a')], ...fields }]);
  const isEqual = (written: Document, read: Document) => firstDifference(written, read) === null;
  assert.ok(isEqual(image({ title: '' }), image({})));
  assert.ok(isEqual(image({}), image({ title: undefined })));
  assert.ok(isEqual(image({ attrs: { a: '1', b: '2' } }), image({ attrs: { a: '1', b: '2' } })));
  assert.ok(!isEqual(image({ attrs: { a: '1', b: '2' } }), image({ attrs: { b: '2', a: '1' } })));
  assert.ok(!isEqual(image({ attrs: { a: '1' } }), image({ attrs: { a: '1', b: '2' } })));
  assert.ok(!isEqual(image({ attrs: { title: '' } }), image({ attrs: {} })));
  assert.ok(!isEqual(image({ title: 't' }), image({})));
  assert.ok(!isEqual(image({ alt: [] }), image({})));
  assert.ok(!isEqual(image({ caption: [text('b')] }), image({ caption: [text('c')] })));
  assert.ok(!isEqual(doc([unorderedList([listItem([])])]), doc([unorderedList([listItem([], { checked: false })])])));
});

test('a tree nested deeper than a call stack is compared', () => {
  assert.equal(firstDifference(doc([deeplyNestedList(20_000)]), doc([deeplyNestedList(20_000)])), null);
});

test('the block of the report has a range in the annotations of the reading that gave the tree', () => {
  // §3.2 canonical form 6: the closer of the container becomes a line of its HTML block.
  const reading = parse('a\n\n:::\n<div>');
  assert.ok(reading.status === 'ok');
  const result = format(reading.document);
  assert.ok(result.status === 'differs');
  assert.deepEqual(result.path, [1, 0]);
  assert.deepEqual(reading.annotations.forNode(result.block)?.start, { line: 4, column: 1 });
});
