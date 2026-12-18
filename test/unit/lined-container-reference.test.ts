// Build 2a: the reader reads lined containers (spec §3.3 steps 1 to 9) as a second, independent reading does,
// test/helpers/lined-container-reference.ts, over every source of a few lines and over generated sources of header
// lines, underscore fences, thematic breaks, paragraph lines and blank lines.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { type Node, parse } from '../../src/index.ts';
import { generator } from '../helpers/generator.ts';
import { type LinedCounts, type LinedReading, readLinedContainers } from '../helpers/lined-container-reference.ts';

/** The reader's blocks and `container/unclosed` warnings, in the form of the reference. */
function readerLined(source: string): LinedReading {
  const result = parse(source);
  if (result.status !== 'ok') throw new Error(`the reading gives ${result.status}`);
  const entry = (node: Node): string => {
    const range = result.annotations.forNode(node)!;
    const id = 'id' in node && node.id !== undefined ? ` #${node.id}` : '';
    if (node.type === 'paragraph') return `paragraph ${range.start.line}${id}`;
    if (node.type === 'thematicBreak') return `thematicBreak ${range.start.line}`;
    if (node.type === 'container' && node.form === 'lined') return `lined ${range.start.line}-${range.end.line}${id}`;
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

const noCounts = (): LinedCounts =>
  ({ closed: 0, unclosed: 0, fenceAfterOtherParagraph: 0, fenceClosesParagraph: 0, headerIds: 0 });

test('the reference reads the spec examples of lined containers as they state', () => {
  // lined.typed, lined.title-and-id, lined.no-blank-line, lined.empty, lined.two-lines, lined.not-a-letter,
  // lined.four-underscores, lined.unclosed.
  const read = (source: string) => readLinedContainers(source);
  assert.deepEqual(read('Note\n___\n\nBody.\n___\n'), { blocks: ['lined 1-5', '  paragraph 4'], unclosed: [] });
  assert.deepEqual(read('Note Read this first {#a}\n___\n\nBody.\n___\n'), {
    blocks: ['lined 1-5 #a', '  paragraph 4'],
    unclosed: [],
  });
  assert.deepEqual(read('Note\n___\nBody.\n___\n'), { blocks: ['lined 1-4', '  paragraph 3'], unclosed: [] });
  assert.deepEqual(read('Note\n___\n___\n'), { blocks: ['lined 1-3'], unclosed: [] });
  assert.deepEqual(read('One\nTwo\n___\n'), { blocks: ['paragraph 1', 'thematicBreak 3'], unclosed: [] });
  assert.deepEqual(read('"Note"\n___\n'), { blocks: ['paragraph 1', 'thematicBreak 2'], unclosed: [] });
  assert.deepEqual(read('Note\n____\n'), { blocks: ['paragraph 1', 'thematicBreak 2'], unclosed: [] });
  assert.deepEqual(read('Note\n___\nBody.\n'), {
    blocks: ['paragraph 1', 'thematicBreak 2', 'paragraph 3'],
    unclosed: [1],
  });
});

// Header lines that start with a letter or not, with a brace group after a space or not; a fence with a tab; a
// thematic break of 4 underscores and one of asterisks; and a blank line.
const enumerated = ['Note', '"Note"', 'Note {#a}', 'Tip{#b}', 'Élan', 'x', '___', ' ___\t', '____', '***', ''];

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
  assert.ok(counts.closed > 400 && counts.unclosed > 1000 && counts.fenceAfterOtherParagraph > 1000 &&
    counts.fenceClosesParagraph > 100 && counts.headerIds > 100, JSON.stringify(counts));
});

// The forms above, and more spellings: indented fences and headers, fences that are none, a line-end ID on a
// paragraph, a header that starts with a currency sign, and blank lines of spaces or a tab.
const generated = [...enumerated, '   ___ \t', '___ ', '___x', '__', '_ _ _', '1 a', '€uro', '  Note', 'x {#c}', '  ',
  '\t', 'Body'];

test('the reader reads generated sources as the reference does', () => {
  // The high bits, as the low bits of the generator repeat after a few numbers.
  const random = generator(31);
  const next = () => random() >>> 16;
  const sources: string[] = [];
  for (let round = 0; round < 10_000; round += 1) {
    const lines: string[] = [];
    for (let count = 1 + (next() % 12); count > 0; count -= 1) lines.push(generated[next() % generated.length]!);
    sources.push(lines.join('\n') + (next() % 2 === 0 ? '\n' : ''));
  }
  const counts = noCounts();
  assert.deepEqual(differences(sources, counts), []);
  // The sources hold lined containers that close, and that stay open; fences after a paragraph that cannot be a
  // header; fences that close a container right after a paragraph; and headers whose brace group gives an id.
  assert.ok(counts.closed > 400 && counts.unclosed > 600 && counts.fenceAfterOtherParagraph > 1000 &&
    counts.fenceClosesParagraph > 200 && counts.headerIds > 100, JSON.stringify(counts));
});
