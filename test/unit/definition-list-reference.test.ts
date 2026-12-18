// Build 2a: the reader reads definition lists (spec §3.5 steps 1 to 16) as a second, independent reading does,
// test/helpers/definition-list-reference.ts, over every source of a few lines and over generated sources of terms and
// their links, definition markers, link reference definitions, task list item markers and table delimiter rows inside
// block quotes and list items, with LF, CR LF and CR line endings and tabs. The reference refuses each line outside its
// domain, and a test shows it does.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { type Node, parse } from '../../src/index.ts';
import {
  type DefinitionCounts,
  type DefinitionReading,
  readDefinitionLists,
} from '../helpers/definition-list-reference.ts';
import { generator } from '../helpers/generator.ts';
import { writeReaderInlines } from '../helpers/reader-inlines.ts';
import { everySource, generatedPrefixes, withLineEndings } from '../helpers/reference-sources.ts';

/** The reader's blocks, in the form of the reference. */
function readerDefinitionLists(source: string): DefinitionReading {
  const result = parse(source);
  if (result.status !== 'ok') throw new Error(`the reading gives ${result.status}`);
  const line = (node: Node) => result.annotations.forNode(node)!.start.line;
  const blocks: string[] = [];
  const visit = (children: readonly Node[]) => {
    for (const child of children) {
      if (child.type === 'codeBlock' || child.type === 'table') {
        blocks.push(`${child.type} ${line(child)}`);
        continue;
      }
      if (child.type === 'definition') {
        blocks.push(`definition ${line(child)} ${JSON.stringify(child.label)} ${child.url}`);
        continue;
      }
      if (child.type === 'paragraph') {
        const id = child.id === undefined ? '' : `#${child.id}`;
        blocks.push([`paragraph ${line(child)}`, id, writeReaderInlines(child.children)].filter(Boolean).join(' '));
        continue;
      }
      if (child.type === 'list') {
        blocks.push(`list ${line(child)} ${child.tight ? 'tight' : 'loose'}`);
      } else if (child.type === 'listItem') {
        const task = child.checked === undefined ? '' : child.checked ? ' [x]' : ' [ ]';
        blocks.push(`listItem ${line(child)}${task}`);
      } else if (child.type === 'definitionItem') {
        const last = result.annotations.forNode(child.term[child.term.length - 1] as unknown as Node)!.end.line;
        const id = child.id === undefined ? '' : `#${child.id}`;
        const term = writeReaderInlines(child.term);
        blocks.push([`definitionItem ${line(child)}-${last}`, id, child.tight ? 'tight' : 'loose', term].filter(Boolean)
          .join(' '));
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
  labelsBeyondLowercase: 0,
  termLinks: 0,
  tasksAfterDefinitions: 0,
  looseDetails: 0,
  lazyInDetails: 0,
  tablesInDetails: 0,
  looseLists: 0,
  tightLists: 0,
  listsWithDefinitionLists: 0,
  tabPrefixes: 0,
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

test('the reference reads the spec examples of definition lists as they state, without their full stops', () => {
  const read = (source: string) => readDefinitionLists(source).blocks;
  const item = (term: string, line: number, details: string) => [
    'definitionList 1',
    `definitionItem 1-1 tight ${term}`,
    `definitionDetails ${line}`,
    `paragraph ${line} ${details}`,
  ];
  // definition-list.tight, .term-reference-later, .loose, .several-details, .several-items, .term-lines.
  assert.deepEqual(read('Apple\n: A fruit\n'), item('"Apple"', 2, '"A fruit"'));
  assert.deepEqual(read('[a]\n: d\n\n[a]: /u\n'), [...item('["a"](/u)', 2, '"d"'), 'definition 4 "a" /u']);
  assert.deepEqual(read('Apple\n\n: A fruit\n'),
    ['definitionList 1', 'definitionItem 1-1 loose "Apple"', 'definitionDetails 3', 'paragraph 3 "A fruit"']);
  assert.deepEqual(read('Apple\n: A fruit\n: A company\n'),
    [...item('"Apple"', 2, '"A fruit"'), 'definitionDetails 3', 'paragraph 3 "A company"']);
  assert.deepEqual(read('Apple\n: A fruit\n\nPear\n: Another fruit\n'), [
    ...item('"Apple"', 2, '"A fruit"'),
    'definitionItem 4-4 tight "Pear"',
    'definitionDetails 5',
    'paragraph 5 "Another fruit"',
  ]);
  assert.deepEqual(read('Red\napple\n: A fruit\n'), [
    'definitionList 1',
    'definitionItem 1-2 tight "Red" softBreak "apple"',
    'definitionDetails 3',
    'paragraph 3 "A fruit"',
  ]);
  // .blocks, .lazy, .empty-details, .item-id, .list-item, .reference-only, .reference-only-after-list.
  assert.deepEqual(read('Apple\n: A fruit\n\n  It grows on trees\n'), [
    'definitionList 1',
    'definitionItem 1-1 loose "Apple"',
    'definitionDetails 2',
    'paragraph 2 "A fruit"',
    'paragraph 4 "It grows on trees"',
  ]);
  assert.deepEqual(read('Apple\n: A fruit\nthat grows\n'), item('"Apple"', 2, '"A fruit" softBreak "that grows"'));
  assert.deepEqual(read('Apple\n:\n'), ['definitionList 1', 'definitionItem 1-1 tight "Apple"', 'definitionDetails 2']);
  assert.deepEqual(read('Apple {#apple}\n: A fruit\n'),
    ['definitionList 1', 'definitionItem 1-1 #apple tight "Apple"', 'definitionDetails 2', 'paragraph 2 "A fruit"']);
  assert.deepEqual(read('- Apple\n: A fruit\n'),
    ['list 1 tight', 'listItem 1', 'paragraph 1 "Apple" softBreak ": A fruit"']);
  assert.deepEqual(read('[a]: /u\n: A fruit\n'), ['definition 1 "a" /u', 'paragraph 2 ": A fruit"']);
  assert.deepEqual(read('Apple\n: A fruit\n\n[a]: /u\n\n: A company\n'),
    [...item('"Apple"', 2, '"A fruit"'), 'definition 4 "a" /u', 'paragraph 6 ": A company"']);
  // .task-marker-term, .task-marker-loose-term.
  assert.deepEqual(read('- [x] Apple\n  : A fruit\n'),
    ['list 1 tight', 'listItem 1', ...item('"[x] Apple"', 2, '"A fruit"')]);
  assert.deepEqual(read('- [x]\n\n  : A fruit\n'), [
    'list 1 tight',
    'listItem 1',
    'definitionList 1',
    'definitionItem 1-1 loose "[x]"',
    'definitionDetails 3',
    'paragraph 3 "A fruit"',
  ]);
  // CommonMark §4.7: a label matches without regard to case and to runs of spaces. §1.1 item 3: a paragraph's link
  // reference definitions go before its task list item marker is read.
  assert.deepEqual(read('[A b]: /u\n: d\n\n[a  B]\n: e'), [
    'definition 1 "A b" /u',
    'paragraph 2 ": d"',
    'definitionList 4',
    'definitionItem 4-4 tight ["a  B"](/u)',
    'definitionDetails 5',
    'paragraph 5 "e"',
  ]);
  assert.deepEqual(read('- [a]: /u\n  [x] T'),
    ['list 1 tight', 'listItem 1 [x]', 'definition 1 "a" /u', 'paragraph 2 "T"']);
});

test('the reference refuses what lies outside its domain, naming the line', () => {
  for (const source of ['T\n* U', 'T\n1. U', 'T\n# U', 'T\n_U_', 'T\n[a]:', 'T\n[a]: /u "t"', 'T\n[a](/u)',
    'T\n[a][b]', 'T\n{#a}', 'T\nhttp://a', 'T\n-', 'T\n- \t    U', 'T\n|-|\nU', 'T\n::: U', 'T\nÜ']) {
    assert.throws(() => readDefinitionLists(source), /^Error: line [23] /u, JSON.stringify(source));
  }
});

// Terms with a link and a line-end ID, a link reference definition with a capital letter, definition markers with
// text, alone, with a tab and with 6 spaces before indented code; a line that continues a list item or details, a
// blank line, lines in a block quote and in list items, one with a task list item marker and one with a definition
// of the same label to another destination before a line with one; and a table delimiter row that continues a
// paragraph.
const enumerated = ['T', '[a] T {#a}', '[A]: /u', ': d', ':', ':\td', ':      d', '  x', '', '> T', '> : d',
  '- [a]: /v', '- [x]', '  [x] T', '  : d', '  |-|'];

/** The counts that show the sources hold every case: each step, and the spellings and places of markers. */
function assertCases(counts: DefinitionCounts, least: number): void {
  const { markers, ...steps } = counts;
  for (const [name, count] of Object.entries(steps)) assert.ok(count > least, `${name}: ${JSON.stringify(counts)}`);
  for (const spaces of [0, 1, 3, 6]) assert.ok(markers[spaces]! > least, JSON.stringify(counts));
}

test('the reader reads every source of up to 4 lines as the reference does', () => {
  const counts = noCounts();
  assert.deepEqual(differences(everySource(enumerated, 4, (source) => !/\|-\|\n./u.test(source)), counts), []);
  assertCases(counts, 30);
});

const prefixes = ['> ', '>', '>\t', '- ', '-  ', '-\t', ' ', '  ', '   ', '\t', ' \t'];
const texts = ['T', 'U V', 'T {#a}', '[1] U {#b}', '[a]: /u', '[A b]:\t/v', '[1]:/w', '[a\\]b]: /x', '[A]: /y',
  '[a  B] T', 'T [1]', '[A\\]B]', '[ ] T', ':d', '|-|'];
const tasks = ['[x] T', '[ ] T', '[x]', '[ ]', '[X]\tT'];
const contents = [...texts, ...texts, '', ':', ': ', ': d', ':  d', ':   d', ':    d', ':     d', ':      d', ':\td'];

/**
 * A source within the reference's domain, of lines that each hold up to 3 container prefixes and one content, and
 * end in LF, CR LF or CR. A line takes new prefixes; or those of the line before with its list markers as spaces, so
 * that it continues that line's list items; or fewer of them, so that it may be a lazy continuation line. Or a term
 * line, a blank line or none, a definition marker with 0 to 6 spaces or a tab, and a line at the marker's content
 * column follow after such prefixes. A list item's first line may hold a task list item marker, or a link reference
 * definition and a second line one; a table delimiter row is followed by an empty line.
 */
function generatedSource(next: () => number): string {
  const lines: string[] = [];
  let tokens: string[] = [];
  const continued = () => tokens.map((token) => token.replace('-', ' '));
  const push = (content: string) => {
    let text = content;
    if (/^-/u.test(tokens[tokens.length - 1] ?? '') && (text === '' || next() % 3 === 0)) {
      text = tasks[next() % tasks.length]!;
      if (next() % 4 === 0) {
        lines.push(`${tokens.join('')}[a]: /u`);
        tokens = continued();
      }
    }
    lines.push(tokens.join('') + text);
    if (text === '|-|') lines.push('');
  };
  for (let count = 1 + (next() % 8); count > 0; count -= 1) {
    const kind = next() % 4;
    if (kind === 0) tokens = generatedPrefixes(prefixes, next);
    if (kind === 1) tokens = continued();
    if (kind === 2) tokens = tokens.slice(0, next() % (tokens.length + 1));
    if (kind < 3) {
      push(contents[next() % contents.length]!);
      continue;
    }
    push(texts[next() % 4]!);
    tokens = continued();
    if (next() % 3 === 0) push('');
    const spaces = next() % 8;
    const tab = spaces === 7 && !tokens.includes('>');
    push(spaces === 0 ? ':' : tab ? ':\td' : `:${' '.repeat(spaces % 7)}d`);
    tokens = [...continued(), tab ? '\t' : spaces % 7 > 4 || spaces === 0 ? '  ' : ' '.repeat(spaces + 1)];
    push(contents[next() % contents.length]!);
  }
  return withLineEndings(lines, next);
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
