// Superscript and subscript (spec §4.3).
//
// A run of 1 `^` or `~` is a marker. It opens a superscript or a subscript when the next run of its character is a
// marker too, with no unescaped space, tab or line ending between them. What stands between them is literal text but
// for its escapes. A run that stays text warns nothing.
//
// The scan from a marker stops at the next run of its character. One that finds no closing marker answers for the later
// markers of its stretch: it passed each of them as escaped, by a backslash that another inline took, such as an
// extended autolink, so that the scan from there would read the same characters in the same way to the same end. No
// stretch is scanned twice for one marker then, and the scans of a text cost work linear in it.

import type { InlineSpecialCharacter } from '../extensions.ts';
import { ESCAPABLE } from '../common.ts';
import type { InlineParser } from '../inlines.ts';

const C_TAB = 9;
const C_NEWLINE = 10;
const C_SPACE = 32;
const C_OPEN_BRACKET = 91;
const C_BACKSLASH = 92;

const reEscaped = new RegExp('^(?:' + ESCAPABLE + '| )');

/** A backslash and the ASCII punctuation character or space that it escapes. */
const reEscape = new RegExp('\\\\(' + ESCAPABLE + '| )', 'g');

/** Whether the character before the cursor is an unescaped `[`: an escaped one is a text that starts at its backslash. */
function followsOpenBracket(parser: InlineParser): boolean {
  const before = parser.pos - 1;
  return parser.subject.charCodeAt(before) === C_OPEN_BRACKET && parser.root.last!.start === before;
}

/** Steps 3 to 8, at a marker. */
function parseMarker(parser: InlineParser, type: 'superscript' | 'subscript'): boolean {
  const subject = parser.subject;
  const start = parser.pos;
  const marker = subject.charCodeAt(start);
  if (start < parser.unclosedScans[type]) return parser.parseLiteral(1);
  // 3. and 4.
  let end = start + 1;
  for (; end < subject.length; end += 1) {
    const code = subject.charCodeAt(end);
    if (code === C_BACKSLASH && reEscaped.test(subject.charAt(end + 1))) end += 1;
    else if (code === marker || code === C_SPACE || code === C_TAB || code === C_NEWLINE) break;
  }
  // 5. and 6. The characters between the runs are never none (step 7): two runs side by side are one.
  if (subject.charCodeAt(end) !== marker || subject.charCodeAt(end + 1) === marker) {
    parser.unclosedScans[type] = end;
    return parser.parseLiteral(1);
  }
  // 8.
  const value = subject.slice(start + 1, end).replace(reEscape, '$1');
  parser.pos = end + 1;
  parser.appendNode({ type, value }, start, parser.pos);
  return true;
}

function parseCarets(parser: InlineParser): boolean {
  // 1. and 2.
  const length = parser.runLength(parser.pos);
  if (length !== 1 || followsOpenBracket(parser)) return parser.parseLiteral(length);
  return parseMarker(parser, 'superscript');
}

export const superscriptCharacter: InlineSpecialCharacter = { character: '^', parse: parseCarets };

/** A run of 1 `~`, which `~`'s special character hands over (spec §4.1 step 1). */
export function parseSubscript(parser: InlineParser): boolean {
  return parseMarker(parser, 'subscript');
}
