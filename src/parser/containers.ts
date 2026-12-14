import type { DocumentBlock, FencedContainer, LinedContainer } from '../ast.ts';
import type { InlineWork } from './inline/work.ts';
import type { LineCursor } from '../source/index.ts';
import { codePointAt, isUnicodeWhitespace } from './inline/unicode.ts';
import { frameLimitExceeded, isAsciiBlankCode, parseBlockSequence, sequenceScope, type BlockResult, type ContainerContext, type BlockState } from './blocks.ts';
import { ContainerIndex, fencedCloserRun } from './container-index.ts';
import { trimAsciiBlankEnd } from './block-id.ts';
import { readFencedBody } from './grid.ts';
import type { LineStart } from './line-start.ts';

/** The single permitted NFC normalisation in the codebase (spec §2.7.4). */
export function normalizeType(value: string): string {
  return value.normalize('NFC');
}

/** TYPE character grammar (spec §2.7.4): exclude whitespace, controls, and the listed punctuation. */
function isValidTypeCodePoint(code: number): boolean {
  if (isUnicodeWhitespace(code)) return false;
  if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return false;
  return (
    code !== 0x3c && code !== 0x3e && code !== 0x5b && code !== 0x5d &&
    code !== 0x7b && code !== 0x7d && code !== 0x7c && code !== 0x5c && code !== 0x60
  );
}

export function isValidTypeString(value: string, work?: InlineWork): boolean {
  work?.step(value.length);
  for (let index = 0; index < value.length; ) {
    const code = codePointAt(value, index, value.length);
    if (!isValidTypeCodePoint(code)) return false;
    index += code > 0xffff ? 2 : 1;
  }
  return true;
}

export const INVALID_NORMALIZED_TYPE = 'the normalized container name contains a forbidden character — choose another name';

/** Definitions move to the end. The first written block must survive transport BOM removal (§7.4). */
export function initialContainerProblem(first: DocumentBlock | undefined): string | null {
  return first?.type === 'container' && first.form === 'lined' && first.containerType?.startsWith('\uFEFF')
    ? 'U+FEFF at the start of the lined container name would be read as a byte order mark — put a block before the container'
    : null;
}

export type HeaderParse =
  | { readonly kind: 'anonymous' }
  | { readonly kind: 'typed'; readonly type: string; readonly title: string | null }
  | { readonly kind: 'error'; readonly message: string; readonly category?: 'semantic' };

/** Parse `TYPE [TITLE]` from a header region; `start..end` may carry leading blanks. */
export function parseTypeTitle(text: string, start: number, end: number, work?: InlineWork): HeaderParse {
  let index = start;
  while (index < end && isAsciiBlankCode(text.charCodeAt(index))) index += 1;
  if (index >= end) return { kind: 'anonymous' };
  const typeStart = index;
  while (index < end && !isAsciiBlankCode(text.charCodeAt(index))) index += 1;
  const raw = text.slice(typeStart, index);
  if (!isValidTypeString(raw, work)) return { kind: 'error', message: 'invalid TYPE character' };
  const type = normalizeType(raw);
  if (type !== raw && !isValidTypeString(type, work)) return { kind: 'error', message: INVALID_NORMALIZED_TYPE };
  while (index < end && isAsciiBlankCode(text.charCodeAt(index))) index += 1;
  const titleStart = index;
  const titleEnd = trimAsciiBlankEnd(text, titleStart, end);
  const title = titleEnd > titleStart ? text.slice(titleStart, titleEnd) : null;
  return { kind: 'typed', type, title };
}

export function containerHeader(type: string, title: string | null): string {
  return title === null ? type : type + ' ' + title;
}

export function readFencedContainer(
  lines: LineCursor,
  state: BlockState,
  context: ContainerContext,
  depth: number,
  start: Extract<LineStart, { kind: 'fenced' }>,
): BlockResult {
  const { text, annotations } = state;
  const opener = lines.current!;
  if (context === 'fenced-body' || context === 'grid-cell' || context === 'quote' || context === 'list-item') {
    return { status: 'error', message: 'forbidden container nesting', start: opener.start, safeEnd: opener.contentEnd, category: 'semantic' };
  }
  const { header } = start;
  if (header.kind === 'error') {
    lines.advance();
    return { status: 'error', message: header.message, start: opener.start, safeEnd: opener.contentEnd };
  }
  const containerType = header.kind === 'typed' ? header.type : null;
  const title = header.kind === 'typed' ? header.title : null;
  if (depth > state.frameLimit) return frameLimitExceeded;
  const index = state.containers ??= new ContainerIndex(lines, state);
  lines.advance();
  const unclosed = { status: 'error', message: 'unclosed fenced container', start: opener.start, safeEnd: opener.contentEnd, category: 'syntax' } as const;
  // Recovery can resume inside a failed body. Its fences are that body's, up to the one that would have closed it.
  if (state.recovery?.failedFenced !== undefined) {
    if (fencedCloserRun(text, opener, state.inlineWork) >= state.recovery.failedFenced) delete state.recovery.failedFenced;
    return unclosed;
  }
  // No later line can close it. The opener alone: the lines after it are read again as what they are, and only
  // once (review 2026-11-09)
  if (index.fencedAfter[opener.number]! < start.run) return unclosed;

  const body = readFencedBody(lines, opener, start.run, state, depth);
  if (body.status === 'resource') return body;
  if (body.status === 'error') {
    // A geometry fault owns the matching closer. Recovery from a block fault resumes inside the failed body.
    if (body.atCloser) lines.advance();
    else if (state.recovery && !lines.atEnd) state.recovery.failedFenced = start.run;
    // the body's lines before the error were consumed and stay in the recovery, from the opener (spec 7.5)
    return { ...body, from: opener.start };
  }
  const closer = lines.advance()!; // The body stopped on the matching fence.
  const node: FencedContainer = { type: 'container', form: 'fenced', containerType, title, children: body.children };
  annotations.set(node, opener.start, closer.contentEnd);
  return { status: 'ok', node, start: opener.start, end: closer.contentEnd, nodeCount: 1 + body.nodeCount };
}

export function readLinedContainer(
  lines: LineCursor,
  state: BlockState,
  context: ContainerContext,
  depth: number,
  start: Extract<LineStart, { kind: 'lined' }>,
): BlockResult {
  const { annotations } = state;
  const line = lines.current!;
  const fence = start.fence;
  if (context !== 'document') {
    return { status: 'error', message: 'forbidden container nesting', start: line.start, safeEnd: fence.contentEnd, category: 'semantic' };
  }

  let containerType: string | null = null;
  let title: string | null = null;
  const header = start.header;
  if (header) {
    if (header.kind === 'error') {
      // past the header and its fence: recovery goes on after them (review 2026-11-09: an endless loop)
      lines.advance();
      lines.advance();
      return { status: 'error', message: header.message, start: line.start, safeEnd: fence.contentEnd, category: header.category ?? 'syntax' };
    }
    if (header.kind === 'typed') {
      containerType = header.type;
      title = header.title;
    }
    lines.advance(); // header line
  }
  if (depth > state.frameLimit) return frameLimitExceeded;
  const index = state.containers ??= new ContainerIndex(lines, state);
  lines.advance(); // opener fence
  if (index.linedAfter[fence.number]! < start.run) {
    // No later line can close it. The opener alone: the lines after it are read again as what they are, and only
    // once (review 2026-11-09)
    return { status: 'error', message: 'unclosed lined container', start: line.start, safeEnd: fence.contentEnd, category: 'syntax' };
  }
  // The body ends where its own sequence meets a fence that closes it (§15.1, step 1).
  const scope = sequenceScope(state, 'lined-body', { closer: { kind: 'lined', run: start.run } });
  const body = parseBlockSequence(lines, state, scope, depth);
  if (body.status === 'resource') return body;
  if (body.status === 'error') {
    // the body's lines before the error were consumed and stay in the recovery, from the opener (spec 7.5)
    return { ...body, from: line.start };
  }
  const closer = lines.current;
  if (closer === null) {
    // Every fence that could close the container stood inside a literal: the body has no end.
    return { status: 'error', message: 'unclosed lined container', start: line.start, safeEnd: lines.lineAt(lines.lineCount)!.contentEnd, category: 'syntax' };
  }
  if (body.blocks.length === 0) {
    return { status: 'error', message: 'empty container', start: line.start, safeEnd: closer.contentEnd, category: 'semantic' };
  }
  lines.advance(); // closer
  const node: LinedContainer = {
    type: 'container',
    form: 'lined',
    containerType,
    title,
    children: body.blocks as LinedContainer['children'],
  };
  annotations.set(node, line.start, closer.contentEnd);
  return { status: 'ok', node, start: line.start, end: closer.contentEnd, nodeCount: 1 + body.nodeCount };
}
