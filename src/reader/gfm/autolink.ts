// The extended autolinks, after cmark-gfm 0.29.0.gfm.14, extensions/autolink.c.
//
// Copyright (c) 2014, John MacFarlane. BSD-2-Clause; the full notice stands in THIRD_PARTY_NOTICES.md.
//
// `www.` links and `http://`, `https://`, `ftp://` links start at the inline special characters `w` and `:`
// (`autolink.c:281`). E-mail links form in postprocessing, on the joined texts outside links (`autolink.c:465`, spec
// §1.5 step 1), from no `@` that the source escapes (spec §4.7). cmark-gfm scans bytes; this port scans UTF-16 code
// units and decides at a character of more than one byte as cmark-gfm does at its first byte. A host character is
// neither whitespace nor punctuation as cmark-gfm defines them, with the categories of Unicode 18.0.0 (spec §2.4). The
// source positions of the e-mail links of a text come from one forward walk over the text's segments, as cmark-gfm goes
// on in the rest of the text after each link it splits off, so that they cost work linear in the text. Beside a `==` or
// `++` run, spec §4.2 says where a `www.` link may start, and where it and a `://` link end.

import type { Document, Inline, Link, Text } from '../../ast.ts';
import type { InlineSpecialCharacter, Postprocess } from '../extensions.ts';
import { appendPiece, type InlineParser } from '../inlines.ts';
import { joinAdjacentTexts } from '../postprocess.ts';
import type { Reading, TextSegment } from '../reading.ts';
import { isCmarkGfmPunctuation, isUnicodeWhitespace } from '../unicode.ts';
import { inlineContents, inlinesIn } from '../walk.ts';

const C_AMPERSAND = 38;
const C_OPEN_PAREN = 40;
const C_CLOSE_PAREN = 41;
const C_HYPHEN = 45;
const C_PERIOD = 46;
const C_SLASH = 47;
const C_COLON = 58;
const C_LESSTHAN = 60;
const C_AT = 64;
const C_BACKSLASH = 92;
const C_UNDERSCORE = 95;

/** cmark's `cmark_isspace`: space, tab, line feed or carriage return (`cmark_ctype.c`). */
function isSpace(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13;
}

function isAsciiAlpha(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isAsciiAlphanumeric(code: number): boolean {
  return isAsciiAlpha(code) || (code >= 48 && code <= 57);
}

/** `is_valid_hostchar`: not whitespace and not punctuation, as cmark-gfm defines punctuation. */
function isValidHostchar(text: string, offset: number): boolean {
  const codePoint = text.codePointAt(offset);
  return codePoint !== undefined && !isUnicodeWhitespace(codePoint) && !isCmarkGfmPunctuation(codePoint);
}

/** ASCII letters of `text` from `start` equal `lower`, ignoring their case. */
function startsWithIgnoringAsciiCase(text: string, start: number, lower: string): boolean {
  for (let i = 0; i < lower.length; i += 1) {
    const code = text.charCodeAt(start + i);
    const folded = code >= 65 && code <= 90 ? code + 32 : code;
    if (folded !== lower.charCodeAt(i)) return false;
  }
  return true;
}

/** `sd_autolink_issafe`: the link starts with a scheme cmark-gfm links, followed by a host character. */
function isSafe(text: string, start: number): boolean {
  for (const scheme of ['http://', 'https://', 'ftp://']) {
    if (text.length - start > scheme.length && startsWithIgnoringAsciiCase(text, start, scheme)) {
      return isValidHostchar(text, start + scheme.length);
    }
  }
  return false;
}

/**
 * `autolink_delim`: where a link from `start` that runs `linkEnd` characters really ends, as a length. Two checks of
 * cmark-gfm never apply and are left out: no link holds a `<`, because each stops before one, and none trims to
 * nothing, because each starts at a character that is never trimmed (the `w` of `www.`, the `:` before a host
 * character, or the `@` of an e-mail address), so the result is never 0.
 *
 * A run of exactly 2 `=` or 2 `+` at the end goes too when its character is one of `openRuns`, those with an open run
 * before the link (spec §4.2 steps 1 and 2).
 */
function autolinkDelim(text: string, start: number, linkEnd: number, openRuns: string): number {
  let end = linkEnd;
  let opening = 0;
  let closing = 0;
  for (let i = 0; i < end; i += 1) {
    const c = text.charCodeAt(start + i);
    if (c === C_OPEN_PAREN) opening += 1;
    else if (c === C_CLOSE_PAREN) closing += 1;
  }
  for (;;) {
    const last = start + end - 1;
    const character = text.charAt(last);
    if (character === ')') {
      // Allow any number of matching brackets at the end of the URL; drop a closing one more than the opening ones.
      if (closing <= opening) return end;
      closing -= 1;
      end -= 1;
    } else if ('?!.,:*_~\'"'.includes(character)) {
      end -= 1;
    } else if (character === ';') {
      // An entity reference at the end goes as a whole.
      let newEnd = end - 2;
      while (newEnd > 0 && isAsciiAlpha(text.charCodeAt(start + newEnd))) newEnd -= 1;
      if (newEnd < end - 2 && text.charCodeAt(start + newEnd) === C_AMPERSAND) end = newEnd;
      else end -= 1;
    } else if (
      openRuns.includes(character) && text.charAt(last - 1) === character && text.charAt(last - 2) !== character
    ) {
      end -= 2;
    } else {
      return end;
    }
  }
}

/**
 * `check_domain`: the length of the domain at `start`, of `size` characters at most; 0 when an underscore stands in one
 * of its last two segments, or, unless `allowShort`, when it has no period.
 */
function checkDomain(text: string, start: number, size: number, allowShort: boolean): number {
  let np = 0;
  let uscore1 = 0;
  let uscore2 = 0;
  let i = 1;
  // cmark-gfm scans bytes from the second on: after a first character of more than one byte it stands on a
  // continuation byte, which is no host character, and stops there.
  const firstTakesBytes = text.charCodeAt(start) >= 0x80;
  for (; !firstTakesBytes && i < size - 1; i += 1) {
    if (text.charCodeAt(start + i) === C_BACKSLASH && i < size - 2) i += 1;
    const c = text.charCodeAt(start + i);
    if (c === C_UNDERSCORE) {
      uscore2 += 1;
    } else if (c === C_PERIOD) {
      uscore1 = uscore2;
      uscore2 = 0;
      np += 1;
    } else if (c >= 0x80 || (!isValidHostchar(text, start + i) && c !== C_HYPHEN)) {
      // cmark-gfm stops in or before any character of more than one byte.
      break;
    }
  }
  // A domain of many segments passes despite its underscores, as in cmark-gfm, against quadratic work.
  if ((uscore1 > 0 || uscore2 > 0) && np <= 10) return 0;
  if (allowShort) return i;
  return np > 0 ? i : 0;
}

/** Extend a link of `length` characters from `start` up to the next whitespace or `<`. */
function extendToSpace(text: string, start: number, length: number): number {
  let end = start + length;
  while (end < text.length && !isSpace(text.charCodeAt(end)) && text.charCodeAt(end) !== C_LESSTHAN) end += 1;
  return end - start;
}

function appendLink(parser: InlineParser, url: string, start: number, end: number): void {
  const link: Link = { type: 'link', url, children: [] };
  const piece = parser.appendNode(link, start, end);
  const text = parser.createPiece({ type: 'text', value: parser.subject.slice(start, end) }, start, end);
  text.verbatim = true;
  appendPiece(piece, text);
}

/**
 * Whether a `www.` link may start at `start`, by what stands directly before it; `followsRun` says that this is a run
 * of 2 `=` or `+` that is not inside a word (spec §4.2).
 */
export function mayStartWww(text: string, start: number, followsRun: boolean): boolean {
  return followsRun || start === 0 || '*_~('.includes(text.charAt(start - 1)) || isSpace(text.charCodeAt(start - 1));
}

/** The length of a `www.` link's domain at `start`, or 0 when no link starts there. */
export function wwwDomain(text: string, start: number): number {
  return text.startsWith('www.', start) ? checkDomain(text, start, text.length - start, false) : 0;
}

/** The end of the link that starts with `length` characters at `start`, of its `www.` or of its `:`. */
export function autolinkEnd(text: string, start: number, length: number, openRuns: string): number {
  return start + autolinkDelim(text, start, extendToSpace(text, start, length), openRuns);
}

/** `www_match`, at a `w`; like every extended autolink, not inside brackets. */
function parseWww(parser: InlineParser): boolean {
  if (parser.brackets !== null) return false;
  const text = parser.subject;
  const start = parser.pos;
  // A run of 2 `=` or `+` before a `w` can open, unless it is inside a word, so that it is on the stack.
  const run = parser.delimiters;
  const followsRun = run !== null && run.position + run.origdelims === start && !run.wordBound;
  if (!mayStartWww(text, start, followsRun)) return false;
  const domainLength = wwwDomain(text, start);
  if (domainLength === 0) return false;
  parser.pos = autolinkEnd(text, start, domainLength, parser.openRuns());
  appendLink(parser, 'http://' + text.slice(start, parser.pos), start, parser.pos);
  return true;
}

/** The start of the scheme before the `:` at `colon` and the length of what follows, or null when no link starts. */
export function schemeAndDomain(text: string, colon: number): { start: number; length: number } | null {
  const size = text.length - colon;
  if (size < 4 || text.charCodeAt(colon + 1) !== C_SLASH || text.charCodeAt(colon + 2) !== C_SLASH) return null;
  let start = colon;
  while (start > 0 && isAsciiAlpha(text.charCodeAt(start - 1))) start -= 1;
  if (!isSafe(text, start)) return null;
  const domainLength = checkDomain(text, colon + 3, size - 3, true);
  return domainLength === 0 ? null : { start, length: 3 + domainLength };
}

/** `url_match`, at a `:`. */
function parseUrl(parser: InlineParser): boolean {
  if (parser.brackets !== null) return false;
  const text = parser.subject;
  const colon = parser.pos;
  const found = schemeAndDomain(text, colon);
  if (found === null) return false;
  parser.pos = autolinkEnd(text, colon, found.length, parser.openRuns());
  unput(parser, colon - found.start);
  appendLink(parser, text.slice(found.start, parser.pos), found.start, parser.pos);
  return true;
}

/** `cmark_node_unput`: take the scheme back from the end of the texts read before it. */
function unput(parser: InlineParser, count: number): void {
  let remaining = count;
  let piece = parser.root.last;
  while (remaining > 0 && piece !== null && piece.node.type === 'text') {
    const text = piece.node;
    const taken = Math.min(remaining, text.value.length);
    text.value = text.value.slice(0, text.value.length - taken);
    piece.end -= taken;
    remaining -= taken;
    piece = piece.previous;
  }
}

export const wwwCharacter: InlineSpecialCharacter = { character: 'w', parse: parseWww };

export const urlCharacter: InlineSpecialCharacter = { character: ':', parse: parseUrl };

/** `validate_protocol`: `protocol` ends where the rewound part starts, and no letter or digit precedes it. */
function validateProtocol(protocol: string, data: string, at: number, rewind: number, maxRewind: number): boolean {
  const length = protocol.length;
  if (length > maxRewind - rewind) return false;
  if (data.slice(at - rewind - length, at - rewind) !== protocol) return false;
  if (length === maxRewind - rewind) return true;
  return !isAsciiAlphanumeric(data.charCodeAt(at - rewind - length - 1));
}

interface EmailLink {
  /** The link's stretch of the text value. */
  readonly start: number;
  readonly end: number;
  readonly url: string;
}

/** What the search for e-mail links knows when it comes to an `@`. */
export interface EmailSearch {
  /** Where an address at the `@` can begin: the search has passed what stands before. */
  readonly from: number;
  /** The periods and the protocols of the `@` before, which count here too when its domain ends at this one. */
  readonly periods: number;
  readonly autoMailto: boolean;
  readonly isXmpp: boolean;
}

/** The search that begins, or begins again, at `from`. */
export function emailSearchFrom(from: number): EmailSearch {
  return { from, periods: 0, autoMailto: true, isXmpp: false };
}

/**
 * One step of `postprocess_text`: the e-mail link at the `@` at `at`, or null, and the search as it goes on from there.
 * The text ends at `end` for it.
 */
export function searchEmailLink(data: string, at: number, search: EmailSearch, end = data.length):
  { readonly link: EmailLink | null; readonly next: EmailSearch } {
  let { periods, autoMailto, isXmpp } = search;
  const maxRewind = at - search.from;
  let rewind = 0;
  for (; rewind < maxRewind; rewind += 1) {
    const c = data.charCodeAt(at - rewind - 1);
    if (isAsciiAlphanumeric(c) || '.+-_'.includes(data.charAt(at - rewind - 1))) continue;
    if (c === C_COLON) {
      if (validateProtocol('mailto:', data, at, rewind, maxRewind)) {
        autoMailto = false;
        continue;
      }
      if (validateProtocol('xmpp:', data, at, rewind, maxRewind)) {
        autoMailto = false;
        isXmpp = true;
        continue;
      }
    }
    break;
  }
  if (rewind === 0) return { link: null, next: emailSearchFrom(at + 1) };
  let linkEnd = at + 1;
  for (; linkEnd < end; linkEnd += 1) {
    const c = data.charCodeAt(linkEnd);
    if (isAsciiAlphanumeric(c)) continue;
    // Found another '@', so go on there.
    if (c === C_AT) return { link: null, next: { from: at + 1, periods, autoMailto, isXmpp } };
    if (c === C_PERIOD && linkEnd + 1 < end && isAsciiAlphanumeric(data.charCodeAt(linkEnd + 1))) periods += 1;
    else if (!(c === C_SLASH && isXmpp) && c !== C_HYPHEN && c !== C_UNDERSCORE) break;
  }
  const last = data.charCodeAt(linkEnd - 1);
  if (linkEnd < at + 2 || periods === 0 || (!isAsciiAlpha(last) && last !== C_PERIOD)) {
    return { link: null, next: emailSearchFrom(linkEnd) };
  }
  linkEnd = at + autolinkDelim(data, at, linkEnd - at, '');
  const email = data.slice(at - rewind, linkEnd);
  const link = { start: at - rewind, end: linkEnd, url: autoMailto ? 'mailto:' + email : email };
  return { link, next: emailSearchFrom(linkEnd) };
}

/** `postprocess_text`: the e-mail links of one text value. */
export function findEmailLinks(data: string): EmailLink[] {
  const links: EmailLink[] = [];
  let search = emailSearchFrom(0);
  for (let at = data.indexOf('@'); at !== -1; at = data.indexOf('@', search.from)) {
    const { link, next } = searchEmailLink(data, at, search);
    if (link !== null) links.push(link);
    search = next;
  }
  return links;
}

/** A stretch of a text value: where it stands in the source, and its segments. */
interface Stretch {
  readonly start: number;
  readonly end: number;
  readonly segments: TextSegment[];
}

/**
 * The stretches of a text value, asked for in order of position, from one forward walk over its segments: cmark-gfm
 * goes on in the rest of the text after each link it splits off, and the links of a text cost work linear in it.
 */
function stretchWalk(segments: readonly TextSegment[], span: { readonly start: number; readonly end: number },
  length: number): (from: number, to: number) => Stretch {
  let index = 0; // the first segment that ends at or after the last position sought
  let base = 0; // the position in the value where segments[index] starts
  const seek = (at: number): void => {
    while (index < segments.length && base + segments[index]!.length < at) {
      base += segments[index]!.length;
      index += 1;
    }
  };
  // Where position `at` stands in the source, as a start or as an end of a range.
  const sourceOffset = (at: number, asEnd: boolean): number => {
    seek(at);
    let i = index;
    let segmentBase = base;
    // A start stands in the segment that holds the character at `at`.
    while (!asEnd && i < segments.length && segmentBase + segments[i]!.length <= at) {
      segmentBase += segments[i]!.length;
      i += 1;
    }
    const segment = segments[i];
    // No segment holds the end of the value.
    if (segment === undefined) return segments[segments.length - 1]!.end;
    if (segment.verbatim) return segment.start + at - segmentBase;
    return asEnd && at > segmentBase ? segment.end : segment.start;
  };
  return (from, to) => {
    const start = from === 0 ? span.start : sourceOffset(from, false);
    seek(from);
    const between: TextSegment[] = [];
    for (let i = index, segmentBase = base; i < segments.length && segmentBase < to; i += 1) {
      const segment = segments[i]!;
      const first = Math.max(from, segmentBase);
      const last = Math.min(to, segmentBase + segment.length);
      if (first < last) {
        // A part of a stretch that is not verbatim stands for the stretch's whole source, with its own length.
        between.push(
          segment.verbatim
            ? { length: last - first, start: segment.start + first - segmentBase, end: segment.start + last - segmentBase, verbatim: true }
            : { length: last - first, start: segment.start, end: segment.end, verbatim: false },
        );
      }
      segmentBase += segment.length;
    }
    const end = to === length ? span.end : sourceOffset(to, true);
    return { start, end: Math.max(start, end), segments: between };
  };
}

/**
 * `value` as `findEmailLinks` takes it (spec §4.7): each `@` at one of the offsets `escaped`, which stand in their order,
 * is a space, which no e-mail address holds.
 */
export function withoutEscapedAts(value: string, escaped: readonly number[]): string {
  const parts: string[] = [];
  let from = 0;
  for (const at of escaped) {
    parts.push(value.slice(from, at), ' ');
    from = at + 1;
  }
  parts.push(value.slice(from));
  return parts.join('');
}

/** The e-mail links of the text `node`: none from an `@` that the source writes as a backslash escape (spec §4.7). */
function emailLinksOf(node: Text, reading: Reading): EmailLink[] {
  const { value } = node;
  if (!value.includes('@')) return [];
  const escaped: number[] = [];
  let offset = 0;
  for (const { length, start, verbatim } of reading.textSegments.get(node)!) {
    // Any other stretch that is not verbatim is a character reference or the text of a footnote reference.
    const isEscape = !verbatim && reading.text.charCodeAt(start) === C_BACKSLASH;
    if (isEscape && value.charCodeAt(offset) === C_AT) escaped.push(offset);
    offset += length;
  }
  return findEmailLinks(withoutEscapedAts(value, escaped));
}

/** Append to `kept` the text `node` with its e-mail links split out: the node itself when it holds none. */
function linkEmails(node: Text, reading: Reading, kept: Inline[]): void {
  const links = emailLinksOf(node, reading);
  if (links.length === 0) {
    kept.push(node);
    return;
  }
  const value = node.value;
  const stretch = stretchWalk(reading.textSegments.get(node)!, reading.spans.get(node)!, value.length);
  const textOf = (from: number, to: number, text: Text = { type: 'text', value: '' }): Text => {
    text.value = value.slice(from, to);
    const { start, end, segments } = stretch(from, to);
    reading.setSpan(text, start, end);
    reading.textSegments.set(text, segments);
    return text;
  };
  let from = 0;
  for (const link of links) {
    kept.push(textOf(from, link.start, from === 0 ? node : undefined));
    reading.countNode();
    reading.countNode();
    reading.countNode();
    const text = textOf(link.start, link.end);
    const linkNode: Link = { type: 'link', url: link.url, children: [text] };
    const linkSpan = reading.spans.get(text)!;
    reading.setSpan(linkNode, linkSpan.start, linkSpan.end);
    kept.push(linkNode);
    from = link.end;
  }
  kept.push(textOf(from, value.length));
}

/**
 * Spec §1.5 step 1: form the extended e-mail autolinks in every text outside a link, after joining adjacent texts.
 * cmark-gfm's walk leaves a link at the first link end it meets, so that in a link inside a link, the texts after the
 * inner link count as outside; this walk does the same. Each list of inlines is built anew once, when the walk leaves
 * it, so that the links of many texts cost work linear in the list.
 */
export const emailAutolinks: Postprocess = (document: Document, reading: Reading) => {
  let inLink = false;
  for (const inlines of inlineContents(document)) {
    const stack: { nodes: Inline[]; index: number; link: boolean; kept: Inline[] }[] = [];
    const enter = (nodes: Inline[], link: boolean) => {
      // cmark_consolidate_text_nodes
      joinAdjacentTexts(nodes, reading);
      stack.push({ nodes, index: 0, link, kept: [] });
    };
    enter(inlines, false);
    while (stack.length > 0) {
      const frame = stack[stack.length - 1]!;
      const node = frame.nodes[frame.index];
      if (node === undefined) {
        stack.pop();
        if (frame.link) inLink = false;
        frame.nodes.length = 0;
        for (const kept of frame.kept) frame.nodes.push(kept);
        continue;
      }
      frame.index += 1;
      if (node.type === 'text' && !inLink) {
        linkEmails(node, reading, frame.kept);
        continue;
      }
      frame.kept.push(node);
      const inner = inlinesIn(node);
      if (inner === undefined) continue;
      if (node.type === 'link') inLink = true;
      enter(inner, node.type === 'link');
    }
  }
};
