// Inline math (spec §4.4).
//
// An inline formula is literal text between two `$` on one line, or a code span with a `$` directly before and after
// it. A `$` that stays text warns nothing.
//
// The scan from a `$` stops at the next `$` or backtick, and a code span that no `$` follows is read a second time as
// a code span, so that the scans of a text cost work linear in it.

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

function isDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

function parseDollars(parser: InlineParser): boolean {
  const subject = parser.subject;
  const start = parser.pos;
  // 1.
  const length = parser.runLength(start);
  if (length > 1) return parser.parseLiteral(length);
  // 2.
  const contentStart = start + 1;
  const first = subject.charCodeAt(contentStart);
  if (first === C_BACKTICK) return parseCodeForm(parser);
  // 3.
  if (contentStart === subject.length || isSpaceOrTab(first) || first === C_NEWLINE) return parser.parseLiteral(1);
  // 4. and 5.
  let end = contentStart;
  for (; end < subject.length; end += 1) {
    const code = subject.charCodeAt(end);
    if (code === C_BACKSLASH && subject.charCodeAt(end + 1) !== C_NEWLINE) end += 1;
    else if (code === C_NEWLINE || code === C_BACKTICK || code === C_DOLLAR) break;
  }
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

export const inlineMathCharacter: InlineSpecialCharacter = { character: '$', parse: parseDollars };
