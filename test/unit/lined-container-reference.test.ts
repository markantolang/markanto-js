// Build 2a: the reader reads lined containers (spec §3.3 steps 1 to 9) as a second, independent reading does,
// test/helpers/lined-container-reference.ts, over every source of a few lines and over generated sources of header
// lines, underscore fences, thematic breaks, paragraph lines, indented code and blank lines, with LF, CR LF and CR
// line endings and tabs. The reference refuses each line outside its domain, and a test shows it does.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { type Node, parse } from '../../src/index.ts';
import { generator } from '../helpers/generator.ts';
import { type LinedCounts, type LinedReading, readLinedContainers } from '../helpers/lined-container-reference.ts';
import { writeReaderInlines } from '../helpers/reader-inlines.ts';
import { everySource, withLineEndings } from '../helpers/reference-sources.ts';

/** The reader's blocks and `container/unclosed` warnings, in the form of the reference. */
function readerLined(source: string): LinedReading {
  const result = parse(source);
  if (result.status !== 'ok') throw new Error(`the reading gives ${result.status}`);
  const entry = (node: Node): string => {
    const range = result.annotations.forNode(node)!;
    const id = 'id' in node && node.id !== undefined ? `#${node.id}` : '';
    if (node.type === 'paragraph') {
      return [`paragraph ${range.start.line}`, id, writeReaderInlines(node.children)].filter(Boolean).join(' ');
    }
    if (node.type === 'thematicBreak' || node.type === 'codeBlock') return `${node.type} ${range.start.line}`;
    if (node.type === 'container' && node.form === 'lined') {
      const title = node.title === undefined ? '' : JSON.stringify(node.title);
      return [`lined ${range.start.line}-${range.end.line}`, node.containerType, title, id].filter(Boolean).join(' ');
    }
    throw new Error(`a ${node.type} stands outside the reference's domain`);
  };
  const blocks: string[] = [];
  for (const node of result.document.children) {
    blocks.push(entry(node));
    if (node.type === 'container') for (const child of node.children) blocks.push(`  ${entry(child)}`);
  }
  const unclosed = result.warnings.filter((warning) => warning.code === 'container/unclosed')
    .map((warning) => warning.range.start.line);
  return { blocks, unclosed };
}

/** Compare the reader with the reference on each source; the first differences, as messages. */
function differences(sources: Iterable<string>, counts: LinedCounts): string[] {
  const failures: string[] = [];
  for (const source of sources) {
    const expected = readLinedContainers(source, counts);
    const actual = readerLined(source);
    if (!isDeepStrictEqual(actual, expected) && failures.length < 5) {
      failures.push(`${JSON.stringify(source)}\n  reader    ${JSON.stringify(actual)}\n` +
        `  reference ${JSON.stringify(expected)}`);
    }
  }
  return failures;
}

const noCounts = (): LinedCounts => ({
  closed: 0,
  unclosed: 0,
  fenceAfterOtherParagraph: 0,
  fenceClosesParagraph: 0,
  headerIds: 0,
  titles: 0,
  lettersBeyondAscii: 0,
  tabIndented: 0,
  indentedCode: 0,
});

test('the reference reads the spec examples of lined containers as they state', () => {
  // lined.typed, lined.title-and-id, lined.no-blank-line, lined.empty, lined.two-lines, lined.not-a-letter,
  // lined.four-underscores, lined.unclosed.
  const read = (source: string) => readLinedContainers(source);
  assert.deepEqual(read('Note\n___\n\nBody.\n___\n'), {
    blocks: ['lined 1-5 Note', '  paragraph 4 "Body."'],
    unclosed: [],
  });
  assert.deepEqual(read('Note Read this first {#a}\n___\n\nBody.\n___\n'), {
    blocks: ['lined 1-5 Note "Read this first" #a', '  paragraph 4 "Body."'],
    unclosed: [],
  });
  assert.deepEqual(read('Note\n___\nBody.\n___\n'), {
    blocks: ['lined 1-4 Note', '  paragraph 3 "Body."'],
    unclosed: [],
  });
  assert.deepEqual(read('Note\n___\n___\n'), { blocks: ['lined 1-3 Note'], unclosed: [] });
  assert.deepEqual(read('One\nTwo\n___\n'), {
    blocks: ['paragraph 1 "One" softBreak "Two"', 'thematicBreak 3'],
    unclosed: [],
  });
  assert.deepEqual(read('"Note"\n___\n'), { blocks: ['paragraph 1 "\\"Note\\""', 'thematicBreak 2'], unclosed: [] });
  assert.deepEqual(read('Note\n____\n'), { blocks: ['paragraph 1 "Note"', 'thematicBreak 2'], unclosed: [] });
  assert.deepEqual(read('Note\n___\nBody.\n'), {
    blocks: ['paragraph 1 "Note"', 'thematicBreak 2', 'paragraph 3 "Body."'],
    unclosed: [1],
  });
});

test('the reference refuses what lies outside its domain, naming the line', () => {
  for (const source of ['x\n- y', 'x\n--', 'x\n1. y', 'x\n# y', 'x\n> y', 'x\n*y*', 'x\n\u0558', 'x\n{#a}',
    'x\n==', 'x\n_a_', 'x\n[a]', 'x\n    ```', 'x\nNote {#a b}']) {
    assert.throws(() => readLinedContainers(source), /^Error: line 2 /u, JSON.stringify(source));
  }
  assert.throws(() => readLinedContainers('\u0558\n___\n___'), /^Error: line 1 /u);
});

test('the runtime and Unicode 18.0.0 agree on which characters of the domain are letters', () => {
  // The general category of a code point in the pinned UnicodeData.txt, whose ranges are lines `<..., First>` and
  // `<..., Last>`.
  const data = readFileSync(new URL('../../data/unicode-18.0.0/UnicodeData.txt', import.meta.url), 'utf8');
  const category = (character: string): string => {
    const code = character.codePointAt(0)!;
    let first = -1;
    for (const line of data.split('\n')) {
      const [hex, name, value] = line.split(';');
      const at = Number.parseInt(hex!, 16);
      if (name?.endsWith(', First>')) first = at;
      else if (at === code || (name?.endsWith(', Last>') && first <= code && code <= at)) return value!;
      else if (at > code) break;
    }
    throw new Error(`U+${code.toString(16)} is unassigned`);
  };
  const range = (from: string, to: string) =>
    Array.from({ length: to.charCodeAt(0) - from.charCodeAt(0) + 1 }, (_, index) =>
      String.fromCharCode(from.charCodeAt(0) + index));
  const letters = [...range('A', 'Z'), ...range('a', 'z'), '\u00dc', '\u00c9', '\u00e9', '\u00df', '\u65e5'];
  for (const character of [...letters, ...range('0', '9'), ...'"\u20ac.-_{#}']) {
    const letter = letters.includes(character);
    assert.equal(/^\p{L}$/u.test(character), letter, character);
    assert.equal(category(character).startsWith('L'), letter, character);
  }
  // U+0558, a letter since Unicode 18.0.0, which a runtime of an earlier version reads as unassigned, lies outside.
  assert.equal(category('\u0558'), 'Lm');
});

// Header lines that start with a letter, beyond ASCII or not, with a title and a brace group after a space, or with a
// brace group and no space; one that starts with no letter, and a text that starts with `-`; a fence with a tab; a
// thematic break of 4 underscores and one of asterisks; a line indented with a tab; and a blank line.
const enumerated = ['Note', '"Note"', 'Note Read  this {#a}', 'Tip{#b}', '\u00dcber', '-x', '___', ' ___\t', '____',
  '***', '\tx', ''];

test('the reader reads every source of up to 4 lines as the reference does', () => {
  const counts = noCounts();
  assert.deepEqual(differences(everySource(enumerated, 4), counts), []);
  for (const [name, count] of Object.entries(counts)) assert.ok(count > 50, `${name}: ${JSON.stringify(counts)}`);
});

// The forms above, and more spellings: indented fences and headers, fences that are none, a line-end ID on a
// paragraph, headers that start with other letters beyond ASCII or with a currency sign, a title after a tab, a hard
// line break, indented code and a continuation line, and blank lines of spaces or a tab.
const generated = [...enumerated, '   ___ \t', '___ ', '___x', '__', '_ _ _', '1 a', '\u20acuro', '  Note', 'x {#c}',
  '\u00c9lan', '\u00dfeta', '\u65e5', 'Note\t\u00e9t\u00e9', 'Body  ', '    y', ' \tBody', '  ', '\t'];

/** A source of 1 to 12 lines of the forms above, its lines ending in LF, CR LF or CR. */
function generatedSource(next: () => number): string {
  const lines: string[] = [];
  for (let count = 1 + (next() % 12); count > 0; count -= 1) lines.push(generated[next() % generated.length]!);
  return withLineEndings(lines, next);
}

test('the reader reads generated sources as the reference does', () => {
  // The high bits, as the low bits of the generator repeat after a few numbers.
  const random = generator(31);
  const next = () => random() >>> 16;
  const sources: string[] = [];
  for (let round = 0; round < 10_000; round += 1) sources.push(generatedSource(next));
  const counts = noCounts();
  assert.deepEqual(differences(sources, counts), []);
  for (const [name, count] of Object.entries(counts)) assert.ok(count > 50, `${name}: ${JSON.stringify(counts)}`);
});
