// Build 2a: the reader reads definition lists (spec §3.5 steps 1 to 16) as a second, independent reading does,
// test/helpers/definition-list-reference.ts, over every source of a few lines and over generated sources of terms,
// definition markers, link reference definitions and task list item markers inside block quotes and list items, with
// LF, CR LF and CR line endings and tabs. The reference refuses each line outside its domain, and a test shows it does.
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
import { readerSourceText } from '../helpers/reader-source.ts';
import { everySource, generatedPrefixes, withLineEndings } from '../helpers/reference-sources.ts';

/** The reader's blocks, in the form of the reference. */
function readerDefinitionLists(source: string): DefinitionReading {
  const result = parse(source);
  if (result.status !== 'ok') throw new Error(`the reading gives ${result.status}`);
  const range = (node: Node) => result.annotations.forNode(node)!;
  const blocks: string[] = [];
  const visit = (children: readonly Node[]) => {
    for (const child of children) {
      const entry = `${child.type} ${range(child).start.line}`;
      if (child.type === 'codeBlock' || child.type === 'definition' || child.type === 'paragraph') {
        blocks.push(entry);
        continue;
      }
      if (child.type === 'list') {
        blocks.push(`${entry} ${child.tight ? 'tight' : 'loose'}`);
      } else if (child.type === 'listItem') {
        blocks.push(entry + (child.checked === undefined ? '' : child.checked ? ' [x]' : ' [ ]'));
      } else if (child.type === 'definitionItem') {
        // The term's source text, from its first inline to its last.
        const start = range(child.term[0] as unknown as Node).start;
        const end = range(child.term[child.term.length - 1] as unknown as Node).end;
        const id = child.id === undefined ? '' : `#${child.id}`;
        const term = JSON.stringify(readerSourceText(source, { start, end }));
        blocks.push([`${entry}-${end.line}`, id, child.tight ? 'tight' : 'loose', term].filter(Boolean).join(' '));
      } else if (child.type === 'blockQuote' || child.type === 'definitionList' || child.type === 'definitionDetails') {
        blocks.push(entry);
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
  tasksAfterDefinitions: 0,
  looseDetails: 0,
  lazyInDetails: 0,
  looseLists: 0,
  tightLists: 0,
  listsWithDefinitionLists: 0,
  afterQuoteMarkers: 0,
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
  const item = (term: string, line: number) =>
    ['definitionList 1', `definitionItem 1-1 tight ${term}`, `definitionDetails ${line}`, `paragraph ${line}`];
  // definition-list.tight, .loose, .several-details, .several-items, .term-lines.
  assert.deepEqual(read('Apple\n: A fruit\n'), item('"Apple"', 2));
  assert.deepEqual(read('Apple\n\n: A fruit\n'),
    ['definitionList 1', 'definitionItem 1-1 loose "Apple"', 'definitionDetails 3', 'paragraph 3']);
  assert.deepEqual(read('Apple\n: A fruit\n: A company\n'),
    [...item('"Apple"', 2), 'definitionDetails 3', 'paragraph 3']);
  assert.deepEqual(read('Apple\n: A fruit\n\nPear\n: Another fruit\n'),
    [...item('"Apple"', 2), 'definitionItem 4-4 tight "Pear"', 'definitionDetails 5', 'paragraph 5']);
  assert.deepEqual(read('Red\napple\n: A fruit\n'),
    ['definitionList 1', 'definitionItem 1-2 tight "Red\\napple"', 'definitionDetails 3', 'paragraph 3']);
  // .blocks, .lazy, .empty-details, .item-id, .list-item, .reference-only, .reference-only-after-list.
  assert.deepEqual(read('Apple\n: A fruit\n\n  It grows on trees\n'),
    ['definitionList 1', 'definitionItem 1-1 loose "Apple"', 'definitionDetails 2', 'paragraph 2', 'paragraph 4']);
  assert.deepEqual(read('Apple\n: A fruit\nthat grows\n'), item('"Apple"', 2));
  assert.deepEqual(read('Apple\n:\n'), ['definitionList 1', 'definitionItem 1-1 tight "Apple"', 'definitionDetails 2']);
  assert.deepEqual(read('Apple {#apple}\n: A fruit\n'),
    ['definitionList 1', 'definitionItem 1-1 #apple tight "Apple"', 'definitionDetails 2', 'paragraph 2']);
  assert.deepEqual(read('- Apple\n: A fruit\n'), ['list 1 tight', 'listItem 1', 'paragraph 1']);
  assert.deepEqual(read('[a]: /u\n: A fruit\n'), ['definition 1', 'paragraph 2']);
  assert.deepEqual(read('Apple\n: A fruit\n\n[a]: /u\n\n: A company\n'),
    [...item('"Apple"', 2), 'definition 4', 'paragraph 6']);
  // .task-marker-term, .task-marker-loose-term.
  assert.deepEqual(read('- [x] Apple\n  : A fruit\n'), ['list 1 tight', 'listItem 1', ...item('"[x] Apple"', 2)]);
  assert.deepEqual(read('- [x]\n\n  : A fruit\n'), [
    'list 1 tight',
    'listItem 1',
    'definitionList 1',
    'definitionItem 1-1 loose "[x]"',
    'definitionDetails 3',
    'paragraph 3',
  ]);
  // §1.1 item 3: a paragraph's link reference definitions go before its task list item marker is read.
  assert.deepEqual(read('- [a]: /u\n  [x] T'), ['list 1 tight', 'listItem 1 [x]', 'definition 1', 'paragraph 2']);
  // CommonMark §5.3: a line of block quote markers is no blank line; a link reference definition is a block
  // (example 317).
  assert.deepEqual(read('- a\n  > b\n  >\n- c'),
    ['list 1 tight', 'listItem 1', 'paragraph 1', 'blockQuote 2', 'paragraph 2', 'listItem 4', 'paragraph 4']);
  assert.deepEqual(read('- a\n- b\n\n  [ref]: /url\n- d'), [
    'list 1 loose',
    'listItem 1',
    'paragraph 1',
    'listItem 2',
    'paragraph 2',
    'definition 4',
    'listItem 5',
    'paragraph 5',
  ]);
});

test('the reference refuses what lies outside its domain, naming the line', () => {
  // Other list markers, a heading, emphasis, a definition without a destination or with a title, links, a block-ID
  // line, an empty list item and one that starts with indented code, a table, a colon fence, a credit line, an
  // underscore fence, markers before no space, and a letter beyond the alphabet.
  for (const source of ['T\n* U', 'T\n1. U', 'T\n# U', 'T\n_U_', 'T\n[a]:', 'T\n[a]: /u "t"', 'T\n[a](/u)',
    'T\n[a] U', 'T\n{#a}', 'T\nhttp://a', 'T\n-', 'T\n- \t    U', 'T\n|-|', 'T\n::: U', 'T\n-- A', 'T\n___',
    'T\n:d', 'T\n[x]U', 'T\nÖ']) {
    assert.throws(() => readDefinitionLists(source), /^Error: line [23] /u, JSON.stringify(source));
  }
});

test('a label of 999 characters makes a definition, and one of 1,000 lies outside the domain', () => {
  // CommonMark §4.7.
  const source = (length: number) => `[${'a'.repeat(length)}]: /u\nT\n: d`;
  assert.deepEqual(differences([source(999)], noCounts()), []);
  assert.equal(readDefinitionLists(source(999)).blocks[0], 'definition 1');
  assert.throws(() => readDefinitionLists(source(1000)), /^Error: line 1 /u);
});

// A term with a line-end ID, a link reference definition, definition markers with text, alone, with a tab and with 6
// spaces before indented code; a line that continues a list item or details, a blank line, lines in a block quote
// and in list items, one with a task list item marker and one with a definition before a line with one; and lines
// of a block quote in a list item, one of its marker only.
const enumerated = ['T', 'T {#a}', '[A]: /u', ': d', ':', ':\td', ':      d', '  x', '', '> T', '> : d', '- [a]: /v',
  '- [x]', '  [x] T', '  : d', '  > T', '  >'];

/** The counts that show the sources hold every case: each step, and the spellings and places of markers. */
function assertCases(counts: DefinitionCounts, least: number): void {
  const { markers, ...steps } = counts;
  for (const [name, count] of Object.entries(steps)) assert.ok(count > least, `${name}: ${JSON.stringify(counts)}`);
  for (const spaces of [0, 1, 3, 6]) assert.ok(markers[spaces]! > least, JSON.stringify(counts));
}

test('the reader reads every source of up to 4 lines as the reference does', () => {
  const counts = noCounts();
  assert.deepEqual(differences(everySource(enumerated, 4), counts), []);
  assertCases(counts, 30);
});

const prefixes = ['> ', '>', '>\t', '- ', '-  ', '-\t', ' ', '  ', '   ', '\t', ' \t'];
const texts = ['T', 'U V', 'T {#a}', 'Über 日 {#b}', '[a]: /u', '[A b]:\t/v', '[1]:/w', '[a.b]: /x', '[A]: /y',
  'www.a.co', '[ ] T', 'é ß 2.5'];
const tasks = ['[x] T', '[ ] T', '[x]', '[ ]', '[X]\tT'];
const contents = [...texts, ...texts, '', ':', ': ', ': d', ':  d', ':   d', ':    d', ':     d', ':      d', ':\td'];

/**
 * A source within the reference's domain, of lines that each hold up to 3 container prefixes and one content, and
 * end in LF, CR LF or CR. A line takes new prefixes; or those of the line before with its list markers as spaces, so
 * that it continues that line's list items; or fewer of them, so that it may be a lazy continuation line. Or a term
 * line, a blank line or none, a definition marker with 0 to 6 spaces or a tab, and a line at the marker's content
 * column follow after such prefixes. A list item's first line may hold a task list item marker, or a link reference
 * definition and a second line one, or a block quote whose second line holds its marker only.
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
  };
  for (let count = 1 + (next() % 8); count > 0; count -= 1) {
    const kind = next() % 4;
    if (kind === 0) tokens = generatedPrefixes(prefixes, next);
    if (kind === 1) tokens = continued();
    if (kind === 2) tokens = tokens.slice(0, next() % (tokens.length + 1));
    if (kind < 3 && /^-/u.test(tokens[tokens.length - 1] ?? '') && next() % 6 === 0) {
      // A list item that holds a block quote, whose last line holds its marker only.
      lines.push(`${tokens.join('')}> T`);
      tokens = continued();
      lines.push(`${tokens.join('')}>`);
      continue;
    }
    if (kind < 3) {
      push(contents[next() % contents.length]!);
      continue;
    }
    push(texts[next() % 4]!);
    tokens = continued();
    if (next() % 3 === 0) push('');
    // A marker alone, or before 1 to 6 spaces, or a tab where no block quote marker stands before it.
    const tab = next() % 8 === 7 && !tokens.includes('>');
    const spaces = tab ? 0 : next() % 7;
    push(tab ? ':\td' : spaces === 0 ? ':' : `:${' '.repeat(spaces)}d`);
    tokens = [...continued(), tab ? '\t' : spaces > 4 || spaces === 0 ? '  ' : ' '.repeat(spaces + 1)];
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
