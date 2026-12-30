// Block IDs (spec §3.1).
//
// An ID brace `{#identifier}` names a block. A paragraph or heading reads one at the end of its last line when it is
// finalised: a line-end ID, or a block-ID line after an earlier line of the block (steps 3 to 11). A block-ID line
// directly after another block is a block start, never a lazy continuation line: it opens an ID-line block, which
// stands in the tree as a paragraph until postprocessing gives its identifier to the block before it (steps 12 to 17).
// A faulty ID brace stays text where it stands (fallback B).

import type { Block, Inline, Paragraph } from '../../ast.ts';
import { type BlockNode, type BlockParser, leafBlock } from '../blocks.ts';
import type { BlockBehaviour, BlockStart, ParagraphFinalisation, Postprocess } from '../extensions.ts';
import type { IdLine, Reading, Span } from '../reading.ts';
import { blockLists, inlinesIn } from '../walk.ts';

const C_TAB = 9;
const C_NEWLINE = 10;
const C_CARRIAGE_RETURN = 13;
const C_SPACE = 32;
const C_NUMBER_SIGN = 35;
const C_OPEN_BRACE = 123;
const C_CLOSE_BRACE = 125;

function isSpaceOrTab(code: number): boolean {
  return code === C_SPACE || code === C_TAB;
}

/** An identifier character: `A`–`Z`, `a`–`z`, `0`–`9`, `_` and `-`. */
function isIdentifierCharacter(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || (code >= 48 && code <= 57) || code === 95 ||
    code === 45;
}

/** An ID brace from `start` of `text`, `{#`, characters other than `}` and a line ending, and `}`: its end, or -1. */
function idBraceEnd(text: string, start: number, lineEnd: number): number {
  if (text.charCodeAt(start) !== C_OPEN_BRACE || text.charCodeAt(start + 1) !== C_NUMBER_SIGN) return -1;
  for (let i = start + 2; i < lineEnd; i += 1) {
    if (text.charCodeAt(i) === C_CLOSE_BRACE) return i + 1;
  }
  return -1;
}

/** An identifier: one or more of `A`–`Z`, `a`–`z`, `0`–`9`, `_` and `-`. */
export function isIdentifier(text: string): boolean {
  if (text.length === 0) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (!isIdentifierCharacter(text.charCodeAt(i))) return false;
  }
  return true;
}

/** The identifier of the ID brace [start, end) when it is well-formed, or null when it is malformed. */
function identifierOf(text: string, start: number, end: number): string | null {
  const identifier = text.slice(start + 2, end - 1);
  return isIdentifier(identifier) ? identifier : null;
}

function onlySpacesAndTabs(text: string, from: number, to: number): boolean {
  for (let i = from; i < to; i += 1) {
    if (!isSpaceOrTab(text.charCodeAt(i))) return false;
  }
  return true;
}

/**
 * The ID brace of a block-ID line [start, lineEnd) of `text` that starts after its indentation: an ID brace and
 * optional spaces or tabs. Null for another line.
 */
export function blockIdLineBrace(text: string, start: number, lineEnd: number): Span | null {
  const end = idBraceEnd(text, start, lineEnd);
  return end >= 0 && onlySpacesAndTabs(text, end, lineEnd) ? { start, end } : null;
}

/**
 * The line-end ID of the line [lineStart, lineEnd) of `text`: an ID brace at the end of the line, before optional
 * spaces or tabs, after a space or a tab. Of two such braces, as in `a {#b {#c}`, the one that starts later.
 */
function lineEndIdBrace(text: string, lineStart: number, lineEnd: number): Span | null {
  let end = lineEnd;
  while (end > lineStart && isSpaceOrTab(text.charCodeAt(end - 1))) end -= 1;
  if (end === lineStart || text.charCodeAt(end - 1) !== C_CLOSE_BRACE) return null;
  // The `#` of `{#` at `i`, with a space or a tab before the `{`; no `}` stands between it and the end.
  for (let i = end - 2; i >= lineStart + 2; i -= 1) {
    const code = text.charCodeAt(i);
    if (code === C_CLOSE_BRACE) return null;
    if (code === C_NUMBER_SIGN && text.charCodeAt(i - 1) === C_OPEN_BRACE && isSpaceOrTab(text.charCodeAt(i - 2))) {
      return { start: i - 1, end };
    }
  }
  return null;
}

/**
 * Steps 1 and 2: a block-ID line outside a paragraph, after a line that is not blank after its block quote markers, is
 * an ID-line block.
 */
export const blockIdLineStart: BlockStart = (parser, container) => {
  if (parser.indented || container.type === 'paragraph' || !parser.afterTextLine) return 0;
  const line = parser.currentLine;
  const brace = blockIdLineBrace(line, parser.nextNonspace, line.length);
  if (brace === null) return 0;
  // 1. Open an ID-line block, which holds its line as the text of the paragraph it may become.
  parser.closeUnmatchedBlocks();
  const block = parser.addChild('idLine', brace.start);
  block.id = identifierOf(line, brace.start, brace.end);
  block.idBrace = { start: parser.lineStart + brace.start, end: parser.lineStart + brace.end };
  block.content = line.slice(brace.start);
  block.map = parser.newContentMap(block);
  block.map.add(0, parser.lineStart + brace.start);
  parser.advanceOffset(line.length - parser.offset, false);
  // 2. Close it at the end of its line.
  parser.finalize(block);
  return 2;
};

/** An ID-line block, which `blockIdLineStart` closes at the end of its line. */
export const idLineBlock: BlockBehaviour = leafBlock;

/**
 * Whether `content` from `from` on ends with `}`, before spaces or tabs and the line feed that ends its last line, as
 * a last line that ends with an ID brace does.
 */
function endsWithBrace(content: string, from: number): boolean {
  let end = content.length;
  if (end > from && content.charCodeAt(end - 1) === C_NEWLINE) end -= 1;
  while (end > from && isSpaceOrTab(content.charCodeAt(end - 1))) end -= 1;
  return end > from && content.charCodeAt(end - 1) === C_CLOSE_BRACE;
}

/** The last line [start, end) of `content` from `from` on, without the line feed that ends it. */
function lastLine(content: string, from: number): { start: number; end: number } {
  let end = content.length;
  if (end > from && content.charCodeAt(end - 1) === C_NEWLINE) end -= 1;
  let start = end;
  while (start > from && content.charCodeAt(start - 1) !== C_NEWLINE) start -= 1;
  return { start, end };
}

/** The source of the ID brace [start, end) of a block's content, which stands on one line of the source. */
function sourceOfBrace(block: BlockNode, brace: Span): Span {
  const map = block.map!;
  return { start: map.sourceAt(brace.start), end: map.sourceAt(brace.end - 1) + 1 };
}

/**
 * Steps 3 to 11: a paragraph or heading reads the ID brace at the end of the last line of its inline content, the line
 * before the underline of a setext heading. A line of the content starts after its indentation.
 */
function readBlockId(parser: BlockParser, block: BlockNode): void {
  const content = block.content;
  // 3. The last line of the block's inline content, which holds no ID brace at its end when it ends otherwise.
  if (!endsWithBrace(content, block.contentStart)) return;
  const line = lastLine(content, block.contentStart);
  const idLine = blockIdLineBrace(content, line.start, line.end);
  let brace: Span;
  let cut: number;
  if (idLine !== null && line.start > block.contentStart) {
    // 4. A block-ID line after an earlier line: the candidate is the whole line.
    brace = idLine;
    cut = line.start;
  } else {
    const lineEnd = lineEndIdBrace(content, line.start, line.end);
    if (lineEnd !== null) {
      // 5. A line-end ID: the candidate is the ID brace and the spaces or tabs before it.
      brace = lineEnd;
      cut = lineEnd.start;
      while (isSpaceOrTab(content.charCodeAt(cut - 1))) cut -= 1;
    } else {
      // 6. A block-ID line alone, and 7. any other line.
      if (idLine !== null) {
        parser.reading.warnings.push({
          code: 'block-id/unattached',
          message: 'This block-ID line stands at the start of its block, so it names no block.',
          span: sourceOfBrace(block, idLine),
        });
      }
      return;
    }
  }
  const identifier = identifierOf(content, brace.start, brace.end);
  if (identifier === null) {
    // 8.
    parser.reading.warnings.push({
      code: 'block-id/malformed',
      message: 'An identifier holds one or more of A-Z, a-z, 0-9, `_` and `-`; this ID brace stays text.',
      span: sourceOfBrace(block, brace),
    });
    return;
  }
  // 9. and 10.
  block.idBrace = sourceOfBrace(block, brace);
  block.content = content.slice(0, cut);
  block.id = identifier;
  parser.reading.noteId(identifier, block.idBrace);
  // 11. A second ID brace on the block's last line gives it no id.
  const rest = lastLine(block.content, block.contentStart);
  const second = blockIdLineBrace(block.content, rest.start, rest.end) ??
    lineEndIdBrace(block.content, rest.start, rest.end);
  if (second !== null) {
    parser.reading.warnings.push({
      code: 'block-id/extra',
      message: 'The block takes its id from the ID brace after this one, which stays text.',
      span: sourceOfBrace(block, second),
    });
  }
}

/** A paragraph reads its ID once its link reference definitions are taken (§3.1). */
export const paragraphBlockId: ParagraphFinalisation = (parser, paragraph) => {
  readBlockId(parser, paragraph);
  return [];
};

/** A heading reads its ID when it is finalised (§3.1). */
export const headingBlock: BlockBehaviour = { ...leafBlock, finalize: readBlockId };

/** The blocks of the table of §3.1, other than a paragraph, that a block-ID line directly after them names. */
type NamedByLine = Exclude<Block, Paragraph | { type: 'htmlBlock' | 'definition' }>;

function isNamedByLine(block: Block): block is NamedByLine {
  switch (block.type) {
    case 'heading':
    case 'thematicBreak':
    case 'blockQuote':
    case 'list':
    case 'codeBlock':
    case 'table':
    case 'footnoteDefinition':
    case 'container':
    case 'definitionList':
    case 'mathBlock':
    case 'imageBlock':
    case 'videoBlock':
    case 'audioBlock':
    case 'embedBlock':
    case 'downloadBlock':
      return true;
    case 'paragraph':
    case 'htmlBlock':
    case 'definition':
      return false;
  }
}

/** Whether the block that ends at `end` of `text` ends on the line before the one of `offset`. */
function endsOnLineBefore(text: string, end: number, offset: number): boolean {
  let next = end;
  if (text.charCodeAt(next) === C_CARRIAGE_RETURN) next += 1;
  if (text.charCodeAt(next) === C_NEWLINE && next < text.length) next += 1;
  if (next === end) return false;
  for (let i = next; i < offset; i += 1) {
    const code = text.charCodeAt(i);
    if (code === C_NEWLINE || code === C_CARRIAGE_RETURN) return false;
  }
  return true;
}

/** Forget the ranges and stretches of the inlines of a paragraph that leaves the tree, and of the inlines they hold. */
function forgetInlines(paragraph: Paragraph, reading: Reading): void {
  const pending: Inline[][] = [paragraph.children];
  while (pending.length > 0) {
    for (const inline of pending.pop()!) {
      reading.spans.delete(inline);
      if (inline.type === 'text') reading.textSegments.delete(inline);
      const inner = inlinesIn(inline);
      if (inner !== undefined) pending.push(inner);
    }
  }
}

/**
 * Steps 13 to 17 for the ID-line block that `paragraph` stands for, after `sibling`: whether it gave its identifier to
 * the sibling, which then holds its line, and leaves the tree. Otherwise it stays a paragraph and warns.
 */
function bindIdLine(paragraph: Paragraph, idLine: IdLine, sibling: Block | undefined, reading: Reading): boolean {
  const siblingSpan = sibling === undefined ? undefined : reading.spans.get(sibling)!;
  // 14.
  if (
    idLine.identifier !== null && sibling !== undefined && isNamedByLine(sibling) && sibling.id === undefined &&
    endsOnLineBefore(reading.text, siblingSpan!.end, idLine.brace.start)
  ) {
    sibling.id = idLine.identifier;
    reading.noteId(idLine.identifier, idLine.brace);
    siblingSpan!.end = reading.spans.get(paragraph)!.end;
    // An identifier may hold `_`, so that the line's inlines may hold emphasis.
    reading.spans.delete(paragraph);
    forgetInlines(paragraph, reading);
    return true;
  }
  // 15. to 17.
  reading.warnings.push(idLine.identifier === null
    ? {
      code: 'block-id/malformed',
      message: 'An identifier holds one or more of A-Z, a-z, 0-9, `_` and `-`; this line stays a paragraph.',
      span: idLine.brace,
    }
    : {
      code: 'block-id/unattached',
      message: 'No block directly before this block-ID line takes its id, so the line stays a paragraph.',
      span: idLine.brace,
    });
  return false;
}

/**
 * Spec §1.5 step 7, §3.1 steps 12 to 17: each ID-line block gives its identifier to the block before it or stays the
 * paragraph it stands as. Each list of blocks is built anew once.
 */
export const bindBlockIdLines: Postprocess = (document, reading) => {
  if (reading.idLines.size === 0) return;
  // 12. The lists of sibling blocks one by one, each before the lists inside it, and the blocks of a list in document
  // order. An ID-line block binds to its previous sibling only, so that the lists bind apart from each other, and the
  // result is that of document order. 13. The previous sibling is the last block this walk keeps.
  for (const blocks of blockLists(document)) {
    let kept = 0;
    for (const block of blocks) {
      const idLine = block.type === 'paragraph' ? reading.idLines.get(block) : undefined;
      if (idLine !== undefined && bindIdLine(block as Paragraph, idLine, blocks[kept - 1], reading)) continue;
      blocks[kept] = block;
      kept += 1;
    }
    blocks.length = kept;
  }
};
