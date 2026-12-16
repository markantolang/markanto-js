/**
 * The block ranges of decision 2: a block's range is cmark-gfm's sourcepos, in columns of the text and with an
 * exclusive end, except where this closed list says otherwise.
 *
 * Three entries are the cases §7.3 decides itself. The others are places where cmark-gfm's sourcepos does not cover
 * the block's own characters (§7.3: "the start is the node's first character in the source; the end is the position
 * after its last"): it names a line before the block's start, a line of a later block, or no line at all. There the
 * reader gives the block's own characters. Each entry says which part of the range it decides and recognises the
 * difference it explains; an entry that explains no difference of the recordings fails the gate, like a difference
 * that no entry explains.
 */

import type { Position, Range } from '../../src/source/position.ts';
import type { Sourcepos } from '../helpers/comparable.ts';

export interface RangeCase {
  readonly type: string;
  /** The reader's range. */
  readonly range: Range;
  readonly sourcepos: Sourcepos | undefined;
  /** The sourcepos as positions of the text, each undefined when it lies outside its line. */
  readonly oracle: { readonly start: Position | undefined; readonly end: Position | undefined };
  /** The lines of the text, without line endings. */
  readonly lines: readonly string[];
  /** The type of the block after this one in tree order. */
  readonly next: string | undefined;
  /** For a table row or cell, its table. */
  readonly table: { readonly range: Range; readonly sourcepos: Sourcepos | undefined } | undefined;
}

export interface RangeDefect {
  readonly name: string;
  readonly reason: string;
  /** The part of the range the entry decides: its start, its end, or the whole range. */
  readonly part: 'start' | 'end' | 'range';
  readonly applies: (block: RangeCase) => boolean;
}

/** The position at the end of a line's characters, before its line ending. */
function lineEnd(lines: readonly string[], line: number): Position {
  return { line, column: [...(lines[line - 1] ?? '')].length + 1 };
}

function same(a: Position, b: Position): boolean {
  return a.line === b.line && a.column === b.column;
}

const endsItsLine = ({ range, lines }: RangeCase) => same(range.end, lineEnd(lines, range.end.line));

export const rangeDefects: readonly RangeDefect[] = [
  {
    name: 'empty-document',
    reason: '§7.3 rule 1: the empty document has the position line 1, column 1; cmark-gfm gives 1:1-0:0.',
    part: 'range',
    applies: ({ type, range, sourcepos }) => type === 'document' && sourcepos?.endLine === 0 &&
      same(range.start, { line: 1, column: 1 }) && same(range.end, { line: 1, column: 1 }),
  },
  {
    name: 'added-cell',
    reason: '§7.3 rule 2: a cell the reader adds to a short row sits at the end of the row\'s line; cmark-gfm gives ' +
      'column 0 of that line.',
    part: 'range',
    applies: ({ type, range, sourcepos, lines }) => type === 'tableCell' && sourcepos !== undefined &&
      sourcepos.startColumn === 0 && sourcepos.endColumn === 0 && sourcepos.startLine === range.start.line &&
      same(range.start, lineEnd(lines, range.start.line)) && same(range.end, range.start),
  },
  {
    name: 'html-block-end-condition',
    reason: 'An HTML block that its end condition closes ends on the line that holds the end condition; cmark-gfm ' +
      'ends it on the line before, or on line 0 when that line is its first.',
    part: 'end',
    applies: (block) => block.type === 'htmlBlock' && endsItsLine(block) &&
      (block.sourcepos?.endLine === block.range.end.line - 1 || block.sourcepos?.endLine === 0),
  },
  {
    name: 'setext-heading-end',
    reason: 'A setext heading ends with its underline; cmark-gfm ends it with the line after, which closes it.',
    part: 'end',
    applies: (block) => block.type === 'heading' && endsItsLine(block) &&
      /(?:=+|-+)[ \t]*$/u.test(block.lines[block.range.end.line - 1] ?? '') &&
      block.sourcepos?.endLine === block.range.end.line + 1,
  },
  {
    name: 'fenced-code-closed-by-later-line',
    reason: 'A fenced code block that a later line closes, not its closing fence, ends on the line before that line; ' +
      'cmark-gfm ends it with the closing line.',
    part: 'end',
    applies: (block) => block.type === 'codeBlock' && endsItsLine(block) &&
      /^(?:`{3,}|~{3,})/u.test([...block.lines[block.range.start.line - 1] ?? ''].slice(block.range.start.column - 1).join('')) &&
      block.sourcepos?.endLine === block.range.end.line + 1,
  },
  {
    name: 'thematic-break-blank-lines',
    reason: 'A thematic break ends on its line; cmark-gfm also gives it the blank lines that follow, because it ' +
      'matches every later line (`check_open_blocks`) until another block starts.',
    part: 'end',
    applies: (block) => block.type === 'thematicBreak' && endsItsLine(block) && block.sourcepos !== undefined &&
      block.sourcepos.endLine > block.range.end.line &&
      block.lines.slice(block.range.end.line, block.sourcepos.endLine).every((line) => /^[ \t]*$/u.test(line)),
  },
  {
    name: 'block-after-definitions',
    reason: 'A paragraph or setext heading whose first lines were link reference definitions starts at its first ' +
      'remaining line; cmark-gfm keeps the start of the definitions, which stay in the tree as blocks of their own (§3.4).',
    part: 'start',
    applies: ({ type, range, oracle, lines }) => (type === 'paragraph' || type === 'heading') &&
      oracle.start !== undefined && oracle.start.line < range.start.line &&
      [...lines[oracle.start.line - 1] ?? ''][oracle.start.column - 1] === '[',
  },
  {
    name: 'table-after-paragraph-lines',
    reason: 'A table whose header row follows lines of a paragraph starts at its header row; cmark-gfm starts it at ' +
      'the paragraph, whose lines it leaves to a paragraph of their own.',
    part: 'start',
    applies: ({ type, range, sourcepos }) => type === 'table' && sourcepos !== undefined &&
      sourcepos.startLine < range.start.line,
  },
  {
    name: 'paragraph-before-table',
    reason: 'The paragraph that a table splits off the lines before its header row has the range of those lines; ' +
      'cmark-gfm gives it none.',
    part: 'range',
    applies: ({ type, sourcepos, next }) => type === 'paragraph' && sourcepos === undefined && next === 'table',
  },
  {
    name: 'header-row-after-paragraph-lines',
    reason: 'The header row and the header cells of such a table stand on the header row\'s line; cmark-gfm places ' +
      'them on the paragraph\'s first line, with columns counted in the paragraph\'s content.',
    part: 'range',
    applies: ({ type, range, sourcepos, table }) => (type === 'tableRow' || type === 'tableCell') &&
      table?.sourcepos !== undefined && table.sourcepos.startLine < table.range.start.line &&
      sourcepos?.startLine === table.sourcepos.startLine && range.start.line === table.range.start.line,
  },
  {
    name: 'footnote-definition-start',
    reason: 'A footnote definition starts at its `[`, as a link reference definition does; cmark-gfm starts it after ' +
      'the `]:` that ends its label.',
    part: 'start',
    applies: ({ type, range, sourcepos, lines }) => type === 'footnoteDefinition' &&
      sourcepos?.startLine === range.start.line &&
      /^\[\^[^\]]+\]:/u.test([...lines[range.start.line - 1] ?? ''].slice(range.start.column - 1).join('')),
  },
];
