// The families of trees that linear work is promised for when they are checked (spec §7.2): a tree that grows a number of
// times costs at most a bounded multiple of that number of times the counted work (`test/helpers/measure-work.ts`).
import assert from 'node:assert/strict';
import test, { after } from 'node:test';

import type { Block, Document, Inline } from '../../src/ast.ts';
import { doc, paragraph, text } from '../helpers/ast-builders.ts';
import { startWorkCounting } from '../helpers/measure-work.ts';

// The validator loads after work counting starts, so that the blocks of its code are counted.
const workCounter = await startWorkCounting(new URL('../../src/', import.meta.url));
after(() => workCounter.stop());
const { validate } = await import('../../src/index.ts');

const times = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, index) => make(index));

/** `innermost` in `count` nodes, each made around the one before it. */
function nested<T>(count: number, innermost: T, around: (inner: T) => T): T {
  let node = innermost;
  for (let level = 0; level < count; level += 1) node = around(node);
  return node;
}

interface Family {
  readonly name: string;
  readonly tree: (size: number) => Document;
  readonly sizes?: readonly [number, number];
}

const families: readonly Family[] = [
  { name: 'paragraphs', tree: (size) => doc(times(size, () => paragraph([text('a')]))) },
  // The document and 999 blocks are the most that nest by default.
  { name: 'nested block quotes', sizes: [90, 900],
    tree: (size) => doc([nested<Block>(size, paragraph([text('a')]), (inner) => ({ type: 'blockQuote', children: [inner] }))]) },
  { name: 'nested emphases',
    tree: (size) => doc([paragraph([nested<Inline>(size, text('a'), (inner) => ({ type: 'emphasis', children: [inner] }))])]) },
  { name: 'footnote references to as many definitions', tree: (size) => doc([
    paragraph(times(size, (index) => ({ type: 'footnoteReference', label: `n${index}` }))),
    ...times(size, (index): Block => ({ type: 'footnoteDefinition', label: `N${index}`, children: [] })),
  ]) },
  { name: 'references to as many definitions', tree: (size) => doc([
    paragraph(times(size, (index) =>
      ({ type: 'image', url: `u${index}`, reference: { kind: 'full', label: `r${index}` }, alt: [] }))),
    ...times(size, (index): Block => ({ type: 'definition', label: `R${index}`, url: `u${index}` })),
  ]) },
  { name: 'references to one definition', tree: (size) => doc([
    paragraph(times(size, () => ({ type: 'image', url: 'u', reference: { kind: 'full', label: 'r' }, alt: [] }))),
    { type: 'definition', label: 'r', url: 'u' },
  ]) },
  { name: 'raw HTML inlines', tree: (size) => doc([paragraph(times(size, () => ({ type: 'htmlInline', value: '<b title="a">' })))]) },
  { name: 'HTML blocks', tree: (size) => doc(times(size, () => ({ type: 'htmlBlock', value: '<div>\n' }))) },
  { name: 'a long HTML block', tree: (size) => doc([{ type: 'htmlBlock', value: `<pre>\n${'a <b> c\n'.repeat(size)}</pre>\n` }]) },
  { name: 'a table of many cells', tree: (size) => doc([{ type: 'table', align: times(size, () => 'none'),
    head: { type: 'tableRow', children: times(size, () => ({ type: 'tableCell', children: [text('a')] })) }, body: [] }]) },
  { name: 'strong and link nodes in a paragraph', tree: (size) => doc([paragraph(times(size, (): Inline[] =>
    [{ type: 'strong', children: [text('a')] }, { type: 'link', url: 'u', children: [text('b')] }]).flat())]) },
];

// A tree n times as large may cost at most this multiple of n times the work.
const LINEAR_SLACK = 1.5;

for (const { name, tree, sizes = [500, 5000] } of families) {
  test(`${name}: checked with linear work`, async () => {
    const work: number[] = [];
    for (const size of sizes) {
      const document = tree(size);
      const { units, result } = await workCounter.measure(() => validate(document));
      assert.deepEqual(result, { status: 'ok' }, `size ${size}`);
      work.push(units);
    }
    const ratio = work[1]! / work[0]!;
    const growth = sizes[1] / sizes[0];
    assert.ok(ratio <= growth * LINEAR_SLACK, `work grew ${ratio.toFixed(1)} times for a tree ${growth} times as large`);
  });
}
