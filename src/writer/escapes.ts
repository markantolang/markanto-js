/**
 * The escapes of a text (spec §6.3). Each function is one row of the table there, or the rows that one scan decides
 * together, and escapes a character for the reason its row gives and for no other. The rows of a line start come
 * first, since an escape there cuts the first character from a run; the brackets come before a definition, whose label
 * may hold them, and before `^`, which is text after an open one; and the backticks before `$`, whose scan stops at
 * one. The `<` of an autolink comes last, since any escape in it keeps it from one. The rows of the extended autolinks
 * stand in `bare-links.ts`, beside the links that stand bare.
 */

import { normalizeLabel } from '../reader/common.ts';
import { syntax } from '../reader/extensions.ts';
import { scanFootnoteDefinition } from '../reader/gfm/footnotes.ts';
import { rowFromString, scanTableStart } from '../reader/gfm/table.ts';
import {
  canPair,
  characterAt,
  characterBefore,
  commonMarkFlanking,
  InlineParser,
  reEmailAutolink,
  scanDelims,
} from '../reader/inlines.ts';
import { reAlertMarker } from '../reader/own/alerts.ts';
import { blockIdLineBrace } from '../reader/own/block-id.ts';
import { cjkFriendlyFlanking } from '../reader/own/flanking.ts';
import { trimmedFormula } from '../reader/own/inline-math.ts';
import { Reading } from '../reader/reading.ts';
import { isLetter } from '../reader/unicode.ts';
import { limitsOf } from '../shared/resource.ts';
import { addTo } from './delimiters.ts';
import { htmlStartCondition } from './html-blocks.ts';
import { beginsReference, INDENTATION, isSpaceOrTab } from './strings.ts';
import { Role, type WrittenRow } from './written-row.ts';

/** Where an inline content stands, as far as its text depends on it. */
export interface Place {
  /** The lines of a paragraph, of a term or of a setext heading; the line of an ATX heading; or a table cell. */
  readonly form: 'lines' | 'heading' | 'cell';
  /** What stands on the first of the lines before the content: a task box, the `-- ` of an attribution, or nothing. */
  readonly before: '' | '[ ] ' | '[x] ' | '-- ';
  /** Whether it starts the whole text (§2.3 rule 6). */
  readonly startsText: boolean;
  /** The line above, when the first line goes on with its paragraph: of a definition, or the marker of an alert. */
  readonly lineAbove: string | null;
  /** Whether that line is the marker of an alert (§3.8 rule 2). */
  readonly inAlert: boolean;
  /** Whether a block-ID line at the start would read as one (§3.1 step 1). */
  readonly mayBeIdLine: boolean;
  /** Whether a `:` at the start would read as a definition marker (§3.5 steps 1 to 3). */
  readonly followsTerm: boolean;
  /** The marker that a `[` at the start would begin. */
  readonly marker: 'task' | 'alert' | null;
  /** Whether `-- ` at the start would read as a credit (§3.6 steps 1 to 4). */
  readonly mayBeCredit: boolean;
  /** Whether the content between two `$$` would read as a math block (§3.7 steps 5 to 8). */
  readonly mayBeMath: boolean;
  /** Whether an ID brace follows the content (§3.1 rule 2). */
  readonly hasId: boolean;
}

/** What a table cell is: none of the places at a line start or beside a marker. */
export const CELL: Place = {
  form: 'cell',
  before: '',
  startsText: false,
  lineAbove: null,
  inAlert: false,
  mayBeIdLine: false,
  followsTerm: false,
  marker: null,
  mayBeCredit: false,
  mayBeMath: false,
  hasId: false,
};

/** More code units than a label has that the reader takes, which is of 999 characters at most (CommonMark §4.7). */
const MAX_LABEL_LENGTH = 2000;

const noKeys: ReadonlySet<string> = new Set();

/** Set the escapes of §6.3, but for those of extended autolinks and those that `settleLines` sets. */
export function setEscapes(row: WrittenRow, place: Place, definitionKeys: ReadonlySet<string>): void {
  if (place.form === 'lines') {
    forEachLine(row.text, (start, end) => escapeLineStart(row, place, start, end));
  }
  if (place.form === 'heading') escapeClosingSequence(row, place);
  if (place.form !== 'cell') escapeIdBraces(row, place);
  escapeBeforeNext(row);
  escapeAfterReferences(row, place);
  escapeDelimiterRuns(row);
  escapeMarkerBox(row, place);
  escapeBrackets(row, noKeys);
  escapeBackticks(row);
  escapeMarkers(row, '^');
  escapeMarkers(row, '~');
  escapeDollars(row);
  if (place.mayBeMath) escapeMathBlock(row);
  escapeEmailAutolinks(row);
  // A label and a destination are compared as they are written, so with every escape in them.
  escapeBrackets(row, definitionKeys);
  if (startsLine(place)) escapeDefinition(row, place);
  // A `^` begins a superscript once the `[` before it is escaped.
  escapeMarkers(row, '^');
}

/** Whether the content starts a line of its container. */
function startsLine({ form, before }: Place): boolean {
  return form === 'lines' && before === '';
}

function forEachLine(text: string, visit: (start: number, end: number) => void): void {
  for (let start = 0; start <= text.length;) {
    const newline = text.indexOf('\n', start);
    const end = newline === -1 ? text.length : newline;
    visit(start, end);
    start = end + 1;
  }
}

function escapeText(row: WrittenRow, index: number): void {
  if (row.isText(index)) row.escape(index);
}

/** Escape each `character` of a text for which `isEscaped` holds at its place. */
function escapeEach(row: WrittenRow, character: string, isEscaped: (index: number) => boolean): void {
  for (let i = row.text.indexOf(character); i !== -1; i = row.text.indexOf(character, i + 1)) {
    if (row.isText(i) && isEscaped(i)) row.escape(i);
  }
}

/** The first character of a line, whatever follows on it: a block quote, a colon fence or a code fence. */
const reFence = /^(?:>|:::|```|~~~)/;

/** A `#` run, a bullet or a definition marker, before a space, a tab or the end of the line. */
const reMarker = /^(?:#{1,6}|[-+*]|:)(?:[ \t]|$)/;

const reOrderedMarker = /^([0-9]{1,9})[.)](?:[ \t]|$)/;

const reThematicBreak = /^(?:(?:\*[ \t]*){3,}|(?:_[ \t]*){3,}|(?:-[ \t]*){3,})$/;

const reSetextUnderline = /^(?:=+|-+)[ \t]*$/;

const reCredit = /^--[ \t]/;

/**
 * The rows "at a line start": of `#`, `>`, `-`, `+`, `*`, `=`, `_`, `:`, `` ` `` and `~`, of the `[` of a footnote
 * definition, and of the `.` or `)` after digits.
 */
function escapeLineStart(row: WrittenRow, place: Place, start: number, end: number): void {
  if (!row.isText(start)) return;
  const isFirst = start === 0;
  // The ID brace that follows the last line is a part of it.
  const line = (isFirst ? place.before : '') + row.text.slice(start, end) +
    (place.hasId && end === row.text.length ? ' {#' : '');
  const continuesParagraph = !isFirst || place.inAlert;
  const begins = reFence.test(line) ||
    (reMarker.test(line) && (!line.startsWith(':') || continuesParagraph || place.followsTerm)) ||
    reThematicBreak.test(line) ||
    (continuesParagraph && reSetextUnderline.test(line)) ||
    (isFirst && place.mayBeCredit && reCredit.test(line)) ||
    scanFootnoteDefinition(line, 0) !== null;
  if (begins) row.escape(start);
  // The match begins at `start`: nothing that can stand before the first line begins with a digit.
  const ordered = reOrderedMarker.exec(line);
  if (ordered !== null) escapeText(row, start + ordered[1]!.length);
}

/** The row of `#` in a heading: a run at the end after a space, which would read as its closing sequence. */
function escapeClosingSequence(row: WrittenRow, place: Place): void {
  const { text } = row;
  let start = text.length;
  while (text.charAt(start - 1) === '#') start -= 1;
  if (start === text.length || place.hasId) return;
  if (start === 0 || isSpaceOrTab(text.charCodeAt(start - 1))) escapeText(row, start);
}

/**
 * The row of `{`: where it begins an ID brace that §3.1 would read. One that it would only warn about reads as an ID
 * brace too: a block-ID line that has no block to name, and an ID brace before the one that is taken.
 */
function escapeIdBraces(row: WrittenRow, place: Place): void {
  const { text } = row;
  // A block-ID line directly after another block (steps 1 and 2), before further lines: alone, it is the last line too.
  if (place.mayBeIdLine && blockIdLineBrace(text, 0, text.indexOf('\n')) !== null) escapeText(row, 0);
  // The last line is a block-ID line or ends with a line-end ID (steps 4 to 6 and 11): no other `}` stands within it.
  const lineStart = text.lastIndexOf('\n') + 1;
  if (blockIdLineBrace(text, lineStart, text.length) !== null) escapeText(row, lineStart);
  if (!text.endsWith('}')) return;
  for (let i = text.length - 2; i > lineStart && text.charAt(i) !== '}'; i -= 1) {
    if (text.startsWith('{#', i) && isSpaceOrTab(text.charCodeAt(i - 1))) escapeText(row, i);
  }
}

/** The rows of `!`, `<`, `&` and of `[` before a superscript, which the characters after them decide. */
function escapeBeforeNext(row: WrittenRow): void {
  const { text } = row;
  escapeEach(row, '!', (index) => opensLink(row, index + 1));
  // After the `!`, since a backslash before it keeps it from the `<`.
  escapeEach(row, '<', (index) => /[A-Za-z/!?]/.test(text.charAt(index + 1)) && !row.isEscaped(index + 1));
  escapeEach(row, '&', (index) => beginsReference(text, index));
  escapeEach(row, '[', (index) => text.charAt(index + 1) === '^' && row.roleAt(index + 1) === Role.fixed);
}

/** The rows of `(`, `[` and `:` directly after a shortcut or a footnote reference. */
function escapeAfterReferences(row: WrittenRow, place: Place): void {
  const { text } = row;
  for (const { type, start, end } of row.references) {
    const next = text.charAt(end);
    const isAtLineStart = start === 0 ? startsLine(place) : text.charAt(start - 1) === '\n';
    // A link reference definition interrupts no paragraph (CommonMark §4.7), a footnote definition does.
    const beginsDefinition = isAtLineStart && (type === 'footnote' || (type === 'link' && start === 0));
    if (next === '(' || next === '[' || (next === ':' && beginsDefinition)) escapeText(row, end);
  }
}

/** Whether a link begins with the `[` at `index`: a footnote reference is none. */
function opensLink(row: WrittenRow, index: number): boolean {
  if (row.text.charAt(index) !== '[' || row.isText(index)) return false;
  return row.text.charAt(index + 1) !== '^' || row.roleAt(index + 1) !== Role.fixed;
}

/** A run of `*`, `_`, `~`, `=` or `+` of the row: one of a text, or one of the delimiters of constructs. */
interface CharacterRun {
  readonly position: number;
  readonly origdelims: number;
  readonly isText: boolean;
  readonly canOpen: boolean;
  readonly canClose: boolean;
  readonly wordBound: boolean;
}

/**
 * The rows of `*` and `_`, and of the runs of 2 of `~`, `=` and `+`: each character of a run that has a partner in the
 * text with the escapes of its line starts.
 */
function escapeDelimiterRuns(row: WrittenRow): void {
  for (const character of '*_~=+') {
    if (!row.text.includes(character)) continue;
    // Those in the brackets of a link, an image or a footnote reference pair only there.
    const runsByBracket = new Map<number, CharacterRun[]>();
    for (const run of runsOf(row, character)) addTo(runsByBracket, row.bracketAt(run.position), run);
    for (const runs of runsByBracket.values()) escapePartners(row, runs);
  }
}

/** Escape each of `runs` that has a partner among them. */
function escapePartners(row: WrittenRow, runs: readonly CharacterRun[]): void {
  // A run inside a word pairs only with the run directly before or after it (§4.2).
  const freePartner = freePartners(runs, () => true);
  const textPartner = freePartners(runs, ({ position }) => row.isText(position));
  for (const [index, run] of runs.entries()) {
    if (!run.isText) continue;
    const partner = freePartner(run, index);
    const hasPartner = partner !== undefined || pairsWithinWord(row, run, runs[index + 1]) ||
      pairsWithinWord(row, runs[index - 1], run);
    if (!hasPartner) continue;
    escapeRun(row, run.position, run.position + run.origdelims);
    if (partner !== undefined && textPartner(run, index) === undefined) {
      row.partners.set(run.position, { position: partner.position, joins: false });
    }
  }
}

/** Gives a run at its place among `runs` a partner that `isCounted`, if it has one, where neither is inside a word. */
function freePartners(runs: readonly CharacterRun[], isCounted: (run: CharacterRun) => boolean):
  (run: CharacterRun, index: number) => CharacterRun | undefined {
  let firstOpener = runs.length;
  let lastCloser = -1;
  for (const [index, run] of runs.entries()) {
    if (run.wordBound || !isCounted(run)) continue;
    if (run.canOpen) firstOpener = Math.min(firstOpener, index);
    if (run.canClose) lastCloser = index;
  }
  return ({ canOpen, canClose, wordBound }, index) => {
    if (wordBound) return undefined;
    if (canOpen && lastCloser > index) return runs[lastCloser];
    return canClose && firstOpener < index ? runs[firstOpener] : undefined;
  };
}

function escapeRun(row: WrittenRow, start: number, end: number): void {
  for (let i = start; i < end; i += 1) row.escape(i);
}

/** Whether two runs that follow each other pair where one of them stands inside a word. */
function pairsWithinWord(row: WrittenRow, opener: CharacterRun | undefined, closer: CharacterRun | undefined): boolean {
  if (opener === undefined || closer === undefined || !opener.canOpen || !closer.canClose) return false;
  if (!opener.wordBound && !closer.wordBound) return false;
  return canPair(row.text, opener, { wordBound: closer.wordBound, position: closer.position, previous: opener });
}

/**
 * The runs of `character` that can be delimiters. A run of a text beside a character of the same kind that is none
 * would join it: such a run belongs to the construct there, and is escaped at once.
 */
function runsOf(row: WrittenRow, character: string): CharacterRun[] {
  const { text } = row;
  const isEmphasis = character === '*' || character === '_';
  const flanking = character === '=' || character === '+' ? commonMarkFlanking : cjkFriendlyFlanking;
  const runs: CharacterRun[] = [];
  for (let start = text.indexOf(character); start !== -1;) {
    if (row.isEscaped(start)) {
      start = text.indexOf(character, start + 1);
      continue;
    }
    const isText = isRead(row, start);
    let end = start + 1;
    while (text.charAt(end) === character && isRead(row, end) === isText) end += 1;
    const joinsBefore = text.charAt(start - 1) === character && !row.isEscaped(start - 1);
    if (isText && (joinsBefore || text.charAt(end) === character)) {
      escapeRun(row, start, end);
      row.partners.set(start, { position: joinsBefore ? start - 1 : end, joins: true });
    } else if (row.roleAt(start) !== Role.fixed && (isEmphasis || end - start === 2)) {
      // The run of a text directly after that of a construct is escaped, and no part of it.
      const run = scanDelims(text, start, (subject, from) => flanking(subject, from, end));
      runs.push({
        position: start,
        origdelims: end - start,
        isText,
        canOpen: run.canOpen || holdsRole(row, start, end, Role.opener),
        canClose: run.canClose || holdsRole(row, start, end, Role.closer),
        wordBound: run.wordBound,
      });
    }
    start = text.indexOf(character, end);
  }
  return runs;
}

function holdsRole(row: WrittenRow, start: number, end: number, role: Role): boolean {
  for (let i = start; i < end; i += 1) {
    if (row.roleAt(i) === role) return true;
  }
  return false;
}

/** Whether the reader reads the character at `index` as one of a text. */
function isRead(row: WrittenRow, index: number): boolean {
  return row.isText(index) || row.roleAt(index) === Role.address;
}

const reTaskMarker = /^\[[ xX]\](?:[ \t\n]|$)/;

/** The row of `[`, where it begins a task list marker or an alert marker. */
function escapeMarkerBox(row: WrittenRow, { marker }: Place): void {
  if (marker === null) return;
  const { text } = row;
  const newline = text.indexOf('\n');
  const line = newline === -1 ? text : text.slice(0, newline);
  if ((marker === 'task' ? reTaskMarker : reAlertMarker).test(line)) escapeText(row, 0);
}

/** The rows of `[` and `]`, but for the markers. */
function escapeBrackets(row: WrittenRow, definitionKeys: ReadonlySet<string>): void {
  const { text } = row;
  if (!text.includes('[') && !text.includes(']')) return;
  /** The open brackets, and whether each holds a pair of brackets, so that its text is no label. */
  const open: { readonly at: number; holdsPair: boolean }[] = [];
  const isReference = (at: number, close: number, holdsPair: boolean): boolean => {
    if (text.charAt(close + 1) === '(' || text.charAt(close + 1) === '[') return true;
    if (text.charAt(at + 1) === '^') return true;
    if (holdsPair || close - at > MAX_LABEL_LENGTH) return false;
    return definitionKeys.has(normalizeLabel(row.source(at + 1, close, ']')));
  };
  for (let i = 0; i < text.length; i += 1) {
    const character = text.charAt(i);
    if ((character !== '[' && character !== ']') || !row.isText(i) || row.isEscaped(i)) continue;
    if (row.bracketAt(i) !== 0) {
      row.escape(i);
    } else if (character === '[') {
      open.push({ at: i, holdsPair: false });
    } else {
      // Once a `[` is escaped, the `]` balances the one before it.
      for (let opener = open.pop(); opener !== undefined; opener = open.pop()) {
        if (!isReference(opener.at, i, opener.holdsPair)) {
          const outer = open.at(-1);
          if (outer !== undefined) outer.holdsPair = true;
          break;
        }
        row.escape(opener.at);
      }
    }
  }
}

/**
 * The row of `[` where it would begin a link reference definition, which interrupts no paragraph (CommonMark §4.7): its
 * `]` stands in a code span or another construct. The escapes of the brackets in the label count.
 */
function escapeDefinition(row: WrittenRow, { hasId }: Place): void {
  if (!row.text.startsWith('[')) return;
  const source = row.source(0, row.text.length, '\n') + (hasId ? ' {#' : '');
  const reader = new InlineParser(syntax, new Reading(source, limitsOf()));
  if (reader.parseReference(source, 0) !== null) escapeText(row, 0);
}

/**
 * The row of `` ` ``: each backtick of a run when a run of the same length follows in the written text, or when the run
 * would join a code span. An escaped run is runs of one backtick there.
 */
function escapeBackticks(row: WrittenRow): void {
  const { text } = row;
  if (!text.includes('`')) return;
  const following = new Set<number>();
  /** The start of the run after the cursor, and its length. */
  let next = -1;
  let nextLength = 0;
  for (let end = text.length; end > 0;) {
    if (text.charAt(end - 1) !== '`') {
      end -= 1;
      continue;
    }
    const isText = row.isText(end - 1);
    let start = end - 1;
    while (text.charAt(start - 1) === '`' && row.isText(start - 1) === isText) start -= 1;
    if (isText) {
      const joins = text.charAt(end) === '`' || text.charAt(start - 1) === '`';
      // The escape of a line start leaves a run that opens with one backtick less, and still closes with all of them.
      const first = row.isEscaped(start) ? start + 1 : start;
      const opens = first < end && (joins || following.has(end - first));
      if (opens) escapeRun(row, first, end);
      // Between escapes, each backtick is a run of its own that can close; the last one joins a code span after it.
      if (opens) following.add(next === end ? 1 + nextLength : 1);
      else following.add(end - start);
    } else {
      following.add(end - start);
    }
    next = start;
    nextLength = end - start;
    end = start;
  }
}

function isLetterOrDigit(codePoint: number): boolean {
  return isLetter(codePoint) || (codePoint >= 48 && codePoint <= 57);
}

/**
 * The rows of a single `^` or `~`: one that §4.3 would read as an opening marker, since the run that its scan stops at
 * is a marker too; a `~` between two letters or digits; and a `^` first in an image's `alt`, where `![^` begins no
 * image. A run beside a marker would join it.
 */
function escapeMarkers(row: WrittenRow, marker: '^' | '~'): void {
  const { text } = row;
  if (!text.includes(marker)) return;
  const isMarker = (index: number): boolean => text.charAt(index) === marker && !row.isEscaped(index);
  /** The length of the run that a scan from the cursor stops at, or 0 when it stops at a space or a line ending. */
  let stopsAt = 0;
  for (let i = text.length - 1; i >= 0; i -= 1) {
    const character = text.charAt(i);
    if (row.isEscaped(i)) continue;
    // A `\` of the text before a space is written alone, and so escapes it for the scan (§4.3 step 3).
    const isEscapedSpace = character === ' ' && text.charAt(i - 1) === '\\' && row.isText(i - 1);
    if ((character === ' ' && !isEscapedSpace) || character === '\t' || character === '\n') stopsAt = 0;
    if (character !== marker) continue;
    const isText = row.isText(i);
    let start = i;
    while (isMarker(start - 1) && row.isText(start - 1) === isText) start -= 1;
    const length = i + 1 - start;
    const joins = isMarker(start - 1) || isMarker(i + 1);
    const opens = length === 1 && stopsAt === 1 &&
      !(marker === '^' && text.charAt(i - 1) === '[' && !row.isEscaped(i - 1));
    const standsInWord = marker === '~' && length === 1 && isLetterOrDigit(characterBefore(text, i)) &&
      isLetterOrDigit(characterAt(text, i + 1));
    const refusesImage = marker === '^' && text.startsWith('![', start - 2) && row.roleAt(start - 2) === Role.fixed;
    if (isText && refusesImage) row.escape(start);
    if (isText && (joins || opens || standsInWord)) escapeRun(row, start, i + 1);
    else stopsAt = length;
    i = start;
  }
}

/** The row of `$`: each `$` of a run that would begin an inline formula or would join one (§4.4 "Canonical form"). */
function escapeDollars(row: WrittenRow): void {
  const { text } = row;
  if (!text.includes('$')) return;
  /** The next `$` and the next two `$` that a scan from the cursor finds on its line before a backtick, or -1. */
  let single = -1;
  let double = -1;
  for (let i = text.length - 1; i >= 0; i -= 1) {
    if (row.isEscaped(i)) continue;
    const character = text.charAt(i);
    if (character === '\n' || character === '`') {
      single = -1;
      double = -1;
    }
    if (character !== '$') continue;
    const isText = row.isText(i);
    let start = i;
    while (text.charAt(start - 1) === '$' && !row.isEscaped(start - 1) && row.isText(start - 1) === isText) start -= 1;
    if (isText && (single === i + 1 || beginsFormula(row, start, i + 1, single, double))) {
      escapeRun(row, start, i + 1);
    } else {
      for (let j = i; j >= start; j -= 1) {
        if (single === j + 1) double = j;
        single = j;
      }
    }
    i = start;
  }
}

/** Whether the run of `$` [start, end) would begin a formula that ends at the next `$`, or at the next two. */
function beginsFormula(row: WrittenRow, start: number, end: number, single: number, double: number): boolean {
  const { text } = row;
  if (end - start === 2) {
    return double !== -1 && row.runEnd(double) === double + 2 && trimmedFormula(text, end, double) !== '';
  }
  if (end - start > 2) return false;
  if (text.charAt(end) === '`' && !row.isEscaped(end)) return standsBeforeDollar(row, end);
  return single !== -1 && !isSpaceOrTab(text.charCodeAt(end)) && !isSpaceOrTab(text.charCodeAt(single - 1)) &&
    !/[0-9]/.test(text.charAt(single + 1));
}

/** Whether a code span starts at `start` and a `$` follows it directly (§4.4 step 9). */
function standsBeforeDollar(row: WrittenRow, start: number): boolean {
  if (row.isText(start)) return false;
  const { text } = row;
  let end = row.runEnd(start);
  const length = end - start;
  // The span has its closing run: the first of the same length.
  let closer = start;
  do {
    closer = text.indexOf('`', end);
    end = row.runEnd(closer);
  } while (end - closer !== length);
  return text.charAt(end) === '$' && !row.isEscaped(end);
}

/** The row of `$` for a paragraph that would read as a math block (§3.7 steps 6 to 8). */
function escapeMathBlock(row: WrittenRow): void {
  const { text } = row;
  if (!text.startsWith('$$') || !row.isText(0) || !row.isText(1) || row.isEscaped(0) || row.runEnd(0) !== 2) return;
  for (let i = 2; i < text.length; i += 1) {
    if (text.charAt(i) !== '$' || row.isEscaped(i)) continue;
    const end = row.runEnd(i);
    if (end - i > 1) {
      if (end - i === 2 && end === text.length && trimmedFormula(text, 2, i) !== '') escapeRun(row, 0, 2);
      return;
    }
  }
}

/**
 * The row of `<` where it begins an autolink: one of an e-mail address, since a URI begins with a letter. An address
 * that stands bare in it is what the `<` is escaped for.
 */
function escapeEmailAutolinks(row: WrittenRow): void {
  const { text } = row;
  escapeEach(row, '<', (index) => {
    reEmailAutolink.lastIndex = index;
    const match = reEmailAutolink.exec(text);
    if (match === null || row.firstEscape(index, index + match[0].length) !== -1) return false;
    row.partners.set(index, { position: text.indexOf('@', index), joins: false });
    return true;
  });
}

/**
 * A block quote, a fence, a heading, a definition marker or a list that begins directly after a line of a paragraph: a
 * list does so only with a first item that is not empty and has the number 1 (CommonMark §5.2 and §5.3).
 */
const reInterruption =
  /^(?:>|:::|~~~|```+[^`]*$|(?:#{1,6}|:)(?:[ \t]|$)|(?:[-+*]|0{0,8}1[.)])[ \t]+[^ \t])/;

/** Whether `line`, directly after a line of a paragraph, begins a block or underlines the lines before it. */
function interruptsParagraph(line: string): boolean {
  const htmlCondition = htmlStartCondition(line);
  return (htmlCondition > 0 && htmlCondition < 7) || // CommonMark §4.6: condition 7 interrupts no paragraph
    reInterruption.test(line) || reThematicBreak.test(line) || reSetextUnderline.test(line) ||
    scanFootnoteDefinition(line, 0) !== null;
}

/**
 * What the lines call for as they are written: the row of `|`, `:` and `-`, for a line that could be the delimiter row
 * of a table whose header is the line before; and the 4 spaces of a line on which a block would begin though its first
 * character is no text (§6.1 rule 2).
 */
export function settleLines(row: WrittenRow, { before, lineAbove, hasId }: Place): void {
  const { text } = row;
  let above = lineAbove;
  forEachLine(text, (start, end) => {
    const lead = start === 0 ? before : '';
    const line = text.slice(start, end);
    const source = row.source(start, end, '\n');
    const endsWithId = hasId && end === text.length;
    const beginsTable = above !== null && source === line && !endsWithId && isDelimiterRow(lead + line, above);
    const followsLine = start > 0 || lineAbove !== null;
    if (beginsTable && row.isText(start)) {
      row.escape(start + Math.max(0, line.indexOf('|')));
    } else if (followsLine && !row.isText(start) && (beginsTable || interruptsParagraph(lead + source))) {
      row.indent(start);
    }
    above = lead + (beginsTable ? row.source(start, end, '\n') : source);
  });
}

/**
 * The lines of a link reference definition: a further line of its label on which another block would begin, or which
 * would underline the lines before it, starts with 4 spaces (§6.1 rule 10).
 */
export function settleDefinition(source: string): string {
  const lines = source.split('\n');
  const isIndented = (line: string, index: number): boolean =>
    index > 0 && (interruptsParagraph(line) || isDelimiterRow(line, lines[index - 1]!));
  return lines.map((line, index) => isIndented(line, index) ? INDENTATION + line : line).join('\n');
}

/** Whether `line` is the delimiter row of a table whose header is the line `above` (GFM §4.10). */
function isDelimiterRow(line: string, above: string): boolean {
  return scanTableStart(line + '\n', 0) && cellCount(above) === cellCount(line);
}

function cellCount(line: string): number | undefined {
  return rowFromString(line + '\n')?.cells.length;
}
