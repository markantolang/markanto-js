import type { InlineWork } from './inline/work.ts';
import type { DocumentBlock, Grid, Inline, List, ListItem, ListKind } from '../ast.ts';
import type { LineCursor, PhysicalLine } from '../source/index.ts';
import type { BlockResult, BlockFrame, BlockState } from './blocks.ts';
import { frameLimitExceeded, isAsciiBlankCode, leadingSpaces, onlyAsciiBlank, sequenceScope } from './blocks.ts';
import type { PrefixedLine } from '../source/lines.ts';
import { lineStart, type LineScope } from './line-start.ts';

const TASK_PREFIX_LENGTH = 4;

export interface ListMarker {
  readonly punctuation: number; readonly indent: number; readonly kind: ListKind;
  /** Where the first content line starts: after the marker, a task marker and all the spaces that follow them. */
  readonly contentStart: number;
  /** The column after the list marker and its spaces. A task marker does not move it (§9.4). */
  readonly contentColumn: number;
  readonly number?: number; readonly task?: 'open' | 'done';
}
/** A marker at a line start, or the error of a malformed one: either way the line is a list's, not a paragraph's. */
export type ScannedMarker = ListMarker | { readonly error: string; readonly punctuation: number; readonly headerCandidate?: true };
type MarkerResult = ScannedMarker | null;

/** A suffix ID on the first list gives the next marker a new block (§9.9). */
export function listsJoin(left: DocumentBlock | Grid | undefined, right: DocumentBlock | Grid): boolean {
  return left?.type === 'list' && left.id === undefined && right.type === 'list' && left.kind === right.kind;
}

export function taskState(text: string, start: number, end: number): 'open' | 'done' | undefined {
  if (start + 2 >= end || text[start] !== '[' || text[start + 2] !== ']') return undefined;
  const state = text[start + 1];
  return state === ' ' ? 'open' : state === 'x' || state === 'X' ? 'done' : undefined;
}

export function taskLabel(node: Inline | undefined): boolean {
  if (node?.type !== 'link' || node.download || node.children.length !== 1 || node.children[0]?.type !== 'text') return false;
  const label = '[' + node.children[0].value + ']';
  return label.length === 3 && taskState(label, 0, label.length) !== undefined;
}

export function scanListMarker(text: string, line: PhysicalLine, work?: InlineWork): MarkerResult {
  const cursor = line.start + leadingSpaces(text, line);
  if (text.charCodeAt(cursor) !== 0x09) return scanMarkerAt(text, line, cursor, work);
  // A tab in the indentation is error 9.5 only when a list marker follows it, an item's or one of the marker errors
  // of §9.13 (`\t- item`, `\t-x`): the structural error comes first (§7.4). Any other line is ordinary content whose
  // block reads the tab: `\t2026 report` and `\t*em*` are paragraphs, which drop it with the advisory of §1.2.
  let probe = cursor;
  while (probe < line.contentEnd && isAsciiBlankCode(text.charCodeAt(probe))) probe += 1;
  work?.step(probe - cursor);
  const marker = scanMarkerAt(text, line, probe, work);
  return marker === null ? null : { error: 'tab in list indentation', punctuation: marker.punctuation };
}

/** The list marker at `markerStart`, the first character after the line's indentation. */
function scanMarkerAt(text: string, line: PhysicalLine, markerStart: number, work?: InlineWork): MarkerResult {
  let cursor = markerStart;
  const indent = cursor - line.start;
  let kind: ListKind; let number: number | undefined;
  const code = text.charCodeAt(cursor);
  if (code === 0x2d || code === 0x2a || code === 0x2b || code === 0x3a) {
    if (code === 0x2d && text.charCodeAt(cursor + 1) === 0x2d) return null;
    if ((code === 0x2a || code === 0x2b) && cursor + 1 < line.contentEnd && text.charCodeAt(cursor + 1) !== 0x20) return null;
    kind = code === 0x3a ? 'definition' : 'unordered'; cursor += 1;
  } else if (code >= 0x30 && code <= 0x39) {
    const numberStart = cursor;
    while (cursor < line.contentEnd) { const digit = text.charCodeAt(cursor); if (digit < 0x30 || digit > 0x39) break; cursor += 1; }
    work?.step(cursor - numberStart);
    const delimiter = text.charCodeAt(cursor);
    if (delimiter !== 0x2e && delimiter !== 0x29) return null;
    // a digit after the delimiter makes a number, never a marker: `3.14`, `2.0` (§9.3.1)
    const next = text.charCodeAt(cursor + 1);
    if (cursor + 1 < line.contentEnd && next >= 0x30 && next <= 0x39) return null;
    if (cursor + 1 < line.contentEnd && next !== 0x20) return missingSpace(text, line, cursor);
    const digits = text.slice(numberStart, cursor); cursor += 1;
    const normalized = stripZeros(digits);
    if (normalized.length > 9 || Number(normalized) > 999_999_999) return { error: 'ordered list number exceeds range', punctuation: cursor - 1 };
    number = Number(normalized); kind = 'ordered';
  } else return null;
  const punctuation = cursor - 1;
  if (text.charCodeAt(cursor) !== 0x20) return missingSpace(text, line, punctuation);
  // more than one space is read as one (§9.3); the content column lies after all of them (§9.4)
  cursor = afterSpaces(text, cursor, line.contentEnd, work);
  const contentColumn = cursor - line.start;
  if (cursor >= line.contentEnd || text.charCodeAt(cursor) === 0x09 && onlyAsciiBlank(text, cursor, line.contentEnd, work)) {
    return { error: kind === 'definition' ? 'invalid definition marker spacing' : 'empty list item', punctuation };
  }
  const task = kind === 'definition' ? undefined : taskState(text, cursor, line.contentEnd);
  if (task !== undefined) {
    // The content of a task item stands on its marker line (§9.3.2). Spaces and tabs alone leave it empty, as they
    // leave an item without a task marker.
    if (text.charCodeAt(cursor + 3) !== 0x20 || onlyAsciiBlank(text, cursor + TASK_PREFIX_LENGTH, line.contentEnd, work)) {
      return { error: 'task marker requires one space and content', punctuation };
    }
    // More than one space is read as one here too (§9.3.2): the first content line is classified where it starts.
    cursor = afterSpaces(text, cursor + TASK_PREFIX_LENGTH, line.contentEnd, work);
  }
  return { punctuation, indent, kind, contentStart: cursor, contentColumn, ...(number === undefined ? {} : { number }), ...(task === undefined ? {} : { task }) };
}

function afterSpaces(text: string, start: number, end: number, work?: InlineWork): number {
  let cursor = start;
  while (cursor < end && text.charCodeAt(cursor) === 0x20) cursor += 1;
  work?.step(cursor - start);
  return cursor;
}

function missingSpace(text: string, line: PhysicalLine, punctuation: number): ScannedMarker {
  const next = punctuation + 1;
  return { error: 'list marker requires a space after it', punctuation,
    ...(next < line.contentEnd && !isAsciiBlankCode(text.charCodeAt(next)) && { headerCandidate: true }) };
}

/** Project the next line of an open item at its logical baseline (§9.4, §9.6, §9.8).
 * The child reader asks for literal lines only after it has taken a literal opener. */
function itemPrefix(text: string, first: PhysicalLine, marker: ListMarker, outer: LineScope): PrefixedLine {
  const { contentColumn } = marker;
  // The first nested marker can move the continuation base. Later nested markers can
  // stand on a different column. Keep both columns until the nested item ends (§9.8).
  interface Columns { base: number; nested: number | null; sawNested: boolean }
  function following(columns: Columns, hadBlank: boolean): PrefixedLine['following'] {
    return (line, literal) => {
      const { base, nested, sawNested } = columns;
      const indent = leadingSpaces(text, line);
      if (line.indentEnd === undefined) outer.work?.step(indent);
      const indentEnd = line.start + indent;
      const blank = indentEnd === line.contentEnd || text.charCodeAt(indentEnd) === 9 &&
        onlyAsciiBlank(text, indentEnd, line.contentEnd, outer.work);
      let strip: number;
      let next = columns;
      if (blank || literal === 'fence') {
        strip = nested ?? base;
        if (!blank && indent < strip) return null;
        strip = Math.min(indent, strip);
      } else {
        // A nonblank line below two spaces, including every outer closer, ends the item.
        if (indent < 2) return null;
        const reachesNested = nested !== null && indent >= nested + 2;
        const start = !reachesNested || indent < base ? lineStart(text, line, null, outer, 'first') : null;
        const markerLine = start?.kind === 'list' && !('error' in start.marker);
        if (reachesNested && (indent >= base || markerLine && !literal)) {
          // A marker belongs to the innermost item it reaches even below the original continuation base (§9.4).
          strip = nested;
        } else if (markerLine && !literal) {
          if (indent !== 2 && indent !== contentColumn && indent !== 4) {
            return { kind: 'error', line: null, error: nestedIndentationMessage(indent, contentColumn) };
          }
          next = { base: indent === 2 || !sawNested ? indent : base, nested: indent, sawNested: true };
          strip = indent;
        } else {
          if (indent < base) return null;
          strip = base;
          if (!hadBlank && !markerLine && indent <= base + 3) {
            // A tight continuation loses its indentation (§9.6).
            strip = indent;
          } else if (nested !== null && indent - base >= 2) {
            // Back at the parent (§9.9). Leave one space of surplus so the child
            // ends and an introducer requiring the parent's exact baseline stays text.
            strip = indent - 1;
          }
          if (!literal && nested !== null) next = { ...columns, nested: null };
        }
      }
      return { kind: 'line', line: { ...line, start: line.start + strip, indentEnd },
        blankIndent: next.nested ?? next.base, following: following(next, hadBlank || blank) };
    };
  }
  return { kind: 'line', line: { number: first.number, start: marker.contentStart, end: first.end, contentEnd: first.contentEnd, terminated: first.terminated },
    blankIndent: 2, following: following({ base: 2, nested: null, sawNested: false }, false) };
}

export function* recognizeList(lines: LineCursor, state: BlockState,
  first: NonNullable<MarkerResult>, depth: number, scope: LineScope): BlockFrame<BlockResult> {
  const { text, annotations } = state;
  const opener = lines.current!;
  if ('error' in first) { lines.advance(); return fail(first.error, opener.start, opener.contentEnd); }
  if (first.indent !== 0) {
    lines.advance();
    return fail(`list marker indented ${spaces(first.indent)}: a list that is not nested in a list item starts without indentation`, opener.start, opener.contentEnd);
  }
  if (depth > state.frameLimit) return frameLimitExceeded;
  const kind = first.kind; const items: ListItem[] = [];
  let visiblePrevious = first.number ?? 1; let listEnd = opener.contentEnd; let nodeCount = 1;
  const childScope = sequenceScope(state, 'list-item');
  let trailingBlank = false;
  let marker = first;
  while (lines.current !== null) {
    const itemLine = lines.current;
    lines.enterPrefix(itemPrefix(text, itemLine, marker, scope));
    let itemEnd = itemLine.contentEnd;
    const parsed = yield { lines, depth, scope: childScope,
      onBlock(_block, _start, end) { itemEnd = end; } };
    if (parsed.status === 'error') {
      itemEnd = Math.max(itemEnd, parsed.recoveryEnd ?? parsed.safeEnd);
      // Keep the remaining indented lines of this failed item in its recovery block.
      while (lines.current) {
        const line = lines.advance()!;
        if (!lines.isWhitespaceOnly(line)) itemEnd = line.contentEnd;
      }
    }
    const prefixError = lines.leavePrefix();
    if (parsed.status === 'resource') return parsed;
    if (prefixError !== undefined) {
      itemEnd = lines.advance()!.contentEnd;
      if (parsed.status === 'ok') return fail(prefixError, opener.start, itemEnd);
    }
    if (parsed.status === 'error') {
      if (parsed.from !== undefined) return { ...parsed, from: opener.start, recoveryEnd: itemEnd };
      return { ...parsed, start: opener.start, safeEnd: itemEnd };
    }
    if (parsed.blocks.length === 0 || parsed.blocks[0]!.type !== 'paragraph') return fail('list item must begin with inline paragraph', opener.start, itemEnd);
    if (kind !== 'definition' && marker.task === undefined && taskLabel(parsed.blocks[0].children[0])) {
      return fail('task marker requires one space and content', opener.start, itemEnd);
    }
    const item: ListItem = {
      type: 'listItem',
      ...(kind === 'ordered' && items.length > 0 && marker.number !== visiblePrevious + 1 ? { value: marker.number } : {}),
      ...(marker.task === undefined ? {} : { task: marker.task }),
      children: parsed.blocks as ListItem['children'],
    };
    annotations.set(item, itemLine.start, itemEnd); items.push(item); nodeCount += parsed.nodeCount + 1;
    if (kind === 'ordered') visiblePrevious = marker.number!;
    listEnd = itemEnd;
    trailingBlank = lines.current !== null && lines.lineAt(lines.current.number - 1)!.contentEnd > itemEnd;
    const sibling = lines.current && lineStart(text, lines.current, lines.peek(1), scope, 'first');
    if (sibling?.kind !== 'list' || 'error' in sibling.marker || sibling.marker.indent !== 0 || sibling.marker.kind !== kind) break;
    marker = sibling.marker;
  }
  const node: List = { type: 'list', kind, ...(kind === 'ordered' && first.number !== 1 ? { start: first.number } : {}), items: items as List['items'] };
  annotations.set(node, opener.start, listEnd);
  return { status: 'ok', node, start: opener.start, end: listEnd, nodeCount, trailingBlank };
}

/** §7.8: how far the marker stands from its parent's, and the columns §9.4 reads there. */
function nestedIndentationMessage(indent: number, contentColumn: number): string {
  const columns = contentColumn === 2 || contentColumn === 4 ? 'two or four spaces in'
    : `two spaces in, on its content column ${contentColumn} spaces in, or four spaces in`;
  return `nested list marker indented ${spaces(indent)} from its parent's marker: a nested list is read ${columns}`;
}
function spaces(count: number): string { return count === 1 ? '1 space' : `${count} spaces`; }
function stripZeros(value: string): string { let index = 0; while (index + 1 < value.length && value.charCodeAt(index) === 0x30) index += 1; return value.slice(index); }
function fail(message: string, start: number, safeEnd: number, category: 'syntax' | 'semantic' = 'syntax'): BlockResult { return { status: 'error', message, start, safeEnd, category }; }
