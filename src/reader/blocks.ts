// Ported from commonmark.js 0.31.2, lib/blocks.js.
//
// Copyright (c) 2014, John MacFarlane
//
// All rights reserved.
//
// Redistribution and use in source and binary forms, with or without modification, are permitted provided that the
// following conditions are met:
//
//     * Redistributions of source code must retain the above copyright notice, this list of conditions and the
//       following disclaimer.
//
//     * Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the
//       following disclaimer in the documentation and/or other materials provided with the distribution.
//
// THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES,
// INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
// DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
// SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
// SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY,
// WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE
// USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
//
// Changes from the original:
//
// - The parser builds Markanto blocks (spec §7.1). Link reference definitions stay in the tree as `definition`
//   blocks in their place (§3.4); the paragraph finalisations of `extensions.ts` take them, and the reading binds
//   each key to the definition that starts first.
// - Lines end as cmark splits them: a last line without a line ending counts, an empty one after the last line
//   ending does not. U+0000 becomes U+FFFD as before.
// - Each block records its source range as cmark-gfm 0.29.0.gfm.14 gives it (decision 2 of the build): it starts at
//   its first non-space character, and it ends at the end of the last line it holds, or of the line before the one
//   that closes it. A line that holds an ATX heading with content ends there before its trailing whitespace and
//   closing sequence, as in cmark-gfm. Where cmark-gfm's range is not the block's own characters, the block gets
//   those: an HTML block that its end condition closes ends on that line; a setext heading, and a fenced code block
//   that a later line closes, end on the line before; a thematic break ends on its own line. The line numbers of
//   commonmark.js stay beside the ranges, for tight lists.
// - An HTML block keeps the line ending of its last line, as cmark-gfm's tree and the spec's examples do (§7.1).
// - The two regexes with lookahead, `reCodeFence` and `reClosingCodeFence`, are scanners, and so are the closing
//   sequence of an ATX heading and the thematic break, whose scans a line of nested list markers shares. The regexes
//   match at the cursor with the sticky flag instead of on a slice. Whitespace in HTML block starts is a space or a
//   tab, not JavaScript's `\s`; the info string is trimmed of spaces and tabs.
// - The block starts and block behaviours come from `extensions.ts`, where the GFM extensions attach. The
//   optimisation `reMaybeSpecial` is left out, because extension blocks start with other characters.
// - The open blocks may nest only as deep as the resource limit `maxFrames` allows.
// - The first non-space character of the line is looked for again only once the offset has reached the last one
//   found, as cmark does (`S_find_first_nonspace`), so that a line under deeply nested list items costs work linear
//   in its length.

import type {
  Alignment,
  Block,
  CodeBlock,
  Definition,
  Document,
  FootnoteDefinition,
  Heading,
  Inline,
  List,
  ListItem,
  Table,
  TableCell,
  TableRow,
} from '../ast.ts';
import { ResourceExceeded } from '../shared/resource.ts';
import { ContentMap } from './content-map.ts';
import { CLOSETAG, OPENTAG, normalizeLabel, unescapeString } from './common.ts';
import type { BlockBehaviour, BlockStart, BlockStartResult, Syntax } from './extensions.ts';
import { InlineParser } from './inlines.ts';
import type { Reading } from './reading.ts';

const CODE_INDENT = 4;

const C_TAB = 9;
const C_NEWLINE = 10;
const C_CARRIAGE_RETURN = 13;
const C_GREATERTHAN = 62;
const C_LESSTHAN = 60;
const C_SPACE = 32;
const C_OPEN_BRACKET = 91;
const C_NUMBER_SIGN = 35;
const C_BACKTICK = 96;
const C_TILDE = 126;
const C_ASTERISK = 42;
const C_UNDERSCORE = 95;
const C_HYPHEN = 45;

const reHtmlBlockOpen = [
  /./, // dummy for 0
  /<(?:script|pre|textarea|style)(?:[ \t]|>|$)/iy,
  /<!--/y,
  /<[?]/y,
  /<![A-Za-z]/y,
  /<!\[CDATA\[/y,
  /<[/]?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[123456]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|section|search|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:[ \t]|[/]?[>]|$)/iy,
  new RegExp('(?:' + OPENTAG + '|' + CLOSETAG + ')[ \\t]*$', 'iy'),
];

const reHtmlBlockClose = [
  /./, // dummy for 0
  /<\/(?:script|pre|textarea|style)>/i,
  /-->/,
  /\?>/,
  />/,
  /\]\]>/,
];

const reBulletListMarker = /[*+-]/y;

const reOrderedListMarker = /(\d{1,9})([.)])/y;

const reATXHeadingMarker = /#{1,6}(?:[ \t]+|$)/y;

const reSetextHeadingLine = /(?:=+|-+)[ \t]*$/y;

/** The block kinds of the reader: the blocks of §7.1, and the rows and cells of a table. */
export type BlockType =
  | 'document'
  | 'paragraph'
  | 'heading'
  | 'thematicBreak'
  | 'blockQuote'
  | 'list'
  | 'listItem'
  | 'codeBlock'
  | 'htmlBlock'
  | 'definition'
  | 'table'
  | 'tableRow'
  | 'tableCell'
  | 'footnoteDefinition';

export interface ListData {
  readonly type: 'bullet' | 'ordered';
  tight: boolean;
  readonly bulletChar: string | null;
  readonly start: number | null;
  readonly delimiter: string | null;
  padding: number;
  readonly markerOffset: number;
}

/** A block while the parser reads, with the fields of every kind as commonmark.js's `Node` has them. */
export interface BlockNode {
  type: BlockType;
  parent: BlockNode | null;
  readonly children: BlockNode[];
  open: boolean;
  /** Source offset of the first character. */
  start: number;
  /** Source offset after the last character, once the block is closed. */
  end: number;
  /** The lines of commonmark.js's `sourcepos`, which decide whether a list is tight. */
  startLine: number;
  endLine: number;
  /** The open blocks around it, the document included. */
  readonly depth: number;
  /** The text of a leaf; for a paragraph, from `contentStart` on. */
  content: string;
  contentStart: number;
  /** Where the content of a paragraph, heading or table cell stands in the source. */
  map: ContentMap | null;
  /** A paragraph whose content holds no definitions: the lines that a table header leaves before it. */
  noDefinitions: boolean;
  /** A paragraph whose last line was found to be no table header (cmark-gfm's `CMARK_NODE__TABLE_VISITED`). */
  tableVisited: boolean;
  level: number;
  listData: ListData | null;
  checked: boolean | null;
  isFenced: boolean;
  fenceChar: number;
  fenceLength: number;
  fenceOffset: number;
  htmlBlockType: number;
  info: string;
  literal: string;
  label: string;
  url: string;
  title: string;
  align: Alignment[];
}

/** A block that stands among the children of a block: any block but the document and a table's rows and cells. */
type ChildBlockNode = BlockNode & { readonly type: Exclude<BlockType, 'document' | 'tableRow' | 'tableCell'> };

function isSpaceOrTab(c: number): boolean {
  return c === C_SPACE || c === C_TAB;
}

function peek(ln: string, pos: number): number {
  return pos < ln.length ? ln.charCodeAt(pos) : -1;
}

/**
 * Only spaces, tabs and line endings from `from` on. A blank line holds only spaces and tabs (CommonMark §2.1), so a
 * vertical tab or a form feed is text, where commonmark.js's `isBlank` counts them as blank.
 */
function isBlankFrom(s: string, from: number): boolean {
  for (let i = from; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c !== C_SPACE && c !== C_TAB && c !== C_NEWLINE && c !== C_CARRIAGE_RETURN) return false;
  }
  return true;
}

/** The match of a sticky regex at `pos` of `s`, or null. */
function matchAt(re: RegExp, s: string, pos: number): RegExpExecArray | null {
  re.lastIndex = pos;
  return re.exec(s);
}

/** Make a block that starts at source offset `start` on commonmark.js line `line`. */
export function newBlock(type: BlockType, start: number, line: number, depth: number): BlockNode {
  return {
    type,
    parent: null,
    children: [],
    open: true,
    start,
    end: start,
    startLine: line,
    endLine: line,
    depth,
    content: '',
    contentStart: 0,
    map: null,
    noDefinitions: false,
    tableVisited: false,
    level: 0,
    listData: null,
    checked: null,
    isFenced: false,
    fenceChar: 0,
    fenceLength: 0,
    fenceOffset: 0,
    htmlBlockType: 0,
    info: '',
    literal: '',
    label: '',
    url: '',
    title: '',
    align: [],
  };
}

function withoutDefinitions(blocks: BlockNode[]): BlockNode[] {
  return blocks.some((block) => block.type === 'definition') ? blocks.filter((b) => b.type !== 'definition') : blocks;
}

// Returns true if block ends with a blank line.
function endsWithBlankLine(block: BlockNode, next: BlockNode | undefined): boolean {
  return next !== undefined && block.endLine !== next.startLine - 1;
}

// Parse a list marker and return data on the marker (type, start, delimiter, bullet character, padding) or null.
function parseListMarker(parser: BlockParser, container: BlockNode): ListData | null {
  const line = parser.currentLine;
  if (parser.indent >= 4) return null;
  let match = matchAt(reBulletListMarker, line, parser.nextNonspace);
  let type: 'bullet' | 'ordered';
  let bulletChar: string | null = null;
  let start: number | null = null;
  let delimiter: string | null = null;
  if (match !== null) {
    type = 'bullet';
    bulletChar = match[0];
  } else if (
    (match = matchAt(reOrderedListMarker, line, parser.nextNonspace)) !== null &&
    (container.type !== 'paragraph' || Number(match[1]) === 1)
  ) {
    type = 'ordered';
    start = Number(match[1]);
    delimiter = match[2]!;
  } else {
    return null;
  }
  const markerLength = match[0].length;
  // make sure we have spaces after
  let nextc = peek(line, parser.nextNonspace + markerLength);
  if (!(nextc === -1 || nextc === C_TAB || nextc === C_SPACE)) return null;

  // if it interrupts paragraph, make sure first line isn't blank
  if (container.type === 'paragraph' && isBlankFrom(line, parser.nextNonspace + markerLength)) return null;

  // we've got a match! advance offset and calculate padding
  const markerOffset = parser.indent;
  parser.advanceNextNonspace(); // to start of marker
  parser.advanceOffset(markerLength, true); // to end of marker
  const spacesStartCol = parser.column;
  const spacesStartOffset = parser.offset;
  do {
    parser.advanceOffset(1, true);
    nextc = peek(line, parser.offset);
  } while (parser.column - spacesStartCol < 5 && isSpaceOrTab(nextc));
  const blankItem = peek(line, parser.offset) === -1;
  const spacesAfterMarker = parser.column - spacesStartCol;
  let padding: number;
  if (spacesAfterMarker >= 5 || spacesAfterMarker < 1 || blankItem) {
    padding = markerLength + 1;
    parser.column = spacesStartCol;
    parser.offset = spacesStartOffset;
    if (isSpaceOrTab(peek(line, parser.offset))) parser.advanceOffset(1, true);
  } else {
    padding = markerLength + spacesAfterMarker;
  }
  return { type, tight: true, bulletChar, start, delimiter, padding, markerOffset };
}

// Returns true if the two list items are of the same type, with the same delimiter and bullet character. This is
// used in agglomerating list items into lists.
function listsMatch(listData: ListData, itemData: ListData): boolean {
  return listData.type === itemData.type && listData.delimiter === itemData.delimiter &&
    listData.bulletChar === itemData.bulletChar;
}

/** The length of a closing code fence of `fenceChar` at `start`, or 0 (CommonMark §4.5). */
function closingFenceLength(line: string, start: number, fenceChar: number): number {
  let i = start;
  while (line.charCodeAt(i) === fenceChar) i += 1;
  const length = i - start;
  if (length < 3) return 0;
  while (isSpaceOrTab(line.charCodeAt(i))) i += 1;
  return i === line.length ? length : 0;
}

/** The length of an opening code fence at `start`, or 0: backticks may not recur in the info string. */
function openingFenceLength(line: string, start: number): number {
  const fenceChar = line.charCodeAt(start);
  if (fenceChar !== C_BACKTICK && fenceChar !== C_TILDE) return 0;
  let i = start;
  while (line.charCodeAt(i) === fenceChar) i += 1;
  if (i - start < 3) return 0;
  if (fenceChar === C_BACKTICK && line.indexOf('`', i) !== -1) return 0;
  return i - start;
}

/** The content of an ATX heading: `rest` without its closing sequence of `#` (CommonMark §4.2). */
function withoutClosingSequence(rest: string): string {
  let end = rest.length;
  while (end > 0 && isSpaceOrTab(rest.charCodeAt(end - 1))) end -= 1;
  const afterHashes = end;
  while (end > 0 && rest.charCodeAt(end - 1) === C_NUMBER_SIGN) end -= 1;
  if (end === afterHashes) return rest;
  let before = end;
  while (before > 0 && isSpaceOrTab(rest.charCodeAt(before - 1))) before -= 1;
  if (before === 0) return '';
  return before < end ? rest.slice(0, before) : rest;
}

/** The length of `line` up to `end` without the characters `cmark_isspace` names at its end. */
function cmarkTrimmedEnd(line: string, end: number): number {
  let length = end;
  while (length > 0) {
    const c = line.charCodeAt(length - 1);
    if (c !== C_SPACE && (c < C_TAB || c > C_CARRIAGE_RETURN)) break;
    length -= 1;
  }
  return length;
}

/**
 * cmark-gfm's `chop_trailing_hashtags` on a heading's whole line, as the length that remains: without trailing
 * whitespace, and without a closing sequence that a space or tab precedes.
 */
function chopTrailingHashtags(line: string): number {
  const trimmed = cmarkTrimmedEnd(line, line.length);
  let n = trimmed - 1;
  while (n >= 0 && line.charCodeAt(n) === C_NUMBER_SIGN) n -= 1;
  return n !== trimmed - 1 && n >= 0 && isSpaceOrTab(line.charCodeAt(n)) ? cmarkTrimmedEnd(line, n) : trimmed;
}

/** A leaf block holds no blocks. */
export const containsNothing = (): boolean => false;

/** A container that every line continues: the document, and a list, whose items decide. */
const matchesEveryLine = (): 0 => 0;

/**
 * A block of one line, which no later line continues: a heading or a thematic break, and the blocks that the reader
 * makes closed, a link reference definition and a table's rows and cells.
 */
export const leafBlock: BlockBehaviour = {
  continue: () => 1,
  finalize: () => {},
  canContain: containsNothing,
  acceptsLines: false,
};

// 'finalize' is run when the block is closed. 'continue' is run to check whether the block is continuing at a
// certain line and offset (e.g. whether a block quote contains a `>`. It returns 0 for matched, 1 for not matched,
// and 2 for "we've dealt with this line completely, go to next."
export const coreBlockTypes: Readonly<Record<Exclude<BlockType, 'table' | 'tableRow' | 'tableCell' | 'footnoteDefinition'>, BlockBehaviour>> = {
  document: {
    continue: matchesEveryLine,
    finalize: (parser, block) => parser.finalizeParagraphs(block),
    canContain: (t) => t !== 'listItem' && t !== 'tableRow' && t !== 'tableCell',
    acceptsLines: false,
  },
  list: {
    continue: matchesEveryLine,
    finalize: (_parser, block) => {
      const listData = block.listData!;
      const items = block.children;
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i]!;
        // check for non-final list item ending with blank line:
        if (endsWithBlankLine(item, items[i + 1])) {
          listData.tight = false;
          break;
        }
        // recurse into children of list item, to see if there are spaces between any of them. The definitions that
        // a setext heading took are no blocks for commonmark.js.
        const subitems = withoutDefinitions(item.children);
        for (let j = 0; j < subitems.length; j += 1) {
          if (endsWithBlankLine(subitems[j]!, subitems[j + 1])) {
            listData.tight = false;
            break;
          }
        }
      }
      block.endLine = block.children[block.children.length - 1]!.endLine;
    },
    canContain: (t) => t === 'listItem',
    acceptsLines: false,
  },
  blockQuote: {
    continue: (parser) => {
      const ln = parser.currentLine;
      if (!parser.indented && peek(ln, parser.nextNonspace) === C_GREATERTHAN) {
        parser.advanceNextNonspace();
        parser.advanceOffset(1, false);
        if (isSpaceOrTab(peek(ln, parser.offset))) parser.advanceOffset(1, true);
        return 0;
      }
      return 1;
    },
    finalize: () => {},
    canContain: (t) => t !== 'listItem' && t !== 'tableRow' && t !== 'tableCell',
    acceptsLines: false,
  },
  listItem: {
    continue: (parser, container) => {
      const listData = container.listData!;
      if (parser.blank) {
        // Blank line after empty list item
        if (container.children.length === 0) return 1;
        parser.advanceNextNonspace();
      } else if (parser.indent >= listData.markerOffset + listData.padding) {
        parser.advanceOffset(listData.markerOffset + listData.padding, true);
      } else {
        return 1;
      }
      return 0;
    },
    finalize: (_parser, block) => {
      // The definitions that a setext heading takes stand before its paragraph, so the last child is no definition.
      const last = block.children[block.children.length - 1];
      // An empty list item ends on its own line.
      block.endLine = last === undefined ? block.startLine : last.endLine;
    },
    canContain: (t) => t !== 'listItem' && t !== 'tableRow' && t !== 'tableCell',
    acceptsLines: false,
  },
  heading: leafBlock,
  thematicBreak: leafBlock,
  codeBlock: {
    continue: (parser, container) => {
      const ln = parser.currentLine;
      const indent = parser.indent;
      if (container.isFenced) {
        const closing = indent <= 3 ? closingFenceLength(ln, parser.nextNonspace, container.fenceChar) : 0;
        if (closing >= container.fenceLength) {
          // closing fence - we're at end of line, so we can return
          parser.finalize(container, parser.lineNumber);
          return 2;
        }
        // skip optional spaces of fence offset
        let i = container.fenceOffset;
        while (i > 0 && isSpaceOrTab(peek(ln, parser.offset))) {
          parser.advanceOffset(1, true);
          i -= 1;
        }
      } else if (indent >= CODE_INDENT) {
        parser.advanceOffset(CODE_INDENT, true);
      } else if (parser.blank) {
        parser.advanceNextNonspace();
      } else {
        return 1;
      }
      return 0;
    },
    finalize: (_parser, block) => {
      if (block.isFenced) {
        // first line becomes info string
        const content = block.content;
        const newlinePos = content.indexOf('\n');
        block.info = unescapeString(trimSpacesAndTabs(content.slice(0, newlinePos)));
        block.literal = content.slice(newlinePos + 1);
      } else {
        // Note that indented code block cannot be empty, so lines.length cannot be zero.
        const lines = block.content.split('\n');
        while (/^[ \t]*$/.test(lines[lines.length - 1]!)) lines.pop();
        block.literal = lines.join('\n') + '\n';
        block.endLine = block.startLine + lines.length - 1;
      }
      block.content = '';
    },
    canContain: containsNothing,
    acceptsLines: true,
  },
  htmlBlock: {
    continue: (parser, container) =>
      parser.blank && (container.htmlBlockType === 6 || container.htmlBlockType === 7) ? 1 : 0,
    finalize: (_parser, block) => {
      block.literal = block.content;
      block.content = '';
    },
    canContain: containsNothing,
    acceptsLines: true,
  },
  paragraph: {
    continue: (parser) => (parser.blank ? 1 : 0),
    finalize: () => {},
    canContain: containsNothing,
    acceptsLines: true,
  },
  definition: leafBlock,
};

function trimSpacesAndTabs(s: string): string {
  let start = 0;
  let end = s.length;
  while (start < end && isSpaceOrTab(s.charCodeAt(start))) start += 1;
  while (end > start && isSpaceOrTab(s.charCodeAt(end - 1))) end -= 1;
  return s.slice(start, end);
}

// block start functions. Return values:
// 0 = no match
// 1 = matched container, keep going
// 2 = matched leaf, no more block starts

export const blockQuoteStart: BlockStart = (parser) => {
  if (parser.indented || peek(parser.currentLine, parser.nextNonspace) !== C_GREATERTHAN) return 0;
  const start = parser.nextNonspace;
  parser.advanceNextNonspace();
  parser.advanceOffset(1, false);
  // optional following space
  if (isSpaceOrTab(peek(parser.currentLine, parser.offset))) parser.advanceOffset(1, true);
  parser.closeUnmatchedBlocks();
  parser.addChild('blockQuote', start);
  return 1;
};

export const atxHeadingStart: BlockStart = (parser) => {
  if (parser.indented) return 0;
  const match = matchAt(reATXHeadingMarker, parser.currentLine, parser.nextNonspace);
  if (match === null) return 0;
  const start = parser.nextNonspace;
  parser.advanceNextNonspace();
  parser.advanceOffset(match[0].length, false);
  parser.closeUnmatchedBlocks();
  const container = parser.addChild('heading', start);
  container.level = trimSpacesAndTabs(match[0]).length; // number of #s
  // remove trailing ###s:
  container.content = withoutClosingSequence(parser.currentLine.slice(parser.offset));
  container.map = parser.newContentMap(container);
  container.map.add(0, parser.lineStart + parser.offset);
  // The line of an ATX heading with content ends, for the ranges that end on it, where cmark-gfm ends it: before
  // trailing whitespace and the closing sequence (decision 2).
  let rest = parser.offset;
  while (rest < parser.currentLine.length && isSpaceOrTab(parser.currentLine.charCodeAt(rest))) rest += 1;
  if (rest < parser.currentLine.length) parser.lineContentEnd = parser.lineStart + chopTrailingHashtags(parser.currentLine);
  parser.advanceOffset(parser.currentLine.length - parser.offset, false);
  return 2;
};

export const fencedCodeStart: BlockStart = (parser) => {
  if (parser.indented) return 0;
  const fenceLength = openingFenceLength(parser.currentLine, parser.nextNonspace);
  if (fenceLength === 0) return 0;
  parser.closeUnmatchedBlocks();
  const container = parser.addChild('codeBlock', parser.nextNonspace);
  container.isFenced = true;
  container.fenceLength = fenceLength;
  container.fenceChar = parser.currentLine.charCodeAt(parser.nextNonspace);
  container.fenceOffset = parser.indent;
  parser.advanceNextNonspace();
  parser.advanceOffset(fenceLength, false);
  return 2;
};

export const htmlBlockStart: BlockStart = (parser, container) => {
  if (parser.indented || peek(parser.currentLine, parser.nextNonspace) !== C_LESSTHAN) return 0;
  for (let blockType = 1; blockType <= 7; blockType += 1) {
    if (
      matchAt(reHtmlBlockOpen[blockType]!, parser.currentLine, parser.nextNonspace) !== null &&
      (blockType < 7 ||
        (container.type !== 'paragraph' &&
          !(!parser.allClosed && !parser.blank && parser.tip.type === 'paragraph'))) // maybe lazy
    ) {
      parser.closeUnmatchedBlocks();
      // We don't adjust parser.offset; spaces are part of the HTML block:
      const b = parser.addChild('htmlBlock', parser.nextNonspace);
      b.htmlBlockType = blockType;
      return 2;
    }
  }
  return 0;
};

export const setextHeadingStart: BlockStart = (parser, container) => {
  if (parser.indented || container.type !== 'paragraph') return 0;
  const match = matchAt(reSetextHeadingLine, parser.currentLine, parser.nextNonspace);
  if (match === null) return 0;
  parser.closeUnmatchedBlocks();
  // resolve reference link definitions
  const definitions = parser.takeDefinitions(container);
  // The definitions go before the paragraph, the last of its siblings.
  const siblings = container.parent!.children;
  siblings.pop();
  for (const definition of definitions) siblings.push(definition);
  siblings.push(container);
  if (container.contentStart >= container.content.length) return 0;
  container.type = 'heading';
  container.level = match[0].charCodeAt(0) === 61 ? 1 : 2;
  parser.advanceOffset(parser.currentLine.length - parser.offset, false);
  return 2;
};

/**
 * Whether the current line is a thematic break from `start` on: 3 or more of one of `*`, `_` and `-`, with nothing but
 * spaces and tabs beside them. This replaces commonmark.js's `reThematicBreak`, which scans to the end of the line at
 * every start: the parser remembers where the last scan for a marker stopped, so that a line of nested list markers
 * (`- - - … a`) costs one scan, not one per marker.
 */
function isThematicBreak(parser: BlockParser, start: number): boolean {
  const line = parser.currentLine;
  const marker = line.charCodeAt(start);
  if (marker !== C_ASTERISK && marker !== C_UNDERSCORE && marker !== C_HYPHEN) return false;
  const scan = parser.thematicBreakScan;
  let stop: number;
  if (scan.line === parser.lineNumber && scan.marker === marker && scan.from <= start && start <= scan.stop) {
    stop = scan.stop;
  } else {
    stop = start;
    while (stop < line.length && (line.charCodeAt(stop) === marker || isSpaceOrTab(line.charCodeAt(stop)))) stop += 1;
    parser.thematicBreakScan = { line: parser.lineNumber, marker, from: start, stop };
  }
  if (stop < line.length) return false;
  // The rest of the line holds only markers, spaces and tabs; it is a break with 3 markers, and then the line ends.
  let markers = 0;
  for (let i = start; i < line.length && markers < 3; i += 1) if (line.charCodeAt(i) === marker) markers += 1;
  return markers >= 3;
}

export const thematicBreakStart: BlockStart = (parser) => {
  if (parser.indented || !isThematicBreak(parser, parser.nextNonspace)) return 0;
  parser.closeUnmatchedBlocks();
  parser.addChild('thematicBreak', parser.nextNonspace);
  parser.advanceOffset(parser.currentLine.length - parser.offset, false);
  return 2;
};

export const listItemStart: BlockStart = (parser, container) => {
  if (parser.indented && container.type !== 'list') return 0;
  const start = parser.nextNonspace;
  const data = parseListMarker(parser, container);
  if (data === null) return 0;
  parser.closeUnmatchedBlocks();
  // add the list if needed
  if (parser.tip.type !== 'list' || !listsMatch(container.listData!, data)) {
    const list = parser.addChild('list', start);
    list.listData = data;
  }
  // add the list item
  const item = parser.addChild('listItem', start);
  item.listData = data;
  return 1;
};

export const indentedCodeStart: BlockStart = (parser) => {
  if (!parser.indented || parser.tip.type === 'paragraph' || parser.blank) return 0;
  // indented code
  parser.advanceOffset(CODE_INDENT, true);
  parser.closeUnmatchedBlocks();
  parser.addChild('codeBlock', parser.offset);
  return 2;
};

/** The link reference definitions at the start of a paragraph (CommonMark §4.7), kept in place (spec §3.4). */
export const linkReferenceDefinitions = (parser: BlockParser, paragraph: BlockNode): BlockNode[] =>
  paragraph.noDefinitions ? [] : parser.takeDefinitions(paragraph);

export class BlockParser {
  readonly doc: BlockNode;
  tip: BlockNode;
  oldtip: BlockNode;
  currentLine = '';
  lineNumber = 0;
  offset = 0;
  column = 0;
  nextNonspace = 0;
  nextNonspaceColumn = 0;
  indent = 0;
  indented = false;
  blank = false;
  partiallyConsumedTab = false;
  allClosed = true;
  lastMatchedContainer: BlockNode;
  /** Source offsets: where the current line starts, where its content ends, and where the previous line's ended. */
  lineStart = 0;
  lineContentEnd = 0;
  previousLineContentEnd = 0;
  /** Where the last scan for a thematic break stopped: on which line, for which marker, from where. */
  thematicBreakScan = { line: 0, marker: 0, from: 0, stop: 0 };
  readonly inlineParser: InlineParser;
  readonly syntax: Syntax;
  readonly reading: Reading;
  private readonly blockTypes: Readonly<Record<BlockType, BlockBehaviour>>;

  constructor(syntax: Syntax, reading: Reading) {
    this.syntax = syntax;
    this.reading = reading;
    this.blockTypes = syntax.blockTypes;
    this.checkDepth(1);
    this.doc = newBlock('document', 0, 1, 1);
    this.tip = this.doc;
    this.oldtip = this.doc;
    this.lastMatchedContainer = this.doc;
    this.inlineParser = new InlineParser(syntax, reading);
  }

  /** A content map over this reading's text for `block`'s content. */
  newContentMap(block: BlockNode): ContentMap {
    return new ContentMap(this.reading.text, () => block.content);
  }

  // Add a line to the block at the tip. We assume the tip can accept lines -- that check should be done before
  // calling this.
  addLine(): void {
    const tip = this.tip;
    if (this.partiallyConsumedTab) {
      this.offset += 1; // skip over tab
      // add space characters:
      const charsToTab = 4 - (this.column % 4);
      tip.content += ' '.repeat(charsToTab);
    }
    // A paragraph starts at its first line that is not a definition.
    if (tip.type === 'paragraph' && tip.contentStart === tip.content.length) tip.start = this.lineStart + this.offset;
    tip.map?.add(tip.content.length, this.lineStart + this.offset);
    tip.content += this.currentLine.slice(this.offset) + '\n';
  }

  // Add block of type tag as a child of the tip. If the tip can't accept children, close and finalize it and try its
  // parent, and so on til we find a block that can accept children.
  addChild(type: BlockType, offset: number): BlockNode {
    while (!this.blockTypes[this.tip.type].canContain(type)) this.finalize(this.tip, this.lineNumber - 1);
    const depth = this.tip.depth + 1;
    this.checkDepth(depth);
    const newBlock_ = newBlock(type, this.lineStart + offset, this.lineNumber, depth);
    this.appendBlock(this.tip, newBlock_);
    this.tip = newBlock_;
    return newBlock_;
  }

  /** A block may open at `depth`: the open blocks, the document among them, nest at most `maxFrames` deep. */
  private checkDepth(depth: number): void {
    if (depth > this.reading.limits.maxFrames) {
      throw new ResourceExceeded(`the open blocks nest deeper than maxFrames (${this.reading.limits.maxFrames})`);
    }
  }

  /** Append a block to `parent` without opening it as the tip, as a table appends its rows. */
  appendBlock(parent: BlockNode, block: BlockNode): void {
    this.reading.countNode();
    block.parent = parent;
    parent.children.push(block);
  }

  // Finalize and close any unmatched blocks.
  closeUnmatchedBlocks(): void {
    if (this.allClosed) return;
    // finalize any blocks not matched
    while (this.oldtip !== this.lastMatchedContainer) {
      const parent = this.oldtip.parent!;
      this.finalize(this.oldtip, this.lineNumber - 1);
      this.oldtip = parent;
    }
    this.allClosed = true;
  }

  advanceOffset(count: number, columns: boolean): void {
    const currentLine = this.currentLine;
    let remaining = count;
    while (remaining > 0 && this.offset < currentLine.length) {
      if (currentLine.charCodeAt(this.offset) === C_TAB) {
        const charsToTab = 4 - (this.column % 4);
        if (columns) {
          this.partiallyConsumedTab = charsToTab > remaining;
          const charsToAdvance = charsToTab > remaining ? remaining : charsToTab;
          this.column += charsToAdvance;
          this.offset += this.partiallyConsumedTab ? 0 : 1;
          remaining -= charsToAdvance;
        } else {
          this.partiallyConsumedTab = false;
          this.column += charsToTab;
          this.offset += 1;
          remaining -= 1;
        }
      } else {
        this.partiallyConsumedTab = false;
        this.offset += 1;
        this.column += 1; // assume ascii; block starts are ascii
        remaining -= 1;
      }
    }
  }

  advanceNextNonspace(): void {
    this.offset = this.nextNonspace;
    this.column = this.nextNonspaceColumn;
    this.partiallyConsumedTab = false;
  }

  findNextNonspace(): void {
    // As cmark's `S_find_first_nonspace`, look again only once the offset has reached the last one found, so that the
    // open containers of a line do not each scan its indentation.
    if (this.nextNonspace <= this.offset) {
      const currentLine = this.currentLine;
      let i = this.offset;
      let cols = this.column;
      while (i < currentLine.length) {
        const c = currentLine.charCodeAt(i);
        if (c === C_SPACE) {
          i += 1;
          cols += 1;
        } else if (c === C_TAB) {
          i += 1;
          cols += 4 - (cols % 4);
        } else {
          break;
        }
      }
      this.nextNonspace = i;
      this.nextNonspaceColumn = cols;
    }
    this.blank = this.nextNonspace >= this.currentLine.length;
    this.indent = this.nextNonspaceColumn - this.column;
    this.indented = this.indent >= CODE_INDENT;
  }

  // Analyze a line of text and update the document appropriately. We parse markdown text by calling this on each line
  // of input, then finalizing the document.
  incorporateLine(ln: string, lineStart: number, lineContentEnd: number): void {
    let allMatched = true;
    let container = this.doc;
    this.oldtip = this.tip;
    this.offset = 0;
    this.column = 0;
    this.nextNonspace = 0;
    this.nextNonspaceColumn = 0;
    this.blank = false;
    this.partiallyConsumedTab = false;
    this.lineNumber += 1;
    this.previousLineContentEnd = this.lineContentEnd;
    this.lineStart = lineStart;
    this.lineContentEnd = lineContentEnd;

    // replace NUL characters for security
    this.currentLine = ln.includes('\0') ? ln.replaceAll('\0', '�') : ln;

    // For each containing block, try to parse the associated line start. Bail out on failure: container will point
    // to the last matching block. Set all_matched to false if not all containers match.
    let lastChild: BlockNode | undefined;
    while ((lastChild = container.children[container.children.length - 1]) !== undefined && lastChild.open) {
      container = lastChild;
      this.findNextNonspace();
      const result = this.blockTypes[container.type].continue(this, container);
      if (result === 2) return; // we've hit end of line for fenced code close and can return
      if (result === 1) {
        // we've failed to match a block; back up to last matching block
        allMatched = false;
        container = container.parent!;
        break;
      }
    }

    this.allClosed = container === this.oldtip;
    this.lastMatchedContainer = container;

    let matchedLeaf = container.type !== 'paragraph' && this.blockTypes[container.type].acceptsLines;
    const starts = this.syntax.blockStarts;
    // Unless last matched container is a code block, try new container starts, adding children to the last matched
    // container:
    while (!matchedLeaf) {
      this.findNextNonspace();
      let res: BlockStartResult = 0;
      for (const start of starts) {
        res = start(this, container);
        if (res !== 0) break;
      }
      if (res === 0) {
        // nothing matched
        this.advanceNextNonspace();
        break;
      }
      container = this.tip;
      if (res === 2) matchedLeaf = true;
    }

    // What remains at the offset is a text line. Add the text to the appropriate container.

    // First check for a lazy paragraph continuation:
    if (!this.allClosed && !this.blank && this.tip.type === 'paragraph') {
      // lazy paragraph continuation
      this.addLine();
      return;
    }
    // not a lazy continuation; finalize any blocks not matched
    this.closeUnmatchedBlocks();
    const t = container.type;
    if (this.blockTypes[t].acceptsLines) {
      this.addLine();
      // if HtmlBlock, check for end condition
      if (
        t === 'htmlBlock' &&
        container.htmlBlockType >= 1 &&
        container.htmlBlockType <= 5 &&
        reHtmlBlockClose[container.htmlBlockType]!.test(this.currentLine.slice(this.offset))
      ) {
        this.finalize(container, this.lineNumber);
      }
    } else if (this.offset < ln.length && !this.blank) {
      // create paragraph container for line
      const paragraph = this.addChild('paragraph', this.nextNonspace);
      paragraph.map = this.newContentMap(paragraph);
      this.advanceNextNonspace();
      this.addLine();
    }
  }

  // Finalize a block. Close it and do any necessary postprocessing, e.g. creating string_content from strings,
  // setting the 'tight' or 'loose' status of a list, and parsing the beginnings of paragraphs for reference
  // definitions. Reset the tip to the parent of the closed block.
  finalize(block: BlockNode, lineNumber: number): void {
    const above = block.parent;
    block.open = false;
    block.endLine = lineNumber;
    block.end = lineNumber === this.lineNumber ? this.lineContentEnd : this.previousLineContentEnd;
    this.blockTypes[block.type].finalize(this, block);
    this.tip = above!;
  }

  /**
   * Take the link reference definitions from the start of a paragraph's content, as `definition` blocks, and record
   * them in the reading. The paragraph then starts after them.
   */
  takeDefinitions(paragraph: BlockNode): BlockNode[] {
    const definitions: BlockNode[] = [];
    const content = paragraph.content;
    const map = paragraph.map!;
    let pos = paragraph.contentStart;
    // Try parsing the beginning as link reference definitions; Note that link reference definitions must be the
    // beginning of a paragraph node since link reference definitions cannot interrupt paragraphs.
    for (;;) {
      if (content.charCodeAt(pos) !== C_OPEN_BRACKET) break;
      const reference = this.inlineParser.parseReference(content, pos);
      if (reference === null) break;
      const start = map.sourceAt(reference.labelStart);
      const end = reference.lineEnd > reference.labelStart ? map.sourceAfter(reference.lineEnd) : start;
      const definition = newBlock('definition', start, paragraph.startLine, paragraph.depth);
      definition.open = false;
      definition.end = end;
      definition.label = reference.label;
      definition.url = reference.destination;
      definition.title = reference.title;
      definition.parent = paragraph.parent;
      this.reading.countNode();
      this.reading.define(
        {
          kind: 'link',
          key: normalizeLabel(reference.label),
          start,
          label: { start, end: map.sourceAfter(reference.labelEnd) },
        },
        { destination: reference.destination, title: reference.title },
      );
      definitions.push(definition);
      pos = reference.end;
    }
    if (definitions.length > 0) {
      paragraph.contentStart = pos;
      if (isBlankFrom(content, pos)) paragraph.contentStart = content.length;
      else paragraph.start = map.sourceAt(pos);
    }
    return definitions;
  }

  /**
   * Run the paragraph finalisations on every paragraph of the document, in document order, placing the blocks they
   * take before their paragraph and dropping a paragraph that nothing remains of.
   */
  finalizeParagraphs(document: BlockNode): void {
    const finalisations = this.syntax.paragraphFinalisations;
    const stack: BlockNode[] = [document];
    while (stack.length > 0) {
      const children = stack.pop()!.children;
      const kept: BlockNode[] = [];
      for (const child of children) {
        if (child.type === 'paragraph') {
          for (const finalisation of finalisations) {
            for (const block of finalisation(this, child)) kept.push(block);
          }
          // A paragraph that definitions were taken from goes when nothing else remains of it.
          if (child.contentStart === 0 || !isBlankFrom(child.content, child.contentStart)) kept.push(child);
        } else {
          kept.push(child);
          if (child.children.length > 0) stack.push(child);
        }
      }
      children.length = 0;
      for (const block of kept) children.push(block);
    }
  }

  // The main parsing function. Returns the blocks of the document.
  parseBlocks(): BlockNode {
    const text = this.reading.text;
    let lineStart = 0;
    while (lineStart < text.length) {
      let contentEnd = lineStart;
      let c = text.charCodeAt(contentEnd);
      while (contentEnd < text.length && c !== C_NEWLINE && c !== C_CARRIAGE_RETURN) {
        contentEnd += 1;
        c = text.charCodeAt(contentEnd);
      }
      let next = contentEnd;
      if (c === C_CARRIAGE_RETURN) next += 1;
      if (text.charCodeAt(next) === C_NEWLINE && next < text.length) next += 1;
      this.incorporateLine(text.slice(lineStart, contentEnd), lineStart, contentEnd);
      lineStart = next;
    }
    for (;;) {
      const block = this.tip;
      this.finalize(block, this.lineNumber);
      if (block === this.doc) break;
    }
    return this.doc;
  }

  // Walk through the blocks, parsing string content into inline content where appropriate, and build the tree.
  parse(): Document {
    const blocks = this.parseBlocks();
    return this.buildTree(blocks);
  }

  /** Turn the blocks into the tree of §7.1, parsing inlines and recording ranges, without recursion. */
  private buildTree(document: BlockNode): Document {
    const tree: Document = { type: 'document', children: [] };
    const stack: { blocks: BlockNode[]; index: number; into: (Block | ListItem)[] }[] = [
      { blocks: document.children, index: 0, into: tree.children },
    ];
    while (stack.length > 0) {
      const frame = stack[stack.length - 1]!;
      const block = frame.blocks[frame.index];
      if (block === undefined) {
        stack.pop();
        continue;
      }
      frame.index += 1;
      // The children of the document, a block quote, a list, a list item and a footnote definition are never the
      // document or a table's row or cell, which stand only where the table puts them.
      const node = this.nodeOf(block as ChildBlockNode);
      frame.into.push(node);
      if (node.type !== 'table' && 'children' in node && block.children.length > 0) {
        stack.push({ blocks: block.children, index: 0, into: node.children as (Block | ListItem)[] });
      }
    }
    // A document that holds no block has the empty range at line 1, column 1 (spec §7.3).
    this.reading.setSpan(tree, document.start, tree.children.length === 0 ? document.start : document.end);
    return tree;
  }

  private inlinesOf(block: BlockNode): Inline[] {
    return this.inlineParser.parse(block.content, block.contentStart, block.map!);
  }

  /** The node of a block, with its range; a table comes with its rows and cells. */
  private nodeOf(block: ChildBlockNode): Block | ListItem {
    const node = this.nodeWithoutChildBlocks(block);
    this.reading.setSpan(node, block.start, block.end);
    return node;
  }

  private nodeWithoutChildBlocks(block: ChildBlockNode): Block | ListItem {
    switch (block.type) {
      case 'paragraph':
        return { type: 'paragraph', children: this.inlinesOf(block) };
      case 'heading':
        return { type: 'heading', level: block.level as Heading['level'], children: this.inlinesOf(block) };
      case 'thematicBreak':
        return { type: 'thematicBreak' };
      case 'blockQuote':
        return { type: 'blockQuote', children: [] };
      case 'list': {
        const data = block.listData!;
        const list: List = data.type === 'ordered'
          ? { type: 'list', ordered: true, start: data.start!, tight: data.tight, children: [] }
          : { type: 'list', ordered: false, tight: data.tight, children: [] };
        return list;
      }
      case 'listItem':
        return block.checked === null
          ? { type: 'listItem', children: [] }
          : { type: 'listItem', checked: block.checked, children: [] };
      case 'codeBlock': {
        const code: CodeBlock = block.info === ''
          ? { type: 'codeBlock', value: block.literal }
          : { type: 'codeBlock', info: block.info, value: block.literal };
        return code;
      }
      case 'htmlBlock':
        return { type: 'htmlBlock', value: block.literal };
      case 'definition': {
        const definition: Definition = block.title === ''
          ? { type: 'definition', label: block.label, url: block.url }
          : { type: 'definition', label: block.label, url: block.url, title: block.title };
        return definition;
      }
      case 'table': {
        const [head, ...body] = block.children.map((row) => this.rowOf(row));
        const table: Table = { type: 'table', align: block.align, head: head!, body };
        return table;
      }
      case 'footnoteDefinition': {
        const footnote: FootnoteDefinition = { type: 'footnoteDefinition', label: block.label, children: [] };
        return footnote;
      }
    }
  }

  private rowOf(block: BlockNode): TableRow {
    const row: TableRow = { type: 'tableRow', children: [] };
    this.reading.setSpan(row, block.start, block.end);
    for (const cellBlock of block.children) {
      const cell: TableCell = { type: 'tableCell', children: this.inlinesOf(cellBlock) };
      this.reading.setSpan(cell, cellBlock.start, cellBlock.end);
      row.children.push(cell);
    }
    return row;
  }
}
