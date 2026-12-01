import type { Autolink } from '../../ast.ts';
import { parseMOpen } from '../resources.ts';
import type { InlineWork } from './work.ts';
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

export function at(text: string, start: number, end: number, value: string): boolean {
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

/**
 * URL / email autolink domains, shared verbatim with the inline scanner
 * (`bracketAutolink`, `bareUrlEnd`) so an atomic-token boundary decision can
 * never diverge from what the scanner would actually recognise.
 */
export function isUrlAutolink(value: string, work: InlineWork): boolean {
  const n = urlSchemeLength(value, 0, value.length);
  if (!n || value.length <= n) return false;
  for (let i = n; i < value.length; i += 1) {
    work.step();
    const cp = value.codePointAt(i)!;
    if (isUnicodeWhitespace(cp) || cp === 0x3c || cp === 0x3e) return false;
    if (cp > 0xffff) i += 1;
  }
  return true;
}

/** The lexical email candidate. Validation additionally checks its alphabet and domain. */
export function emailAutolinkCandidate(value: string): boolean {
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
export function rawTagLength(text: string, cursor: number, end: number, opener: RawOpener, closer: string, work: InlineWork): number {
  if (at(text, cursor, end, opener)) {
    if (opener !== '<m') return opener.length;
    const tag = parseMOpen(text, cursor, end, work);
    return tag?.status === 'ok' ? tag.end - cursor : 0;
  }
  return at(text, cursor, end, closer) ? -closer.length : 0;
}

export function startsInlineMath(text: string, start: number, end: number): boolean {
  return at(text, start, end, '$`');
}

export function urlSchemeLength(text: string, start: number, end: number): number {
  return at(text, start, end, 'https://') ? 8 : at(text, start, end, 'http://') ? 7 : 0;
}

/** Exclusive end of a bare `http(s)://…` autolink, or `start`. Caller enforces the left boundary. */
export function bareUrlEnd(text: string, start: number, end: number, work: InlineWork): number {
  const scheme = urlSchemeLength(text, start, end);
  if (scheme === 0) return start;
  let excess = 0;
  let stop = start + scheme;
  while (stop < end) {
    work.step();
    const cp = text.codePointAt(stop)!;
    if (isUnicodeWhitespace(cp) || cp === 0x3c || cp === 0x3e) break;
    if (cp === 0x28) excess -= 1;
    if (cp === 0x29) excess += 1;
    stop += cp > 0xffff ? 2 : 1;
  }
  let urlEnd = stop;
  while (urlEnd > start + scheme && trailing(text.charCodeAt(urlEnd - 1))) urlEnd -= 1;
  while (excess > 0 && text.charCodeAt(urlEnd - 1) === 0x29) { urlEnd -= 1; excess -= 1; }
  if (text.charCodeAt(urlEnd - 1) === 0x3b) {
    let amp = urlEnd - 2;
    while (amp >= start && asciiAlnum(text.charCodeAt(amp))) amp -= 1;
    work.step(urlEnd - 2 - amp);
    if (text.charCodeAt(amp) === 0x26 && amp + 1 < urlEnd - 1) urlEnd = amp;
  }
  work.step(stop - urlEnd);
  return urlEnd > start + scheme ? urlEnd : start;
}

export function emphasisTag(text: string, atIndex: number, end: number): '<i>' | '<b>' | null {
  if (at(text, atIndex, end, '<i>')) return '<i>';
  if (at(text, atIndex, end, '<b>')) return '<b>';
  return null;
}

/** The autolink `<…>` whose `>` is at `close`, if it is one (§13.2). */
export function bracketAutolink(text: string, start: number, close: number, work: InlineWork): Pick<Autolink, 'kind' | 'value'> | null {
  work.step(close - start);
  const value = text.slice(start + 1, close);
  if (isUrlAutolink(value, work)) return { kind: 'url', value };
  if (isEmailAutolink(value, work)) return { kind: 'email', value };
  return null;
}

export function atomic(text: string, start: number, end: number, code: number, work: InlineWork): { value: string; end: number } | null {
  if (characterClass(codePointAt(text, start + 1, end)) === 'S') return null;
  let cursor = start + 1;
  while (cursor < end && text.charCodeAt(cursor) !== code) {
    work.step();
    const cp = codePointAt(text, cursor, end); if (isUnicodeWhitespace(cp)) return null; cursor += cp > 0xffff ? 2 : 1;
  }
  return cursor > start + 1 && cursor < end ? { value: text.slice(start + 1, cursor), end: cursor + 1 } : null;
}

export function delimiterAt(text: string, start: number, end: number): string | null {
  if (start >= end) return null;
  const c = text[start]!;
  if (c !== '*' && c !== '_' && c !== '~' && c !== '-' && c !== '+' && c !== '=') return null;
  if (start + 1 < end && text[start + 1] === c) {
    if (c === '-' && (text[start - 1] === '-' || text[start + 2] === '-')) return null;
    return c + c;
  }
  return c === '*' || c === '_' ? c : null;
}
export function canOpen(text: string, start: number, d: string, sliceStart: number, end: number): boolean {
  return characterClass(codePointAt(text, start + d.length, end)) !== 'S' &&
    characterClass(codePointBefore(text, start, sliceStart)) !== 'W';
}
export function closingFlanks(before: number, after: number): boolean {
  return characterClass(before) !== 'S' && characterClass(after) !== 'W';
}
export function canClose(text: string, start: number, d: string, sliceStart: number, end: number): boolean {
  return closingFlanks(codePointBefore(text, start, sliceStart), codePointAt(text, start + d.length, end));
}
export function escapable(c: number): boolean { return c >= 0x21 && c <= 0x7e && !asciiAlnum(c); }

export function footnoteEnd(text: string, start: number, end: number, work: InlineWork): number {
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
