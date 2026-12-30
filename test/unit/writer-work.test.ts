// The families of trees that linear work is promised for when they are written (spec chapter 6): a tree that grows a
// number of times costs at most a bounded multiple of that number of times the counted work
// (`test/helpers/measure-work.ts`), the reading of the writing among it. The promise is these families, no more.
//
// Containers without a header that stand in each other are not covered: §3.2 gives each a fence one longer than the
// one inside it, so that the writing itself is quadratic in their number.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';

import type { Block, Document, Inline } from '../../src/ast.ts';
import { doc, listItem, paragraph, text, unorderedList } from '../helpers/ast-builders.ts';
import { startWorkCounting } from '../helpers/measure-work.ts';

// The writer loads after work counting starts, so that the blocks of its code are counted.
const workCounter = await startWorkCounting(new URL('../../src/', import.meta.url));
after(() => workCounter.stop());
const { format, parse } = await import('../../src/index.ts');

const times = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, index) => make(index));
const inText = (value: string): Document => doc([paragraph([text(value)])]);
const inParagraph = (children: Inline[]): Document => doc([paragraph(children)]);

/** `innermost` in `count` blocks, each made around the one before it. */
function nested<T>(count: number, innermost: T, around: (inner: T, index: number) => T): T {
  let node = innermost;
  for (let index = 0; index < count; index += 1) node = around(node, index);
  return node;
}

interface Family {
  readonly name: string;
  readonly tree: (size: number) => Document;
  readonly sizes?: readonly [number, number];
}

const emphasis = (children: Inline[]): Inline => ({ type: 'emphasis', children });
const strong = (children: Inline[]): Inline => ({ type: 'strong', children });
const link = (value: string, url = value): Inline => ({ type: 'link', url, children: [text(value)] });

const families: readonly Family[] = [
  ...['[a]((', '![', '[', '<', '*a ', '_a_', '==a', '$a', '\\', '&amp;', '^a', '~a', 'http://a', 'www.a.b '].map((unit) =>
    ({ name: `a text of ${JSON.stringify(unit)}`, tree: (size: number) => inText(unit.repeat(size)) })),
  { name: 'a text of backtick runs of each length', sizes: [100, 300],
    tree: (size) => inText(times(size, (index) => '`'.repeat(index + 1)).join('a')) },
  { name: 'a text of `a.` and `www.` many times', tree: (size) => inText('a.' + 'www.'.repeat(size) + 'b') },
  { name: 'a plain text', tree: (size) => inText('word '.repeat(size) + 'end') },
  // The reader opens 1000 blocks at most, the document among them.
  { name: 'nested block quotes', sizes: [90, 900],
    tree: (size) => doc([nested<Block>(size, paragraph([text('a')]), (inner) => ({ type: 'blockQuote', children: [inner] }))]) },
  { name: 'nested lists', sizes: [45, 450],
    tree: (size) => doc([nested<Block>(size, paragraph([text('a')]), (inner) => unorderedList([listItem([inner])]))]) },
  { name: 'paragraphs in an item',
    tree: (size) => doc([{ ...unorderedList([listItem(times(size, () => paragraph([text('a')])))]), tight: false }]) },
  { name: 'nested containers', sizes: [90, 900],
    tree: (size) => doc([nested<Block>(size, paragraph([text('a')]), (inner) =>
      ({ type: 'container', form: 'fenced', containerType: 'x', children: [inner] }))]) },
  { name: 'containers in a container', tree: (size) => doc([{ type: 'container', form: 'fenced',
    children: times(size, (): Block => ({ type: 'container', form: 'fenced', children: [paragraph([text('a')])] })) }]) },
  // More than three emphases directly inside each other have no writing: the third `*` of `*_*_a_*_*` closes the first.
  { name: 'nested emphases', tree: (size) =>
    inParagraph([nested<Inline>(size, emphasis([text('a')]), (inner) => emphasis([text('b '), inner]))]) },
  { name: 'nested emphases of both kinds', tree: (size) => inParagraph([nested<Inline>(size, emphasis([text('a')]),
    (inner, index) => (index % 2 === 0 ? strong : emphasis)([text('b '), inner, text(' c')]))]) },
  { name: 'nested strong emphases', tree: (size) => inParagraph([nested<Inline>(size, text('a'), (inner) => strong([inner]))]) },
  { name: 'nested strong emphases beside a letter',
    tree: (size) => inParagraph([nested<Inline>(size, text('(a)'), (inner) => strong([inner])), text('b')]) },
  { name: 'emphases in a row, each beside a letter',
    tree: (size) => inParagraph(times(size, () => [emphasis([text('a')]), text('b')]).flat()) },
  { name: 'emphases in a row, each beside a letter that is written as a reference',
    tree: (size) => inParagraph(times(size, () => [emphasis([text('a.')]), text('b')]).flat()) },
  { name: 'highlights that touch emphases',
    tree: (size) => inParagraph(times(size, (): Inline[] => [emphasis([text('a')]), { type: 'mark', children: [text('b')] }]).flat()) },
  { name: 'cells in a table', tree: (size) => doc([{ type: 'table', align: times(size, () => 'none'),
    head: { type: 'tableRow', children: times(size, () => ({ type: 'tableCell', children: [text('a|b')] })) }, body: [] }]) },
  { name: 'soft breaks in a paragraph',
    tree: (size) => inParagraph([...times(size, (): Inline[] => [text('- a'), { type: 'softBreak' }]).flat(), text('b')]) },
  { name: 'links that stand bare', tree: (size) => inParagraph(times(size, (): Inline[] =>
    [link('https://a.de'), text(' a ')]).flat().slice(0, -1)) },
  // Of links that keep each other from standing bare, all are settled at once.
  { name: 'links that touch', tree: (size) => inParagraph(times(size, () => link('https://a.de'))) },
  { name: 'links and addresses that touch',
    tree: (size) => inParagraph(times(size, () => [link('https://a.de'), link('a@b.de', 'mailto:a@b.de')]).flat()) },
  { name: 'addresses that touch', tree: (size) => inParagraph(times(size, () => link('a@b.c', 'mailto:a@b.c'))) },
  { name: 'addresses with a `.` between them',
    tree: (size) => inParagraph(times(size, () => [link('a@b.de', 'mailto:a@b.de'), text('.')]).flat()) },
  { name: 'a text of an address with `@b.c` many times', tree: (size) => inText('a@b.c' + '@b.c'.repeat(size)) },
  { name: 'texts of an address between emphases',
    tree: (size) => inParagraph(times(size, () => [text('a@b.cd'), emphasis([text('x')])]).flat()) },
  // An `@` that is escaped leaves the `mailto:` after it to the next one.
  { name: 'a text of addresses that each uncover the next', tree: (size) => inText('a@b' + '.mailto:@b'.repeat(size) + '.de') },
  // The `xmpp:` of the first `@` counts for the second one, whose address takes in the `/`.
  { name: 'a text of `xmpp:` addresses that hold a `/`', tree: (size) => inText('xmpp:a@b.c@/b.c@'.repeat(size)) },
  { name: '`xmpp:` links beside texts that would be addresses with them',
    tree: (size) => inParagraph(times(size, () => [link('xmpp:a@b.c'), text('@/b.c@')]).flat()) },
  { name: 'runs of two `$` before spaces and a last run', tree: (size) =>
    inParagraph([text('$$[a] '.repeat(size) + 'x' + ' '.repeat(size) + '$$')]) },
  // Each emphasis would keep the link from standing bare.
  { name: 'a link before a `*` and emphases that could pair with it', tree: (size) => inParagraph([
    link('https://a.de'), text('.*'), { type: 'htmlInline', value: '<b>' },
    ...times(size, () => [text(' '), emphasis([text('c')])]).flat()]) },
];

// A tree n times as large may cost at most this multiple of n times the work.
const LINEAR_SLACK = 1.5;

for (const { name, tree, sizes = [500, 5000] } of families) {
  test(`${name}: written with linear work`, async () => {
    const work: number[] = [];
    for (const size of sizes) {
      const document = tree(size);
      const { units, result } = await workCounter.measure(() => format(document));
      assert.equal(result.status, 'ok', `size ${size}`);
      work.push(units);
    }
    const ratio = work[1]! / work[0]!;
    // The backtick runs of each length up to n are a text of n² / 2 characters.
    const growth = name.includes('each length') ? (sizes[1] / sizes[0]) ** 2 : sizes[1] / sizes[0];
    assert.ok(ratio <= growth * LINEAR_SLACK, `work grew ${ratio.toFixed(1)} times for a tree ${growth} times as large`);
  });
}

test('a long source whose last line differs is read in strict mode with linear work', async () => {
  const work: number[] = [];
  for (const size of [500, 5000]) {
    const source = `${'a *b* c\n\n'.repeat(size)}_d_\n`;
    const { units, result } = await workCounter.measure(() => parse(source, { strict: true }));
    assert.ok(result.status === 'ok');
    assert.deepEqual(result.warnings.map(({ code, range }) => [code, range.start.line]), [['canonical/differs', 2 * size + 1]]);
    work.push(units);
  }
  assert.ok(work[1]! / work[0]! <= 10 * LINEAR_SLACK, `work grew ${(work[1]! / work[0]!).toFixed(1)} times for a source 10 times as long`);
});

test('the counted work per character of writing a plain text beside that of reading it', async () => {
  const source = 'The word stands here, and the next one follows it. '.repeat(400).trimEnd() + '\n';
  const { units: reading, result } = await workCounter.measure(() => parse(source));
  assert.ok(result.status === 'ok');
  const { units: both } = await workCounter.measure(() => format(result.document));
  const perCharacter = [reading, both - reading].map((units) => units / source.length);
  // Of the two, the writing comes without the reading that checks it, and with the check of the tree.
  assert.ok(perCharacter[1]! < 50, `reading ${perCharacter[0]!.toFixed(1)}, writing ${perCharacter[1]!.toFixed(1)}`);
});
