// Build 2a: the reader reads block IDs (spec §3.1 steps 1 to 17) as a second, independent reading does,
// test/helpers/block-id-reference.ts, over every source of a few lines and over generated sources of paragraph lines,
// block-ID lines, headings, thematic breaks, code fences and blank lines inside block quotes and list items.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { type Node, parse } from '../../src/index.ts';
import { type BlockIdCounts, type BlockIdReading, readBlockIds } from '../helpers/block-id-reference.ts';
import { generator } from '../helpers/generator.ts';
import { writeReaderInlines } from '../helpers/reader-inlines.ts';

const types = new Set(['blockQuote', 'list', 'listItem', 'paragraph', 'heading', 'thematicBreak', 'codeBlock']);

/** The reader's blocks and `block-id/*` warnings, in the form of the reference. */
function readerBlockIds(source: string): BlockIdReading {
  const result = parse(source);
  if (result.status !== 'ok') throw new Error(`the reading gives ${result.status}`);
  const blocks: string[] = [];
  const visit = (node: Node) => {
    for (const child of (node as { children?: Node[] }).children ?? []) {
      if (!types.has(child.type)) throw new Error(`a ${child.type} stands outside the reference's domain`);
      const id = 'id' in child && child.id !== undefined ? `#${child.id}` : '';
      const inlines = child.type === 'paragraph' || child.type === 'heading' ? writeReaderInlines(child.children) : '';
      blocks.push([child.type, result.annotations.forNode(child)!.start.line, id, inlines].filter(Boolean).join(' '));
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
  identifiersBeyondLetters: 0,
  notLazy: 0,
  afterQuoteMarkers: 0,
  afterEmptyItem: 0,
  tabIndented: 0,
  indentedCode: 0,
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
  assert.deepEqual(read('## Title {#intro}\n'), { blocks: ['heading 1 #intro "Title"'], warnings: [] });
  assert.deepEqual(read('Text {#a}\n'), { blocks: ['paragraph 1 #a "Text"'], warnings: [] });
  assert.deepEqual(read('One\nTwo {#a}\n'), { blocks: ['paragraph 1 #a "One" softBreak "Two"'], warnings: [] });
  assert.deepEqual(read('Text\n{#a}\n'), { blocks: ['paragraph 1 #a "Text"'], warnings: [] });
  assert.deepEqual(read('Title\n{#a}\n===\n'), { blocks: ['heading 1 #a "Title"'], warnings: [] });
  assert.deepEqual(read('##\n{#a}\n'), { blocks: ['heading 1 #a'], warnings: [] });
  assert.deepEqual(read('***\n{#a}\n'), { blocks: ['thematicBreak 1 #a'], warnings: [] });
  // .list, .list-item-paragraph, .list-item-indented, .block-quote, .code-block.
  const list = (id: string, paragraphId: string) =>
    ({ blocks: [`list 1${id}`, 'listItem 1', `paragraph 1${paragraphId} "b"`], warnings: [] });
  assert.deepEqual(read('- b\n{#a}\n'), list(' #a', ''));
  assert.deepEqual(read('- b {#a}\n'), list('', ' #a'));
  assert.deepEqual(read('- b\n  {#a}\n'), list('', ' #a'));
  assert.deepEqual(read('> q\n{#a}\n'), { blocks: ['blockQuote 1 #a', 'paragraph 1 "q"'], warnings: [] });
  assert.deepEqual(read('```\nx\n```\n{#a}\n'), { blocks: ['codeBlock 1 #a'], warnings: [] });
  // .before-block, .after-blank-line, .after-quote-blank-line, .second-line, .malformed, .duplicate.
  assert.deepEqual(read('{#a}\n***\n'), {
    blocks: ['paragraph 1 "{#a}"', 'thematicBreak 2'],
    warnings: ['block-id/unattached 1'],
  });
  assert.deepEqual(read('***\n\n{#a}\n'), {
    blocks: ['thematicBreak 1', 'paragraph 3 "{#a}"'],
    warnings: ['block-id/unattached 3'],
  });
  assert.deepEqual(read('> a\n>\n> {#b}\n> more\n'), {
    blocks: ['blockQuote 1', 'paragraph 1 "a"', 'paragraph 3 "{#b}" softBreak "more"'],
    warnings: [],
  });
  assert.deepEqual(read('***\n{#a}\n{#b}\n'), {
    blocks: ['thematicBreak 1 #a', 'paragraph 3 "{#b}"'],
    warnings: ['block-id/unattached 3'],
  });
  assert.deepEqual(read('## T {#bad id}\n'), {
    blocks: ['heading 1 "T {#bad id}"'],
    warnings: ['block-id/malformed 1'],
  });
  assert.deepEqual(read('Text {#a}\n{#b}\n'), {
    blocks: ['paragraph 1 #b "Text {#a}"'],
    warnings: ['block-id/duplicate 1'],
  });
});

test('the reference refuses what lies outside its domain, naming the line', () => {
  for (const source of ['x\n* y', 'x\n1. y', '_a_', '# a #', '```js', 'x\n{#*a*}', 'x\n-      y']) {
    assert.throws(() => readBlockIds(source), /^Error: line 2 |^Error: line 1 /u, JSON.stringify(source));
  }
});

// Lines of the document: paragraph text with a line-end ID or none, a malformed one, and two ID braces that end at one
// place; block-ID lines, an indented and a malformed one, and two braces on a line; identifiers with digits and `_`;
// ATX headings with text, with none and with a line-end ID; setext underlines, thematic breaks, a code fence, a line
// indented with a tab, and a blank line. Then lines in block quotes and list items: a line of a quote marker only,
// markers before a tab, an empty list item, and lines that continue an item.
const enumerated = ['x', 'x {#0}', 'x\t{#b c}', 'x {#b {#c}', '{#a}', ' {#b_1}', '{#a b}', '{#a} {#b}', '# h', '#',
  '# h {#a}', '===', '---', '***', '```', '', '\tx', '>', '> x', '>\t{#a}', '> ***', '> - x', '-', '-\tx', '- {#a}',
  '  x', '  {#a}', '   {#b}', '- ```', '  ```'];

/** Every source of 1 to `size` lines of `forms`, its lines ending in LF, CR LF and CR in turn, source by source. */
function* everySource(forms: readonly string[], size: number): Generator<string> {
  const endings = ['\n', '\r\n', '\r'];
  let sources = [''];
  let count = 0;
  for (let length = 1; length <= size; length += 1) {
    sources = sources.flatMap((prefix) => forms.map((form) => (length === 1 ? form : `${prefix}\n${form}`)));
    for (const source of sources) yield source.replaceAll('\n', endings[(count += 1) % 3]!);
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
  const { named: _named, warnings: _warnings, ...cases } = tally;
  for (const [name, count] of Object.entries(cases)) assert.ok(count > least, `${name}: ${JSON.stringify(tally)}`);
}

test('the reader reads every source of up to 3 lines as the reference does', () => {
  const tally = noTally();
  assert.deepEqual(differences(everySource(enumerated, 3), tally), []);
  assertCases(tally, 10);
});

const prefixes = ['> ', '>', '>\t', '- ', '-  ', '-\t', ' ', '  ', '   ', '\t', ' \t'];
const contents = ['x', 'y z', 'x {#a}', 'x {#0}', 'x\t{#b}  ', 'x {#b c}', 'x {#}', 'x {#b {#c}', 'x {#b_2}', 'x{#a}',
  '{#a}', '{#a-1}', '{#9}', '{#b}  ', '{#a b}', '{#}', '{#a} {#b}', '# h', '#', '# h {#a}', '# {#a}', '===', '---',
  '***', '* * *', '```', ''];

/**
 * Up to 3 container prefixes, each line below 4 columns of indentation where its prefixes continue, or fail to
 * continue, those of the line before. So indentation comes first only of spaces; after `>` or `> ` only of spaces,
 * or with a tab right after a first `>` or `> `, a tab whose columns depend on where it stands. And `-\t` does not
 * come after `>`, whose optional space a continuation line's spaces would give 1 column.
 */
function generatedPrefixes(next: () => number): string[] {
  const tokens: string[] = [];
  for (let count = next() % 4; count > 0; count -= 1) {
    const token = prefixes[next() % prefixes.length]!;
    const after = tokens[tokens.length - 1];
    const afterQuote = after === '>' || after === '> ';
    if (/^[ \t]/u.test(token) && !(token.includes('\t') ? afterQuote && tokens.length === 1 : after === undefined || afterQuote)) continue;
    if (token === '-\t' && tokens.includes('>')) continue;
    tokens.push(token);
  }
  return tokens;
}

/**
 * A source within the reference's domain, of lines that each hold up to 3 container prefixes and one content, and
 * end in LF, CR LF or CR. A line takes new prefixes; or those of the line before with its list markers as spaces, so
 * that it continues that line's list items; or fewer of them, so that it may be a lazy continuation line. Or three
 * lines hold a fenced code block of one line, the last two after the prefixes of the first with its list markers as
 * spaces.
 */
function generatedSource(next: () => number): string {
  const lines: string[] = [];
  let tokens: string[] = [];
  const continued = () => tokens.map((token) => token.replace('-', ' '));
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
  const endings = ['\n', '\r\n', '\r'];
  return lines.map((line) => line + endings[next() % 3]!).join('').slice(0, next() % 2 === 0 ? undefined : -1);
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
