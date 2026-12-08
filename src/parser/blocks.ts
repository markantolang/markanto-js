import type { InlineText } from './inline/text.ts';
import { prefixUnits } from '../shared/line-prefixes.ts';
import { isAsciiBlankCode } from './inline/unicode.ts';
export { isAsciiBlankCode } from './inline/unicode.ts';
import type { InlineWork } from './inline/work.ts';
import type { CodeBlock, CommentBlock, DocumentBlock, Heading, HorizontalRule, MathBlock, Paragraph } from '../ast.ts';
import type { SourceAnnotationBuilder } from '../parser-contract.ts';
import type { LineCursor, PhysicalLine } from '../source/index.ts';
import { FirstFencedSlot } from './first-slot.ts';
import type { ContainerIndex } from './container-index.ts';
import { commentCloseOnLine } from './literal-lines.ts';
import { attachStandaloneId, trimAsciiBlankEnd } from './block-id.ts';
import { blockResourceLine, hardBreakStart, parseParagraphInline, type ParagraphLine } from './paragraph.ts';
import { parseInline, readRun } from './inline/scanner.ts';
import { GridCodeSpans } from './inline/grid-code-spans.ts';
import { findInSlice } from '../source/search.ts';
import { readFencedContainer, readLinedContainer } from './containers.ts';
import { readBlockResource, resourceLine, type ResourceClaim } from './resources.ts';
import { recognizeQuote } from './quotes.ts';
import { recognizeList } from './lists.ts';
import { readTable, rowCells, tableHeader, type TableHeader } from './tables.ts';
import { skipLeadingWhitespace, stripTextEdges, trimTrailingWhitespace } from './inline/text-edges.ts';
import { takeLine, LineFacts, type TakeLine, type StartOf } from './line-facts.ts';
import { lineStart, literalLine, type LineScope, type LineStart, type LineMemo } from './line-start.ts';

/** Optional counter for structural loops with no character probe or line-cursor operation. */
export interface BlockWork { steps: number }

export interface BlockState extends LineMemo {
  work?: BlockWork;
  inlineWork: InlineWork;
  text: string;
  annotations: SourceAnnotationBuilder;
  onAdvisory: Advisory;
  matrixLimit: number;
  remainingSlots: number;
  remainingPrefixes: number;
  frameLimit: number;
  containers?: ContainerIndex;
  /** The opener run of a fenced container whose body failed. Until its closer has passed, recovery reads
   * every fenced fence as that body's, never as the opener of a container of its own. */
  recovery?: { failedFenced?: number };
}

export const frameLimitExceeded = { status: 'resource', message: 'structural frame budget exceeded' } as const;

type BlockResource = { readonly status: 'resource'; readonly message: string };

type TextStart = { kind: 'table'; header: TableHeader } | { kind: 'resource'; claim: ResourceClaim };

/** A text reader stopped before consuming this line. An absent block still needs classification.
 * A null block records that neither a table nor a standalone resource claimed the line. */
export interface NextLine { facts: LineFacts; block?: TextStart | null }

export interface BlockFault {
  readonly status: 'error';
  readonly message: string;
  readonly start: number;
  readonly safeEnd: number;
  readonly category?: 'syntax' | 'semantic';
  /** Recovery owns the consumed input. A diagnostic can point inside it or look ahead past it. */
  readonly from?: number;
  readonly recoveryEnd?: number;
}

interface ReadBlock {
  readonly status: 'ok';
  readonly trailingBlank?: boolean;
  readonly node: DocumentBlock;
  readonly start: number;
  readonly end: number;
  readonly nodeCount: number;
}

export type RecoveryPart = BlockFault | ReadBlock;
export type BlockResult = (BlockResource | ReadBlock | (BlockFault & { following?: RecoveryPart[] })) & { readonly next?: NextLine };

/**
 * The structural context a block is recognised in. Containers are only
 * legal at document level or as direct `lined -> fenced` children; a nested
 * container anywhere else is a semantic error.
 */
export type ContainerContext = 'document' | 'lined-body' | 'fenced-body' | 'grid-cell' | 'quote' | 'list-item';

export type Advisory = (message: string, start: number, end: number) => void;

export interface SequenceRequest {
  lines: LineCursor;
  scope: LineScope;
  depth: number;
  onBlock?: (node: DocumentBlock, start: number, end: number) => string | void;
}
export type BlockFrame<T> = Generator<SequenceRequest, T, BlockSequenceResult>;

/** A frame yields the logical lines of one item or one quote level. Resume it after
 * those blocks finish. Only the two grammar-bounded container levels use host calls. */
function finishFrames<T>(root: BlockFrame<T>, state: BlockState): T {
  const stack: BlockFrame<BlockSequenceResult>[] = [];
  let body: BlockSequenceResult | undefined;
  for (;;) {
    if (state.work) state.work.steps += 1;
    const frame = stack.at(-1);
    let request: SequenceRequest;
    if (frame === undefined) {
      const step = body === undefined ? root.next() : root.next(body);
      if (step.done) return step.value;
      request = step.value;
    } else {
      const step = body === undefined ? frame.next() : frame.next(body);
      if (step.done) {
        stack.pop();
        body = step.value;
        continue;
      }
      request = step.value;
    }
    body = undefined;
    stack.push(readSequence(request.lines, state, request.scope, request.depth, request.onBlock));
  }
}

/** What ends a sequence of blocks on its baseline: a container's closer, and in a fenced body a Grid separator. */
type SequenceEnd = Pick<LineScope, 'closer' | 'grid'>;

/** The scope of a sequence of blocks: its context, what ends it, and the caches its lines share. */
export function sequenceScope(state: BlockState, context: ContainerContext, end: SequenceEnd = {}): LineScope {
  return {
    context, memo: state, starts: new WeakMap(), work: state.inlineWork, ...end,
    // An inner lined closer immediately followed by its outer closer signals forbidden nesting.
    nestedLined: header => state.containers?.doubleLined[header.number + 2] === 1,
  };
}

export function recognizeBlock(lines: LineCursor, state: BlockState, scope: LineScope, start: LineStart,
  next: NextLine | undefined): BlockResult {
  return finishFrames(readBlock(lines, state, scope, 0, start, next), state);
}

/** Dispatch on the line's classification (§15.1): each reader is entered only by the start that names it. */
function* readBlock(lines: LineCursor, state: BlockState, scope: LineScope, depth: number, start: LineStart,
  next: NextLine | undefined): BlockFrame<BlockResult> {
  const { text } = state;
  const { context } = scope;
  switch (start.kind) {
    case 'lined': return readLinedContainer(lines, state, context, depth + 1, start);
    case 'fenced': return readFencedContainer(lines, state, context, depth + 1, start);
    case 'comment': return readComment(lines, text, start.contentStart);
    case 'fence': return readFence(lines, text, start);
    case 'heading': {
      const heading = readHeading(lines, state, start, next?.facts);
      return context === 'list-item' && heading.status === 'ok'
        ? { status: 'error', message: 'heading not permitted in list item', start: heading.start, safeEnd: heading.end, category: 'semantic' }
        : heading;
    }
    case 'thematicBreak': {
      const horizontalRule = readHorizontalRule(lines, start);
      return context === 'list-item' && horizontalRule.status === 'ok'
        ? { status: 'error', message: 'thematic break not permitted in list item', start: horizontalRule.start, safeEnd: horizontalRule.end, category: 'semantic' }
        : horizontalRule;
    }
    case 'list': case 'quote': {
      const result = start.kind === 'list'
        ? yield* recognizeList(lines, state, start.marker, depth + 1, scope)
        : yield* recognizeQuote(lines, state, depth, start, scope);
      if (result.status === 'ok' && context !== 'list-item' && context !== 'quote') {
        state.remainingPrefixes -= prefixUnits(result.node, state.remainingPrefixes);
      }
      return result;
    }
    case 'text': break;
    // The sequence that owns the line takes these itself, and a Setext underline exists only after a paragraph line.
    case 'blank': case 'attribution': case 'boundary': case 'suffix': case 'footnote': case 'setext':
      throw new Error(`block dispatch was given a ${start.kind} line`);
  }
  const startOf: StartOf = (line, following, position) =>
    lineStart(text, line, following, scope, position);
  let range = next?.facts.tables;
  const take = (): LineFacts => {
    const facts = takeLine(lines, text, state.inlineWork, startOf, range);
    range = facts.tables;
    return facts;
  };
  const facts = next?.facts ?? take();
  const block = next?.block !== undefined ? next.block : textBlockStart(facts, lines.peek(1));
  let result: BlockResult;
  switch (block?.kind) {
    case 'table':
      result = readTable(lines, state, facts, block.header, () => {
        const following = lines.peek(1);
        if (interruptsTable(startOf(lines.current!, following, 'first'))) return null;
        const row = take();
        return { facts: row, block: textBlockStart(row, following, 'tableBody') };
      });
      break;
    case 'resource': result = readBlockResource(lines, state, facts, block.claim); break;
    default: result = recognizeParagraph(lines, state, facts, take, startOf);
  }
  // A resource, or a row diagnosed after commitment, can finish inside a text range.
  // Hand the remaining tables to the next line even when this reader needed no lookahead.
  if (!result.next && range && lines.current && lines.current.contentEnd <= range.end) return { ...result, next: { facts: take() } };
  return result;
}

function textBlockStart(facts: LineFacts, next: PhysicalLine | null, position: 'block' | 'tableBody' = 'block'): TextStart | null {
  const following = next && { text: facts.text, start: next.start, end: next.contentEnd };
  if (position === 'block') {
    const header = tableHeader(facts, following);
    if (header) return { kind: 'table', header };
  }
  const claim = resourceLine(facts, following);
  // A malformed opener with row evidence stays in the table. Otherwise dispatch gets its original claim.
  if (position === 'tableBody' && claim && 'error' in claim && rowCells(facts)) return null;
  return claim && { kind: 'resource', claim };
}

/** At a table body only a well-formed structural opener takes the line (§12.3.1).
 * Content and placement errors in the block it opens remain that block's responsibility. */
function interruptsTable(start: LineStart): boolean {
  switch (start.kind) {
    case 'text': return false;
    case 'list': return !('error' in start.marker) && start.marker.indent === 0;
    case 'quote': return !('error' in start.prefix) && start.prefix.depth === 1;
    case 'suffix': return start.id !== undefined;
    case 'lined': return start.header?.kind !== 'error';
    case 'fenced': return start.header.kind !== 'error';
    case 'fence': return start.info !== null;
    case 'heading': return start.suffix.error === undefined;
    case 'thematicBreak': return !start.mixed && start.suffix.error === undefined;
    default: return true;
  }
}

export type BlockSequenceResult =
  | BlockResource
  // `next` is the line that ended the sequence, when a text range reaches past it: a Grid's next cell reads on in it.
  | { readonly status: 'ok'; readonly blocks: DocumentBlock[]; readonly nodeCount: number; readonly next?: NextLine; readonly boundary?: Extract<LineStart, { kind: 'boundary' }> }
  | (BlockFault & { readonly next?: NextLine; following?: RecoveryPart[] });

/** Read to a boundary of this scope or the end of its logical lines. The owner consumes the boundary. */
export function parseBlockSequence(lines: LineCursor, state: BlockState, scope: LineScope, depth: number,
  first?: NextLine): BlockSequenceResult {
  return finishFrames(readSequence(lines, state, scope, depth, undefined, first), state);
}

function* readSequence(lines: LineCursor, state: BlockState, scope: LineScope, depth: number,
  onBlock?: SequenceRequest['onBlock'], inherited?: NextLine): BlockFrame<BlockSequenceResult> {
  const { context } = scope;
  const { text, annotations } = state;
  const blocks: DocumentBlock[] = [];
  let nodeCount = 0;
  let separatedByBlank = true;
  // Positions that carry no identity slot (spec §5.3): a `{#id}` here — standalone
  // line, trailing suffix, or same-line on a heading/paragraph — is a semantic
  // scope error, not a value the AST may hold and `validate()` has to catch.
  const idForbiddenScope = context === 'list-item' || context === 'quote' || context === 'grid-cell';
  const slot = context === 'fenced-body' && scope.grid ? new FirstFencedSlot(state.recovery !== undefined) : undefined;
  function idFault(message: string, start: number, safeEnd: number, ordinary: 'valid' | 'invalid', from = start): BlockFault | undefined {
    const fault = { status: 'error', message, start, safeEnd, category: 'semantic' } as const;
    if (slot) slot.recordId({ ...fault, from }, ordinary);
    else if (idForbiddenScope) return fault;
    else if (ordinary === 'invalid') return { ...fault, category: 'syntax' };
    return undefined;
  }
  let boundary: Extract<LineStart, { kind: 'boundary' }> | undefined;
  let next = inherited;
  while (!lines.atEnd) {
    const first = next;
    next = undefined;
    const current = lines.current!;
    const start = lineStart(text, current, lines.peek(1), scope, 'first');
    if (start.kind === 'blank') {
      lines.takeBlankLines();
      separatedByBlank = true;
      continue;
    }
    if (start.kind === 'boundary') {
      boundary = start;
      next = first;
      break;
    }
    if (start.kind === 'suffix') {
      lines.advance();
      const message = start.id !== undefined && separatedByBlank
        ? 'block id after blank line'
        : 'invalid block id suffix';
      const fault = idFault(message, current.start, current.contentEnd, 'invalid');
      if (fault) return fault;
      separatedByBlank = false;
      continue;
    }
    const result = yield* readBlock(lines, state, scope, depth, start, first);
    next = result.next;
    if (result.status === 'resource') return result;
    if (result.status === 'error') {
      // With an unresolved ID, only the boundary can tell us which fault came first.
      if (slot?.hasId) {
        if (lines.current === current) lines.advance();
        const last = lines.current ? lines.current.number - 1 : lines.lineCount;
        const { message, start, safeEnd, category } = result;
        slot.recordError({ status: 'error', message, start, safeEnd, category: category ?? 'syntax',
          from: current.start, recoveryEnd: lines.lineAt(last)!.contentEnd });
        separatedByBlank = false;
        continue;
      }
      // Only a reader on the same baseline can inherit its remaining tables.
      if (context !== 'list-item' && context !== 'quote') return result;
      const { next: _next, ...fault } = result;
      return fault;
    }
    const id = (result.node as { id?: string }).id;
    if ((idForbiddenScope || slot) && id !== undefined) {
      const fault = idFault(`block id {#${id}} not permitted at ${slot ? 'grid-cell' : context} scope`, result.start, result.end, 'valid');
      if (fault) return fault;
    }
    let blockEnd = result.end;
    const suffixLine = result.trailingBlank ? null : lines.current;
    if (suffixLine !== null) {
      const suffix = lineStart(text, suffixLine, lines.peek(1), scope, 'first');
      if (suffix.kind === 'suffix') {
        next = undefined;
        lines.advance();
        const attached = !idForbiddenScope && attachStandaloneId(result.node, suffix.id);
        if (attached) blockEnd = suffixLine.contentEnd;
        if (slot || !attached) {
          const fault = idFault('invalid block id suffix', suffixLine.start, suffixLine.contentEnd, attached ? 'valid' : 'invalid', result.start);
          if (fault) return fault;
        }
      }
    }
    annotations.set(result.node, result.start, blockEnd);
    const problem = onBlock?.(result.node, result.start, blockEnd);
    if (problem) return { status: 'error', message: problem, category: 'semantic', start: result.start,
      safeEnd: blockEnd, from: result.start };
    if (slot?.hasId) slot.recordBlock(result, blockEnd);
    blocks.push(result.node);
    nodeCount += result.nodeCount;
    separatedByBlank = result.trailingBlank === true;
  }
  if (slot?.hasId) {
    const last = lines.current ? lines.current.number - 1 : lines.lineCount;
    const fault = slot.resolve(boundary?.separator !== undefined, lines.lineAt(last)!.contentEnd, state.inlineWork);
    if (fault) return fault;
  }
  return { status: 'ok', blocks, nodeCount, ...(next && { next }), ...(boundary && { boundary }) };
}

function readComment(lines: LineCursor, text: string, valueStart: number): BlockResult {
  const opener = lines.current!;
  let current: PhysicalLine | null = opener;
  let last = opener;
  const parts: string[] = [];
  while (current) {
    if (current !== opener && lines.hasPrefix && lines.isWhitespaceOnly(current)) {
      last = lines.takeBlankLines({ kind: 'comment', parts });
    } else {
      const start = current === opener ? valueStart : current.start;
      const closer = commentCloseOnLine(text, current, start);
      if (closer >= 0) {
        lines.advance();
        if (!onlyAsciiBlank(text, closer + 3, current.contentEnd)) {
          return { status: 'error', message: 'content after comment closer', start: opener.start, safeEnd: current.contentEnd };
        }
        parts.push(text.slice(start, closer));
        const node: CommentBlock = { type: 'commentBlock', value: parts.join('\n') };
        return { status: 'ok', node, start: opener.start, end: current.contentEnd, nodeCount: 1 };
      }
      parts.push(text.slice(start, current.contentEnd));
      last = current;
      lines.advance('comment');
    }
    current = lines.current;
  }
  return { status: 'error', message: 'unclosed comment', start: opener.start, safeEnd: last.contentEnd };
}

function readFence(lines: LineCursor, text: string, fence: Extract<LineStart, { kind: 'fence' }>): BlockResult {
  const opener = lines.current!;
  const { info } = fence;
  lines.advance('fence');
  const parts: string[] = [];
  let closer: PhysicalLine | null = null;
  let lastConsumed: PhysicalLine = opener;
  while (!lines.atEnd) {
    const candidate = lines.current!;
    if (lines.hasPrefix && lines.isWhitespaceOnly(candidate)) {
      lastConsumed = lines.takeBlankLines({ kind: 'fence', parts });
      continue;
    }
    if (literalLine(text, candidate, fence) === 'boundary') {
      closer = lines.advance();
      break;
    }
    parts.push(text.slice(candidate.start, candidate.contentEnd));
    lastConsumed = candidate;
    lines.advance('fence');
  }
  const safeEnd = (closer ?? lastConsumed).contentEnd;
  if (info === null) {
    return { status: 'error', message: 'code fence info string must be one token: only the language stands after the fence, as in ```python', start: opener.start, safeEnd };
  }
  if (closer === null) {
    return { status: 'error', message: 'unclosed code fence', start: opener.start, safeEnd };
  }
  const value = parts.join('\n');
  const node: CodeBlock | MathBlock = info === 'math'
    ? { type: 'mathBlock', value }
    : { type: 'codeBlock', value, ...(info.length === 0 ? {} : { lang: info }) };
  return { status: 'ok', node, start: opener.start, end: closer.contentEnd, nodeCount: 1 };
}

function readHorizontalRule(lines: LineCursor, rule: Extract<LineStart, { kind: 'thematicBreak' }>): BlockResult {
  const line = lines.advance()!;
  const { suffix, mixed } = rule;
  if (suffix.error !== undefined) {
    return { status: 'error', message: suffix.error, start: line.start, safeEnd: line.contentEnd };
  }
  if (mixed) {
    return { status: 'error', message: 'mixed thematic-break characters', start: line.start, safeEnd: line.contentEnd };
  }
  const node: HorizontalRule = {
    type: 'horizontalRule',
    ...(suffix.id === undefined ? {} : { id: suffix.id }),
  };
  return { status: 'ok', node, start: line.start, end: line.contentEnd, nodeCount: 1 };
}

export function closingHashes(text: InlineText, start: number, end: number): number {
  let run = end;
  while (run > start && text.charCodeAt(run - 1) === 0x23) run -= 1;
  return run === start || text.charCodeAt(run - 1) === 0x20 ? run : end;
}

function readHeading(lines: LineCursor, state: BlockState, heading: Extract<LineStart, { kind: 'heading' }>, facts?: LineFacts): BlockResult {
  const { text, annotations, onAdvisory, inlineWork } = state;
  const line = lines.current!;
  const { level, afterMarker, suffix } = heading;
  lines.advance();
  if (suffix.error !== undefined) {
    return { status: 'error', message: suffix.error, start: line.start, safeEnd: line.contentEnd };
  }

  let contentEnd = trimAsciiBlankEnd(text, afterMarker, suffix.bodyEnd);
  const hashesStart = closingHashes(text, afterMarker, contentEnd);
  if (hashesStart < contentEnd) contentEnd = trimAsciiBlankEnd(text, afterMarker, hashesStart);
  const contentStart = skipLeadingWhitespace(text, afterMarker, contentEnd, inlineWork);
  contentEnd = trimTrailingWhitespace(text, contentStart, contentEnd, inlineWork);
  if (contentEnd <= contentStart) {
    return { status: 'error', message: 'empty heading', start: line.start, safeEnd: line.contentEnd };
  }
  const inline = facts ? readRun(facts.tables, contentStart, contentEnd, annotations, { onAdvisory })
    : parseInline(text, contentStart, contentEnd, annotations, { onAdvisory }, inlineWork);
  if (inline.status === 'error') return { status: 'error', message: inline.message, start: line.start, safeEnd: line.contentEnd, ...(inline.category === undefined ? {} : { category: inline.category }) };
  inline.nodeCount -= stripTextEdges(inline.nodes, inlineWork);
  if (inline.nodes.length === 0) return { status: 'error', message: 'empty heading', start: line.start, safeEnd: line.contentEnd };
  const node: Heading = {
    type: 'heading',
    level: level as Heading['level'],
    children: inline.nodes as Heading['children'],
    ...(suffix.id === undefined ? {} : { id: suffix.id }),
  };
  return { status: 'ok', node, start: line.start, end: line.contentEnd, nodeCount: 1 + inline.nodeCount };
}

/** Only a soft-break run containing a backtick could cross the first Grid separator it meets. */
function gridSpansBefore(first: LineFacts, consumed: ParagraphLine[], separator: PhysicalLine): GridCodeSpans | null {
  const { text, work } = first;
  let from = consumed.length;
  while (from > 0 && hardBreakStart(text, consumed[from - 1]!, consumed[from - 1]!.contentEnd, work) === null) from -= 1;
  work.step(consumed.length - from);
  if (from === consumed.length) return null;
  const runStart = consumed[from]!.start;
  work.step(separator.start - runStart);
  if (findInSlice(text, '`', runStart, separator.start) < 0) return null;
  const spans = new GridCodeSpans(first.tables);
  for (let i = from; i < consumed.length; i += 1) spans.scanLine(consumed[i]!.start, consumed[i]!.contentEnd);
  return spans;
}

/**
 * Whether the paragraph's inline sequence runs on from the separator line under the cursor to the closing run that
 * ends at `close`. A hard break at a line's end stops it, and so does a line that starts a table or a resource.
 */
function sequenceRunsOn(lines: LineCursor, first: LineFacts, close: number): boolean {
  const { text, work, tables } = first;
  for (let ahead = 0; ; ahead += 1) {
    work.step();
    const line = lines.peek(ahead)!;
    const facts = new LineFacts(text, line.start, line.contentEnd, work, tables);
    if (ahead > 0 && textBlockStart(facts, lines.peek(ahead + 1))) return false;
    if (close <= line.contentEnd) return true;
    if (hardBreakStart(text, facts, line.contentEnd, work) !== null) return false;
  }
}

/** A paragraph goes on while its next line is text to the classifier and to the two inline questions (§15.1). */
function recognizeParagraph(lines: LineCursor, state: BlockState, first: LineFacts, take: TakeLine,
  startOf: StartOf): BlockResult {
  const { text, annotations, onAdvisory, inlineWork } = state;
  const opener = lines.advance()!;
  const consumed: ParagraphLine[] = [{ ...opener, inlineStart: first.inlineStart, inlineEnd: first.inlineEnd }];
  let spans: GridCodeSpans | null = null;
  let next: NextLine | undefined;
  while (!lines.atEnd) {
    inlineWork.step();
    const line = lines.current!;
    const following = lines.peek(1);
    const start = startOf(line, following, 'continuation');
    if (start.kind === 'setext') {
      lines.advance();
      return { status: 'error', message: 'setext heading not permitted', start: opener.start, safeEnd: line.contentEnd };
    }
    let inCode = false;
    if (start.kind === 'boundary' && start.separator) {
      spans ??= gridSpansBefore(first, consumed, line);
      inCode = spans?.crosses(line.start, close => sequenceRunsOn(lines, first, close)) === true;
    }
    if (start.kind !== 'text' && !inCode) break;
    const facts = take();
    const block = inCode ? null : textBlockStart(facts, following);
    if (block) { next = { facts, block }; break; }
    consumed.push({ ...line, inlineStart: facts.inlineStart, inlineEnd: facts.inlineEnd, ...(inCode && { inCode }) });
    lines.advance();
    if (spans !== null) {
      spans.scanLine(line.start, line.contentEnd);
      if (hardBreakStart(text, facts, line.contentEnd, inlineWork) !== null) spans = null;
    }
  }
  const start = opener.start;
  const end = consumed[consumed.length - 1]!.contentEnd;
  const inline = parseParagraphInline(text, consumed, annotations, onAdvisory, inlineWork, first.tables);
  if (inline.status === 'error') return { status: 'error', message: inline.message, start, safeEnd: end,
    ...(inline.category && { category: inline.category }), ...(next && { next }) };
  const problem = blockResourceLine(inline.children, inlineWork);
  if (problem) return { status: 'error', message: problem, start, safeEnd: end, category: 'semantic', ...(next && { next }) };
  const node: Paragraph = { type: 'paragraph', children: inline.children };
  // Paragraph recognition consumes its continuation lines. Only the first
  // line of a fresh block gets the §1.2 discarded-indentation advisory.
  if (indentedAsCode(text, opener)) {
    onAdvisory(DROPPED_INDENTATION, start, end);
  }
  return {
    status: 'ok',
    node,
    start, end,
    nodeCount: 1 + inline.nodeCount,
    ...(next && { next }),
  };
}

const DROPPED_INDENTATION = 'leading indentation on this block is dropped, not preserved (§1.2): Markanto has no indented code block — use a fenced code block for code';

/** Four or more leading spaces, or a tab among the leading blanks: the surface CommonMark reads as indented code (§1.2, §7.4). */
function indentedAsCode(text: string, line: PhysicalLine): boolean {
  let spaces = 0;
  for (let index = line.start; index < line.contentEnd; index += 1) {
    const code = text.charCodeAt(index);
    if (code === 0x09) return true;
    if (code !== 0x20) break;
    spaces += 1;
  }
  return spaces >= 4;
}

export function leadingSpaces(text: string, line: PhysicalLine): number {
  if (line.indentEnd !== undefined) return line.indentEnd - line.start;
  let count = 0;
  while (line.start + count < line.contentEnd && text.charCodeAt(line.start + count) === 0x20) count += 1;
  return count;
}

export function runLength(text: string, start: number, code: number, end: number, work?: InlineWork): number {
  let count = 0;
  while (start + count < end && text.charCodeAt(start + count) === code) count += 1;
  work?.step(count);
  return count;
}

export function onlyAsciiBlank(text: string, start: number, end: number, work?: InlineWork): boolean {
  for (let index = start; index < end; index += 1) {
    work?.step();
    if (!isAsciiBlankCode(text.charCodeAt(index))) return false;
  }
  return true;
}
