import assert from 'node:assert/strict';
import test from 'node:test';

import type { Block } from '../../src/index.ts';
import { type AttributionReading, readAttributions } from '../helpers/attribution-reference.ts';
import { compare, enumerate, examples, reader, seeded, witnesses } from '../helpers/block-reference-check.ts';
import type { TreeNode } from '../helpers/spec-examples.ts';

function readerAttributions(source: string): AttributionReading {
  const { document, position, slice, warnings } = reader(source);
  const quotes: AttributionReading['quotes'] = [];
  function visit(blocks: Block[], depth: number) {
    for (const block of blocks) {
      if (block.type !== 'blockQuote') continue;
      const credit = block.attribution;
      quotes.push({
        first: position(block).start.line, depth, id: block.id,
        paragraphs: block.children.flatMap((child) => child.type === 'paragraph' ? [position(child).start.line] : []),
        attribution: credit === undefined ? undefined : credit.length === 0 ? 'empty' :
          slice({ start: position(credit[0]!).start, end: position(credit.at(-1)!).end }),
      });
      visit(block.children, depth + 1);
    }
  }
  visit(document.children, 1);
  return { quotes, warnings: warnings('block-id/') };
}

test('attribution comparison detects a lost credit, a retained paragraph and a lost warning', () => {
  const creditSource = '> Quote.\r>\r\n> -- A\r\n>   B.  ';
  const credit = { first: 3, last: 4, text: 'A\r\n>   B.' };
  assert.deepEqual(readAttributions(creditSource).quotes[0]!.attribution, credit);
  const cases: [string, (reading: AttributionReading) => void][] = [
    [creditSource, (reading) => { reading.quotes[0]!.attribution = undefined; }],
    ['> Quote.\n>\n> -- A', (reading) => { reading.quotes[0]!.paragraphs.push(3); }],
    ['> Quote.\n>\n> -- B {#a}\n{#b}', (reading) => { reading.warnings.pop(); }],
    ['> -- A {#a}\n{#b}', (reading) => { reading.warnings.push({ code: 'block-id/duplicate', first: 1, last: 1 }); }],
  ];
  for (const [source, change] of cases) {
    const reading = readerAttributions(source);
    const expected = readAttributions(source);
    compare(source, expected, reading);
    change(reading);
    assert.throws(() => compare(source, expected, reading), { name: 'AssertionError' }, JSON.stringify(source));
  }
});

test('attribution reference reads its §3.6 examples', () => {
  function specs(node: TreeNode): unknown[] {
    const children = (node['children'] as TreeNode[] | undefined) ?? [];
    const own = node.type === 'blockQuote' ? [[node['id'], node['attribution'] !== undefined,
      children.filter((child) => child.type === 'paragraph').length]] : [];
    return [...own, ...children.flatMap(specs)];
  }
  const covered = examples('3.6', readAttributions, ({ tree, warnings, id }, source, reading) => {
    assert.deepEqual(reading.quotes.map((quote) => [quote.id, quote.attribution !== undefined, quote.paragraphs.length]), specs(tree), id);
    assert.deepEqual(reading.warnings.map(({ code }) => code).sort(), [...warnings].sort(), id);
    compare(source, reading, readerAttributions(source));
  });
  assert.equal(covered.length, 10, covered.join(', '));
});

const forms = ['', 'Plain.', '> Quote.', '>', '> -- A', '> --No', '> > Inner.', '> >', '> > -- B'];

test('attribution reference agrees on quote boundaries and credit spans', () => {
  const counts = witnesses({
    'lazy paragraph line': 100, 'nested quote': 100, 'blank in quote': 100, 'credit marker in continuation': 100,
    'nonfinal credit': 100, 'final noncredit paragraph': 100, 'final nonparagraph or empty': 100, 'only credit': 100,
    'quote ID line': 100, 'credit ID line': 100, 'duplicate IDs keep credit': 100, 'empty attribution': 100,
    'marker without separator': 100, 'marker-only hard break': 100, 'marker-only soft break': 100,
    'take credit': 100, 'multiline credit': 100, 'tab in credit marker': 100, 'move credit ID': 100,
    'only credit with two IDs': 100,
  });
  const check = (source: string) => compare(source, readAttributions(source, counts.met), readerAttributions(source));
  for (const source of enumerate(forms, 4)) check(source);
  const random = seeded(3606);
  const sources = random.sources(10_000, () => {
    const word = random.word();
    const quote = '> Quote ' + word;
    const credit = random.pick(['A', 'B 2.', 'Ω', 'é']) + ' ' + word;
    return random.pick([
      () => Array.from({ length: random.count(10) }, () => random.pick(forms)),
      () => [quote, '>', '> --\t' + credit, 'lazy continuation.'],
      () => [quote, '>', '> -- ' + credit + ' {#a}', '{#b}'],
      () => [quote, '>', '> -- ' + credit + ' {#a}'],
      () => [quote, '>', random.pick(['> -- ', '> --  ']), '> ' + credit],
      () => [quote, '>', '> -- '],
      () => ['> > Inner.', '> >', '> > -- ' + credit, '>', '> -- A'],
      () => [quote, '>', '> -- {#a}'],
      () => [quote, '>', '> -- ' + credit, '> {#a}'],
      () => [quote, '>', '> -- ' + credit, '> {#a}', '{#b}'],
      () => [quote, '>', random.pick(['>    -- ', '>\t-- ']) + credit, '>  Continued.  '],
      () => ['> -- ' + credit + ' {#a}', '{#b}'],
    ])();
  });
  for (const source of sources) check(source);
  counts.check();
});

test('attribution reference refuses lines outside its domain', () => {
  for (const line of ['> *emphasis*', '> \\-- Escaped', '> : detail', '> - item', '> ___', '>    \tcode', '> -- [a]', '{#bad id}']) {
    assert.throws(() => readAttributions(`> Quote.\r>\r${line}`), /line 3 is outside the domain/u, line);
  }
  assert.throws(() => readAttributions('> 1. a\n>\n> -- B'), /line 1 is outside the domain/u);
});
