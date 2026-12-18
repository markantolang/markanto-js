// Build 2a: the reader reads block IDs (spec §3.1 steps 1 to 17) as a second, independent reading does,
// test/helpers/block-id-reference.ts, over every source of a few lines and over generated sources of paragraph lines,
// block-ID lines, headings, thematic breaks, code fences and blank lines inside block quotes and list items.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { type Node, parse } from '../../src/index.ts';
import { type BlockIdCounts, type BlockIdReading, readBlockIds } from '../helpers/block-id-reference.ts';
import { generator } from '../helpers/generator.ts';

const types = new Set(['blockQuote', 'list', 'listItem', 'paragraph', 'heading', 'thematicBreak', 'codeBlock']);

/** The reader's blocks and `block-id/*` warnings, in the form of the reference. */
function readerBlockIds(source: string): BlockIdReading {
  const result = parse(source);
  if (result.status !== 'ok') throw new Error(`the reading gives ${result.status}`);
  const blocks: string[] = [];
  const visit = (node: Node) => {
    for (const child of (node as { children?: Node[] }).children ?? []) {
      if (!types.has(child.type)) throw new Error(`a ${child.type} stands outside the reference's domain`);
      const id = 'id' in child && child.id !== undefined ? ` #${child.id}` : '';
      blocks.push(`${child.type} ${result.annotations.forNode(child)!.start.line}${id}`);
      if (child.type === 'blockQuote' || child.type === 'list' || child.type === 'listItem') visit(child);
    }
  };
  visit(result.document);
  const warnings = result.warnings.filter((warning) => warning.code.startsWith('block-id/'))
    .map((warning) => ({ code: warning.code, line: warning.range.start.line }))
    .sort((a, b) => a.line - b.line || (a.code < b.code ? -1 : 1))
    .map((warning) => `${warning.code} ${warning.line}`);
  return { blocks, warnings };
}

/** What the readings of the reference met, and the warnings they hold. */
interface Tally extends BlockIdCounts {
  warnings: Record<string, number>;
}
const noTally = (): Tally => ({
  named: {},
  fromIdLine: 0,
  fromLineEnd: 0,
  laterOfTwo: 0,
  notLazy: 0,
  afterQuoteMarkers: 0,
  afterEmptyItem: 0,
  warnings: {},
});

/** Compare the reader with the reference on each source; the first differences, as messages. */
function differences(sources: Iterable<string>, tally: Tally): string[] {
  const failures: string[] = [];
  for (const source of sources) {
    const expected = readBlockIds(source, tally);
    for (const warning of expected.warnings) {
      const code = warning.split(' ')[0]!;
      tally.warnings[code] = (tally.warnings[code] ?? 0) + 1;
    }
    const actual = readerBlockIds(source);
    if (!isDeepStrictEqual(actual, expected) && failures.length < 5) {
      failures.push(`${JSON.stringify(source)}\n  reader    ${JSON.stringify(actual)}\n` +
        `  reference ${JSON.stringify(expected)}`);
    }
  }
  return failures;
}

test('the reference reads the spec examples of block IDs as they state', () => {
  const read = (source: string) => readBlockIds(source);
  // block-id.heading, .paragraph, .paragraph-lines, .line-after-paragraph, .setext-last-line, .heading-empty,
  // .thematic-break.
  assert.deepEqual(read('## Title {#intro}\n'), { blocks: ['heading 1 #intro'], warnings: [] });
  assert.deepEqual(read('Text {#a}\n'), { blocks: ['paragraph 1 #a'], warnings: [] });
  assert.deepEqual(read('One\nTwo {#a}\n'), { blocks: ['paragraph 1 #a'], warnings: [] });
  assert.deepEqual(read('Text\n{#a}\n'), { blocks: ['paragraph 1 #a'], warnings: [] });
  assert.deepEqual(read('Title\n{#a}\n===\n'), { blocks: ['heading 1 #a'], warnings: [] });
  assert.deepEqual(read('##\n{#a}\n'), { blocks: ['heading 1 #a'], warnings: [] });
  assert.deepEqual(read('***\n{#a}\n'), { blocks: ['thematicBreak 1 #a'], warnings: [] });
  // .list, .list-item-paragraph, .list-item-indented, .block-quote, .code-block.
  assert.deepEqual(read('- b\n{#a}\n'), { blocks: ['list 1 #a', 'listItem 1', 'paragraph 1'], warnings: [] });
  assert.deepEqual(read('- b {#a}\n'), { blocks: ['list 1', 'listItem 1', 'paragraph 1 #a'], warnings: [] });
  assert.deepEqual(read('- b\n  {#a}\n'), { blocks: ['list 1', 'listItem 1', 'paragraph 1 #a'], warnings: [] });
  assert.deepEqual(read('> q\n{#a}\n'), { blocks: ['blockQuote 1 #a', 'paragraph 1'], warnings: [] });
  assert.deepEqual(read('```\nx\n```\n{#a}\n'), { blocks: ['codeBlock 1 #a'], warnings: [] });
  // .before-block, .after-blank-line, .after-quote-blank-line, .second-line, .malformed, .duplicate.
  assert.deepEqual(read('{#a}\n***\n'), {
    blocks: ['paragraph 1', 'thematicBreak 2'],
    warnings: ['block-id/unattached 1'],
  });
  assert.deepEqual(read('***\n\n{#a}\n'), {
    blocks: ['thematicBreak 1', 'paragraph 3'],
    warnings: ['block-id/unattached 3'],
  });
  assert.deepEqual(read('> a\n>\n> {#b}\n> more\n'), {
    blocks: ['blockQuote 1', 'paragraph 1', 'paragraph 3'],
    warnings: [],
  });
  assert.deepEqual(read('***\n{#a}\n{#b}\n'), {
    blocks: ['thematicBreak 1 #a', 'paragraph 3'],
    warnings: ['block-id/unattached 3'],
  });
  assert.deepEqual(read('## T {#bad id}\n'), { blocks: ['heading 1'], warnings: ['block-id/malformed 1'] });
  assert.deepEqual(read('Text {#a}\n{#b}\n'), { blocks: ['paragraph 1 #b'], warnings: ['block-id/duplicate 1'] });
});

// Lines of the document: paragraph text with a line-end ID or none, a malformed one, and two ID braces that end at one
// place; block-ID lines, an indented and a malformed one, and two braces on a line; ATX headings with text, with
// none and with a line-end ID; setext underlines, thematic breaks, a code fence, and a blank line. Then lines in block
// quotes and list items: a line of a quote marker only, an empty list item, and lines that continue an item.
const enumerated = ['x', 'x {#a}', 'x\t{#b c}', 'x {#b {#c}', '{#a}', ' {#b}', '{#a b}', '{#a} {#b}', '# h', '#',
  '# h {#a}', '===', '---', '***', '```', '', '>', '> x', '> {#a}', '> ***', '> - x', '-', '- x', '- {#a}', '  x',
  '  {#a}', '   {#b}', '- ```', '  ```'];

/** Every source of 1 to `size` lines of `forms`. */
function* everySource(forms: readonly string[], size: number): Generator<string> {
  let sources = [''];
  for (let length = 1; length <= size; length += 1) {
    sources = sources.flatMap((prefix) => forms.map((form) => (length === 1 ? form : `${prefix}\n${form}`)));
    yield* sources;
  }
}

/** The counts that show the sources hold every case: each block type that an ID-line block names, and the rest. */
function assertCases(tally: Tally, least: number): void {
  for (const type of ['heading', 'thematicBreak', 'list', 'codeBlock', 'blockQuote']) {
    assert.ok((tally.named[type] ?? 0) > least, `${type}: ${JSON.stringify(tally)}`);
  }
  for (const code of ['unattached', 'malformed', 'duplicate']) {
    assert.ok((tally.warnings[`block-id/${code}`] ?? 0) > least, `${code}: ${JSON.stringify(tally)}`);
  }
  assert.ok(tally.fromIdLine > least && tally.fromLineEnd > least && tally.laterOfTwo > least &&
    tally.notLazy > least && tally.afterQuoteMarkers > least && tally.afterEmptyItem > least, JSON.stringify(tally));
}

test('the reader reads every source of up to 3 lines as the reference does', () => {
  const tally = noTally();
  assert.deepEqual(differences(everySource(enumerated, 3), tally), []);
  assertCases(tally, 10);
});

const prefixes = ['> ', '>', '- ', '-  ', ' ', '  ', '   '];
const contents = ['x', 'y z', 'x {#a}', 'x\t{#b}  ', 'x {#b c}', 'x {#}', 'x {#b {#c}', 'x{#a}', '{#a}', '{#b}  ',
  '{#a b}', '{#}', '{#a} {#b}', '# h', '#', '# h {#a}', '# {#a}', '===', '---', '***', '* * *', '```', ''];

/** Up to 3 container prefixes; indentation only first or after a block quote marker, so that it stays below 4. */
function generatedPrefixes(next: () => number): string[] {
  const tokens: string[] = [];
  for (let count = next() % 4; count > 0; count -= 1) {
    const token = prefixes[next() % prefixes.length]!;
    if (token.startsWith(' ') && tokens.length > 0 && !tokens[tokens.length - 1]!.startsWith('>')) continue;
    tokens.push(token);
  }
  return tokens;
}

/**
 * A source within the reference's domain, of lines that each hold up to 3 container prefixes and one content. A line
 * takes new prefixes; or those of the line before with its list markers as spaces, so that it continues that line's
 * list items; or fewer of them, so that it may be a lazy continuation line. Or three lines hold a fenced code block of
 * one line, the last two after the prefixes of the first with its list markers as spaces.
 */
function generatedSource(next: () => number): string {
  const lines: string[] = [];
  let tokens: string[] = [];
  const continued = () => tokens.map((token) => (token.startsWith('-') ? ' '.repeat(token.length) : token));
  for (let count = 1 + (next() % 10); count > 0; count -= 1) {
    const kind = next() % 4;
    if (kind === 0) tokens = generatedPrefixes(next);
    if (kind === 1) tokens = continued();
    if (kind === 2) tokens = tokens.slice(0, next() % (tokens.length + 1));
    if (kind === 3) {
      lines.push(`${tokens.join('')}\`\`\``);
      tokens = continued();
      lines.push(`${tokens.join('')}x`, `${tokens.join('')}\`\`\``);
    }
    lines.push(tokens.join('') + contents[next() % contents.length]!);
  }
  return lines.join('\n') + (next() % 2 === 0 ? '\n' : '');
}

test('the reader reads generated sources as the reference does', () => {
  // The high bits, as the low bits of the generator repeat after a few numbers.
  const random = generator(41);
  const next = () => random() >>> 16;
  const sources: string[] = [];
  for (let round = 0; round < 10_000; round += 1) sources.push(generatedSource(next));
  const tally = noTally();
  assert.deepEqual(differences(sources, tally), []);
  assertCases(tally, 20);
});
