import { wholeLine, type PhysicalLine } from '../source/lines.ts';
import { containerHeader, parseTypeTitle, type HeaderParse } from './containers.ts';
import { parseStandaloneSuffix, splitSameLineId, trimAsciiBlankEnd, type SameLineIdResult } from './block-id.ts';
import { isAsciiBlankCode, leadingSpaces, onlyAsciiBlank, runLength, type ContainerContext } from './blocks.ts';
import { fencedCloserRun, linedFenceRun } from './container-index.ts';
import { footnoteDefinitionContentStart } from './footnotes.ts';
import { codeFenceCloser, codeFenceOpener, commentContentStart } from './literal-lines.ts';
import { gridSeparator, type GridSeparator } from './grid.ts';
import type { InlineWork } from './inline/work.ts';
import { scanListMarker, type ScannedMarker } from './lists.ts';
import { scanQuotePrefix } from './quotes.ts';

/** Compact list items share the thematic tail of their physical line. */
export interface LineMemo {
  thematicTail?: { line: number; start: number };
  listMarkers?: Map<number, ScannedMarker | null>;
}

export interface LineScope {
  readonly context: ContainerContext;
  /** The fence that closes this body: the same character, at least as long as the opener (§2.7.3). */
  readonly closer?: { readonly kind: 'lined' | 'fenced'; readonly run: number };
  /** A fenced body: `::`, `--` and `==` on its baseline end a cell (§2.7.7). */
  readonly grid?: boolean;
  readonly nestedLined?: (header: PhysicalLine) => boolean;
  readonly memo?: LineMemo;
  readonly work?: InlineWork;
  /** A stripped prefix gives the child sequence a new logical line and a new scope. */
  readonly starts?: WeakMap<PhysicalLine, LineStart>;
}

export type LineStart =
  | { readonly kind: 'blank' | 'setext' }
  /** The line ends the sequence: the closer of its scope or, in a fenced body, a Grid separator that ends a cell. */
  | { readonly kind: 'boundary'; readonly separator?: GridSeparator }
  | { readonly kind: 'text'; readonly underline?: boolean }
  | { readonly kind: 'suffix'; readonly id?: string }
  | { readonly kind: 'attribution'; readonly contentStart: number }
  | { readonly kind: 'footnote'; readonly identifier: string; readonly contentStart: number }
  | { readonly kind: 'lined'; readonly header?: HeaderParse; readonly fence: PhysicalLine; readonly run: number }
  | { readonly kind: 'fenced'; readonly run: number; readonly header: HeaderParse }
  | { readonly kind: 'comment'; readonly contentStart: number }
  | { readonly kind: 'fence'; readonly char: number; readonly length: number; readonly info: string | null }
  | { readonly kind: 'heading'; readonly level: number; readonly afterMarker: number; readonly suffix: SameLineIdResult }
  | { readonly kind: 'thematicBreak'; readonly suffix: SameLineIdResult; readonly mixed: boolean; readonly underline: boolean }
  | { readonly kind: 'quote'; readonly prefix: NonNullable<ReturnType<typeof scanQuotePrefix>> }
  | { readonly kind: 'list'; readonly marker: ScannedMarker };

const TEXT = { kind: 'text' } as const;
const SETEXT = { kind: 'setext' } as const;

/** Step 1 while a code or math fence is open. All other starts are literal content. */
export function literalLine(text: string, line: PhysicalLine, fence: { char: number; length: number }): 'boundary' | 'content' {
  return codeFenceCloser(text, line, fence.char, fence.length) ? 'boundary' : 'content';
}

/** Steps 1–9 of §15.1. An underline has a second meaning only after an open paragraph (§2.1). */
export function lineStart(text: string, line: PhysicalLine, next: PhysicalLine | null, scope: LineScope,
  position: 'first' | 'continuation' | 'afterQuote'): LineStart {
  let start = scope.starts?.get(line);
  if (start === undefined) {
    start = classify(text, line, next, scope);
    scope.starts?.set(line, start);
  }
  if (position === 'afterQuote' && start.kind !== 'boundary' && start.kind !== 'blank' &&
      text.startsWith('-- ', line.start) && line.start + 3 < line.contentEnd) {
    return { kind: 'attribution', contentStart: line.start + 3 };
  }
  return position === 'continuation' && (start.kind === 'text' || start.kind === 'thematicBreak') && start.underline ? SETEXT : start;
}

function classify(text: string, line: PhysicalLine, next: PhysicalLine | null, scope: LineScope): LineStart {
  const { work } = scope;
  work?.step();
  const boundary = sequenceBoundary(text, line, scope);
  if (boundary) return boundary;
  const indent = leadingSpaces(text, line);
  if (line.indentEnd === undefined) work?.step(indent);
  const marker = line.start + indent;
  if (marker === line.contentEnd || text.charCodeAt(marker) === 0x09 && onlyAsciiBlank(text, marker, line.contentEnd, work)) {
    return { kind: 'blank' };
  }
  const first = text.charCodeAt(marker);
  if (indent === 0 && first === 0x7b) {
    const suffix = parseStandaloneSuffix(text, marker, line.contentEnd, work);
    if (suffix.kind === 'valid') return { kind: 'suffix', id: suffix.id };
    if (suffix.kind === 'invalid') return { kind: 'suffix' };
  }
  if (scope.context === 'document' && first === 0x5b) {
    const definition = footnoteDefinitionContentStart(text, line, work);
    if (definition) return { kind: 'footnote', ...definition };
  }

  const run = first === 0x5f ? linedFenceRun(text, line, work) : 0;
  if (run) return scope.context === 'lined-body' ? TEXT : { kind: 'lined', fence: line, run };
  const start = markerStart(text, line, indent, first, scope);
  if (next !== null && indent === 0 && first !== 0x09 && text.charCodeAt(next.start) === 0x5f && !excludesLinedHeader(text, line.start, start)) {
    const followingRun = linedFenceRun(text, next, work);
    if (followingRun >= (scope.closer?.kind === 'lined' ? scope.closer.run : 3) &&
        (scope.context !== 'lined-body' || scope.nestedLined?.(line))) {
      const header = parseTypeTitle(text, line.start, line.contentEnd);
      if (header.kind === 'typed') {
        const canonical = containerHeader(header.type, header.title);
        if (canonical !== text.slice(line.start, line.contentEnd) && isLinedHeaderIntroducer(canonical)) {
          return { kind: 'lined', header: { kind: 'error', message: 'ambiguous lined header', category: 'semantic' }, fence: next, run: followingRun };
        }
      }
      return { kind: 'lined', header, fence: next, run: followingRun };
    }
  }
  return start;
}

/** Step 1 of §15.1: the closer of the container whose body this sequence is. */
export function sequenceBoundary(text: string, line: PhysicalLine, scope: Pick<LineScope, 'closer' | 'grid' | 'work'>):
  Extract<LineStart, { kind: 'boundary' }> | null {
  const { closer, work } = scope;
  if (closer) {
    work?.step();
    const run = closer.kind === 'lined' ? linedFenceRun(text, line, work) : fencedCloserRun(text, line, work);
    if (run >= closer.run) return { kind: 'boundary' };
  }
  const separator = scope.grid ? gridSeparator(text, line, work) : null;
  return separator ? { kind: 'boundary', separator } : null;
}

function markerStart(text: string, line: PhysicalLine, indent: number, first: number, scope: LineScope): LineStart {
  const marker = line.start + indent;
  const end = line.contentEnd;
  const { work } = scope;
  switch (first) {
    case 0x3a: {
      const run = indent === 0 ? runLength(text, marker, first, end, work) : 0;
      if (run >= 3) {
        const after = marker + run;
        const header: HeaderParse = after < end && !isAsciiBlankCode(text.charCodeAt(after))
          ? { kind: 'error', message: "a fenced container's name follows its fence after a space" }
          : parseTypeTitle(text, after, end);
        return { kind: 'fenced', run, header };
      }
      break;
    }
    case 0x3c: {
      const contentStart = commentContentStart(text, line);
      return contentStart < 0 ? TEXT : { kind: 'comment', contentStart };
    }
    case 0x60: case 0x7e: {
      const fence = codeFenceOpener(text, line, work);
      if (!fence) return TEXT;
      let from = marker + fence.length;
      while (from < end && isAsciiBlankCode(text.charCodeAt(from))) from++;
      const to = trimAsciiBlankEnd(text, from, end);
      work?.step(end - marker);
      for (let i = from; i < to; i++) {
        if (isAsciiBlankCode(text.charCodeAt(i))) return { kind: 'fence', ...fence, info: null };
      }
      return { kind: 'fence', ...fence, info: text.slice(from, to) };
    }
    case 0x23: {
      if (indent > 3) return TEXT;
      const level = runLength(text, marker, first, end, work);
      const afterMarker = marker + level;
      return level <= 6 && (afterMarker === end || text.charCodeAt(afterMarker) === 0x20)
        ? { kind: 'heading', level, afterMarker, suffix: splitSameLineId(text, line.start, end, work) } : TEXT;
    }
    case 0x3d: {
      if (indent > 3) return TEXT;
      const after = marker + runLength(text, marker, first, end, work);
      return onlyAsciiBlank(text, after, end, work) ? { kind: 'text', underline: true } : TEXT;
    }
    // A tab is blank inside a thematic break, and illegal before a list marker (§7.4).
    case 0x2d: case 0x2a: case 0x09: {
      const rule = indent <= 3 && thematicBreak(text, line, marker, scope);
      if (rule) return rule;
      break;
    }
    case 0x2b: break;
    case 0x3e: {
      const prefix = indent === 0 && scanQuotePrefix(text, line, work);
      return prefix ? { kind: 'quote', prefix } : TEXT;
    }
    default: if (first < 0x30 || first > 0x39) return TEXT;
  }
  // Stripping an outer item's spaces moves a marker's column but preserves its token and offsets.
  const cache = scope.memo && (scope.memo.listMarkers ??= new Map());
  let listMarker = cache?.get(marker);
  if (listMarker === undefined) {
    listMarker = scanListMarker(text, line, work);
    cache?.set(marker, listMarker);
  } else if (listMarker && !('error' in listMarker) && listMarker.indent !== indent) {
    listMarker = { ...listMarker, indent };
  }
  return listMarker ? { kind: 'list', marker: listMarker } : TEXT;
}

/** First byte of the suffix made entirely of thematic-break characters. */
function thematicTail(text: string, marker: number, end: number, work?: InlineWork): number {
  let start = end;
  while (start > marker) {
    const code = text.charCodeAt(start - 1);
    if (code !== 0x2d && code !== 0x2a && !isAsciiBlankCode(code)) break;
    start -= 1;
  }
  work?.step(end - start);
  return start;
}

function thematicBreak(text: string, line: PhysicalLine, marker: number, scope: LineScope): LineStart | null {
  const { work, memo } = scope;
  if (memo?.thematicTail?.line === line.number && marker < memo.thematicTail.start) return null;
  const suffix = splitSameLineId(text, line.start, line.contentEnd, work);
  if (memo && memo.thematicTail?.line !== line.number) {
    const start = thematicTail(text, marker, suffix.bodyEnd, work);
    memo.thematicTail = { line: line.number, start };
    if (marker < start) return null;
  }
  let hyphens = 0;
  let stars = 0;
  for (let index = marker; index < suffix.bodyEnd; index += 1) {
    work?.step();
    const code = text.charCodeAt(index);
    if (code === 0x2d) hyphens += 1;
    else if (code === 0x2a) stars += 1;
    else if (!isAsciiBlankCode(code)) return null;
  }
  if (hyphens + stars < 3) return null;
  const underline = stars === 0 && suffix.id === undefined && suffix.error === undefined && suffix.bodyEnd - marker === hyphens;
  return { kind: 'thematicBreak', suffix, mixed: hyphens > 0 && stars > 0, underline };
}

function excludesLinedHeader(text: string, offset: number, start: LineStart): boolean {
  if (text.charCodeAt(offset) === 0x3c || text.startsWith('![', offset)) return true;
  switch (start.kind) {
    case 'comment': case 'heading': case 'quote': case 'fence': case 'fenced': case 'thematicBreak': case 'lined': return true;
    case 'list': return !('error' in start.marker && start.marker.headerCandidate);
    case 'blank': case 'attribution': case 'suffix': case 'footnote': case 'setext': case 'boundary': case 'text': return false;
  }
}

/** Whether this TYPE and title would instead introduce a block (§2.7.1). */
export function isLinedHeaderIntroducer(header: string): boolean {
  const line = wholeLine(header);
  return excludesLinedHeader(header, 0, lineStart(header, line, null, { context: 'document' }, 'first'));
}
