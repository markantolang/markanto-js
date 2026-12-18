// Build 2a: the reader reads attributions (spec §3.6 steps 1 to 11) as a second, independent reading does,
// test/helpers/attribution-reference.ts, over every source of a few lines and over generated sources of block quotes,
// credit paragraphs, IDs and blank lines, with LF, CR LF and CR line endings and tabs. The reference refuses each line
// outside its domain, and a test shows it does.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { type Node, parse } from '../../src/index.ts';
import {
  type AttributionCounts,
  type AttributionReading,
  readAttributions,
} from '../helpers/attribution-reference.ts';
import { generator } from '../helpers/generator.ts';
import { readerSourceText } from '../helpers/reader-source.ts';
import { everySource, withLineEndings } from '../helpers/reference-sources.ts';

/** The reader's blocks and `block-id/duplicate` warnings, in the form of the reference. */
function readerAttributions(source: string): AttributionReading {
  const result = parse(source);
  if (result.status !== 'ok') throw new Error(`the reading gives ${result.status}`);
  /** An attribution: `@[]` when empty, otherwise its first line and the source from its first inline to its last. */
  const attributionOf = (inlines: readonly Node[]) => {
    if (inlines.length === 0) return '@[]';
    const start = result.annotations.forNode(inlines[0]!)!.start;
    const end = result.annotations.forNode(inlines[inlines.length - 1]!)!.end;
    return `@${start.line} ${JSON.stringify(readerSourceText(source, { start, end }))}`;
  };
  const blocks: string[] = [];
  const write = (children: readonly Node[], depth: number) => {
    for (const child of children) {
      const line = result.annotations.forNode(child)!.start.line;
      const id = 'id' in child && child.id !== undefined ? `#${child.id}` : '';
      if (child.type === 'blockQuote') {
        const attribution = child.attribution === undefined ? '' : attributionOf(child.attribution);
        blocks.push('  '.repeat(depth) + ['blockQuote', line, id, attribution].filter(Boolean).join(' '));
        write(child.children, depth + 1);
      } else if (child.type === 'paragraph' || child.type === 'heading' || child.type === 'codeBlock') {
        blocks.push('  '.repeat(depth) + [child.type, line, id].filter(Boolean).join(' '));
      } else {
        throw new Error(`a ${child.type} stands outside the reference's domain`);
      }
    }
  };
  write(result.document.children, 0);
  const duplicates = result.warnings.filter((warning) => warning.code === 'block-id/duplicate')
    .map((warning) => warning.range.start.line);
  return { blocks, duplicates };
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

const noCounts = (): AttributionCounts => ({
  attributions: 0,
  creditIds: 0,
  onlyChild: 0,
  bothIds: 0,
  markerAlone: 0,
  empty: 0,
  lines: 0,
  quoteIdLines: 0,
  tabMarkers: 0,
  indentedCode: 0,
});

test('the reference reads the spec examples of attributions as they state', () => {
  // attribution.credit, attribution.lines (without its comma), attribution.nested, attribution.id,
  // attribution.appended, attribution.unprefixed, attribution.only, attribution.not-last, attribution.credit-id,
  // attribution.marker-break, attribution.credit-id-duplicate.
  const read = (source: string) => readAttributions(source);
  const blocks = (...entries: string[]) => ({ blocks: entries, duplicates: [] });
  assert.deepEqual(read('> The beginning.\n>\n> -- Thomas Edison\n'),
    blocks('blockQuote 1 @3 "Thomas Edison"', '  paragraph 1'));
  assert.deepEqual(read('> Quote.\n>\n> -- Thomas Edison\n> in a letter\n'),
    blocks('blockQuote 1 @3 "Thomas Edison\\n> in a letter"', '  paragraph 1'));
  assert.deepEqual(read('> > Inner.\n> >\n> > -- A\n>\n> -- B\n'),
    blocks('blockQuote 1 @5 "B"', '  blockQuote 1 @3 "A"', '    paragraph 1'));
  assert.deepEqual(read('> Quote.\n>\n> -- Thomas Edison\n{#q}\n'),
    blocks('blockQuote 1 #q @3 "Thomas Edison"', '  paragraph 1'));
  assert.deepEqual(read('> Quote.\n> -- Thomas Edison\n'), blocks('blockQuote 1', '  paragraph 1'));
  assert.deepEqual(read('> Quote.\n-- Thomas Edison\n'), blocks('blockQuote 1', '  paragraph 1'));
  assert.deepEqual(read('> -- Thomas Edison\n'), blocks('blockQuote 1', '  paragraph 1'));
  assert.deepEqual(read('> Quote.\n>\n> -- Thomas Edison\n>\n> More.\n'),
    blocks('blockQuote 1', '  paragraph 1', '  paragraph 3', '  paragraph 5'));
  assert.deepEqual(read('> Quote.\n>\n> -- Thomas Edison {#q}\n'),
    blocks('blockQuote 1 #q @3 "Thomas Edison"', '  paragraph 1'));
  assert.deepEqual(read('> Quote.\n>\n> --  \n> A\n'), blocks('blockQuote 1 @4 "A"', '  paragraph 1'));
  assert.deepEqual(read('> Quote.\n>\n> -- Thomas Edison {#a}\n{#b}\n'), {
    blocks: ['blockQuote 1 #b', '  paragraph 1', '  paragraph 3 #a'],
    duplicates: [3],
  });
  // Step 8 leaves no text.
  assert.deepEqual(read('> q\n>\n> -- '), blocks('blockQuote 1 @[]', '  paragraph 1'));
});

test('the reference refuses what lies outside its domain, naming the line', () => {
  // A list item, an ordered one, a heading, emphasis, HTML, thematic breaks, `--` alone, setext underlines, a link
  // label, a hard break, letters and characters beyond the alphabet; the escaped credit marker of attribution.escaped;
  // an ID brace but at a line end.
  for (const source of ['> q\n> - A', '> q\n> 1. A', '> q\n> # A', '> q\n> *A*', '> q\n> <a>', '> q\n> ---',
    '> q\n> -- -', '> q\n> --', '> q\n> --A', '> q\n> ===', '> q\n> [a]', '> q\n> A\\', '> q\n> Ö',
    '> q\n> -- A,', '> q\n> -- A\u00a0', '> q\n> \\-- A', '> q\n> x{#_a_}', '> q\n> {#a b}']) {
    assert.throws(() => readAttributions(source), /^Error: line 2 /u, JSON.stringify(source));
  }
});

// Quote lines, blank ones among them; credit lines with an ID, with tabs, with letters beyond ASCII, and with only the
// marker before a hard break; a nested quote with its credit; block-ID lines inside a quote and after it; a lazy
// credit line; a line of indented code after a tab, or of a paragraph; and a blank line.
const enumerated = ['> Quote.', '>', '> -- Über 日.', '>\t--\tB {#c}', '> --  ', '> > x', '> > -- D', '> {#q}', '{#q}',
  '-- E', '> -- {#c}', '', '> x {#p}', '> é ß 1.5', '>\t  x'];

test('the reader reads every source of up to 4 lines as the reference does', () => {
  const counts = noCounts();
  assert.deepEqual(differences(everySource(enumerated, 4), counts), []);
  for (const [name, count] of Object.entries(counts)) assert.ok(count > 40, `${name}: ${JSON.stringify(counts)}`);
});

const prefixes = ['> ', '>', '> > ', '>> ', '> > > ', '', '>\t', '> >\t', ' > ', '>  ', '>\t ', '>     '];
const texts = ['Quote.', 'x {#p}', 'B', 'and C  ', 'Über 日 é ß.', '{#q}', '-- A', 'www.a.co'];
const credits = ['-- A', '--\tA', ' -- A', '-- A {#c}', '-- {#c}', '-- A  ', '--  ', '-- ', '-- A\t', '--\t\tA',
  '-- www.a.co.', '-- 2.5 x'];

/**
 * A source within the reference's domain: quotes whose last paragraphs are credit lines or not, after a blank line of
 * the quote or not, with a block-ID line after them or not, each quote at the depth of its prefix; its lines end in
 * LF, CR LF or CR.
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
  return withLineEndings(lines, next);
}

test('the reader reads generated sources as the reference does', () => {
  // The high bits, as the low bits of the generator repeat after a few numbers.
  const random = generator(37);
  const next = () => random() >>> 16;
  const sources: string[] = [];
  for (let round = 0; round < 10_000; round += 1) sources.push(generatedSource(next));
  const counts = noCounts();
  assert.deepEqual(differences(sources, counts), []);
  for (const [name, count] of Object.entries(counts)) assert.ok(count > 200, `${name}: ${JSON.stringify(counts)}`);
});
