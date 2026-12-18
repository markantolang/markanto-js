// Build 2a: the reader reads definition lists (spec §3.5 steps 1 to 16) as a second, independent reading does,
// test/helpers/definition-list-reference.ts, over every source of a few lines and over generated sources of terms,
// definition markers, link reference definitions, task list item markers and table delimiter rows inside block quotes
// and list items.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { type Inline, type Node, parse } from '../../src/index.ts';
import {
  type DefinitionCounts,
  type DefinitionReading,
  readDefinitionLists,
} from '../helpers/definition-list-reference.ts';
import { generator } from '../helpers/generator.ts';

/** A term as the reference writes it: a shortcut reference link as its source. */
function inlineText(inlines: readonly Inline[]): string {
  return inlines.map((inline) => {
    if (inline.type === 'text') return inline.value;
    if (inline.type === 'softBreak') return '\n';
    if (inline.type === 'link') return `[${inlineText(inline.children)}]`;
    throw new Error(`a ${inline.type} stands outside the reference's domain`);
  }).join('');
}

const leaves = new Set(['paragraph', 'definition', 'codeBlock', 'table']);

/** The reader's blocks, in the form of the reference. */
function readerDefinitionLists(source: string): DefinitionReading {
  const result = parse(source);
  if (result.status !== 'ok') throw new Error(`the reading gives ${result.status}`);
  const line = (node: Node | Inline) => result.annotations.forNode(node as Node)!.start.line;
  const blocks: string[] = [];
  const visit = (children: readonly Node[]) => {
    for (const child of children) {
      if (leaves.has(child.type)) {
        blocks.push(`${child.type} ${line(child)}`);
        continue;
      }
      if (child.type === 'list') {
        blocks.push(`list ${line(child)} ${child.tight ? 'tight' : 'loose'}`);
      } else if (child.type === 'listItem') {
        const task = child.checked === undefined ? '' : child.checked ? ' [x]' : ' [ ]';
        blocks.push(`listItem ${line(child)}${task}`);
      } else if (child.type === 'definitionItem') {
        const last = result.annotations.forNode(child.term[child.term.length - 1] as unknown as Node)!.end.line;
        blocks.push(`definitionItem ${line(child)}-${last}${child.id === undefined ? '' : ` #${child.id}`} ` +
          `${child.tight ? 'tight' : 'loose'} ${JSON.stringify(inlineText(child.term))}`);
      } else if (child.type === 'blockQuote' || child.type === 'definitionList' || child.type === 'definitionDetails') {
        blocks.push(`${child.type} ${line(child)}`);
      } else {
        throw new Error(`a ${child.type} stands outside the reference's domain`);
      }
      visit((child as { children: Node[] }).children);
    }
  };
  visit(result.document.children);
  return { blocks };
}

const noCounts = (): DefinitionCounts => ({
  markers: [0, 0, 0, 0, 0, 0, 0],
  tightTerms: 0,
  looseTerms: 0,
  laterDetails: 0,
  noParagraph: 0,
  onlyDefinitions: 0,
  definitionsBefore: 0,
  taskTerms: 0,
  termIds: 0,
  joined: 0,
  looseDetails: 0,
  lazyInDetails: 0,
  tablesInDetails: 0,
  looseLists: 0,
  tightLists: 0,
  listsWithDefinitionLists: 0,
});

/** Compare the reader with the reference on each source; the first differences, as messages. */
function differences(sources: Iterable<string>, counts: DefinitionCounts): string[] {
  const failures: string[] = [];
  for (const source of sources) {
    const expected = readDefinitionLists(source, counts);
    const actual = readerDefinitionLists(source);
    if (!isDeepStrictEqual(actual, expected) && failures.length < 5) {
      failures.push(`${JSON.stringify(source)}\n  reader    ${JSON.stringify(actual.blocks)}\n` +
        `  reference ${JSON.stringify(expected.blocks)}`);
    }
  }
  return failures;
}

test('the reference reads the spec examples of definition lists as they state', () => {
  const read = (source: string) => readDefinitionLists(source).blocks;
  const item = (term: string, line: number) =>
    ['definitionList 1', `definitionItem 1-1 tight ${JSON.stringify(term)}`, `definitionDetails ${line}`];
  // definition-list.tight, .term-reference-later, .loose, .several-details, .several-items, .term-lines.
  assert.deepEqual(read('Apple\n: A fruit.\n'), [...item('Apple', 2), 'paragraph 2']);
  assert.deepEqual(read('[a]\n: d\n\n[a]: /u\n'), [...item('[a]', 2), 'paragraph 2', 'definition 4']);
  assert.deepEqual(read('Apple\n\n: A fruit.\n'),
    ['definitionList 1', 'definitionItem 1-1 loose "Apple"', 'definitionDetails 3', 'paragraph 3']);
  assert.deepEqual(read('Apple\n: A fruit.\n: A company.\n'),
    [...item('Apple', 2), 'paragraph 2', 'definitionDetails 3', 'paragraph 3']);
  assert.deepEqual(read('Apple\n: A fruit.\n\nPear\n: Another fruit.\n'), [
    ...item('Apple', 2),
    'paragraph 2',
    'definitionItem 4-4 tight "Pear"',
    'definitionDetails 5',
    'paragraph 5',
  ]);
  assert.deepEqual(read('Red\napple\n: A fruit.\n'),
    ['definitionList 1', 'definitionItem 1-2 tight "Red\\napple"', 'definitionDetails 3', 'paragraph 3']);
  // .blocks, .lazy, .empty-details, .item-id, .list-item, .reference-only, .reference-only-after-list.
  assert.deepEqual(read('Apple\n: A fruit.\n\n  It grows on trees.\n'),
    ['definitionList 1', 'definitionItem 1-1 loose "Apple"', 'definitionDetails 2', 'paragraph 2', 'paragraph 4']);
  assert.deepEqual(read('Apple\n: A fruit\nthat grows.\n'), [...item('Apple', 2), 'paragraph 2']);
  assert.deepEqual(read('Apple\n:\n'), item('Apple', 2));
  assert.deepEqual(read('Apple {#apple}\n: A fruit.\n'),
    ['definitionList 1', 'definitionItem 1-1 #apple tight "Apple"', 'definitionDetails 2', 'paragraph 2']);
  assert.deepEqual(read('- Apple\n: A fruit.\n'), ['list 1 tight', 'listItem 1', 'paragraph 1']);
  assert.deepEqual(read('[a]: /u\n: A fruit.\n'), ['definition 1', 'paragraph 2']);
  assert.deepEqual(read('Apple\n: A fruit.\n\n[a]: /u\n\n: A company.\n'),
    [...item('Apple', 2), 'paragraph 2', 'definition 4', 'paragraph 6']);
  // .task-marker-term, .task-marker-loose-term.
  assert.deepEqual(read('- [x] Apple\n  : A fruit.\n'), [
    'list 1 tight',
    'listItem 1',
    ...item('[x] Apple', 2),
    'paragraph 2',
  ]);
  assert.deepEqual(read('- [x]\n\n  : A fruit.\n'), [
    'list 1 tight',
    'listItem 1',
    'definitionList 1',
    'definitionItem 1-1 loose "[x]"',
    'definitionDetails 3',
    'paragraph 3',
  ]);
});

// Terms with a line-end ID or none, a link reference definition, definition markers with text, alone, and with 6
// spaces before indented code; a line that continues a list item or details, a blank line, lines in a block quote and
// in list items, one with a task list item marker; and a table delimiter row that continues a paragraph.
const enumerated = ['T', 'T {#a}', '[a]: /u', ': d', ':', ':      d', '  x', '', '> T', '> : d', '- T', '- [x]',
  '  : d', '  |-|'];

/** Every source of 1 to `size` lines of `forms` in which a delimiter row is the last line or before an empty one. */
function* everySource(forms: readonly string[], size: number): Generator<string> {
  let sources = [''];
  for (let length = 1; length <= size; length += 1) {
    sources = sources.flatMap((prefix) => forms.map((form) => (length === 1 ? form : `${prefix}\n${form}`)))
      .filter((source) => !/\|-\|\n./u.test(source));
    yield* sources;
  }
}

/** The counts that show the sources hold every case: each step, and the spellings and places of markers. */
function assertCases(counts: DefinitionCounts, least: number): void {
  const { markers, ...steps } = counts;
  for (const [name, count] of Object.entries(steps)) assert.ok(count > least, `${name}: ${JSON.stringify(counts)}`);
  for (const spaces of [0, 1, 6]) assert.ok(markers[spaces]! > least, JSON.stringify(counts));
}

test('the reader reads every source of up to 4 lines as the reference does', () => {
  const counts = noCounts();
  assert.deepEqual(differences(everySource(enumerated, 4), counts), []);
  assertCases(counts, 30);
});

const prefixes = ['> ', '>', '- ', '  ', '   '];
const texts = ['T', 'U V', 'T {#a}', 'U {#b}', '[a]: /u', '[b]: /v', ':d', '|-|'];
const tasks = ['[x] T', '[ ] T', '[x]', '[ ]'];
const contents = [...texts, ...texts, '', ':', ': ', ': d', ':  d', ':   d', ':    d', ':     d', ':      d'];

/** Up to 3 container prefixes; indentation only first or after a block quote marker. */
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
 * list items; or fewer of them, so that it may be a lazy continuation line. Or a term line, a blank line or none, a
 * definition marker with 0 to 6 spaces, and a line at the marker's content column follow after such prefixes. A
 * list item's first line may hold a task list item marker; a table delimiter row is followed by an empty line.
 */
function generatedSource(next: () => number): string {
  const lines: string[] = [];
  let tokens: string[] = [];
  const continued = () => tokens.map((token) => (token.startsWith('-') ? ' '.repeat(token.length) : token));
  const push = (content: string) => {
    let text = content;
    if (tokens[tokens.length - 1] === '- ' && (text === '' || next() % 3 === 0)) text = tasks[next() % tasks.length]!;
    lines.push(tokens.join('') + text);
    if (text === '|-|') lines.push('');
  };
  for (let count = 1 + (next() % 8); count > 0; count -= 1) {
    const kind = next() % 4;
    if (kind === 0) tokens = generatedPrefixes(next);
    if (kind === 1) tokens = continued();
    if (kind === 2) tokens = tokens.slice(0, next() % (tokens.length + 1));
    if (kind < 3) {
      push(contents[next() % contents.length]!);
      continue;
    }
    push(texts[next() % 4]!);
    tokens = continued();
    if (next() % 3 === 0) push('');
    const spaces = next() % 7;
    push(spaces === 0 ? ':' : `:${' '.repeat(spaces)}d`);
    tokens = [...continued(), spaces > 4 || spaces === 0 ? '  ' : ' '.repeat(spaces + 1)];
    push(contents[next() % contents.length]!);
  }
  return lines.join('\n') + (next() % 2 === 0 ? '\n' : '');
}

test('the reader reads generated sources as the reference does', () => {
  // The high bits, as the low bits of the generator repeat after a few numbers.
  const random = generator(43);
  const next = () => random() >>> 16;
  const sources: string[] = [];
  for (let round = 0; round < 10_000; round += 1) sources.push(generatedSource(next));
  const counts = noCounts();
  assert.deepEqual(differences(sources, counts), []);
  assertCases(counts, 30);
  for (const spaces of [2, 3, 4, 5]) assert.ok(counts.markers[spaces]! > 30, JSON.stringify(counts));
});
