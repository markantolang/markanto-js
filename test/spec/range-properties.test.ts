// What spec §7.3 makes checkable about ranges without a second reader, for every node of every recorded input and
// spec example. The test shares no code with the reader: it decodes the source (§2.1) with the WHATWG decoder, counts
// lines and columns (§2.2) on its own, and reads the tree and the ranges through `parse`.
//
// It checks:
// 1. Every node has a range, its start is not after its end, and both are positions of the text.
// 2. Every range lies inside its parent's.
// 3. Siblings stand in order and do not overlap. The nodes that postprocessing makes of the text of a footnote
//    reference without a definition each span the whole reference (§7.3), so two siblings may share such a
//    reference: a stretch from `[` or `![` to `]`.
// 4. A block's range starts at a character of its line that is not a space or tab, but for a table cell, which holds
//    the spaces and tabs between its `|` (the third empty range of §7.3), and a code block whose value starts with a
//    space or tab: an indented code block starts at the first character after its indentation.
// 5. A `text` whose source holds no backslash, `&`, line ending, U+0000 or `[^` equals that source. A line ending
//    stands before each container prefix, so such a source holds none; a backslash or `&` may start an escape or a
//    character reference, U+0000 reads as U+FFFD (CommonMark §2.3), and every text made of a footnote reference spans
//    its `[^`.
// 6. The empty ranges of §7.3: a document that holds no block has the empty range at line 1, column 1, and no other
//    document has an empty range; a table cell stands either directly after a `|` that another `|` follows, or at the
//    end of its row's line. A table cell with no children and a non-empty range holds only spaces or tabs.
//
// It cannot check:
// - That a range starts at the node's first character and ends after its last: which characters are a node's needs
//   a second reader. A range one character short or long passes where the properties above still hold, which is the
//   case for every inline but a plain `text`.
// - The range of a `text` whose source holds a backslash, `&`, line ending, U+0000 or `[^`, and so that a text of
//   merged texts spans all of them, and that a footnote reference's text spans the whole reference.
// - That an empty table cell is one the reader added, or one with no character between its `|`: only that it stands
//   where one of them may.
import assert from 'node:assert/strict';
import test from 'node:test';

import { type Node, parse, type ParseOk, type Range } from '../../src/index.ts';
import { recordedInputs, recordingSets } from '../helpers/recordings.ts';

/** The lines of the decoded text, each as its characters, without its line ending. */
function linesOf(bytes: Uint8Array): string[][] {
  const text = new TextDecoder('utf-8').decode(bytes);
  return text.split(/\r\n|\r|\n/u).map((line) => [...line]);
}

interface Position {
  readonly line: number;
  readonly column: number;
}

const before = (a: Position, b: Position) => a.line < b.line || (a.line === b.line && a.column < b.column);
const same = (a: Position, b: Position) => a.line === b.line && a.column === b.column;
const atOrBefore = (a: Position, b: Position) => before(a, b) || same(a, b);
const show = (range: Range) => `${range.start.line}:${range.start.column}-${range.end.line}:${range.end.column}`;

/** The source between two positions of one text, with a line feed for each line ending. */
function sourceBetween(lines: readonly string[][], start: Position, end: Position): string {
  if (start.line === end.line) return lines[start.line - 1]!.slice(start.column - 1, end.column - 1).join('');
  const parts = [lines[start.line - 1]!.slice(start.column - 1).join('')];
  for (let line = start.line + 1; line < end.line; line += 1) parts.push(lines[line - 1]!.join(''));
  parts.push(lines[end.line - 1]!.slice(0, end.column - 1).join(''));
  return parts.join('\n');
}

const blockTypes = new Set(['document', 'paragraph', 'heading', 'thematicBreak', 'blockQuote', 'list', 'listItem',
  'codeBlock', 'htmlBlock', 'definition', 'table', 'tableRow', 'tableCell', 'footnoteDefinition']);

/** The children of a node, in order, read from the fields of §7.1 that hold nodes. */
function childrenOf(node: Node): Node[] {
  const fields = node as { children?: Node[]; alt?: Node[]; head?: Node; body?: Node[] };
  if (node.type === 'table') return [fields.head!, ...fields.body!];
  return fields.children ?? fields.alt ?? [];
}

/** The properties that `result`, a reading of `bytes`, breaks, each as a line naming the node. */
function rangeFaults(bytes: Uint8Array, result: ParseOk): string[] {
  const lines = linesOf(bytes);
  const isPosition = (position: Position) => position.line >= 1 && position.line <= lines.length &&
    position.column >= 1 && position.column <= lines[position.line - 1]!.length + 1;
  const characterAt = (position: Position): string | undefined => lines[position.line - 1]?.[position.column - 1];
  const faults: string[] = [];

  const stack: { node: Node; parent: { node: Node; range: Range } | undefined; path: string }[] = [
    { node: result.document, parent: undefined, path: 'document' },
  ];
  while (stack.length > 0) {
    const { node, parent, path } = stack.pop()!;
    const fault = (message: string) => faults.push(`${path}: ${message}`);
    const range = result.annotations.forNode(node);
    // 1. A range of positions of the text, its start not after its end.
    if (range === undefined) { fault('no range'); continue; }
    if (!isPosition(range.start) || !isPosition(range.end)) { fault(`${show(range)} is no range of the text`); continue; }
    if (before(range.end, range.start)) { fault(`${show(range)} ends before it starts`); continue; }
    const empty = same(range.start, range.end);
    const source = sourceBetween(lines, range.start, range.end);

    // 2. Inside the parent's range.
    if (parent !== undefined && (before(range.start, parent.range.start) || before(parent.range.end, range.end))) {
      fault(`${show(range)} lies outside its parent's ${show(parent.range)}`);
    }

    // 4. A block starts at a character that is not a space or tab.
    const spaceFirst = node.type === 'codeBlock' && /^[ \t]/u.test(node.value);
    if (blockTypes.has(node.type) && node.type !== 'document' && node.type !== 'tableCell' && !spaceFirst && !empty) {
      const first = characterAt(range.start);
      if (first === undefined || first === ' ' || first === '\t') {
        fault(`${show(range)} starts at ${first === undefined ? 'the end of a line' : JSON.stringify(first)}`);
      }
    }

    // 5. A text equals its source where nothing but the characters themselves can make it.
    if (node.type === 'text' && !/[\\&\n\0]|\[\^/u.test(source) && node.value !== source) {
      fault(`the text ${JSON.stringify(node.value)} differs from its source ${JSON.stringify(source)}`);
    }

    // 6. The empty ranges.
    if (node.type === 'document') {
      if (empty !== (childrenOf(node).length === 0)) fault(`${show(range)}: a document has an empty range when it holds no block`);
      else if (empty && !same(range.start, { line: 1, column: 1 })) fault(`a document without blocks at ${show(range)}, not at 1:1`);
    } else if (node.type === 'tableCell' && empty) {
      const afterEmptyCell = characterAt({ line: range.start.line, column: range.start.column - 1 }) === '|' &&
        characterAt(range.start) === '|';
      const atRowEnd = parent !== undefined && range.start.line === parent.range.start.line &&
        range.start.column === lines[range.start.line - 1]!.length + 1;
      if (!afterEmptyCell && !atRowEnd) fault(`an empty table cell at ${show(range)}, neither between two | nor at its row's end`);
    } else if (node.type === 'tableCell' && childrenOf(node).length === 0 && !/^[ \t]+$/u.test(source)) {
      fault(`a table cell without children spans ${JSON.stringify(source)}, not only spaces or tabs`);
    } else if (empty && node.type !== 'tableCell') {
      fault(`an empty range ${show(range)}`);
    }

    // 3. Siblings in order, without overlap but for a footnote reference they share.
    const children = childrenOf(node);
    let previous: { range: Range; index: number } | undefined;
    for (const [index, child] of children.entries()) {
      const childRange = result.annotations.forNode(child);
      if (childRange === undefined) continue;
      if (previous !== undefined && before(childRange.start, previous.range.end)) {
        const inOrder = atOrBefore(previous.range.start, childRange.start) && atOrBefore(previous.range.end, childRange.end);
        const shared = sourceBetween(lines, childRange.start, previous.range.end);
        if (!inOrder || !/^!?\[[\s\S]*\]$/u.test(shared)) {
          fault(`children ${previous.index} ${show(previous.range)} and ${index} ${show(childRange)} overlap`);
        }
      }
      previous = { range: childRange, index };
    }
    for (let index = children.length - 1; index >= 0; index -= 1) {
      stack.push({ node: children[index]!, parent: { node, range }, path: `${path} ${index}:${children[index]!.type}` });
    }
  }
  return faults;
}

function read(bytes: Uint8Array): ParseOk {
  const result = parse(bytes);
  if (result.status !== 'ok') throw new Error(`the reading gives ${result.status}`);
  return result;
}

for (const set of recordingSets) {
  test(`${set}: every node's range has the properties of spec §7.3 that need no second reader`, () => {
    const failures = recordedInputs(set).flatMap(({ id, bytes }) => rangeFaults(bytes, read(bytes)).map((fault) => `${id}: ${fault}`));
    assert.deepEqual(failures, []);
  });
}

test('each property finds a range that breaks it', () => {
  /** The faults of a reading of `source` whose node at `path` (child indexes from the document) has `range`. */
  const faultsWith = (source: string, path: number[], range: string): string[] => {
    const bytes = new TextEncoder().encode(source);
    const result = read(bytes);
    let changed: Node = result.document;
    for (const index of path) changed = childrenOf(changed)[index]!;
    const [start, end] = range.split('-').map((position) => {
      const [line, column] = position.split(':').map(Number) as [number, number];
      return { line, column };
    }) as [Position, Position];
    const annotations = { forNode: (node: Node) => (node === changed ? { start, end } : result.annotations.forNode(node)) };
    return rangeFaults(bytes, { ...result, annotations });
  };
  // paragraph 1:1-1:8: text "a " 1:1-1:3, emphasis 1:3-1:6, text " c" 1:6-1:8; table 3:1-5:6: cells 3:2-3:5 and
  // 3:6-3:8 (spaces), 5:2-5:5 and 5:6 (added)
  const source = 'a *b* c\n\n| x |  |\n|-|-|\n| y |\n';
  assert.deepEqual(rangeFaults(new TextEncoder().encode(source), read(new TextEncoder().encode(source))), []);
  assert.deepEqual(faultsWith(source, [0], '1:1-1:30'), ['document 0:paragraph: 1:1-1:30 is no range of the text']);
  assert.deepEqual(faultsWith(source, [0, 0], '1:3-1:1'), ['document 0:paragraph 0:text: 1:3-1:1 ends before it starts']);
  assert.deepEqual(faultsWith(source, [], '1:1-1:8'), ['document 1:table: 3:1-5:6 lies outside its parent\'s 1:1-1:8']);
  assert.deepEqual(faultsWith(source, [0, 2], '1:5-1:8'), [
    'document 0:paragraph: children 1 1:3-1:6 and 2 1:5-1:8 overlap',
    'document 0:paragraph 2:text: the text " c" differs from its source "* c"',
  ]);
  assert.deepEqual(faultsWith(' a', [0], '1:1-1:3'), ['document 0:paragraph: 1:1-1:3 starts at " "']);
  assert.deepEqual(faultsWith(source, [1, 1, 1], '5:5-5:5'), [
    'document 1:table 1:tableRow 1:tableCell: an empty table cell at 5:5-5:5, neither between two | nor at its row\'s end',
  ]);
  assert.deepEqual(faultsWith(source, [1, 0, 1], '3:5-3:8'), [
    'document 1:table 0:tableRow 1:tableCell: a table cell without children spans "|  ", not only spaces or tabs',
  ]);
  assert.deepEqual(faultsWith(source, [0, 0], '1:1-1:1'), [
    'document 0:paragraph 0:text: the text "a " differs from its source ""',
    'document 0:paragraph 0:text: an empty range 1:1-1:1',
  ]);
  assert.deepEqual(faultsWith(source, [], '1:1-1:1').slice(0, 1),
    ['document: 1:1-1:1: a document has an empty range when it holds no block']);
  assert.deepEqual(faultsWith('\n\n', [], '1:1-2:1'), ['document: 1:1-2:1: a document has an empty range when it holds no block']);
  assert.deepEqual(faultsWith('', [], '1:1-1:2'), ['document: 1:1-1:2 is no range of the text']);
  // The nodes made of the texts of two footnote references without a definition share them.
  const shared = new TextEncoder().encode('[^a@b.co] x [^c@d.ef]');
  assert.deepEqual(rangeFaults(shared, read(shared)), []);
});
