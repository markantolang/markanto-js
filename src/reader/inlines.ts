// Ported from commonmark.js 0.31.2, lib/inlines.js.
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
// - The parser builds Markanto nodes (spec §7.1) and records the source range of each (§7.3). While it reads, the
//   inlines of a block stand in a doubly linked list of pieces, so that emphasis and links regroup them in constant
//   time per node; `parse` turns the pieces into arrays at the end, without recursion.
// - No smart punctuation: `'` and `"` are ordinary characters. A destination is kept as written after decoding,
//   without `normalizeURI` (§7.1).
// - Each `]` of a link makes the link openers before it inactive down to the first that already is, not the whole
//   stack: the link that made that one inactive made the ones below it inactive too, so that each opener goes inactive
//   once. Each opener points to the link opener below it, so that the walk skips image openers. (cmark-gfm
//   0.29.0.gfm.14 keeps a flag, `no_link_openers`, that a newer opener clears, and links `[a [b](u) [c] d](v)` around
//   the inner link, against CommonMark; it reads `[^a[b](u)[c]]` as a footnote reference, against spec §1.1.)
// - The lower bound of the search for an opener is the position of the closer that found none, as cmark keeps it
//   (`inlines.c:752`), not the delimiter before that closer: emphasis that forms later can remove that delimiter from
//   the stack, and searches that pass it again and again cost quadratic work in total.
// - Emphasis processing with no delimiter above its bottom stops at once, as cmark's does (`inlines.c:666`), where
//   commonmark.js walks the whole stack to find the bottom: brackets after many openers cost quadratic work in total.
// - A link destination nests at most 32 parentheses, cmark's limit (`manual_scan_link_url_2`; CommonMark §6.3 lets an
//   implementation limit the nesting), so that the destination scan of a `](` stops after a bounded stretch when no
//   destination ends.
// - The regexes match at the cursor with the sticky flag instead of on a slice of the rest of the subject. Link
//   titles, angle-bracket destinations, the closing heading sequence and the HTML comment, processing instruction,
//   declaration and CDATA forms are short scanners. The last four remember, as cmark does, that no end marker follows,
//   so that unclosed forms cost linear work. A backtick run looks for its closer with cmark's memory of the last run
//   of each length, which stays as the scan that reached the end left it: cmark lets a later scan write an earlier run
//   over it (`inlines.c:346`), and reads the second code span of ``a `` `x` `y` `` as text, against commonmark.js.
// - Whitespace and punctuation for flanking come from the Unicode 18.0.0 tables (spec §2.4) and are taken by code
//   point, not by UTF-16 code unit. The subject is trimmed of spaces, tabs and line endings only.
// - Before a line ending, only spaces of the source are removed, not one that a character reference gives.
// - A link label holds at most 999 characters counted as code points, where commonmark.js counts UTF-16 code units, and
//   so does the text of a shortcut or collapsed reference (CommonMark §4.7), which commonmark.js does not limit.
// - An ASCII control character, U+007F among them (CommonMark §2.1), ends a link destination without angle brackets
//   and stands in no autolink; commonmark.js takes U+007F in both, and the other control characters in a destination.
// - Spaces or tabs, with up to one line ending, separate the parts of a link and of a link reference definition, and
//   may end a definition's line, as CommonMark 0.31.2 says (§4.7, §6.3) and cmark reads; commonmark.js takes spaces
//   only.
// - A link reference definition is returned to the block parser instead of entering a reference map; the reading
//   binds definitions by their start (spec §3.4). A link records how it names its definition (`reference`).
// - The GFM extensions and Markanto's own inlines attach at the points that `extensions.ts` names: inline special
//   characters, the flanking of delimiter runs, delimiter processing and brackets that form no link.

import type { CodeSpan, Emphasis, HtmlInline, Image, Inline, Link, Reference, Strong, Text } from '../ast.ts';
import { codePointCount } from '../source/position.ts';
import type { ContentMap } from './content-map.ts';
import { CLOSETAG, ENTITY, ESCAPABLE, OPENTAG, decodeEntity, normalizeLabel, unescapeString } from './common.ts';
import type { FlankingRule, InlineSyntax } from './extensions.ts';
import type { Reading, Span, TextSegment } from './reading.ts';
import { isCjkCharacter, isUnicodePunctuation, isUnicodeWhitespace } from './unicode.ts';

const C_NEWLINE = 10;
const C_SPACE = 32;
const C_ASTERISK = 42;
const C_PLUS = 43;
const C_EQUALS = 61;
const C_UNDERSCORE = 95;
const C_BACKTICK = 96;
const C_OPEN_BRACKET = 91;
const C_CLOSE_BRACKET = 93;
const C_LESSTHAN = 60;
const C_GREATERTHAN = 62;
const C_BANG = 33;
const C_BACKSLASH = 92;
const C_AMPERSAND = 38;
const C_OPEN_PAREN = 40;
const C_CLOSE_PAREN = 41;
const C_COLON = 58;
const C_DOUBLEQUOTE = 34;
const C_SINGLEQUOTE = 39;

const reEscapable = new RegExp(ESCAPABLE);

const reEntityHere = new RegExp(ENTITY, 'iy');

export const reEmailAutolink =
  /<([a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*)>/y;

export const reAutolink = /<[A-Za-z][A-Za-z0-9.+-]{1,31}:[^<>\x00-\x20\x7f]*>/iy;

const reOpenOrCloseTag = new RegExp('(?:' + OPENTAG + '|' + CLOSETAG + ')', 'y');

const reSpnl = /[ \t]*(?:\n[ \t]*)?/y;

const reInitialSpace = / */y;

const reSpaceAtEndOfLine = /[ \t]*(?:\n|$)/y;

/** cmark's limit on the parentheses a link destination nests (`manual_scan_link_url_2`). */
const MAX_DESTINATION_PARENTHESES = 32;
const reLinkLabel = /\[(?:[^\\[\]]|\\[\s\S]){0,1000}\]/uy;

/** CommonMark §4.7: a link label holds at most 999 characters between its brackets. */
const MAX_LABEL_CHARACTERS = 999;

/** The stretch [from, to) of `text` holds at most 999 characters, counted as code points. */
export function fitsLinkLabel(text: string, from: number, to: number): boolean {
  // A character takes one or two code units.
  if (to - from <= MAX_LABEL_CHARACTERS) return true;
  return to - from <= 2 * MAX_LABEL_CHARACTERS && codePointCount(text, from, to) <= MAX_LABEL_CHARACTERS;
}

/** CommonMark §2.1: an ASCII control character is one of U+0000 to U+001F, or U+007F. */
function isAsciiControl(code: number): boolean {
  return code <= 0x1f || code === 0x7f;
}

/** CommonMark §2.1, ASCII whitespace as commonmark.js's `reWhitespaceChar` lists it. */
function isWhitespaceChar(code: number): boolean {
  return code === C_SPACE || (code >= 9 && code <= 13);
}

/** A list of sibling pieces: the root of a block's inlines, or the children of a piece. */
export interface PieceList {
  first: Piece | null;
  last: Piece | null;
}

/** A link destination: its decoded text, and its stretch of the subject, without the `<` and `>` around it. */
interface Destination extends Span {
  readonly url: string;
}

/** An inline while the parser reads: its node, its place among its siblings and its stretch of the subject. */
export interface Piece extends PieceList {
  readonly node: Inline;
  /** The stretch of the subject the inline stands for, [start, end). */
  start: number;
  end: number;
  /** A `text` whose value is the subject between `start` and `end`. */
  verbatim: boolean;
  /** The stretch of the subject that is the destination of a link or an image without a `reference`. */
  destination: Span | null;
  /** The texts between the brackets of a footnote reference, as they stood before emphasis was processed. */
  label: readonly TextPiece[] | null;
  parent: PieceList;
  previous: Piece | null;
  next: Piece | null;
}

/** What the source of a `text` is read from. */
type TextPiece = Pick<Piece, 'node' | 'start' | 'end' | 'verbatim'>;

/** An entry of the delimiter stack (CommonMark §6.2, "process emphasis"). */
export interface Delimiter {
  readonly cc: number;
  numdelims: number;
  readonly origdelims: number;
  readonly piece: Piece & { node: Text };
  previous: Delimiter | null;
  next: Delimiter | null;
  readonly canOpen: boolean;
  readonly canClose: boolean;
  readonly wordBound: boolean;
  /** The subject offset where the run starts. */
  readonly position: number;
  /**
   * Which of `=` and `+` have an open run (spec §4.2) while this entry is the top of the stack. A run on the stack
   * that cannot open can close, and so can one inside a word, so that a character has an open run exactly when its
   * nearest run can open and is not inside a word. This depends on the entry and on those below it alone. A bracket
   * that forms a link, an image or a footnote reference takes off all entries above the one before its `[`, so that
   * what each entry that stays says of the stack holds again once it is the top.
   */
  readonly openRuns: string;
}

/** An entry of the bracket stack: a `[` or `![` that may open a link or an image. */
export interface Bracket {
  readonly piece: Piece & { node: Text };
  readonly previous: Bracket | null;
  readonly previousDelimiter: Delimiter | null;
  /** The subject position of the `[`. */
  readonly index: number;
  readonly image: boolean;
  /** The nearest link opener (`[`) below this one on the stack, so that a walk over link openers skips images. */
  readonly previousLinkOpener: Bracket | null;
  active: boolean;
  bracketAfter: boolean;
}

export interface DelimiterRun {
  readonly numdelims: number;
  readonly canOpen: boolean;
  readonly canClose: boolean;
  /** Whether the run pairs only within its word (`Flanking.wordBound`). */
  readonly wordBound: boolean;
}

/** A link reference definition at the start of a paragraph's content (CommonMark §4.7). */
export interface ReferenceMatch {
  /** The content offset after the definition and its line ending. */
  readonly end: number;
  /** The label as written, without its brackets. */
  readonly label: string;
  /** The content offsets of the `[` and after the `]`. */
  readonly labelStart: number;
  readonly labelEnd: number;
  readonly destination: Destination;
  readonly title: string;
  /** The content offset after the last character before the line ending. */
  readonly lineEnd: number;
}

/** The character directly before `offset` of the subject, as a code point; the start counts as a line ending. */
export function characterBefore(subject: string, offset: number): number {
  return offset === 0 ? C_NEWLINE : subject.codePointAt(previousCharacterStart(subject, offset))!;
}

/** The character at `offset` of the subject, as a code point; the end counts as a line ending. */
export function characterAt(subject: string, offset: number): number {
  return subject.codePointAt(offset) ?? C_NEWLINE;
}

/** The flanking of CommonMark §6.2, which the runs of `=` and `+` take, and whether one is inside a word (§4.2). */
export const commonMarkFlanking: FlankingRule = (subject, start, end) => {
  const before = characterBefore(subject, start);
  const after = characterAt(subject, end);
  const afterIsWhitespace = isUnicodeWhitespace(after);
  const afterIsPunctuation = isUnicodePunctuation(after);
  const beforeIsWhitespace = isUnicodeWhitespace(before);
  const beforeIsPunctuation = isUnicodePunctuation(before);
  return {
    left: !afterIsWhitespace && (!afterIsPunctuation || beforeIsWhitespace || beforeIsPunctuation),
    right: !beforeIsWhitespace && (!beforeIsPunctuation || afterIsWhitespace || afterIsPunctuation),
    beforeIsPunctuation,
    afterIsPunctuation,
    wordBound: !afterIsWhitespace && !afterIsPunctuation && !beforeIsWhitespace && !beforeIsPunctuation &&
      !isCjkCharacter(before) && !isCjkCharacter(after),
  };
};

/** The length of the run of one character that starts at `start` of `subject`. */
function runLength(subject: string, start: number): number {
  const c = subject.charCodeAt(start);
  let end = start + 1;
  while (subject.charCodeAt(end) === c) end += 1;
  return end - start;
}

// Scan the run of one character at `start` of the subject, and return information about the number of delimiters and
// whether they are positioned such that they can open and/or close emphasis or strong emphasis. A utility function for
// strong/emph parsing.
export function scanDelims(subject: string, start: number, flankingOf: FlankingRule): DelimiterRun {
  const numdelims = runLength(subject, start);
  const flanking = flankingOf(subject, start, start + numdelims);
  const { wordBound } = flanking;
  if (subject.charCodeAt(start) !== C_UNDERSCORE) {
    return { numdelims, canOpen: flanking.left, canClose: flanking.right, wordBound };
  }
  return {
    numdelims,
    canOpen: flanking.left && (!flanking.right || flanking.beforeIsPunctuation),
    canClose: flanking.right && (!flanking.left || flanking.afterIsPunctuation),
    wordBound,
  };
}

/** The rule of 3 (CommonMark §6.2, rules 9 and 10): whether the lengths of the two runs keep them from pairing. */
export function isOddMatch(
  opener: Pick<Delimiter, 'origdelims' | 'canClose'>,
  closer: Pick<Delimiter, 'origdelims' | 'canOpen'>,
): boolean {
  return (closer.canOpen || opener.canClose) && closer.origdelims % 3 !== 0 &&
    (opener.origdelims + closer.origdelims) % 3 === 0;
}

/**
 * Whether an opener and a closer of `~~`, `==` or `++` can pair: when one of them pairs only within its word, word
 * characters alone stand between the two (spec §4.2). A run is punctuation, so such an opener is the entry directly
 * below the closer, and a closer looks back over the text at most once, to the nearest punctuation or whitespace.
 */
export function canPair(
  subject: string,
  opener: Pick<Delimiter, 'wordBound' | 'position' | 'origdelims'>,
  closer: Pick<Delimiter, 'wordBound' | 'position'> & { readonly previous: unknown },
): boolean {
  if (!opener.wordBound && !closer.wordBound) return true;
  if (opener !== closer.previous) return false;
  const openerEnd = opener.position + opener.origdelims;
  for (let offset = closer.position; offset > openerEnd; offset = previousCharacterStart(subject, offset)) {
    const before = characterBefore(subject, offset);
    if (isUnicodeWhitespace(before) || isUnicodePunctuation(before)) return false;
  }
  return true;
}

function newPiece(node: Inline, start: number, end: number, verbatim: boolean): Piece {
  return {
    node, start, end, verbatim, destination: null, label: null,
    parent: ROOTLESS, previous: null, next: null, first: null, last: null,
  };
}

const ROOTLESS: PieceList = { first: null, last: null };

export function appendPiece(parent: PieceList, piece: Piece): void {
  piece.parent = parent;
  piece.previous = parent.last;
  piece.next = null;
  if (parent.last !== null) parent.last.next = piece;
  else parent.first = piece;
  parent.last = piece;
}

export function unlinkPiece(piece: Piece): void {
  const parent = piece.parent;
  if (piece.previous !== null) piece.previous.next = piece.next;
  else parent.first = piece.next;
  if (piece.next !== null) piece.next.previous = piece.previous;
  else parent.last = piece.previous;
  piece.parent = ROOTLESS;
  piece.previous = null;
  piece.next = null;
}

/**
 * Insert `piece` after `anchor`, which is an opener's piece: its closer's piece follows it, so it is never the last
 * piece of its list.
 */
export function insertPieceAfter(anchor: Piece, piece: Piece): void {
  const next = anchor.next!;
  piece.parent = anchor.parent;
  piece.previous = anchor;
  piece.next = next;
  next.previous = piece;
  anchor.next = piece;
}

/** Move the siblings after `from`, up to but without `until` (or to the end), into `container`. */
export function moveSiblingsInto(from: Piece, until: Piece | null, container: Piece): void {
  let piece = from.next;
  while (piece !== null && piece !== until) {
    const next = piece.next;
    unlinkPiece(piece);
    appendPiece(container, piece);
    piece = next;
  }
}

/** cmark's flags: no end marker of these HTML forms follows the position where the last search for one began. */
export interface UnclosedHtml {
  comment: boolean;
  instruction: boolean;
  declaration: boolean;
  cdata: boolean;
}

export function noUnclosedHtml(): UnclosedHtml {
  return { comment: false, instruction: false, declaration: false, cdata: false };
}

/** The end of the raw HTML (CommonMark §6.6) that starts at `start` of `subject`, or -1. */
export function htmlTagEnd(subject: string, start: number, unclosed: UnclosedHtml): number {
  if (subject.startsWith('<!--', start)) {
    if (subject.startsWith('>', start + 4)) return start + 5;
    if (subject.startsWith('->', start + 4)) return start + 6;
    if (unclosed.comment) return -1;
    const close = subject.indexOf('-->', start + 4);
    if (close === -1) unclosed.comment = true;
    return close === -1 ? -1 : close + 3;
  }
  if (subject.startsWith('<?', start)) {
    if (unclosed.instruction) return -1;
    const close = subject.indexOf('?>', start + 2);
    if (close === -1) unclosed.instruction = true;
    return close === -1 ? -1 : close + 2;
  }
  if (subject.startsWith('<![CDATA[', start)) {
    if (unclosed.cdata) return -1;
    const close = subject.indexOf(']]>', start + 9);
    if (close === -1) unclosed.cdata = true;
    return close === -1 ? -1 : close + 3;
  }
  if (subject.startsWith('<!', start) && isAsciiLetter(subject.charCodeAt(start + 2))) {
    if (unclosed.declaration) return -1;
    const close = subject.indexOf('>', start + 3);
    if (close === -1) unclosed.declaration = true;
    return close === -1 ? -1 : close + 1;
  }
  reOpenOrCloseTag.lastIndex = start;
  const match = reOpenOrCloseTag.exec(subject);
  return match === null ? -1 : start + match[0].length;
}

export class InlineParser {
  subject = '';
  pos = 0;
  delimiters: Delimiter | null = null;
  brackets: Bracket | null = null;
  /** The inlines read so far, at the top level of the block. */
  root: PieceList = { first: null, last: null };
  /** Matches a run of characters that are not special. */
  private readonly reMain: RegExp;
  private readonly specials: ReadonlyMap<number, (parser: InlineParser) => boolean>;
  // cmark's memory for backtick runs: the position of the last run of each length, once a scan reached the end of the
  // subject.
  private scannedForBackticks = false;
  private readonly backtickRuns = new Map<number, number>();
  /** The texts of the runs that `processEmphasis` has taken delimiters from. */
  private readonly shortenedRuns = new Set<Piece & { node: Text }>();
  /** The subject offset where the last inline that is no `text` starts, or -1 before the first. */
  private lastOtherStart = -1;
  /** The subject offset where the last scan that found no closing marker stopped, for each marker (spec §4.3). */
  unclosedScans = { superscript: 0, subscript: 0 };
  private unclosedHtml = noUnclosedHtml();

  readonly syntax: InlineSyntax;
  readonly reading: Reading;

  constructor(syntax: InlineSyntax, reading: Reading) {
    this.syntax = syntax;
    this.reading = reading;
    const specials = new Map<number, (parser: InlineParser) => boolean>();
    let characters = '';
    for (const special of syntax.specialCharacters) {
      specials.set(special.character.charCodeAt(0), special.parse);
      characters += special.character;
    }
    this.specials = specials;
    this.reMain = new RegExp('[^\\n`\\[\\]\\\\!<&*_' + characters.replace(/[\\\]^-]/g, '\\$&') + ']+', 'y');
  }

  // If re matches at current position in the subject, advance position in subject and return the match; otherwise
  // return null.
  match(re: RegExp): string | null {
    re.lastIndex = this.pos;
    const m = re.exec(this.subject);
    if (m === null) return null;
    this.pos += m[0].length;
    return m[0];
  }

  // Returns the code for the character at the current subject position, or -1 there are no more characters.
  peek(): number {
    return this.pos < this.subject.length ? this.subject.charCodeAt(this.pos) : -1;
  }

  // Parse zero or more space characters, including at most one newline
  spnl(): true {
    this.match(reSpnl);
    return true;
  }

  /** Add a node other than a `text`, standing for the subject [start, end), to the block's inlines. */
  appendNode(node: Exclude<Inline, Text>, start: number, end: number): Piece {
    const piece = this.createPiece(node, start, end);
    appendPiece(this.root, piece);
    this.lastOtherStart = start;
    return piece;
  }

  /** Add a `text`; a verbatim one is the subject [start, end) itself. */
  appendText(value: string, start: number, end: number, verbatim: boolean): Piece & { node: Text } {
    this.reading.countNode();
    const piece = newPiece({ type: 'text', value }, start, end, verbatim) as Piece & { node: Text };
    appendPiece(this.root, piece);
    return piece;
  }

  /** Whether the inlines read after the bracket `opener` are all `text`, as a delimiter run is until it pairs. */
  holdsOnlyText(opener: Bracket): boolean {
    return this.lastOtherStart < opener.index;
  }

  /** A node that is not yet in the list, for a construct that groups other pieces. */
  createPiece(node: Inline, start: number, end: number): Piece {
    this.reading.countNode();
    return newPiece(node, start, end, false);
  }

  // All of the parsers below try to match something at the current position in the subject. If they succeed in
  // matching anything, they return the inline matched, advancing the subject.

  /** The length of the run of one character that starts at `start`. */
  runLength(start: number): number {
    return runLength(this.subject, start);
  }

  /** Add the next `length` characters as they are; the inline that a run which starts nothing leaves. */
  parseLiteral(length: number): true {
    const start = this.pos;
    this.pos += length;
    this.appendText(this.subject.slice(start, this.pos), start, this.pos, true);
    return true;
  }

  // Attempt to parse backticks, adding either a backtick code span or a literal sequence of backticks.
  parseBackticks(): boolean {
    const start = this.pos;
    const span = this.scanCodeSpan(start);
    // If we got here without a span, we didn't match a closing backtick sequence.
    if (span === null) return this.parseLiteral(this.runLength(start));
    this.pos = span.end;
    this.appendNode({ type: 'codeSpan', value: span.contents } satisfies CodeSpan, start, this.pos);
    return true;
  }

  /** The contents and the end of the code span that the backtick run at `start` opens (CommonMark §6.1), or null. */
  scanCodeSpan(start: number): { contents: string; end: number } | null {
    const ticks = this.runLength(start);
    const afterOpenTicks = start + ticks;
    const closer = this.scanToClosingBackticks(ticks, afterOpenTicks);
    if (closer === -1) return null;
    let contents = this.subject.slice(afterOpenTicks, closer).replaceAll('\n', ' ');
    if (contents.length > 0 && /[^ ]/.test(contents) && contents.startsWith(' ') && contents.endsWith(' ')) {
      contents = contents.slice(1, contents.length - 1);
    }
    return { contents, end: closer + ticks };
  }

  /** The position of the next run of exactly `length` backticks from `from` on, or -1. */
  private scanToClosingBackticks(length: number, from: number): number {
    if (this.scannedForBackticks && (this.backtickRuns.get(length) ?? -1) < from) return -1;
    let i = from;
    const subject = this.subject;
    for (;;) {
      while (i < subject.length && subject.charCodeAt(i) !== C_BACKTICK) i += 1;
      if (i >= subject.length) break;
      const runStart = i;
      while (subject.charCodeAt(i) === C_BACKTICK) i += 1;
      if (!this.scannedForBackticks) this.backtickRuns.set(i - runStart, runStart);
      if (i - runStart === length) return runStart;
    }
    // got through whole input without finding closer
    this.scannedForBackticks = true;
    return -1;
  }

  // Parse a backslash-escaped special character, adding either the escaped character, a hard line break (if the
  // backslash is followed by a newline), or a literal backslash to the block's children. Assumes current character is
  // a backslash.
  parseBackslash(): boolean {
    const start = this.pos;
    const subj = this.subject;
    this.pos += 1;
    if (this.peek() === C_NEWLINE) {
      this.pos += 1;
      this.appendNode({ type: 'hardBreak' }, start, this.pos);
    } else if (this.pos < subj.length && reEscapable.test(subj.charAt(this.pos))) {
      this.appendText(subj.charAt(this.pos), start, this.pos + 1, false);
      this.pos += 1;
    } else {
      this.appendText('\\', start, this.pos, true);
    }
    return true;
  }

  // Attempt to parse an autolink (URL or email in pointy brackets).
  parseAutolink(): boolean {
    const start = this.pos;
    let m = this.match(reEmailAutolink);
    let destination: string;
    if (m !== null) {
      destination = 'mailto:' + m.slice(1, m.length - 1);
    } else {
      m = this.match(reAutolink);
      if (m === null) return false;
      destination = m.slice(1, m.length - 1);
    }
    // The one link that a link around it can hold: its brackets stay active (spec §4.6).
    if (this.brackets !== null) this.reading.autolinkInBrackets = true;
    const label = m.slice(1, m.length - 1);
    const link = this.appendNode({ type: 'link', url: destination, children: [] } satisfies Link, start, this.pos);
    link.destination = { start: start + 1, end: this.pos - 1 };
    const text = this.createPiece({ type: 'text', value: label }, start + 1, this.pos - 1);
    text.verbatim = true;
    appendPiece(link, text);
    return true;
  }

  // Attempt to parse a raw HTML tag.
  parseHtmlTag(): boolean {
    const start = this.pos;
    const end = htmlTagEnd(this.subject, start, this.unclosedHtml);
    if (end === -1) return false;
    this.pos = end;
    const value = this.subject.slice(start, end);
    if (value.startsWith('<m') || value.startsWith('</m')) this.reading.metadataTag = true;
    this.appendNode({ type: 'htmlInline', value } satisfies HtmlInline, start, end);
    return true;
  }

  // Handle a delimiter marker for emphasis, or for an extension that pairs like it.
  handleDelim(cc: number, flankingOf: FlankingRule): boolean {
    const res = scanDelims(this.subject, this.pos, flankingOf);
    const startpos = this.pos;
    this.pos += res.numdelims;
    const piece = this.appendText(this.subject.slice(startpos, this.pos), startpos, this.pos, true);
    // Add entry to stack for this opener
    if (res.canOpen || res.canClose) this.pushDelimiter(cc, res, piece);
    return true;
  }

  private pushDelimiter(cc: number, run: DelimiterRun, piece: Piece & { node: Text }): void {
    const { numdelims, canOpen, canClose, wordBound } = run;
    let openRuns = this.openRuns();
    if (cc === C_EQUALS || cc === C_PLUS) {
      const character = String.fromCharCode(cc);
      openRuns = openRuns.replace(character, '') + (canOpen && !wordBound ? character : '');
    }
    const delimiter: Delimiter = {
      cc,
      numdelims,
      origdelims: numdelims,
      piece,
      previous: this.delimiters,
      next: null,
      canOpen,
      canClose,
      wordBound,
      position: piece.start,
      openRuns,
    };
    if (delimiter.previous !== null) delimiter.previous.next = delimiter;
    this.delimiters = delimiter;
  }

  /** Which of `=` and `+` have an open run on the stack (`Delimiter.openRuns`). */
  openRuns(): string {
    return this.delimiters?.openRuns ?? '';
  }

  removeDelimiter(delim: Delimiter): void {
    if (delim.previous !== null) delim.previous.next = delim.next;
    if (delim.next === null) {
      // top of stack
      this.delimiters = delim.previous;
    } else {
      delim.next.previous = delim.previous;
    }
  }

  processEmphasis(stackBottom: Delimiter | null): void {
    if (this.delimiters === stackBottom) return;
    // The lowest position of an opener worth a look, per kind of closer: cc, whether it can open, and its length
    // modulo 3 for `*` and `_`; an extension's runs of one character are all of one length, which matches (spec §4.1,
    // §4.2), and of one kind. A closer inside a word sets none: it passes openers that a later closer may pair with.
    const openersBottom = new Map<number, number>();
    // find first closer above stack_bottom:
    let closer = this.delimiters;
    while (closer !== null && closer.previous !== stackBottom) closer = closer.previous;
    // move forward, looking for closers, and handling each
    while (closer !== null) {
      if (!closer.canClose) {
        closer = closer.next;
        continue;
      }
      const closercc = closer.cc;
      const emphasis = closercc === C_ASTERISK || closercc === C_UNDERSCORE;
      const bottomKey = closercc * 8 + (emphasis && closer.canOpen ? 3 : 0) + (closer.origdelims % 3);
      const bottom = openersBottom.get(bottomKey) ?? 0;
      // found emphasis closer. now look back for first matching opener:
      let opener = closer.previous;
      let openerFound = false;
      while (opener !== null && opener !== stackBottom && opener.position >= bottom) {
        if (
          opener.cc === closer.cc && opener.canOpen && !isOddMatch(opener, closer) &&
          (emphasis || canPair(this.subject, opener, closer))
        ) {
          openerFound = true;
          break;
        }
        // The opener of a closer inside a word is the entry directly below it or none (`canPair`).
        if (closer.wordBound) break;
        opener = opener.previous;
      }
      const oldCloser: Delimiter = closer;

      if (!emphasis) {
        const processor = this.syntax.delimiterProcessors.find((candidate) => candidate.character.charCodeAt(0) === closercc)!;
        closer = openerFound ? processor.insert(this, opener!, closer) : closer.next;
      } else if (!openerFound) {
        closer = closer.next;
      } else {
        closer = this.insertEmphasis(opener!, closer);
      }
      if (!openerFound) {
        // Set lower bound for future searches for openers:
        if (!oldCloser.wordBound) openersBottom.set(bottomKey, oldCloser.position);
        // We can remove a closer that can't be an opener, once we've seen there's no matching opener:
        if (!oldCloser.canOpen) this.removeDelimiter(oldCloser);
      }
    }
    // Each run that emphasis took delimiters from gives up their characters once, not once per pair.
    for (const { node, start, end } of this.shortenedRuns) node.value = node.value.slice(0, end - start);
    this.shortenedRuns.clear();
    // remove all delimiters
    while (this.delimiters !== null && this.delimiters !== stackBottom) this.removeDelimiter(this.delimiters);
  }

  /** Make emphasis or strong emphasis of a matched opener and closer; return the next closer to look at. */
  private insertEmphasis(opener: Delimiter, closer: Delimiter): Delimiter | null {
    // calculate actual number of delimiters used from closer
    const useDelims = closer.numdelims >= 2 && opener.numdelims >= 2 ? 2 : 1;
    const openerPiece = opener.piece;
    const closerPiece = closer.piece;

    // remove used delimiters from stack elts and inlines
    opener.numdelims -= useDelims;
    closer.numdelims -= useDelims;
    openerPiece.end -= useDelims;
    closerPiece.start += useDelims;
    this.shortenedRuns.add(openerPiece).add(closerPiece);

    // build contents for new emph element
    const node: Emphasis | Strong = { type: useDelims === 1 ? 'emphasis' : 'strong', children: [] };
    const emph = this.createPiece(node, openerPiece.end, closerPiece.start);
    moveSiblingsInto(openerPiece, closerPiece, emph);
    insertPieceAfter(openerPiece, emph);

    // remove elts between opener and closer in delimiters stack
    if (opener.next !== closer) {
      opener.next = closer;
      closer.previous = opener;
    }

    // if opener has 0 delims, remove it and the inline
    if (opener.numdelims === 0) {
      unlinkPiece(openerPiece);
      this.removeDelimiter(opener);
    }
    if (closer.numdelims === 0) {
      unlinkPiece(closerPiece);
      const next = closer.next;
      this.removeDelimiter(closer);
      return next;
    }
    return closer;
  }

  // Attempt to parse link title (sans quotes), returning the string or null if no match.
  parseLinkTitle(): string | null {
    const open = this.peek();
    let close: number;
    if (open === C_DOUBLEQUOTE || open === C_SINGLEQUOTE) close = open;
    else if (open === C_OPEN_PAREN) close = C_CLOSE_PAREN;
    else return null;
    const subject = this.subject;
    for (let i = this.pos + 1; i < subject.length; i += 1) {
      const c = subject.charCodeAt(i);
      if (c === C_BACKSLASH && i + 1 < subject.length) {
        i += 1;
      } else if (c === close) {
        const title = subject.slice(this.pos + 1, i);
        this.pos = i + 1;
        // chop off quotes from title and unescape:
        return unescapeString(title);
      } else if ((open === C_OPEN_PAREN && c === C_OPEN_PAREN) || c === 0) {
        return null;
      }
    }
    return null;
  }

  // Attempt to parse link destination, returning it with its place, or null if no match.
  parseLinkDestination(): Destination | null {
    const subject = this.subject;
    if (this.peek() === C_LESSTHAN) {
      for (let i = this.pos + 1; i < subject.length; i += 1) {
        const c = subject.charCodeAt(i);
        if (c === C_BACKSLASH && i + 1 < subject.length && subject.charCodeAt(i + 1) !== C_NEWLINE) {
          i += 1;
        } else if (c === C_GREATERTHAN) {
          // chop off surrounding <..>:
          const start = this.pos + 1;
          this.pos = i + 1;
          return { url: unescapeString(subject.slice(start, i)), start, end: i };
        } else if (c === C_LESSTHAN || c === C_NEWLINE || c === C_BACKSLASH || c === 0) {
          return null;
        }
      }
      return null;
    }
    const savepos = this.pos;
    let openparens = 0;
    let c = -1;
    while ((c = this.peek()) !== -1) {
      if (c === C_BACKSLASH && reEscapable.test(subject.charAt(this.pos + 1))) {
        this.pos += 1;
        if (this.peek() !== -1) this.pos += 1;
      } else if (c === C_OPEN_PAREN) {
        this.pos += 1;
        openparens += 1;
        if (openparens > MAX_DESTINATION_PARENTHESES) return null;
      } else if (c === C_CLOSE_PAREN) {
        if (openparens < 1) break;
        this.pos += 1;
        openparens -= 1;
      } else if (isWhitespaceChar(c) || isAsciiControl(c)) {
        break;
      } else {
        this.pos += 1;
      }
    }
    if (this.pos === savepos && c !== C_CLOSE_PAREN) return null;
    if (openparens !== 0) return null;
    return { url: unescapeString(subject.slice(savepos, this.pos)), start: savepos, end: this.pos };
  }

  // Attempt to parse a link label, returning number of characters parsed.
  parseLinkLabel(): number {
    const start = this.pos;
    const m = this.match(reLinkLabel);
    if (m === null || !fitsLinkLabel(this.subject, start + 1, this.pos - 1)) return 0;
    return m.length;
  }

  // Add open bracket to delimiter stack and add a text node to block's children.
  parseOpenBracket(): boolean {
    const startpos = this.pos;
    this.pos += 1;
    const piece = this.appendText('[', startpos, this.pos, true);
    // Add entry to stack for this opener
    this.addBracket(piece, startpos, false);
    return true;
  }

  // IF next character is [, and ! delimiter to delimiter stack and add a text node to block's children. Otherwise
  // just add a text node.
  parseBang(): boolean {
    const startpos = this.pos;
    this.pos += 1;
    if (this.peek() === C_OPEN_BRACKET && !this.syntax.brackets.refusesImage(this.subject, this.pos)) {
      this.pos += 1;
      const piece = this.appendText('![', startpos, this.pos, true);
      // Add entry to stack for this opener
      this.addBracket(piece, startpos + 1, true);
    } else {
      this.appendText('!', startpos, this.pos, true);
    }
    return true;
  }

  // Try to match close bracket against an opening in the delimiter stack. Add either a link or image, or a plain [
  // character, to block's children. If there is a matching delimiter, remove it from the delimiter stack.
  parseCloseBracket(): boolean {
    const closepos = this.pos;
    this.pos += 1;
    const startpos = this.pos;

    // get last [ or ![
    let opener = this.brackets;
    if (opener === null) {
      // no matched opener, just return a literal
      this.appendText(']', closepos, startpos, true);
      return true;
    }
    if (!opener.active) {
      // no matched opener, just return a literal
      this.appendText(']', closepos, startpos, true);
      // take opener off brackets stack
      this.removeBracket();
      return true;
    }

    // If we got here, open is a potential opener
    const isImage = opener.image;
    let destination: Destination | null = null;
    let url = '';
    let title: string | null = null;
    let reference: Reference | undefined;
    let matched = false;

    // Check to see if we have a link/image
    const savepos = this.pos;

    // Inline link?
    if (this.peek() === C_OPEN_PAREN) {
      this.pos += 1;
      if (this.spnl() && (destination = this.parseLinkDestination()) !== null && this.spnl()) {
        url = destination.url;
        // make sure there's a space before the title:
        if (isWhitespaceChar(this.subject.charCodeAt(this.pos - 1))) title = this.parseLinkTitle();
        if (this.spnl() && this.peek() === C_CLOSE_PAREN) {
          this.pos += 1;
          matched = true;
        }
      }
      if (!matched) this.pos = savepos;
    }

    if (!matched) {
      // Next, see if there's a link label
      const beforelabel = this.pos;
      const n = this.parseLinkLabel();
      let reflabel: string | null = null;
      if (n > 2) {
        reflabel = this.subject.slice(beforelabel + 1, beforelabel + n - 1);
        reference = { kind: 'full', label: reflabel };
      } else if (!opener.bracketAfter && fitsLinkLabel(this.subject, opener.index + 1, closepos)) {
        // Empty or missing second label means to use the first label as the reference. The reference must not
        // contain a bracket. If we know there's a bracket, we don't even bother checking it. Like any link label, it
        // holds at most 999 characters.
        reflabel = this.subject.slice(opener.index + 1, closepos);
        reference = { kind: n === 0 ? 'shortcut' : 'collapsed', label: reflabel };
      }
      if (n === 0) {
        // If shortcut reference link, rewind before spaces we skipped.
        this.pos = savepos;
      }
      if (reflabel !== null) {
        // lookup rawlabel in the definitions
        const link = this.reading.links.get(normalizeLabel(reflabel));
        if (link !== undefined) {
          url = link.target.destination;
          title = link.target.title;
          matched = true;
        }
      }
    }

    if (!matched) {
      // no match: a footnote reference, or a literal `]`
      if (this.syntax.brackets.unmatched(this, opener, closepos)) {
        this.removeBracket();
        return true;
      }
      this.removeBracket(); // remove this opener from stack
      this.pos = startpos;
      this.appendText(']', closepos, startpos, true);
      return true;
    }

    const titleField = title === null || title === '' ? {} : { title };
    const referenceField = reference === undefined ? {} : { reference };
    const node: Link | Image = isImage
      ? { type: 'image', url, ...titleField, ...referenceField, alt: [] }
      : { type: 'link', url, ...titleField, ...referenceField, children: [] };
    const piece = this.createPiece(node, opener.piece.start, this.pos);
    // What the parentheses after a reference hold is no destination: `[a](b c)` can be a shortcut.
    if (reference === undefined) piece.destination = destination;
    moveSiblingsInto(opener.piece, null, piece);
    appendPiece(this.root, piece);
    this.lastOtherStart = piece.start;
    this.processEmphasis(opener.previousDelimiter);
    this.removeBracket();
    unlinkPiece(opener.piece);

    // We remove this bracket and processEmphasis will remove later delimiters. Now, for a link, we also deactivate
    // earlier link openers. (no links in links) The walk goes from link opener to link opener, past the images
    // between them, and stops at the first that is already inactive: the link that made it inactive made every link
    // opener below it inactive too.
    if (!isImage) {
      opener = linkOpenerFrom(this.brackets);
      while (opener !== null && opener.active) {
        opener.active = false; // deactivate this opener
        opener = opener.previousLinkOpener;
      }
    }
    return true;
  }

  addBracket(piece: Piece & { node: Text }, index: number, image: boolean): void {
    if (this.brackets !== null) this.brackets.bracketAfter = true;
    this.brackets = {
      piece,
      previous: this.brackets,
      previousDelimiter: this.delimiters,
      index,
      image,
      previousLinkOpener: linkOpenerFrom(this.brackets),
      active: true,
      bracketAfter: false,
    };
  }

  removeBracket(): void {
    this.brackets = this.brackets!.previous;
  }

  // Attempt to parse an entity.
  parseEntity(): boolean {
    const start = this.pos;
    const m = this.match(reEntityHere);
    if (m === null) return false;
    this.appendText(decodeEntity(m), start, this.pos, false);
    return true;
  }

  // Parse a run of ordinary characters, or a single character with a special meaning in markdown, as a plain string.
  parseString(): boolean {
    const start = this.pos;
    const m = this.match(this.reMain);
    if (m === null) return false;
    this.appendText(m, start, this.pos, true);
    return true;
  }

  // Parse a newline. If it was preceded by two spaces, return a hard line break; otherwise a soft line break.
  parseNewline(): boolean {
    const newline = this.pos;
    this.pos += 1; // assume we're at a \n
    // check previous node for trailing spaces
    const lastc = this.root.last;
    let breakStart = newline;
    let hardbreak = false;
    // Only spaces of the source end a line: a space that a character reference gives stays (CommonMark §6.7), as in
    // cmark-gfm, where commonmark.js removes it too.
    if (lastc !== null && lastc.node.type === 'text' && lastc.verbatim && lastc.node.value.endsWith(' ')) {
      const value = lastc.node.value;
      hardbreak = value.charCodeAt(value.length - 2) === C_SPACE;
      let kept = value.length;
      while (kept > 0 && value.charCodeAt(kept - 1) === C_SPACE) kept -= 1;
      lastc.node.value = value.slice(0, kept);
      lastc.end -= value.length - kept;
      breakStart = lastc.end;
    }
    this.appendNode({ type: hardbreak ? 'hardBreak' : 'softBreak' }, breakStart, this.pos);
    this.match(reInitialSpace); // gobble leading spaces in next line
    return true;
  }

  // Attempt to parse a link reference definition at `start` of `s`.
  parseReference(s: string, start: number): ReferenceMatch | null {
    this.subject = s;
    this.pos = start;

    // label:
    const matchChars = this.parseLinkLabel();
    if (matchChars === 0) return null;
    const labelEnd = start + matchChars;
    const rawlabel = s.slice(start + 1, labelEnd - 1);

    // colon:
    if (this.peek() !== C_COLON) return null;
    this.pos += 1;

    // link url
    this.spnl();
    const destination = this.parseLinkDestination();
    if (destination === null) return null;

    const beforetitle = this.pos;
    this.spnl();
    let title: string | null = null;
    if (this.pos !== beforetitle) title = this.parseLinkTitle();
    if (title === null) {
      // rewind before spaces
      this.pos = beforetitle;
    }

    // make sure we're at line end:
    let lineEnd = this.pos;
    let atLineEnd = true;
    if (this.match(reSpaceAtEndOfLine) === null) {
      if (title === null) {
        atLineEnd = false;
      } else {
        // the potential title we found is not at the line end, but it could still be a legal link reference if we
        // discard the title
        title = null;
        // rewind before spaces
        this.pos = beforetitle;
        lineEnd = this.pos;
        // and instead check if the link URL is at the line end
        atLineEnd = this.match(reSpaceAtEndOfLine) !== null;
      }
    }
    if (!atLineEnd) return null;
    // The spaces before the line ending belong to the definition.
    while (lineEnd < this.pos && s.charCodeAt(lineEnd) !== C_NEWLINE) lineEnd += 1;

    // label must contain non-whitespace characters
    if (normalizeLabel(rawlabel) === '') return null;
    return { end: this.pos, label: rawlabel, labelStart: start, labelEnd, destination, title: title ?? '', lineEnd };
  }

  // Parse the next inline element in subject, advancing subject position. On success, add the result to block's
  // children and return true. On failure, return false.
  parseInline(): boolean {
    const c = this.peek();
    if (c === -1) return false;
    let res: boolean;
    switch (c) {
      case C_NEWLINE:
        res = this.parseNewline();
        break;
      case C_BACKSLASH:
        res = this.parseBackslash();
        break;
      case C_BACKTICK:
        res = this.parseBackticks();
        break;
      case C_ASTERISK:
      case C_UNDERSCORE:
        res = this.handleDelim(c, this.syntax.flanking);
        break;
      case C_OPEN_BRACKET:
        res = this.parseOpenBracket();
        break;
      case C_BANG:
        res = this.parseBang();
        break;
      case C_CLOSE_BRACKET:
        res = this.parseCloseBracket();
        break;
      case C_LESSTHAN:
        res = this.parseAutolink() || this.parseHtmlTag();
        break;
      case C_AMPERSAND:
        res = this.parseEntity();
        break;
      default: {
        const special = this.specials.get(c);
        res = special === undefined ? this.parseString() : special(this);
      }
    }
    if (!res) {
      this.appendText(this.subject.charAt(this.pos), this.pos, this.pos + 1, true);
      this.pos += 1;
    }
    return true;
  }

  /**
   * Parse the content of a paragraph, heading or table cell into inlines, using the reading's definitions to resolve
   * references, and record the source range of each inline through `map`.
   */
  parse(content: string, from: number, map: ContentMap): Inline[] {
    let start = from;
    let end = content.length;
    while (start < end && isTrimmed(content.charCodeAt(start))) start += 1;
    while (end > start && isTrimmed(content.charCodeAt(end - 1))) end -= 1;
    this.subject = content.slice(start, end);
    this.pos = 0;
    this.delimiters = null;
    this.brackets = null;
    this.root = { first: null, last: null };
    this.scannedForBackticks = false;
    this.backtickRuns.clear();
    this.lastOtherStart = -1;
    this.unclosedScans = { superscript: 0, subscript: 0 };
    this.unclosedHtml = noUnclosedHtml();
    while (this.parseInline()) {
      // each call reads one inline
    }
    this.processEmphasis(null);
    return this.finish(start, map);
  }

  /** Turn the pieces into node arrays and record their source ranges, without recursion. */
  private finish(base: number, map: ContentMap): Inline[] {
    const top: Inline[] = [];
    const stack: { piece: Piece | null; into: Inline[] }[] = [{ piece: this.root.first, into: top }];
    while (stack.length > 0) {
      const frame = stack[stack.length - 1]!;
      const piece = frame.piece;
      if (piece === null) {
        stack.pop();
        continue;
      }
      frame.piece = piece.next;
      const node = piece.node;
      frame.into.push(node);
      const { start, end } = map.spanOf(base + piece.start, base + piece.end);
      const { destination } = piece;
      const url = destination === null ? undefined : map.spanOf(base + destination.start, base + destination.end);
      this.reading.setSpan(node, start, end, url);
      if (node.type === 'text') {
        this.reading.textSegments.set(node, this.segmentsOf(piece, base, map));
      } else if (node.type === 'footnoteReference') {
        this.reading.labelSegments.set(node, piece.label!.flatMap((text) => this.segmentsOf(text, base, map)));
      } else if (node.type === 'htmlInline' && node.value.startsWith('<m')) {
        this.reading.tagPlaces.set(node, { map, offset: base + piece.start });
      }
      if (piece.first !== null) {
        const into = node.type === 'image' ? node.alt : (node as { children: Inline[] }).children;
        stack.push({ piece: piece.first, into });
      }
    }
    return top;
  }

  private segmentsOf(piece: TextPiece, base: number, map: ContentMap): TextSegment[] {
    if (!piece.verbatim) {
      const { length } = (piece.node as Text).value;
      return [{ length, ...map.spanOf(base + piece.start, base + piece.end), verbatim: false }];
    }
    return map.chunks(base + piece.start, base + piece.end).map((chunk) => ({
      length: chunk.length,
      start: chunk.sourceStart,
      end: chunk.sourceEnd,
      verbatim: chunk.verbatim,
    }));
  }
}

/** The topmost link opener of the bracket stack from `bracket` down: `bracket` itself unless it is an image's. */
function linkOpenerFrom(bracket: Bracket | null): Bracket | null {
  return bracket === null || !bracket.image ? bracket : bracket.previousLinkOpener;
}

function isTrimmed(code: number): boolean {
  return code === C_SPACE || code === 9 || code === C_NEWLINE || code === 13;
}

function isAsciiLetter(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

/** The offset where the character before `offset` starts: one code unit back, or two for a surrogate pair. */
function previousCharacterStart(text: string, offset: number): number {
  const low = text.charCodeAt(offset - 1);
  if (low >= 0xdc00 && low <= 0xdfff && offset >= 2) {
    const high = text.charCodeAt(offset - 2);
    if (high >= 0xd800 && high <= 0xdbff) return offset - 2;
  }
  return offset - 1;
}
