import { parseMOpen } from '../resources.ts';
import type { InlineWork } from './work.ts';
import type { InlineText } from './text.ts';
import { asciiAlnum, characterClass, codePointAt, codePointBefore, isUnicodeWhitespace } from './unicode.ts';

/**
 * ASCII characters that can begin an inline construct or close an open frame.
 * The scanner consumes ordinary text in bulk and the writer uses the same set
 * to decide where to probe for constructs.
 */
export const inlineStartCharacters = '\\`$![<&*_~+-=^h';
const INLINE_SIGNIFICANT = (() => {
  const table = new Uint8Array(128);
  for (const ch of inlineStartCharacters) table[ch.charCodeAt(0)] = 1;
  return table;
})();
export function isInlineStart(code: number): boolean {
  return code < 0x80 && INLINE_SIGNIFICANT[code] === 1;
}

/** An h inside ordinary prose needs no dispatch. At a piece boundary the writer
 * leaves it to the reader, which can see the rest of the scheme. */
export function mayBeginInline(text: InlineText, position: number, end: number, code: number): boolean {
  return isInlineStart(code) && (code !== 0x68 || position + 1 === end || text.charCodeAt(position + 1) === 0x74);
}

export function ordinaryEnd(text: InlineText, start: number, end: number, stopAtClose = false): number {
  let p = start;
  while (p < end) {
    const code = text.charCodeAt(p);
    if (mayBeginInline(text, p, end, code) || stopAtClose && code === 0x5d) break;
    p++;
  }
  return p;
}

export function at(text: InlineText, start: number, end: number, value: string): boolean {
  return start >= 0 && start + value.length <= end && text.startsWith(value, start);
}
function trailing(code: number): boolean {
  return code === 0x3f || code === 0x21 || code === 0x2e || code === 0x2c || code === 0x3a || code === 0x2a || code === 0x5f || code === 0x7e;
}

/**
 * The escape that writes a delimiter run as literal text (§10.8, leftmost effective character): `_` is a word
 * character, so escaping the leftmost underscore suffices; `*` and `~` are punctuation, so `**` and `~~` need both.
 */
export function literalDelimiterEscape(delimiter: string): string {
  const first = delimiter[0]!;
  return delimiter === '**' || delimiter === '~~' ? `\\${first}\\${first}` : `\\${first}${delimiter.slice(1)}`;
}

/** The lexical email candidate. Validation additionally checks its alphabet and domain. */
function emailAutolinkCandidate(value: string): boolean {
  const at = value.indexOf('@');
  return at > 0 && value.indexOf('.', at + 2) > at + 1;
}

export function isEmailAutolink(value: string, work: InlineWork): boolean {
  if (!emailAutolinkCandidate(value)) return false;
  const a = value.indexOf('@');
  const dot = value.lastIndexOf('.');
  if (a <= 0 || a !== value.lastIndexOf('@') || dot <= a + 1 || value.length - dot - 1 < 2) return false;
  for (let i = 0; i < value.length; i += 1) {
    work.step();
    const c = value.charCodeAt(i);
    if (c === 0x40 || c === 0x2e || c === 0x2d || (i < a && (c === 0x5f || c === 0x25 || c === 0x2b))) continue;
    if (!asciiAlnum(c)) return false;
  }
  return true;
}

export type RawOpener = '<i>' | '<b>' | '<m';

/** Length of one raw wrapper marker, positive for an opener and negative for a closer. */
export function rawTagLength(text: InlineText, cursor: number, end: number, opener: RawOpener, closer: string, work: InlineWork, tableCell = false): number {
  if (at(text, cursor, end, opener)) {
    if (opener !== '<m') return opener.length;
    const tag = parseMOpen(text, cursor, end, work, tableCell);
    return tag?.status === 'ok' ? tag.end - cursor : 0;
  }
  return at(text, cursor, end, closer) ? -closer.length : 0;
}

export function startsInlineMath(text: InlineText, start: number, end: number): boolean {
  return at(text, start, end, '$`');
}

export function urlSchemeLength(text: InlineText, start: number, end: number): number {
  return at(text, start, end, 'https://') ? 8 : at(text, start, end, 'http://') ? 7 : 0;
}

/** Tail punctuation is shared by every scheme that reaches this boundary,
 * including a boundary imposed by a cell. `from` is the first unit examined. */
export function urlPunctuation(text: InlineText, end: number, work: InlineWork) {
  let stop = end;
  while (trailing(text.charCodeAt(stop - 1))) stop--;
  let parens = stop;
  while (text.charCodeAt(parens - 1) === 0x29) parens--;
  let from = parens - 1;
  let entity = parens;
  if (text.charCodeAt(from) === 0x3b) {
    from--;
    while (asciiAlnum(text.charCodeAt(from))) from--;
    if (text.charCodeAt(from) === 0x26 && from + 1 < parens - 1) entity = from;
  }
  work.step(end - from);
  return { stop, parens, entity, from };
}

export function emphasisTag(text: InlineText, atIndex: number, end: number): '<i>' | '<b>' | null {
  if (at(text, atIndex, end, '<i>')) return '<i>';
  if (at(text, atIndex, end, '<b>')) return '<b>';
  return null;
}

export function delimiterAt(text: InlineText, start: number, end: number): string | null {
  if (start >= end) return null;
  const code = text.charCodeAt(start);
  const paired = start + 1 < end && text.charCodeAt(start + 1) === code;
  switch (code) {
    case 0x2a: return paired ? '**' : '*';
    case 0x5f: return paired ? '__' : '_';
    case 0x7e: return paired ? '~~' : null;
    case 0x2b: return paired ? '++' : null;
    case 0x3d: return paired ? '==' : null;
    case 0x2d: return paired && text.charCodeAt(start - 1) !== 0x2d && text.charCodeAt(start + 2) !== 0x2d ? '--' : null;
    default: return null;
  }
}
export function canOpen(text: InlineText, start: number, d: string, sliceStart: number, end: number): boolean {
  return openingFlanks(codePointBefore(text, start, sliceStart), codePointAt(text, start + d.length, end));
}
export function openingFlanks(before: number, after: number): boolean {
  return characterClass(before) !== 'W' && characterClass(after) !== 'S';
}
export function closingFlanks(before: number, after: number): boolean {
  return characterClass(before) !== 'S' && characterClass(after) !== 'W';
}
export function canClose(text: InlineText, start: number, d: string, sliceStart: number, end: number): boolean {
  return closingFlanks(codePointBefore(text, start, sliceStart), codePointAt(text, start + d.length, end));
}
export function escapable(c: number): boolean { return c >= 0x21 && c <= 0x7e && !asciiAlnum(c); }

export function footnoteEnd(text: InlineText, start: number, end: number, work: InlineWork): number {
  if (!at(text, start, end, '[^')) return -1;
  let cursor = start + 2;
  while (cursor < end) {
    work.step();
    const code = text.charCodeAt(cursor);
    if (asciiAlnum(code) || code === 0x5f || code === 0x2d) cursor += 1;
    else break;
  }
  return cursor > start + 2 && cursor < end && text.charCodeAt(cursor) === 0x5d ? cursor + 1 : -1;
}
