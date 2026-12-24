// Inline math (spec §4.4).
//
// An inline formula is literal text between two `$` or two `$$` on one line, or a code span with a `$` directly before
// and after it. A `$` that stays text warns nothing.
//
// The scan from a `$` stops at the next `$` or backtick, the scan from a `$$` at the next run of two or more, and a
// code span that no `$` follows is read a second time as a code span, so that the scans of a text cost work linear in
// it: each kind of scan passes a character once.

import type { InlineSpecialCharacter } from '../extensions.ts';
import type { InlineParser } from '../inlines.ts';

const C_TAB = 9;
const C_NEWLINE = 10;
const C_SPACE = 32;
const C_DOLLAR = 36;
const C_BACKSLASH = 92;
const C_BACKTICK = 96;

function isSpaceOrTab(code: number): boolean {
  return code === C_SPACE || code === C_TAB;
}

function isBlank(code: number): boolean {
  return isSpaceOrTab(code) || code === C_NEWLINE;
}

function isDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

/**
 * The end of a scan for a closing `$` or `$$` (steps 4, 5 and 11): from `start` to the next run of `$` of at least
 * `shortest` characters, or to the first character of `stops` or the end of `text` before it, or past that end after a
 * last backslash. A backslash and the character after it are passed together, unless that character is a line ending.
 */
export function scanFormula(text: string, start: number, shortest: 1 | 2, stops: string): number {
  let end = start;
  for (; end < text.length; end += 1) {
    const code = text.charCodeAt(end);
    if (code === C_BACKSLASH && text.charCodeAt(end + 1) !== C_NEWLINE) end += 1;
    else if (code === C_DOLLAR && (shortest === 1 || text.charCodeAt(end + 1) === C_DOLLAR)) break;
    else if (stops.includes(text[end]!)) break;
  }
  return end;
}

/** Whether a run of exactly two `$` stands at `start`, where no `$` stands before. */
export function isDoubleDollar(text: string, start: number): boolean {
  return text.startsWith('$$', start) && text.charCodeAt(start + 2) !== C_DOLLAR;
}

/** The text from `start` to `end` without the spaces, tabs and line endings at its edges. */
export function trimmedFormula(text: string, start: number, end: number): string {
  while (start < end && isBlank(text.charCodeAt(start))) start += 1;
  while (end > start && isBlank(text.charCodeAt(end - 1))) end -= 1;
  return text.slice(start, end);
}

function parseDollars(parser: InlineParser): boolean {
  const subject = parser.subject;
  const start = parser.pos;
  // 1.
  const length = parser.runLength(start);
  if (length === 2) return parseDoubleForm(parser);
  if (length > 2) return parser.parseLiteral(length);
  // 2.
  const contentStart = start + 1;
  const first = subject.charCodeAt(contentStart);
  if (first === C_BACKTICK) return parseCodeForm(parser);
  // 3.
  if (contentStart === subject.length || isSpaceOrTab(first) || first === C_NEWLINE) return parser.parseLiteral(1);
  // 4. and 5.
  const end = scanFormula(subject, contentStart, 1, '\n`');
  // 6. and 7.
  if (
    subject.charCodeAt(end) !== C_DOLLAR || isSpaceOrTab(subject.charCodeAt(end - 1)) ||
    isDigit(subject.charCodeAt(end + 1))
  ) {
    return parser.parseLiteral(1);
  }
  // 8.
  parser.pos = end + 1;
  parser.appendNode({ type: 'inlineMath', value: subject.slice(contentStart, end) }, start, parser.pos);
  return true;
}

/** Steps 9 and 10, at a `$` before a backtick. */
function parseCodeForm(parser: InlineParser): boolean {
  const start = parser.pos;
  // 9.
  const span = parser.scanCodeSpan(start + 1);
  if (span === null || parser.subject.charCodeAt(span.end) !== C_DOLLAR) return parser.parseLiteral(1);
  // 10.
  parser.pos = span.end + 1;
  parser.appendNode({ type: 'inlineMath', value: span.contents }, start, parser.pos);
  return true;
}

/** Steps 11 to 13, at a run of two `$`. */
function parseDoubleForm(parser: InlineParser): boolean {
  const start = parser.pos;
  // 11.
  const end = scanFormula(parser.subject, start + 2, 2, '\n`');
  // 12.
  const value = trimmedFormula(parser.subject, start + 2, end);
  if (!isDoubleDollar(parser.subject, end) || value === '') return parser.parseLiteral(2);
  // 13.
  parser.pos = end + 2;
  parser.appendNode({ type: 'inlineMath', value }, start, parser.pos);
  return true;
}

export const inlineMathCharacter: InlineSpecialCharacter = { character: '$', parse: parseDollars };
