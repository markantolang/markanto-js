// What spec §7.3 makes checkable about ranges without a second reader, for every node of every recorded input and
// spec example, and of sources made of pieces of syntax. The test shares no code with the reader: it decodes the
// source (§2.1) with the WHATWG decoder, counts lines and columns (§2.2) on its own, and reads the tree and the ranges
// through `parse`.
//
// It checks:
// 1. Every node has a range, its start is not after its end, and both are positions of the text, in whole numbers.
// 2. Every range lies inside its parent's.
// 3. Siblings stand in order and do not overlap. The nodes that postprocessing makes of the text of a footnote
//    reference without a definition each span the whole reference (§7.3), so two siblings may share such a
//    reference: a stretch from `[` or `![` to `]` whose label starts with `^`, an escaped `^` or a character reference
//    to `^`.
// 4. A block's range starts at a character that its type may start with, after the container prefixes and the
//    indentation (§7.3): `<` for an `htmlBlock`, `>` for a `blockQuote`, a bullet for a `list` or `listItem` of a
//    bullet list and a digit for one of an ordered list, `*`, `-` or `_` for a `thematicBreak`, `[` for a `definition`
//    and a `footnoteDefinition`. A `heading` starts at `#` or where its first inline starts, and a `paragraph` where
//    its first inline starts. A `codeBlock` starts at a fence character or at the first character of its value: a
//    tab when the indentation takes part of it (CommonMark §2.2). A `table` starts where its header row starts, and a
//    `tableRow` at `|` or where its first cell starts. A fenced `container` and a `definitionDetails` start at `:`, a
//    lined `container` at the letter that starts its header line (§3.3), an alert at `>` (§3.8), and a `definitionList` and a
//    `definitionItem` where the item's term starts. A `mathBlock` starts at a fence character or at the first `$` of its
//    paragraph. An `imageBlock` starts
//    at the `!` of its image or the `<` of the span around it, and the block of a video, an audio, an embed or a
//    download at the `<` of its span. No such block but a `codeBlock` starts at a space or tab. Table cells hold the whitespace between their `|`, and the first character
//    rule leaves them out.
// 5. A `text` whose source holds no backslash, `&`, line ending, U+0000 or `[^` equals that source. A line ending
//    stands before each container prefix, so such a source holds none; a backslash or `&` may start an escape or a
//    character reference, U+0000 reads as U+FFFD (CommonMark §2.3), and every text made of a footnote reference spans
//    its `[^`. In a link, an angle autolink of the source stands as its text (§4.6).
// 6. The empty ranges of §7.3: a document that holds no block has the empty range at line 1, column 1, and no other
//    document has an empty range; an empty table cell stands either directly after a `|` that another `|` follows,
//    or at the end of its row's line; no other node has an empty range. A table cell with no children and a
//    non-empty range holds only whitespace: spaces, tabs, U+000B and U+000C.
// 7. A block other than a table cell ends at the end of a line, before its line ending, and that line is one the
//    block holds: a line of only spaces and tabs is not, unless it is a line of the value of a code block, a math
//    block or an `htmlBlock` that ends there, the block itself or the last of the blocks it ends with. The document
//    ends where its last block ends. A block with an `id` holds the `#` and the identifier it takes it from (§3.1): a
//    block-ID line that names it is one of its lines.
// 8. A highlight, an insertion, a superscript, a subscript, a formula and a metadata span each start with their opener
//    and end with their closer (§7.3).
//
// The inline fields `alt`, `label`, `term`, `attribution` and `caption` count as children, in the order of the source:
// a term before the details of its item, an attribution after the blocks of its quote, a caption after the text of its
// image or link.
//
// It cannot check:
// - That a range starts at the node's first character and ends after its last: which characters are a node's needs
//   a second reader. A range one character short or long passes where the properties above still hold, which is the
//   case for the end of every node, and for the start of every inline but a plain `text`.
// - That a block starts at the first character of its kind after the container prefixes and the indentation, not at
//   a later one: a `blockQuote` that starts at the second `>` of `> >` passes, and so does a block whose start lies
//   on a later line.
// - The range of a `text` whose source holds a backslash, `&`, line ending, U+0000 or `[^`, and so that a text of
//   merged texts spans all of them, and that a footnote reference's text spans the whole reference.
// - That an empty table cell is one the reader added, or one with no character between its `|`, or a last cell of
//   whitespace without a closing `|`: only that it stands where one of them may.
// - That a block ends at the last line it holds, not at an earlier one: a list that ends with its first item passes.
// - That a block with an `id` holds the very characters that name it: the same `#` and identifier elsewhere in its
//   range pass.
import assert from 'node:assert/strict';
import test from 'node:test';

import { type Document, type Node, parse, type ParseOk } from '../../src/index.ts';
import { childrenOf, nodesOf } from '../helpers/children.ts';
import { pieceSources } from '../helpers/piece-sources.ts';
import { recordedInputs, recordingSets } from '../helpers/recordings.ts';

/** The lines of the decoded text, each as its characters, without its line ending. */
function linesOf(bytes: Uint8Array): string[][] {
  const text = new TextDecoder('utf-8').decode(bytes);
  return text.split(/\r\n|\r|\n/u).map((line) => [...line]);
}

// The properties are those of lines and columns; a test below compares the offsets with them.
interface Position {
  readonly line: number;
  readonly column: number;
}

interface Range {
  readonly start: Position;
  readonly end: Position;
}

/** A reading, or one whose ranges a test alters. */
interface RangedTree {
  readonly document: Document;
  readonly annotations: { forNode(node: Node): Range | undefined };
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

/** A footnote reference from `[` or `![` to `]`: its label starts with `^`, written plain, escaped or as a reference. */
const footnoteReference = /^!?\[(?:\^|\\\^|&Hat;|&#0*94;|&#[xX]0*5[eE];)[\s\S]*\]$/u;

/** Whitespace in a table cell (§7.3). */
const cellWhitespace = /^[ \t\v\f]+$/u;

/** The blocks of §7.1 but the document and the table cell. */
const lineBlocks = new Set(['blockQuote', 'codeBlock', 'container', 'definition', 'definitionDetails', 'definitionItem',
  'definitionList', 'footnoteDefinition', 'heading', 'htmlBlock', 'list', 'listItem', 'mathBlock', 'paragraph', 'table',
  'tableRow', 'thematicBreak', 'imageBlock', 'videoBlock', 'audioBlock', 'embedBlock', 'downloadBlock']);

/** The inlines of chapters 4 and 5 that stand between an opener and a closer, each as its whole source. */
const delimited: Partial<Record<Node['type'], RegExp>> = {
  mark: /^==[\s\S]+==$/u,
  insert: /^\+\+[\s\S]+\+\+$/u,
  superscript: /^\^[\s\S]+\^$/u,
  subscript: /^~[\s\S]+~$/u,
  inlineMath: /^\$[\s\S]+\$$/u,
  metadataSpan: /^<m[ \t\n][\s\S]*>[\s\S]*<\/m[ \t\n]*>$/u,
};

/** An angle autolink (CommonMark §6.5), with its text. */
const angleAutolink = /<([A-Za-z][A-Za-z0-9+.-]+:[^\s<>]*|[^\s<>]+@[^\s<>]+)>/gu;

/** A letter, general category L (§2.4), as the runtime knows it: the inputs hold no letter newer than its data. */
const letter = /^\p{L}$/u;

/**
 * Whether a block may start at `first`, the character at its start (§7.3 and the block's section), given the start of
 * its first child and the list it belongs to; undefined for a type that the rule leaves out.
 */
function startsAsItMay(node: Node, first: string, atFirstChild: boolean, list: Node | undefined): boolean | undefined {
  const bullet = () => (list as { ordered: boolean } | undefined)?.ordered ? /^[0-9]$/u.test(first) : '-+*'.includes(first);
  switch (node.type) {
    case 'htmlBlock': return first === '<';
    case 'blockQuote': return first === '>';
    case 'list': return bullet();
    case 'listItem': return bullet();
    case 'thematicBreak': return '*-_'.includes(first);
    case 'definition': case 'footnoteDefinition': return first === '[';
    case 'heading': return first === '#' || atFirstChild;
    case 'paragraph': return atFirstChild;
    case 'codeBlock': {
      const value = (node as { value: string }).value;
      return first === '`' || first === '~' || first === value[0] || (first === '\t' && value.startsWith(' '));
    }
    case 'table': return atFirstChild;
    case 'tableRow': return first === '|' || atFirstChild;
    case 'container': {
      const { form } = node as { form: string };
      return form === 'fenced' ? first === ':' : form === 'alert' ? first === '>' : letter.test(first);
    }
    case 'definitionDetails': return first === ':';
    case 'definitionList': case 'definitionItem': return atFirstChild;
    case 'mathBlock': return '`~$'.includes(first);
    case 'imageBlock': return first === '!' || first === '<';
    case 'videoBlock': case 'audioBlock': case 'embedBlock': case 'downloadBlock': return first === '<';
    default: return undefined;
  }
}

/** Whether a code block or an `htmlBlock` ends at the end of `node`'s `range`: the node or the last of its blocks. */
function endsWithValue(result: RangedTree, node: Node, range: Range): boolean {
  for (let block: Node | undefined = node; block !== undefined;) {
    if (block.type === 'codeBlock' || block.type === 'mathBlock' || block.type === 'htmlBlock') return true;
    const children = childrenOf(block);
    block = children[children.length - 1];
    const last = block === undefined ? undefined : result.annotations.forNode(block);
    if (last === undefined || !same(last.end, range.end)) return false;
  }
  return false;
}

/** The properties that `result`, a reading of `bytes`, breaks, each as a line naming the node. */
function rangeFaults(bytes: Uint8Array, result: RangedTree): string[] {
  const lines = linesOf(bytes);
  const isPosition = (position: Position) => Number.isInteger(position.line) && Number.isInteger(position.column) &&
    position.line >= 1 && position.line <= lines.length &&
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
    const children = childrenOf(node);

    // 2. Inside the parent's range.
    if (parent !== undefined && (before(range.start, parent.range.start) || before(parent.range.end, range.end))) {
      fault(`${show(range)} lies outside its parent's ${show(parent.range)}`);
    }

    // 4. A block starts at a character its type may start with.
    if (!empty) {
      const first = characterAt(range.start) ?? 'the end of a line';
      const firstChild = children[0] && result.annotations.forNode(children[0]);
      const atFirstChild = firstChild !== undefined && same(firstChild.start, range.start);
      const list = node.type === 'list' ? node : node.type === 'listItem' ? parent?.node : undefined;
      const may = startsAsItMay(node, first, atFirstChild, list);
      const spaceFirst = (first === ' ' || first === '\t') && node.type !== 'codeBlock';
      if (may === false || (may !== undefined && spaceFirst)) {
        fault(`${show(range)} starts at ${JSON.stringify(first)}, where no ${node.type} starts`);
      }
    }

    // 5. A text equals its source where nothing but the characters themselves can make it.
    if (node.type === 'text' && !/[\\&\n\0]|\[\^/u.test(source) && node.value !== source &&
      node.value !== source.replace(angleAutolink, '$1')) {
      fault(`the text ${JSON.stringify(node.value)} differs from its source ${JSON.stringify(source)}`);
    }

    // 6. The empty ranges.
    if (node.type === 'document') {
      if (empty !== (children.length === 0)) fault(`${show(range)}: a document has an empty range when it holds no block`);
      else if (empty && !same(range.start, { line: 1, column: 1 })) fault(`a document without blocks at ${show(range)}, not at 1:1`);
    } else if (node.type === 'tableCell' && empty) {
      const afterEmptyCell = characterAt({ line: range.start.line, column: range.start.column - 1 }) === '|' &&
        characterAt(range.start) === '|';
      const atRowEnd = parent !== undefined && range.start.line === parent.range.start.line &&
        range.start.column === lines[range.start.line - 1]!.length + 1;
      if (!afterEmptyCell && !atRowEnd) fault(`an empty table cell at ${show(range)}, neither between two | nor at its row's end`);
    } else if (node.type === 'tableCell' && children.length === 0 && !cellWhitespace.test(source)) {
      fault(`a table cell without children spans ${JSON.stringify(source)}, not only whitespace`);
    } else if (empty && node.type !== 'tableCell') {
      fault(`an empty range ${show(range)}`);
    }

    // 7. A block ends at the end of a line it holds; the document where its last block ends.
    if (lineBlocks.has(node.type)) {
      const line = lines[range.end.line - 1]!;
      if (range.end.column !== line.length + 1) {
        fault(`${show(range)} ends before the end of its line`);
      } else if (/^[ \t]*$/u.test(line.join('')) && !endsWithValue(result, node, range)) {
        fault(`${show(range)} ends on a line of only spaces and tabs that no value holds`);
      }
    } else if (node.type === 'document' && children.length > 0) {
      const last = result.annotations.forNode(children[children.length - 1]!);
      if (last !== undefined && !same(range.end, last.end)) fault(`${show(range)} ends where its last block does not`);
    }
    const id = (node as { id?: string }).id;
    if (id !== undefined && !source.includes(`#${id}`)) fault(`${show(range)} does not hold the #${id} that names it`);

    // 8. An own inline starts with its opener and ends with its closer.
    if (delimited[node.type]?.test(source) === false) {
      fault(`the ${node.type} spans ${JSON.stringify(source)}, not from its opener to its closer`);
    }

    // 3. Siblings in order, without overlap but for a footnote reference they share.
    let previous: { range: Range; index: number } | undefined;
    for (const [index, child] of children.entries()) {
      const childRange = result.annotations.forNode(child);
      if (childRange === undefined) continue;
      if (previous !== undefined && before(childRange.start, previous.range.end)) {
        const inOrder = atOrBefore(previous.range.start, childRange.start) && atOrBefore(previous.range.end, childRange.end);
        const shared = sourceBetween(lines, childRange.start, previous.range.end);
        if (!inOrder || !footnoteReference.test(shared)) {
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

test('the offsets of each range cut the text between its lines and columns out of the source', () => {
  let count = 0;
  for (const { id, bytes } of recordingSets.flatMap((set) => recordedInputs(set))) {
    const lines = linesOf(bytes);
    const decoded = new TextDecoder().decode(bytes);
    // A string keeps its byte order mark, which its offsets count.
    const marked = `\ufeff${decoded}`;
    for (const [source, text] of [[bytes, decoded], [marked, marked]] as const) {
      const result = parse(source);
      assert.ok(result.status === 'ok', id);
      const ranges = nodesOf(result.document).map((node) => result.annotations.forNode(node)!);
      for (const { start, end } of [...ranges, ...result.warnings.map(({ range }) => range)]) {
        const cut = text.slice(start.offset, end.offset).replace(/\r\n?/gu, '\n');
        assert.equal(cut, sourceBetween(lines, start, end), id);
        count += 1;
      }
    }
  }
  assert.ok(count > 10_000, String(count));
});

test('sources made of pieces of syntax read with the properties of spec §7.3', () => {
  const failures: string[] = [];
  const counts = new Map<string, number>();
  for (const source of pieceSources()) {
    const bytes = new TextEncoder().encode(source);
    const result = read(bytes);
    failures.push(...rangeFaults(bytes, result).map((fault) => `${JSON.stringify(source)}: ${fault}`));
    for (const { type } of nodesOf(result.document)) counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  assert.deepEqual(failures, []);
  for (const type of [...Object.keys(delimited), 'imageBlock', 'videoBlock']) {
    assert.ok((counts.get(type) ?? 0) >= 10, `${type}: ${counts.get(type)}`);
  }
});

/** The faults of a reading of `source` whose ranges `change` alters. */
function faultsWithRanges(source: string | Uint8Array, change: (node: Node, range: Range) => Range): string[] {
  const bytes = typeof source === 'string' ? new TextEncoder().encode(source) : source;
  const result = read(bytes);
  const annotations = {
    forNode: (node: Node) => {
      const range = result.annotations.forNode(node);
      return range === undefined ? undefined : change(node, range);
    },
  };
  return rangeFaults(bytes, { document: result.document, annotations });
}

const faultsOf = (source: string) => faultsWithRanges(source, (_node, range) => range);

/** The faults of a reading of `source` whose node at `path` (child indexes from the document) has `range`. */
function faultsWith(source: string, path: number[], range: string): string[] {
  let changed: Node = read(new TextEncoder().encode(source)).document;
  const [start, end] = range.split('-').map((position) => {
    const [line, column] = position.split(':').map(Number) as [number, number];
    return { line, column };
  }) as [Position, Position];
  return faultsWithRanges(source, (node, original) => {
    if (node.type === 'document') {
      changed = node;
      for (const index of path) changed = childrenOf(changed)[index]!;
    }
    return node === changed ? { start, end } : original;
  });
}

test('the properties hold where §7.3 says so', () => {
  // Documents that hold no block, cells of whitespace between `|` and a last one without a closing `|`, an HTML block
  // and indented code after their indentation, a footnote reference whose `^` is escaped, and blocks that end on a
  // line of spaces that the value of a code block or an HTML block holds.
  for (const source of ['', '\n', '\r\n', '\n\n', ' \t\n', '|a|b|c|\n|-|-|-|\n|\v|\f| \t\v\f |\n|x|\v\f', '  <div>\n> \t<p>',
    '      code\n- a\n\n  \t  code', '[\\^a@b.co] ![&#94;c@d.ef]', '- ~~~\n  a\n  \n- b', '- <!--\n\n- b']) {
    assert.deepEqual(faultsOf(source), [], JSON.stringify(source));
  }
});

test('each property finds a range that breaks it', () => {
  // paragraph 1:1-1:8: text "a " 1:1-1:3, emphasis 1:3-1:6, text " c" 1:6-1:8; table 3:1-5:6: cells 3:2-3:5 and
  // 3:6-3:8 (spaces), 5:2-5:5 and 5:6 (added)
  const source = 'a *b* c\n\n| x |  |\n|-|-|\n| y |\n';
  assert.deepEqual(faultsOf(source), []);
  // 1
  assert.deepEqual(faultsWith(source, [0], '1:1-1:30'), ['document 0:paragraph: 1:1-1:30 is no range of the text']);
  assert.deepEqual(faultsWith(source, [0], '1:1-1:7.5'), ['document 0:paragraph: 1:1-1:7.5 is no range of the text']);
  assert.deepEqual(faultsWith(source, [0, 2], '1:8-1:6'), ['document 0:paragraph 2:text: 1:8-1:6 ends before it starts']);
  // 2
  assert.deepEqual(faultsWith('> a\n\nc', [0, 0], '1:3-3:2'),
    ['document 0:blockQuote 0:paragraph: 1:3-3:2 lies outside its parent\'s 1:1-1:4']);
  // 3 and 5
  assert.deepEqual(faultsWith(source, [0, 2], '1:5-1:8'), [
    'document 0:paragraph: children 1 1:3-1:6 and 2 1:5-1:8 overlap',
    'document 0:paragraph 2:text: the text " c" differs from its source "* c"',
  ]);
  // A shared stretch from `[` to `]` is no footnote reference's.
  assert.deepEqual(faultsWith('[x]*b*', [0, 1], '1:1-1:7'), ['document 0:paragraph: children 0 1:1-1:4 and 1 1:1-1:7 overlap']);
  // 4
  assert.deepEqual(faultsWith(' a', [0], '1:1-1:3'), ['document 0:paragraph: 1:1-1:3 starts at " ", where no paragraph starts']);
  assert.deepEqual(faultsWith('# a\n\n> b', [1], '3:2-3:4'), ['document 1:blockQuote: 3:2-3:4 starts at " ", where no blockQuote starts']);
  assert.deepEqual(faultsWith('# a', [0], '1:2-1:4'), ['document 0:heading: 1:2-1:4 starts at " ", where no heading starts']);
  assert.deepEqual(faultsWith('1. a', [0, 0], '1:2-1:5'),
    ['document 0:list 0:listItem: 1:2-1:5 starts at ".", where no listItem starts']);
  assert.deepEqual(faultsWith('::: a\nb\n:::', [0], '2:1-3:4'),
    ['document 0:container: 2:1-3:4 starts at "b", where no container starts']);
  assert.deepEqual(faultsWith('Ab\n___\nc\n___', [0], '2:1-4:4'),
    ['document 0:container: 2:1-4:4 starts at "_", where no container starts']);
  assert.deepEqual(faultsWith('ab\n: c', [0, 0], '1:2-2:4'), [
    'document 0:definitionList: 1:1-2:4 starts at "a", where no definitionList starts',
    'document 0:definitionList 0:definitionItem: 1:2-2:4 starts at "b", where no definitionItem starts',
    'document 0:definitionList 0:definitionItem 0:text: 1:1-1:3 lies outside its parent\'s 1:2-2:4',
  ]);
  assert.deepEqual(faultsWith('ab\n: c', [0], '2:1-2:4'), [
    'document 0:definitionList: 2:1-2:4 starts at ":", where no definitionList starts',
    'document 0:definitionList 0:definitionItem: 1:1-2:4 lies outside its parent\'s 2:1-2:4',
  ]);
  assert.deepEqual(faultsWith('ab\n: c', [0, 0, 1], '2:2-2:4'),
    ['document 0:definitionList 0:definitionItem 1:definitionDetails: 2:2-2:4 starts at " ", where no definitionDetails starts']);
  assert.deepEqual(faultsWith('```math\nx\n```', [0], '2:1-3:4'),
    ['document 0:mathBlock: 2:1-3:4 starts at "x", where no mathBlock starts']);
  // Every HTML block of the recordings, one character later, starts where none does.
  const htmlBlocks = new Set<Node>();
  let faults = 0;
  for (const { bytes } of recordingSets.flatMap((set) => recordedInputs(set))) {
    const shifted = faultsWithRanges(bytes, (node, range) => {
      if (node.type !== 'htmlBlock') return range;
      htmlBlocks.add(node);
      return { start: { line: range.start.line, column: range.start.column + 1 }, end: range.end };
    });
    faults += shifted.filter((fault) => /:htmlBlock: .* where no htmlBlock starts$/u.test(fault)).length;
  }
  assert.ok(htmlBlocks.size > 100);
  assert.equal(faults, htmlBlocks.size);
  // 6
  assert.deepEqual(faultsWith(source, [1, 1, 1], '5:5-5:5'), [
    'document 1:table 1:tableRow 1:tableCell: an empty table cell at 5:5-5:5, neither between two | nor at its row\'s end',
  ]);
  assert.deepEqual(faultsWith(source, [1, 0, 1], '3:5-3:8'), [
    'document 1:table 0:tableRow 1:tableCell: a table cell without children spans "|  ", not only whitespace',
  ]);
  assert.deepEqual(faultsWith(source, [0, 0], '1:1-1:1'), [
    'document 0:paragraph 0:text: the text "a " differs from its source ""',
    'document 0:paragraph 0:text: an empty range 1:1-1:1',
  ]);
  assert.deepEqual(faultsWith(source, [], '1:1-1:1').slice(0, 1),
    ['document: 1:1-1:1: a document has an empty range when it holds no block']);
  assert.deepEqual(faultsWith('\n\n', [], '1:1-2:1'), ['document: 1:1-2:1: a document has an empty range when it holds no block']);
  assert.deepEqual(faultsWith('', [], '1:1-1:2'), ['document: 1:1-1:2 is no range of the text']);
  // 7: the ends of cmark-gfm's `sourcepos`, before an ATX heading's closing sequence and on a blank line after a list.
  assert.deepEqual(faultsWith('# t #\nb\n', [0], '1:1-1:4'), ['document 0:heading: 1:1-1:4 ends before the end of its line']);
  assert.deepEqual(faultsWith('- a\n\nb\n', [0], '1:1-2:1'),
    ['document 0:list: 1:1-2:1 ends on a line of only spaces and tabs that no value holds']);
  assert.deepEqual(faultsWith('# a\n\n', [], '1:1-2:1'), ['document: 1:1-2:1 ends where its last block does not']);
  assert.deepEqual(faultsWith('::: a\nb\n:::\n\nc', [0], '1:1-3:2'),
    ['document 0:container: 1:1-3:2 ends before the end of its line']);
  // The own constructs of chapters 4 and 5: 2, 3, 4, 7 and 8.
  assert.deepEqual(faultsWith('==a==b', [0, 0, 0], '1:3-1:7'),
    ['document 0:paragraph 0:mark 0:text: 1:3-1:7 lies outside its parent\'s 1:1-1:6',
      'document 0:paragraph 0:mark 0:text: the text "a" differs from its source "a==b"']);
  assert.deepEqual(faultsWith('![a](b)\n*c*', [0, 0], '1:3-2:3'), [
    'document 0:imageBlock: children 0 1:3-2:3 and 1 2:2-2:3 overlap',
  ]);
  assert.deepEqual(faultsWith('![a](b)', [0], '1:2-1:8'),
    ['document 0:imageBlock: 1:2-1:8 starts at "[", where no imageBlock starts']);
  assert.deepEqual(faultsWith('<m video>[a](b)</m>', [0], '1:10-1:20'),
    ['document 0:videoBlock: 1:10-1:20 starts at "[", where no videoBlock starts']);
  assert.deepEqual(faultsWith('<m video>[a](b)</m> {#c}\n\nd', [0], '1:1-1:20'), [
    'document 0:videoBlock: 1:1-1:20 ends before the end of its line',
    'document 0:videoBlock: 1:1-1:20 does not hold the #c that names it',
  ]);
  for (const [source, type] of [['==a==', 'mark'], ['++a++', 'insert'], ['x^a^', 'superscript'], ['x~a~', 'subscript'],
    ['x$a$', 'inlineMath'], ['<m lang=a>b</m>', 'metadataSpan']] as const) {
    const { document, annotations } = read(new TextEncoder().encode(source));
    const paragraph = childrenOf(childrenOf(document)[0]!);
    const at = paragraph.findIndex((node) => node.type === type);
    const { start, end } = annotations.forNode(paragraph[at]!)!;
    for (const [first, last] of [[start.column + 1, end.column], [start.column, end.column - 1]]) {
      assert.ok(faultsWith(source, [0, at], `1:${first}-1:${last}`)
        .some((fault) => fault.endsWith('not from its opener to its closer')), `${source} ${first}-${last}`);
    }
  }
  // An angle autolink in a link counts as its text, and as nothing else.
  assert.deepEqual(faultsOf('[a <ab:c> d](e)'), []);
  assert.deepEqual(faultsWith('[a <ab:c> d](e)', [0, 0, 0], '1:2-1:11'), [
    'document 0:paragraph 0:link 0:text: the text "a ab:c d" differs from its source "a <ab:c> "',
  ]);
  // A block that leaves out the block-ID line that names it.
  assert.deepEqual(faultsWith('a\n{#b}\n\nc', [0], '1:1-1:2'),
    ['document 0:paragraph: 1:1-1:2 does not hold the #b that names it']);
});
