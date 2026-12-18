// Build 2a: the reader reads attributions (spec §3.6 steps 1 to 11) as a second, independent reading does,
// test/helpers/attribution-reference.ts, over every source of a few lines and over generated sources of block quotes,
// credit paragraphs, IDs and blank lines.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { type Inline, type Node, parse } from '../../src/index.ts';
import {
  type AttributionCounts,
  type AttributionReading,
  readAttributions,
} from '../helpers/attribution-reference.ts';
import { generator } from '../helpers/generator.ts';

/** An attribution as the reference writes it. */
function inlineText(inlines: readonly Inline[]): string {
  return inlines.map((inline) => {
    if (inline.type === 'text') return inline.value;
    if (inline.type === 'softBreak') return '\n';
    if (inline.type === 'hardBreak') return '\\\n';
    throw new Error(`a ${inline.type} stands outside the reference's domain`);
  }).join('');
}

/** The reader's block quotes and `block-id/duplicate` warnings, in the form of the reference. */
function readerAttributions(source: string): AttributionReading {
  const result = parse(source);
  if (result.status !== 'ok') throw new Error(`the reading gives ${result.status}`);
  const quotes: string[] = [];
  const stack: Node[] = [result.document];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (node.type === 'blockQuote') {
      const line = result.annotations.forNode(node)!.start.line;
      const attribution = node.attribution === undefined ? '' : ` @${JSON.stringify(inlineText(node.attribution))}`;
      quotes.push(`quote ${line}${node.id === undefined ? '' : ` #${node.id}`}${attribution}`);
    }
    const children = (node as { children?: Node[] }).children ?? [];
    for (let index = children.length - 1; index >= 0; index -= 1) stack.push(children[index]!);
  }
  const duplicates = result.warnings.filter((warning) => warning.code === 'block-id/duplicate')
    .map((warning) => warning.range.start.line);
  return { quotes, duplicates };
}

/** Compare the reader with the reference on each source; the first differences, as messages. */
function differences(sources: Iterable<string>, counts: AttributionCounts): string[] {
  const failures: string[] = [];
  for (const source of sources) {
    const expected = readAttributions(source, counts);
    const actual = readerAttributions(source);
    if (!isDeepStrictEqual(actual, expected) && failures.length < 5) {
      failures.push(`${JSON.stringify(source)}\n  reader    ${JSON.stringify(actual)}\n` +
        `  reference ${JSON.stringify(expected)}`);
    }
  }
  return failures;
}

const noCounts = (): AttributionCounts =>
  ({ attributions: 0, creditIds: 0, onlyChild: 0, bothIds: 0, markerAlone: 0, quoteIdLines: 0 });

test('the reference reads the spec examples of attributions as they state', () => {
  // attribution.credit, attribution.lines, attribution.nested, attribution.id, attribution.appended,
  // attribution.unprefixed, attribution.only, attribution.not-last, attribution.escaped, attribution.credit-id,
  // attribution.marker-break, attribution.credit-id-duplicate.
  const read = (source: string) => readAttributions(source);
  const quote = (...quotes: string[]) => ({ quotes, duplicates: [] });
  assert.deepEqual(read('> The beginning.\n>\n> -- Thomas Edison\n'), quote('quote 1 @"Thomas Edison"'));
  assert.deepEqual(read('> Quote.\n>\n> -- Thomas Edison,\n> in a letter\n'),
    quote('quote 1 @"Thomas Edison,\\nin a letter"'));
  assert.deepEqual(read('> > Inner.\n> >\n> > -- A\n>\n> -- B\n'), quote('quote 1 @"B"', 'quote 1 @"A"'));
  assert.deepEqual(read('> Quote.\n>\n> -- Thomas Edison\n{#q}\n'), quote('quote 1 #q @"Thomas Edison"'));
  assert.deepEqual(read('> Quote.\n> -- Thomas Edison\n'), quote('quote 1'));
  assert.deepEqual(read('> Quote.\n-- Thomas Edison\n'), quote('quote 1'));
  assert.deepEqual(read('> -- Thomas Edison\n'), quote('quote 1'));
  assert.deepEqual(read('> Quote.\n>\n> -- Thomas Edison\n>\n> More.\n'), quote('quote 1'));
  assert.deepEqual(read('> Quote.\n>\n> \\-- Thomas Edison\n'), quote('quote 1'));
  assert.deepEqual(read('> Quote.\n>\n> -- Thomas Edison {#q}\n'), quote('quote 1 #q @"Thomas Edison"'));
  assert.deepEqual(read('> Quote.\n>\n> --  \n> A\n'), quote('quote 1 @"A"'));
  assert.deepEqual(read('> Quote.\n>\n> -- Thomas Edison {#a}\n{#b}\n'), { quotes: ['quote 1 #b'], duplicates: [3] });
});

// Quote lines, blank ones among them; credit lines with an ID or with only the marker before a hard break; a nested
// quote with its credit; block-ID lines inside a quote and after it; a lazy credit line; and a blank line.
const enumerated = ['> Quote.', '>', '> -- A', '> --\tB {#c}', '> --  ', '> > x', '> > -- D', '> {#q}', '{#q}', '-- E',
  '> -- {#c}', '', '> x {#p}', '> --'];

/** Every source of 1 to `size` lines of `forms`. */
function* everySource(forms: readonly string[], size: number): Generator<string> {
  let sources = [''];
  for (let length = 1; length <= size; length += 1) {
    sources = sources.flatMap((prefix) => forms.map((form) => (length === 1 ? form : `${prefix}\n${form}`)));
    yield* sources;
  }
}

test('the reader reads every source of up to 4 lines as the reference does', () => {
  const counts = noCounts();
  assert.deepEqual(differences(everySource(enumerated, 4), counts), []);
  assert.ok(counts.attributions > 2000 && counts.creditIds > 1000 && counts.onlyChild > 10_000 && counts.bothIds > 40 &&
    counts.markerAlone > 1000 && counts.quoteIdLines > 5000, JSON.stringify(counts));
});

const prefixes = ['> ', '>', '> > ', '>> ', '> > > ', ''];
const texts = ['Quote.', 'x {#p}', 'B', 'and C  ', '{#q}', '-- A'];
const credits = ['-- A', '--\tA', ' -- A', '-- A {#c}', '-- {#c}', '-- A  ', '--  ', '-- ', '--', '--A', '\\-- A'];

/**
 * A source within the reference's domain: quotes whose last paragraphs are credit lines or not, after a blank line of
 * the quote or not, with a block-ID line after them or not, each quote at the depth of its prefix.
 */
function generatedSource(next: () => number): string {
  const pick = (items: readonly string[]) => items[next() % items.length]!;
  const lines: string[] = [];
  for (let count = 1 + (next() % 4); count > 0; count -= 1) {
    const prefix = pick(prefixes);
    for (let text = next() % 3; text >= 0; text -= 1) lines.push(prefix + pick(texts));
    if (next() % 4 !== 0) lines.push(prefix);
    lines.push(prefix + pick(credits));
    if (next() % 3 === 0) lines.push(pick([prefix, '']) + pick(texts));
    if (next() % 4 === 0) lines.push(pick(['{#q}', '> {#r}', '>{#q}']));
    if (next() % 3 === 0) lines.push('');
  }
  return lines.join('\n') + (next() % 2 === 0 ? '\n' : '');
}

test('the reader reads generated sources as the reference does', () => {
  // The high bits, as the low bits of the generator repeat after a few numbers.
  const random = generator(37);
  const next = () => random() >>> 16;
  const sources: string[] = [];
  for (let round = 0; round < 10_000; round += 1) sources.push(generatedSource(next));
  const counts = noCounts();
  assert.deepEqual(differences(sources, counts), []);
  // The sources hold attributions, with the credit's id and with only the marker on the credit's first line; credit
  // paragraphs that stay paragraphs; and quotes that a block-ID line after them names.
  assert.ok(counts.attributions > 5000 && counts.creditIds > 1000 && counts.onlyChild > 200 && counts.bothIds > 200 &&
    counts.markerAlone > 1000 && counts.quoteIdLines > 2000, JSON.stringify(counts));
});
