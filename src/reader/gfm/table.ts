// Tables, after cmark-gfm 0.29.0.gfm.14, extensions/table.c and the table rules of extensions/ext_scanners.re.
//
// Copyright (c) 2014, John MacFarlane. BSD-2-Clause; the full notice stands in THIRD_PARTY_NOTICES.md.
//
// A delimiter row under a paragraph turns the paragraph's last line into the header row of a table when both have
// the same number of cells; the lines before it stay a paragraph (`table.c:303`). Every following line that is not
// blank, and where no other block starts, is a body row (`table.c:428`): a short row is filled up with empty cells,
// the cells of a long row past the header's are dropped, with a warning when one holds more than whitespace (spec §3.9).
//
// A row is scanned as cmark-gfm scans it, on a line that ends with a line feed, whatever line ending the source has.
// A cell's range runs from after the pipe before it to the pipe after it, with its spaces (`table.c:244`); an added
// cell has an empty range at the end of its row's line (spec §7.3). The table starts at its header row, and the
// header row ends at the end of its own line: cmark-gfm takes both from the whole paragraph when lines stand before
// the header. Like cmark-gfm, the reading bounds the cells it adds (`Reading.countAddedCells`), with a limit of its own.

import type { Alignment } from '../../ast.ts';
import { type BlockNode, type BlockParser, newBlock } from '../blocks.ts';
import type { BlockBehaviour, BlockStart } from '../extensions.ts';

const C_PIPE = 124;
const C_BACKSLASH = 92;
const C_NEWLINE = 10;
const C_CARRIAGE_RETURN = 13;
const C_COLON = 58;
const C_HYPHEN = 45;

/** cmark-gfm's `spacechar` in the extension scanners: space, tab, vertical tab, form feed. */
function isSpacechar(code: number): boolean {
  return code === 32 || code === 9 || code === 11 || code === 12;
}

/**
 * `cmark_isspace`, which trims a cell: space, tab, line feed or carriage return (`cmark_ctype.c`), not the vertical tab
 * and form feed of `spacechar`.
 */
function isSpace(code: number): boolean {
  return code === 32 || code === 9 || code === C_NEWLINE || code === C_CARRIAGE_RETURN;
}

/** `scan_table_cell`: `(escaped_char | [^|\r\n])+`, matched as long as possible. */
function scanTableCell(s: string, offset: number): number {
  let i = offset;
  while (i < s.length) {
    const c = s.charCodeAt(i);
    if (c === C_NEWLINE || c === C_CARRIAGE_RETURN) break;
    // A pipe belongs to the cell when a backslash before it makes an `escaped_char` with it.
    if (c === C_PIPE && !(i > offset && s.charCodeAt(i - 1) === C_BACKSLASH)) break;
    i += 1;
  }
  return i - offset;
}

/** `scan_table_cell_end`: `[|] spacechar*`. */
function scanTableCellEnd(s: string, offset: number): number {
  if (s.charCodeAt(offset) !== C_PIPE) return 0;
  let i = offset + 1;
  while (isSpacechar(s.charCodeAt(i))) i += 1;
  return i - offset;
}

/** `scan_table_row_end`: `spacechar* newline`. */
function scanTableRowEnd(s: string, offset: number): number {
  let i = offset;
  while (isSpacechar(s.charCodeAt(i))) i += 1;
  if (s.charCodeAt(i) === C_CARRIAGE_RETURN) i += 1;
  return s.charCodeAt(i) === C_NEWLINE ? i + 1 - offset : 0;
}

/** `scan_table_start`: a delimiter row, `[|]? table_marker ([|] table_marker)* [|]? spacechar* newline`. */
export function scanTableStart(s: string, offset: number): boolean {
  let i = offset;
  if (s.charCodeAt(i) === C_PIPE) i += 1;
  let markers = 0;
  for (;;) {
    // table_marker = spacechar* [:]? [-]+ [:]? spacechar*
    let j = i;
    while (isSpacechar(s.charCodeAt(j))) j += 1;
    if (s.charCodeAt(j) === C_COLON) j += 1;
    const hyphens = j;
    while (s.charCodeAt(j) === C_HYPHEN) j += 1;
    if (j === hyphens) break;
    if (s.charCodeAt(j) === C_COLON) j += 1;
    while (isSpacechar(s.charCodeAt(j))) j += 1;
    markers += 1;
    i = j;
    if (s.charCodeAt(i) !== C_PIPE) break;
    i += 1;
  }
  if (markers === 0) return false;
  // After the last marker: an optional pipe (already taken when a marker did not follow it), spaces, a newline.
  while (isSpacechar(s.charCodeAt(i))) i += 1;
  if (s.charCodeAt(i) === C_CARRIAGE_RETURN) i += 1;
  return s.charCodeAt(i) === C_NEWLINE;
}

/** A cell as `row_from_string` finds it, by offsets into the scanned string. */
interface RowCell {
  /** After the pipe before the cell, or the start of the row: the start of the cell's range. */
  readonly start: number;
  /** The raw cell, [rawStart, end), whose end is the end of the cell's range. */
  readonly rawStart: number;
  readonly end: number;
}

interface Row {
  readonly cells: RowCell[];
  /** Where the row starts in the scanned string: after the lines before it. */
  readonly paragraphOffset: number;
}

/** `row_from_string`: the cells of the last line of `s`, which ends with a line feed, or null. */
export function rowFromString(s: string): Row | null {
  let cells: RowCell[] = [];
  let paragraphOffset = 0;
  // Scan past the (optional) leading pipe.
  let offset = scanTableCellEnd(s, 0);
  let expectMoreCells = true;
  // Parse the cells of the row. Stop if we reach the end of the input, or if we cannot detect any more cells.
  while (offset < s.length && expectMoreCells) {
    const cellMatched = scanTableCell(s, offset);
    const pipeMatched = scanTableCellEnd(s, offset + cellMatched);
    if (cellMatched > 0 || pipeMatched > 0) {
      let start = offset;
      while (start > paragraphOffset && s.charCodeAt(start - 1) !== C_PIPE) start -= 1;
      cells.push({ start, rawStart: offset, end: offset + cellMatched });
    }
    offset += cellMatched + pipeMatched;
    if (pipeMatched > 0) {
      expectMoreCells = true;
    } else {
      // We've scanned the last cell. Check if we have reached the end of the row
      const rowEndOffset = scanTableRowEnd(s, offset);
      offset += rowEndOffset;
      // If the end of the row is not the end of the input, the row is not a real row but potentially part of the
      // paragraph preceding the table.
      if (rowEndOffset > 0 && offset !== s.length) {
        paragraphOffset = offset;
        cells = [];
        // Scan past the (optional) leading pipe.
        offset += scanTableCellEnd(s, offset);
        expectMoreCells = true;
      } else {
        expectMoreCells = false;
      }
    }
  }
  if (offset !== s.length || cells.length === 0) return null;
  return { cells, paragraphOffset };
}

/**
 * The content of a raw cell or of the lines before a header, without the backslash of each `\|` (`unescape_pipes`)
 * and trimmed, with its content map. `sourceOf` gives the source offset of an offset of `s`.
 */
function unescapedContent(
  parser: BlockParser,
  block: BlockNode,
  s: string,
  from: number,
  to: number,
  sourceOf: (offset: number) => number,
): void {
  let start = from;
  let end = to;
  while (start < end && isSpace(s.charCodeAt(start))) start += 1;
  while (end > start && isSpace(s.charCodeAt(end - 1))) end -= 1;
  const map = parser.newContentMap(block);
  const parts: string[] = [];
  let length = 0;
  let chunkStart = start;
  let expectedSource = -1;
  // The source offset of the backslash removed before the character at `i`, or -1.
  let removedBackslash = -1;
  for (let i = start; i <= end; i += 1) {
    const removed = i < end && s.charCodeAt(i) === C_BACKSLASH && i + 1 < to && s.charCodeAt(i + 1) === C_PIPE;
    if (i === end || removed) {
      parts.push(s.slice(chunkStart, i));
      length += i - chunkStart;
      chunkStart = i + 1;
      if (removed) removedBackslash = sourceOf(i);
      continue;
    }
    const source = sourceOf(i);
    if (removedBackslash >= 0) {
      // The `|` stands for its `\|`, so that a range that starts with it covers the backslash (spec §7.3).
      map.addReplaced(length + i - chunkStart, removedBackslash, source + 1);
      removedBackslash = -1;
      expectedSource = -1;
      continue;
    }
    if (source !== expectedSource) map.add(length + i - chunkStart, source);
    expectedSource = source + 1;
  }
  block.content = parts.join('');
  block.map = map;
}

function alignmentOf(s: string, cell: RowCell): Alignment {
  let start = cell.rawStart;
  let end = cell.end;
  while (start < end && isSpace(s.charCodeAt(start))) start += 1;
  while (end > start && isSpace(s.charCodeAt(end - 1))) end -= 1;
  const left = s.charCodeAt(start) === C_COLON;
  const right = s.charCodeAt(end - 1) === C_COLON;
  if (left && right) return 'center';
  if (left) return 'left';
  return right ? 'right' : 'none';
}

/** A closed row block of `cells`, each a closed cell block; `sourceOf` places offsets of `s` in the source. */
function rowBlock(
  parser: BlockParser,
  table: BlockNode,
  row: Row,
  s: string,
  columns: number,
  start: number,
  end: number,
  sourceOf: (offset: number) => number,
): BlockNode {
  const block = newBlock('tableRow', start, parser.lineNumber, table.depth + 1);
  block.open = false;
  block.end = end;
  parser.appendBlock(table, block);
  for (let i = 0; i < columns; i += 1) {
    const cell = row.cells[i];
    const cellStart = cell === undefined ? end : sourceOf(cell.start);
    const cellBlock = newBlock('tableCell', cellStart, parser.lineNumber, table.depth + 2);
    cellBlock.open = false;
    parser.appendBlock(block, cellBlock);
    if (cell === undefined) {
      cellBlock.map = parser.newContentMap(cellBlock);
      cellBlock.map.add(0, end);
    } else {
      cellBlock.end = cell.end > cell.start ? sourceOf(cell.end - 1) + 1 : cellStart;
      unescapedContent(parser, cellBlock, s, cell.rawStart, cell.end, sourceOf);
    }
  }
  return block;
}

/** The line from its first non-space character, ending with a line feed, as cmark-gfm's row scanners see it. */
function rowString(parser: BlockParser): string {
  return parser.currentLine.slice(parser.nextNonspace) + '\n';
}

/** `try_opening_table_header`: the line under a paragraph is a delimiter row. */
function tryTableHeader(parser: BlockParser, paragraph: BlockNode): 0 | 2 {
  if (paragraph.tableVisited) return 0;
  const delimiterString = rowString(parser);
  if (!scanTableStart(delimiterString, 0)) return 0;
  const delimiterRow = rowFromString(delimiterString)!;
  const content = paragraph.content.slice(paragraph.contentStart);
  const headerRow = rowFromString(content);
  if (headerRow === null || headerRow.cells.length !== delimiterRow.cells.length) {
    paragraph.tableVisited = true;
    return 0;
  }
  const map = paragraph.map!;
  const sourceOf = (offset: number) => map.sourceAt(paragraph.contentStart + offset);
  if (headerRow.paragraphOffset > 0) {
    // The table starts on the line of its header row, right after the lines before it, so that no blank line seems to
    // stand between them for a tight list. Without such lines it keeps the paragraph's first line, which the
    // definitions that a setext heading start took stand on, as a setext heading keeps it.
    let headerLine = paragraph.startLine;
    for (let i = 0; i < paragraph.contentStart + headerRow.paragraphOffset; i += 1) {
      if (paragraph.content.charCodeAt(i) === C_NEWLINE) headerLine += 1;
    }
    // The lines before the header stay a paragraph, without escaped pipes, that holds no definitions.
    const before = newBlock('paragraph', paragraph.start, paragraph.startLine, paragraph.depth);
    before.endLine = headerLine - 1;
    before.open = false;
    before.noDefinitions = true;
    before.end = sourceOf(headerRow.paragraphOffset - 1);
    before.parent = paragraph.parent;
    unescapedContent(parser, before, content, 0, headerRow.paragraphOffset, sourceOf);
    parser.reading.countNode();
    // It goes before the table, the last of its siblings.
    const siblings = paragraph.parent!.children;
    siblings.pop();
    siblings.push(before, paragraph);
    paragraph.startLine = headerLine;
  }
  const table = paragraph;
  table.type = 'table';
  table.start = sourceOf(headerRow.paragraphOffset);
  table.align = delimiterRow.cells.map((cell) => alignmentOf(delimiterString, cell));
  table.content = '';
  table.map = null;
  // The delimiter row holds its line.
  parser.holdLine(table);
  rowBlock(parser, table, headerRow, content, headerRow.cells.length, table.start, sourceOf(content.length - 1), sourceOf);
  parser.advanceOffset(parser.currentLine.length - parser.offset, false);
  return 2;
}

/** Warn of the cells that a body row drops, when one holds more than whitespace (spec §3.9). The row starts at `base`. */
function warnOfExtraCells(parser: BlockParser, extraCells: readonly RowCell[], base: number): void {
  // The scan passes the whitespace after a pipe, so that the raw cell of a blank one is empty.
  if (extraCells.every((cell) => cell.end === cell.rawStart)) return;
  parser.reading.warnings.push({
    code: 'table/extra-cells',
    message: 'The cells of this row beyond those of the header row are dropped. A `|` inside a cell is written `\\|`, also in code.',
    span: { start: base + extraCells[0]!.start, end: base + extraCells.at(-1)!.end },
  });
}

/** `try_opening_table_row`: a line of a table that no other block starts on. */
function tryTableRow(parser: BlockParser, table: BlockNode): 0 | 2 {
  if (parser.blank) return 0;
  const s = rowString(parser);
  const row = rowFromString(s);
  if (row === null) return 0;
  const columns = table.align.length;
  parser.reading.countAddedCells(Math.max(0, columns - row.cells.length));
  const base = parser.lineStart + parser.nextNonspace;
  rowBlock(parser, table, row, s, columns, base, parser.lineContentEnd, (offset) => base + offset);
  warnOfExtraCells(parser, row.cells.slice(columns), base);
  parser.advanceOffset(parser.currentLine.length - parser.offset, false);
  return 2;
}

export const tableStart: BlockStart = (parser, container) => {
  if (parser.indented) return 0;
  if (container.type === 'paragraph') return tryTableHeader(parser, container);
  if (container.type === 'table') return tryTableRow(parser, container);
  return 0;
};

export const tableBlock: BlockBehaviour = {
  // A table goes on while a line has cells (`table.c:505`).
  continue: (parser) => (!parser.blank && rowFromString(rowString(parser)) !== null ? 0 : 1),
  finalize: () => {},
  acceptsLines: false,
};
