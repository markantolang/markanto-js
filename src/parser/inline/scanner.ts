import { cellLiteralProblem, decodeCellPipes } from './cell.ts';
import { tokenAt, type Lexeme } from './lexemes.ts';
import type { InlineText } from './text.ts';
import type { DownloadResourceAttributes, ImageResourceAttributes, Inline, InlineImage, Link, MetadataSpanAttributes, Text } from '../../ast.ts';
import type { SourceAnnotationBuilder } from '../../parser-contract.ts';
import { hasAttrs, validateAttributeContext, type MOpenResult } from '../resources.ts';
import type { Advisory } from '../blocks.ts';
import { cutDestinationMessage, type CutDestination, type LinkTarget } from './destinations.ts';
import type { InlineWork } from './work.ts';
import { InternalRangeError } from '../../shared/internal-range-error.ts';
import { InlineTables } from './boundaries.ts';
import { passOf, type InlineClosers, type Sequence } from './brackets.ts';
import { at, isInlineStart, ordinaryEnd, literalDelimiterEscape, delimiterAt, canOpen, canClose, escapable } from './tokens.ts';
import { BLANK_BEFORE_REFERENCE, blankBeforeReference, skipLeadingWhitespace, trimText } from './text-edges.ts';
import { scanEntity } from './entities.ts';
import { asciiAlnum, isAsciiBlankCode, characterClass, codePointAt, codePointBefore, isUnicodeWhitespace } from './unicode.ts';

export type Kind = 'em' | 'strong' | 'deletion' | 'obsolete' | 'insert' | 'mark';

export { inlineStartCharacters } from './tokens.ts';

interface Frame {
  kind: Kind | 'root';
  delimiter: string;
  start: number;
  childrenAt: number;
  recovered: boolean;
}

/** The run's root and the inline containers that may carry its soft breaks (§10.7). */
export function allowsSoftBreak(kind: Inline['type'] | 'root'): boolean {
  return kind === 'root' || kind === 'em' || kind === 'strong' || kind === 'deletion' || kind === 'mark' ||
    kind === 'metadataSpan' || kind === 'link' || kind === 'inlineImage';
}

/** What stays for a whole run: its tables, the closers its scopes ask, and how far its underscore runs are measured. */
export interface ReaderRun {
  readonly tables: InlineTables;
  readonly closers: InlineClosers;
  /** An underscore run is measured once, where the reader first stands in it (§10.8); before this position it is. */
  underscoreEnd: number;
}

/** The reader's state at a position, apart from the nodes it has built: the scope it reads in and what is open there. */
export interface ReaderScope {
  /** The content of the run, of a label or of a wrapper. */
  readonly start: number;
  readonly end: number;
  readonly context: InlineContext;
  /** The sequence whose brackets the scope reads: its own for a run and a wrapper, that around it for a label. */
  readonly sequence: Sequence;
  /** A bracket is open around the wrapper this scope stands in: a `](` here that answers none of its own would cross it. */
  readonly outerOpen?: boolean;
  /** The paired delimiters open in this scope, the innermost last, after the scope's own root frame. */
  readonly frames: readonly Pick<Frame, 'kind' | 'delimiter'>[];
  /** How many frames each delimiter has open in this scope. */
  readonly openCounts: ReadonlyMap<string, number>;
}

/** What the reader finds at a position (`beginsAt`). */
export type Beginning =
  /** The next `length` units are Text as they are written. */
  | { kind: 'text'; length: number }
  /** The source up to `end` spells Text otherwise: a backslash escape, an entity, an underscore run with an escape in it. */
  | { kind: 'spelled'; value: string; end: number }
  /** The innermost open delimiter closes here. */
  | { kind: 'close' }
  /** A paired delimiter opens a frame of this kind. */
  | { kind: 'open'; delimiter: string; frame: Kind }
  /**
   * The extent of code, math or a bare URL. Only a reader producing the node needs to decode its value
   * and apply its content rules.
   */
  | { kind: 'token'; token: Extract<Lexeme, { kind: 'code' | 'math' | 'bare' }> }
  /** A token without inline content of its own, up to `end`. */
  | { kind: 'node'; node: Inline; end: number }
  /** A label or a wrapper opens a scope. */
  | { kind: 'body'; body: Body }
  | { kind: 'fault'; fault: Fault | CutDestination };
// The answers the reader gets most often are built once.
const ONE_UNIT: Beginning = { kind: 'text', length: 1 };
const TWO_UNITS: Beginning = { kind: 'text', length: 2 };
const NESTED_AUTOLINK = 'nested autolink — move the autolink outside the link or image';
const CROSSING_LABEL = '`](` inside a wrapper closes no bracket of the wrapper while one is open before it — close the wrapper first, or write `\\]`';
const CLOSE: Beginning = { kind: 'close' };
const OPEN: Readonly<Record<string, Beginning>> = Object.fromEntries(['*', '_', '**', '__', '~~', '--', '++', '=='].map(
  delimiter => [delimiter, { kind: 'open', delimiter, frame: delimiterKind(delimiter) }]));
interface SoftBreak { position: number; next: number }
export interface ParagraphBreak extends SoftBreak { sourceStart: number; sourceEnd: number }

/** Shared by all scopes in one paragraph run. Successive ranges start in nondecreasing source order. */
class ForwardBreakCursor {
  private readonly breaks: readonly ParagraphBreak[];
  private index = 0;
  private lastStart = 0;

  constructor(breaks: readonly ParagraphBreak[]) { this.breaks = breaks; }

  advance(start: number, end: number): ParagraphBreak | undefined {
    // A backward request would silently skip a break; fail loudly instead.
    if (start < this.lastStart) throw new InternalRangeError(`paragraph breaks asked from ${start} after ${this.lastStart}`);
    this.lastStart = start;
    while (this.index < this.breaks.length && this.breaks[this.index]!.position < start) this.index += 1;
    const boundary = this.breaks[this.index];
    return boundary && boundary.position < end ? boundary : undefined;
  }
}

/** The breaks a token may cross: the paragraph's forward cursor when reading, the written positions when writing. */
export type TokenBreaks =
  | { readonly kind: 'paragraph'; readonly cursor: ForwardBreakCursor }
  | { readonly kind: 'written'; readonly positions: ReadonlyMap<number, number> };

/** The first break in [start, end). The paragraph paid for its cursor when it built the breaks; a written scan pays per unit. */
function advanceToBreak(breaks: TokenBreaks | undefined, start: number, end: number, work: InlineWork): SoftBreak | undefined {
  switch (breaks?.kind) {
    case 'paragraph':
      return breaks.cursor.advance(start, end);
    case 'written':
      if (breaks.positions.size === 0) return undefined;
      for (let position = start; position < end; position += 1) {
        work.step();
        const next = breaks.positions.get(position);
        if (next !== undefined) return { position, next };
      }
      return undefined;
    default:
      return undefined;
  }
}

export interface InlineContext {
  /** Original positions when a paragraph reader strips outer line prefixes. */
  origin?: Uint32Array;
  insideLink?: boolean;
  parentKind?: Kind;
  /** Reports tag-like text (§10.4) of ordinary inline text (§7.8). */
  onAdvisory?: Advisory;
}

export type InlineResult = { status: 'ok'; nodes: Inline[]; nodeCount: number } |
  { status: 'error'; message: string; category?: 'syntax' | 'semantic';
    /** Position of the unfinished token, or the `]` of its destination, in the reader's source. */
    unfinished?: number };

type Fault = Extract<InlineResult, { status: 'error' }>;
type Metadata = Extract<MOpenResult, { status: 'ok' }>;
interface LabelOwner {
  kind: 'label';
  image: boolean;
  target: LinkTarget;
  allowEmpty: boolean;
  wrapper?: Metadata;
  extra?: boolean;
  insideLink?: boolean;
}
type Owner = { kind: 'em' | 'strong' } | { kind: 'metadata'; open: Metadata } |
  LabelOwner;

export interface Body {
  from: number; start: number; end: number; after: number;
  context: InlineContext;
  sequence: Sequence;
  owner?: Owner;
}
function scope(body: Body, outerOpen: boolean) {
  const frames: Frame[] = [{ kind: 'root', delimiter: '', start: body.start, childrenAt: 0, recovered: false }];
  // The oldest line-local frame on this physical line, and the next break within this scope.
  return { ...body, outerOpen, frames, nodes: [] as Inline[], openCounts: new Map<string, number>(),
    expiry: undefined as { from: number; at: number } | undefined };
}

export function parseInline(text: string, start: number, end: number,
  annotations: Pick<SourceAnnotationBuilder, 'set'>, context: InlineContext, work: InlineWork, tableCell = false): InlineResult {
  return readRun(new InlineTables(text, start, end, work, { tableCell }), start, end, annotations, context);
}

export function readRun(tables: InlineTables, start: number, end: number, annotations: Pick<SourceAnnotationBuilder, 'set'>,
  rootContext: InlineContext, options?: { breaks?: readonly ParagraphBreak[]; primary?: Body }): InlineResult {
  const primary = options?.primary;
  const { text, work } = tables;
  // Ordinary paragraphs and headings can return their one annotated slice before allocating frame state.
  const plain = primary || options?.breaks?.length ? start : ordinaryEnd(text, start, end, false);
  if (plain > start && plain === end) {
    work.step(end - start);
    const visit = work.observeReader?.(rootContext.origin);
    visit?.(start);
    visit?.(end);
    const node: Text = { type: 'text', value: text.slice(start, end) };
    annotations.set(node, start, end);
    return { status: 'ok', nodes: [node], nodeCount: 1 };
  }
  return readFrames(tables, start, end, annotations, rootContext, primary, plain, options?.breaks);
}

function readFrames(tables: InlineTables, start: number, end: number, annotations: Pick<SourceAnnotationBuilder, 'set'>,
  rootContext: InlineContext, primary: Body | undefined, plain: number, breaks?: readonly ParagraphBreak[]): InlineResult {
  const { text, work } = tables;
  const visit = work.observeReader?.(rootContext.origin);
  const breakCursor = breaks?.length ? new ForwardBreakCursor(breaks) : undefined;
  const tokenBreaks: TokenBreaks | undefined = breakCursor && { kind: 'paragraph', cursor: breakCursor };
  let current = scope({ from: start, start, end: primary?.after ?? end,
    after: end, context: rootContext, sequence: primary?.sequence ?? { start, end } }, false);
  const parents: (typeof current)[] = [];
  let cursor = plain;
  const enter = (body: Body): void => {
    // A label reads the brackets of the sequence it stands in; a wrapper's content is a sequence of its own.
    const outerOpen = body.sequence === current.sequence ? current.outerOpen
      : current.outerOpen || tables.open(body.from, current.sequence);
    parents.push(current);
    current = scope(body, outerOpen);
    cursor = body.start;
  };
  if (primary) enter(primary);
  const spans = new WeakMap<Inline, { start: number; end: number; recoveredKind?: Kind }>();
  let nodeCount = 0;
  const mergeText = (last: Text, value: string, to: number): void => {
    last.value += value;
    const span = spans.get(last)!;
    span.end = to;
    annotations.set(last, span.start, to);
  };
  const append = (node: Inline, from: number, to: number): void => {
    const { nodes, frames } = current;
    const last = nodes.length > frames[frames.length - 1]!.childrenAt ? nodes[nodes.length - 1] : undefined;
    if (node.type === 'text' && last?.type === 'softBreak') {
      trimText(node, 'start', work);
      if (!node.value) return;
    }
    if (node.type === 'text' && last?.type === 'text') {
      mergeText(last, node.value, to);
      return;
    }
    // Text may coalesce. Recovery can expose a same-kind child, even at a wrapper's root when a
    // line-local frame expires before that child closes. Keep its opener for the nesting diagnostic.
    if (node.type === 'text' || frames.length > 1 || node.type === current.owner?.kind) spans.set(node, { start: from, end: to });
    nodes.push(node); annotations.set(node, from, to); nodeCount += 1;
  };
  if (plain > start) {
    work.step(plain - start);
    visit?.(start);
    append({ type: 'text', value: text.slice(start, plain) }, start, plain);
  }
  const popFrame = (): Frame => {
    const { frames, openCounts } = current;
    const frame = frames.pop()!;
    if (frames.length === current.expiry?.from) current.expiry = undefined;
    openCounts.set(frame.delimiter, openCounts.get(frame.delimiter)! - 1);
    return frame;
  };
  // Leave an unmatched opener and its children in source order. Only the frame that finally owns
  // those children needs to coalesce their text, once, when it closes.
  const recoverFrame = (frame: Frame, parent: Frame): void => {
    const opener = current.nodes[frame.childrenAt - 1]!;
    annotations.set(opener, frame.start, frame.start + frame.delimiter.length);
    spans.set(opener, { start: frame.start, end: frame.start + frame.delimiter.length, recoveredKind: frame.kind as Kind });
    parent.recovered = true;
    nodeCount += 1;
  };
  const takeChildren = (frame: Frame, recoveredOnlyAtLineEnds: boolean): Inline[] | Fault => {
    const { nodes } = current;
    work.step(nodes.length - frame.childrenAt);
    const children = frame.childrenAt === 0 ? nodes : nodes.splice(frame.childrenAt);
    if (frame.recovered) {
      const parent = frame.kind === 'root' ? current.owner?.kind : frame.kind;
      let count = 0;
      work.step(children.length);
      for (const child of children) {
        // A delimiter recovered as Text can expose a direct child of the same kind.
        const span = spans.get(child);
        const kind = span?.recoveredKind ?? child.type;
        if (kind === parent) {
          const start = span!.start;
          const opener = text.charCodeAt(start) === 0x3c ? text.slice(start, start + 3) : delimiterAt(text, start, current.end)!;
          const reason = nestedOpener(parent, opener);
          return error(recoveredOnlyAtLineEnds
            ? reason + '. The enclosing line-local span cannot cross a line end — put the span on one line'
            : reason);
        }
        const last = children[count - 1];
        if (last?.type === 'text' && child.type === 'text') {
          mergeText(last, child.value, span!.end);
          nodeCount -= 1;
        } else children[count++] = child;
      }
      children.length = count;
    }
    return children;
  };
  const run: ReaderRun = { tables, closers: tables, underscoreEnd: cursor };
  for (;;) {
    work.step();

    const { start, end, frames, nodes, openCounts, context } = current;
    // A child scope or a code span may have advanced past the break. Compact just the frames
    // opened since the first local opener on that line. A surviving multiline frame is visited
    // once here: every later line starts its own suffix above it.
    if (current.expiry && cursor >= current.expiry.at) {
      let kept = current.expiry.from;
      work.step(frames.length - kept);
      for (let i = kept; i < frames.length; i++) {
        const frame = frames[i]!;
        if (!allowsSoftBreak(frame.kind)) {
          openCounts.set(frame.delimiter, openCounts.get(frame.delimiter)! - 1);
          recoverFrame(frame, frames[kept - 1]!);
        } else frames[kept++] = frame;
      }
      frames.length = kept;
      current.expiry = undefined;
    }
    if (cursor >= end) {
      visit?.(cursor);
      const unmatched = frames.length - 1;
      work.step(unmatched);
      while (frames.length > 1) {
        const frame = popFrame();
        recoverFrame(frame, frames[frames.length - 1]!);
      }
      const children = takeChildren(frames[0]!, unmatched === 0);
      if ('status' in children) return children;
      if (!current.owner) return { status: 'ok', nodes: children, nodeCount };
      const node = finishBody(current.owner, children, text, work);
      if ('status' in node) return node;
      const { from, after } = current;
      current = parents.pop()!;
      append(node, from, after);
      cursor = after;
      continue;
    }
    const softBreak = breakCursor?.advance(cursor, end);
    if (softBreak?.position === cursor) {
      visit?.(cursor);
      const last = nodes.at(-1);
      if (last?.type === 'text') {
        trimText(last, 'end', work);
        if (!last.value) { nodes.pop(); nodeCount -= 1; }
      }
      if (nodes.at(-1)?.type === 'softBreak') return error('paragraph line contains only Unicode whitespace');
      append({ type: 'softBreak' }, softBreak.sourceStart, softBreak.sourceEnd);
      cursor = softBreak.next;
      continue;
    }
    const plainEnd = ordinaryEnd(text, cursor, softBreak?.position ?? end, current.outerOpen);
    if (plainEnd > cursor) {
      visit?.(cursor);
      // The loop step covers the first unit of this run.
      work.step(plainEnd - cursor - 1);
      append({ type: 'text', value: text.slice(cursor, plainEnd) }, cursor, plainEnd);
      cursor = plainEnd;
      continue;
    }

    const code = text.charCodeAt(cursor);
    const begins = beginsAt(run, current, cursor);
    visit?.(cursor, begins.kind === 'open' ? begins.delimiter : undefined);
    const found = begins.kind === 'token' ? readToken(run, current, cursor, begins.token, tokenBreaks) : begins;
    switch (found.kind) {
      case 'fault': return reportFault(found.fault, tables);
      case 'text':
        // Still text, as every `<` here that is no MIB wrapper or autolink (§10.4).
        if (code === 0x3c && context.onAdvisory !== undefined) {
          const tagEnd = tables.advisoryClose(cursor);
          if (tagEnd >= 0 && tagEnd < end) reportTagLike(text, cursor, end, tagEnd, context.onAdvisory, work);
        }
        append({ type: 'text', value: text.slice(cursor, cursor + found.length) }, cursor, cursor + found.length);
        cursor += found.length;
        continue;
      case 'spelled':
        append({ type: 'text', value: found.value }, cursor, found.end);
        cursor = found.end;
        continue;
      case 'node':
        if (found.node.type === 'footnoteReference') {
          const top = frames[frames.length - 1]!;
          const previous = nodes.length > top.childrenAt ? nodes[nodes.length - 1] : undefined;
          if (previous?.type === 'text') {
            let triviaStart = cursor;
            while (triviaStart > start && isAsciiBlankCode(text.charCodeAt(triviaStart - 1))) triviaStart -= 1;
            work.step(cursor - triviaStart);
            const triviaLength = cursor - triviaStart;
            if (triviaLength > 0 && previous.value.length >= triviaLength) {
              previous.value = previous.value.slice(0, -triviaLength);
              if (previous.value.length === 0) { nodes.pop(); nodeCount -= 1; }
              else {
                const span = spans.get(previous)!;
                span.end = triviaStart;
                annotations.set(previous, span.start, triviaStart);
              }
            }
            // A space or tab that is left came from a character reference. It is content, and no surface keeps it
            // there (§11.7). Whitespace alone at the start of the run is an edge, which the run's reader drops or
            // refuses.
            const edge = parents.length === 0 && frames.length === 1 && nodes.length === 1
              && skipLeadingWhitespace(previous.value, 0, previous.value.length, work) === previous.value.length;
            if (!edge && blankBeforeReference(previous, found.node)) return { ...error(BLANK_BEFORE_REFERENCE), category: 'semantic' };
          }
        }
        append(found.node, cursor, found.end);
        cursor = found.end;
        continue;
      case 'body':
        enter(found.body);
        continue;
      case 'close': {
        const top = frames[frames.length - 1]!;
        if (nodes.length === top.childrenAt) return error('empty inline token');
        popFrame();
        // A matched frame has seen only line-end recovery. Scope-end recovery comes later.
        const children = takeChildren(top, true);
        if ('status' in children) return children;
        nodes.pop(); // opener
        const closeEnd = cursor + top.delimiter.length;
        const fault = scopeBreakError(top.kind as Kind, children);
        if (fault) return fault;
        append(wrap(top.kind as Kind, children), top.start, closeEnd);
        cursor = closeEnd;
        continue;
      }
      case 'open':
        if (softBreak && !current.expiry && !allowsSoftBreak(found.frame)) {
          current.expiry = { from: frames.length, at: softBreak.position };
        }
        nodes.push({ type: 'text', value: found.delimiter });
        frames.push({ kind: found.frame, delimiter: found.delimiter, start: cursor, childrenAt: nodes.length, recovered: false });
        openCounts.set(found.delimiter, (openCounts.get(found.delimiter) ?? 0) + 1);
        cursor += found.delimiter.length;
        continue;
      case 'token': throw new Error('a token is read before it is built');
      default: { const unexpected: never = found; return unexpected; }
    }
  }
}

/**
 * What begins at a position of a run, in the state the reader has there: the one place where inline recognition is
 * decided (§10.4). The reader calls it wherever it stands on a character that can begin something, and builds what
 * the answer names; the formatter calls it for the text it has written, with the state its tree gives, so that an
 * escape is written exactly where the reader would read something else than the Text (§10.8). It reads the text from
 * the position on, the one code point before it, the tables' answers about the text after it, and the one answer
 * about the text before it that the closers give: whether a bracket of the sequence is open (§10.5.1).
 */
export function beginsAt(run: ReaderRun, scope: ReaderScope, cursor: number): Beginning {
  const { tables, closers } = run;
  const { text, work } = tables;
  const { start, end, context, frames, openCounts } = scope;
  const top = frames[frames.length - 1]!;
  if (top.kind !== 'root' && at(text, cursor, end, top.delimiter) && canClose(text, cursor, top.delimiter, start, end)) {
    const longer = delimiterAt(text, cursor, end);
    if (longer !== null && longer !== top.delimiter && (openCounts.get(longer) ?? 0) > 0 &&
        (longer[0] !== top.delimiter[0] || !at(text, cursor, end, longer + top.delimiter))) {
      return fault('overlapping inline tokens');
    }
    return CLOSE;
  }
  const code = text.charCodeAt(cursor);
  if (!isInlineStart(code)) {
    // The label would cross the wrapper (§10.5.1, §10.6).
    return code === 0x5d && scope.outerOpen && cursor + 1 < end && text.charCodeAt(cursor + 1) === 0x28 &&
      !closers.open(cursor, scope.sequence) ? fault(CROSSING_LABEL) : ONE_UNIT;
  }

  if (code === 0x21 || code === 0x5b) {
    const body = labelBody(cursor, context, false, closers, scope.sequence);
    if (body && 'status' in body) return { kind: 'fault', fault: body };
    if (body) return { kind: 'body', body };
  }
  const word = code === 0x68 && characterClass(codePointBefore(text, cursor, start)) === 'W';
  // Only a superscript, a subscript and a bare URL give way to an open bracket (§10.5.1). A token is read as the
  // bracket pass reads it, to the end of the sequence: in a label it ends before the label's `]`, since the pass
  // passed it whole; in a run that is being written, one that would not is no Text.
  const open = (code === 0x5e || code === 0x7e || code === 0x68) && closers.open(cursor, scope.sequence);
  const token = word ? null : tokenAt(tables, cursor, scope.sequence.end, open);
  if (token) switch (token.kind) {
    case 'code': case 'math': case 'bare': return { kind: 'token', token };
    case 'escape': return { kind: 'spelled', end: token.end, value: text.slice(cursor + 1, token.end) };
    case 'entity': return { kind: 'spelled', end: token.end, value: token.value };
    case 'sup': case 'sub':
      return literalNode(tables, { type: token.kind, value: token.value }, token.end);
    case 'autolink':
      if (context.insideLink) return fault(NESTED_AUTOLINK);
      return literalNode(tables, { type: 'autolink', kind: token.domain, value: token.value }, token.end);
    case 'note':
      if (context.insideLink) return fault('nested footnote reference — move the reference after the link or image');
      return { kind: 'node', node: { type: 'footnoteReference', identifier: text.slice(cursor + 2, token.end - 1) }, end: token.end };
    case 'fault': return { kind: 'fault', fault: { ...error(token.message), ...(code === 0x3c && { unfinished: cursor }),
      ...(token.category && { category: token.category }) } };
    case 'tag': {
      const opener = token.tag;
      const kind = opener === '<i>' ? 'em' : 'strong';
      if (top.kind === kind || top.kind === 'root' && context.parentKind === kind) {
        return fault(nestedOpener(kind, opener));
      }
      const close = tables.wrapperEnd(opener, token.end);
      if (close < 0 || close + 4 > end) return unfinished(cursor, context.insideLink ? 'unclosed inline wrapper — close the wrapper inside the label' : 'unclosed inline wrapper');
      if (close === token.end) return fault('empty inline token');
      return { kind: 'body', body: { from: cursor, start: token.end, end: close, after: close + 4, owner: { kind },
        context: { ...context, parentKind: kind }, sequence: { start: token.end, end: close } } };
    }
    case 'metadata': {
      const close = tables.wrapperEnd('<m', token.end);
      if (close < 0 || close + 4 > end) return unfinished(cursor, context.insideLink ? 'unclosed metadata wrapper — close </m> inside the label' : 'unclosed metadata wrapper');
      const body = metadataBody(tables, cursor, close, token.open, context, closers);
      return 'status' in body ? { kind: 'fault', fault: body } : { kind: 'body', body };
    }
    case 'pair': break; // Flanking decides whether this pair opens a frame.
  }

  if (code === 0x5f && cursor >= run.underscoreEnd) {
    const underscoreRun = literalUnderscoreRun(text, cursor, end, work);
    run.underscoreEnd = underscoreRun.end;
    // Spec §10.8: an escaped `_` inside a run of three or more underscores
    // makes the whole run literal text (`\___`, `_\__`, `__\_` -> `___`).
    // The closer check above already ran, so this cannot swallow a closer.
    if (underscoreRun.literal) return { kind: 'spelled', value: '_'.repeat(underscoreRun.count), end: underscoreRun.end };
  }

  const delimiter = delimiterAt(text, cursor, end);
  if (delimiter !== null) {
    const below = (openCounts.get(delimiter) ?? 0) - (top.delimiter === delimiter ? 1 : 0);
    if (below > 0 && canClose(text, cursor, delimiter, start, end)) return fault('overlapping inline tokens');
    if (canOpen(text, cursor, delimiter, start, end)) {
      const kind = delimiterKind(delimiter);
      if (top.kind === kind || top.kind === 'root' && context.parentKind === kind) {
        return fault(nestedOpener(kind, delimiter));
      }
      return OPEN[delimiter]!;
    }
    if (delimiter.length > 1) return TWO_UNITS;
  }
  return ONE_UNIT;
}

/** Read the token that `beginsAt` named at this position: its node and where it ends, or its fault. */
export function readToken(run: ReaderRun, scope: ReaderScope, cursor: number, token: Extract<Lexeme, { kind: 'code' | 'math' | 'bare' }>,
  breaks?: TokenBreaks): Beginning {
  const { tables } = run;
  const { text } = tables;
  const { end, context } = scope;
  switch (token.kind) {
    case 'code': {
      const result = codeSpan(tables, cursor, token, breaks);
      if (result.status === 'error') return { kind: 'fault', fault: result };
      return literalNode(tables, { type: 'inlineCode', value: result.value }, result.end);
    }
    case 'math': {
      const { close } = token;
      if (close < 0 || close + 2 > end) return unfinished(cursor, 'unclosed inline math');
      if (advanceToBreak(breaks, cursor + 2, close, tables.work)) return fault('inline math cannot contain a soft break');
      if (close === cursor + 2) return fault('empty inline math');
      return literalNode(tables, { type: 'inlineMath', value: text.slice(cursor + 2, close) }, close + 2);
    }
    case 'bare': {
      const urlEnd = token.end;
      if (urlEnd === cursor) return fault('invalid bare autolink');
      if (context.insideLink === true) return fault(NESTED_AUTOLINK);
      return literalNode(tables, { type: 'autolink', kind: 'url', value: text.slice(cursor, urlEnd) }, urlEnd);
    }
  }
}

function literalNode(tables: InlineTables, node: Extract<Inline, { type: 'sup' | 'sub' | 'autolink' | 'inlineCode' | 'inlineMath' }>, end: number): Beginning {
  if (tables.tableCell) {
    const value = decodeCellPipes(node.value, tables.work);
    const problem = cellLiteralProblem(node.type, value);
    if (problem) return fault(problem);
    return { kind: 'node', node: { ...node, value }, end };
  }
  return { kind: 'node', node, end };
}

function codeSpan(tables: InlineTables, start: number, span: Extract<Lexeme, { kind: 'code' }>,
  breaks?: TokenBreaks): { status: 'ok'; value: string; end: number } | Fault {
  const { text, work } = tables;
  if (span.close < 0) return { ...error('unclosed inline code: write \\` for a literal backtick'), unfinished: start };
  const { close, length } = span;
  let segment = start + length;
  let value = '';
  while (segment < close) {
    const boundary = advanceToBreak(breaks, segment, close, work);
    if (!boundary) break;
    value += text.slice(segment, boundary.position) + ' ';
    segment = boundary.next;
  }
  value += text.slice(segment, close);
  let first = 0;
  while (first < value.length && value.charCodeAt(first) === 0x20) first += 1;
  let last = value.length;
  while (last > first && value.charCodeAt(last - 1) === 0x20) last -= 1;
  work.step(first + value.length - last);
  const from = first > 0 && value[first] === '`' ? 1 : 0;
  const to = last < value.length && value[last - 1] === '`' ? value.length - 1 : value.length;
  if (from === to) return error('empty inline code');
  return { status: 'ok', value: value.slice(from, to), end: close + length };
}

function destinationFault(message: string): Fault {
  return error(`invalid link destination after \`](\`: ${message}`);
}

function reportFault(fault: Fault | CutDestination, tables: InlineTables): Fault {
  return fault.status === 'cut' ? destinationFault(cutDestinationMessage(tables.text, fault, tables.work)) : fault;
}

/** Recognize the carrier before entering its label. Only a committed error needs a cut diagnostic. */
function labelBody(from: number, context: InlineContext, allowEmpty: boolean, closers: InlineClosers,
  sequence: Sequence): (Body & { owner: LabelOwner }) | Fault | CutDestination | null {
  const candidate = closers.carrier(from, sequence);
  if (!candidate) return null;
  const { start, close, target } = candidate;
  const image = start === from + 2;
  if (target === null) return null;
  if (!image && context.insideLink) return error('nested link');
  if ('status' in target) return target;
  if ('fault' in target) return { ...destinationFault(target.fault), unfinished: close };
  const { parentKind: _parentKind, ...inherited } = context;
  return { from, start, end: close, after: target.end, context: { ...inherited, insideLink: true }, sequence,
    owner: { kind: 'label', image, target, allowEmpty } };
}

function metadataBody(tables: InlineTables, from: number, close: number, open: Metadata, context: InlineContext, closers: InlineClosers): Body | Fault | CutDestination {
  const { text } = tables;
  const sequence: Sequence = { start: open.end, end: close };
  const image = at(text, open.end, close, '![');
  if (image || open.kind !== null && at(text, open.end, close, '[')) {
    const primary = labelBody(open.end, { ...context, insideLink: false }, true, closers, sequence);
    if (primary && 'status' in primary) return primary;
    if (primary && (open.kind !== null || primary.after === close)) {
      return { ...primary, from, after: close + 4, owner: { ...primary.owner, wrapper: open,
        extra: primary.after !== close, insideLink: context.insideLink === true } };
    }
  }
  if (open.kind !== null) return resourceError('typed resource requires exactly one primary link', 'semantic');
  const invalid = validateAttributeContext('generic', open.attrs, tables.work);
  if (invalid) return invalid;
  if (!hasAttrs(open.attrs)) return resourceError('metadata wrapper adds no semantics', 'semantic');
  return { from, start: open.end, end: close, after: close + 4, owner: { kind: 'metadata', open }, context, sequence };
}

function scopeBreakError(kind: Kind | 'link label' | 'image alt' | 'metadata', children: Inline[]): Fault | null {
  const begins = children[0]?.type === 'softBreak';
  if (!begins && children.at(-1)?.type !== 'softBreak') return null;
  let name: string;
  switch (kind) {
    case 'em': name = 'emphasis'; break;
    case 'strong': name = 'strong emphasis'; break;
    case 'metadata': name = 'metadata span'; break;
    default: name = kind;
  }
  return error(`${name} ${begins ? 'begins' : 'ends'} with a soft break`);
}

function finishBody(owner: Owner, children: Inline[], text: InlineText, work: InlineWork): Inline | Fault {
  const kind = owner.kind === 'label' ? (owner.image ? 'image alt' : 'link label') : owner.kind;
  const fault = scopeBreakError(kind, children);
  if (fault) return fault;
  switch (owner.kind) {
    case 'metadata':
      if (!children.length) return error('empty inline token');
      work.step(children.length);
      if (children.some(node => node.type === 'metadataSpan')) return error('same-kind direct inline nesting');
      return { type: 'metadataSpan', attrs: owner.open.attrs as MetadataSpanAttributes, children: children as [Inline, ...Inline[]] };
    case 'em': case 'strong': return wrap(owner.kind, children);
    case 'label': break;
    default: { const unexpected: never = owner; return unexpected; }
  }
  const { image, target, allowEmpty } = owner;
  if (!image && !children.length && !allowEmpty) return error('empty inline token');
  const open = owner.wrapper;
  if (open) {
    if (owner.extra) return resourceError('typed resource requires exactly one primary link', 'semantic');
    if (image && open.kind !== null) return resourceError('resource primary type conflict', 'semantic');
    if (image && !hasAttrs(open.attrs)) return resourceError('metadata wrapper adds no semantics', 'semantic');
    const invalid = validateAttributeContext(open.kind ?? 'image', open.attrs, work);
    if (invalid) return invalid;
    if (open.kind !== null && open.kind !== 'download') return resourceError('typed resource is block-only', 'semantic');
    if (!image && owner.insideLink) return error('nested link');
  }
  const value = decodeLinkValue(text.slice(target.value.from, target.value.to), work);
  const title = target.title ? { title: decodeLinkValue(text.slice(target.title.from, target.title.to), work) } : {};
  if (image) return { type: 'inlineImage', src: value, alt: children, ...title,
    ...(open && { attrs: open.attrs as ImageResourceAttributes }) };
  return { type: 'link', href: value, children, ...title, ...(open && { download: true }),
    ...(open && hasAttrs(open.attrs) && { attrs: open.attrs as DownloadResourceAttributes }) };
}

/** The primary a resource line begins with (§4.4), recognised from the tables alone: its label is not read. */
export type DirectResource = Body & { owner: LabelOwner };

export function recognizeDirectResource(tables: InlineTables, from: number, end: number): DirectResource | Fault | null {
  const { text } = tables;
  if (!at(text, from, end, '[') && !at(text, from, end, '![')) return null;
  // The tokens of the label are those of the text range; the primary itself is decided before `end` or is none (§4.4).
  const sequence: Sequence = { start: from, end: tables.end };
  const closers: InlineClosers = {
    carrier: (position, asked) => {
      const candidate = passOf(tables, asked).fate(position, end);
      return candidate === null || candidate.target === null || end === tables.end ? candidate
        : { ...candidate, target: tables.destinations.afterLabel(candidate.close, end) };
    },
    open: (position, asked) => tables.open(position, asked),
  };
  const primary = labelBody(from, {}, true, closers, sequence);
  return primary && 'status' in primary ? reportFault(primary, tables) : primary;
}

/** Read the label of a recognised primary, once, with the tables that recognised it. */
export function readDirectResource(tables: InlineTables, primary: DirectResource, annotations: Pick<SourceAnnotationBuilder, 'set'>, onAdvisory: Advisory):
  { status: 'ok'; node: InlineImage | Link; nested: number } | Fault {
  const result = readRun(tables, primary.from, primary.after, annotations, {}, { primary: { ...primary, context: { ...primary.context, onAdvisory } } });
  if (result.status === 'error') return result;
  return { status: 'ok', node: result.nodes[0] as InlineImage | Link, nested: result.nodeCount - 1 };
}

function decodeLinkValue(value: string, work: InlineWork): string {
  work.step(value.length);
  let output = '';
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) === 0x5c && index + 1 < value.length && escapable(value.charCodeAt(index + 1))) {
      output += value[++index]!;
      continue;
    }
    if (value.charCodeAt(index) === 0x26) {
      const entity = scanEntity(value, index, value.length, work);
      if (entity.kind === 'decoded') {
        output += entity.value;
        index = entity.end - 1;
        continue;
      }
    }
    output += value[index]!;
  }
  return output;
}

/** Extent of this maximal run, including escaped underscores (§10.8). */
function literalUnderscoreRun(text: InlineText, start: number, end: number, work: InlineWork): { end: number; count: number; literal: boolean } {
  let cursor = start;
  let count = 0;
  let escaped = false;
  while (cursor < end) {
    work.step();
    const code = text.charCodeAt(cursor);
    if (code === 0x5f) { count += 1; cursor += 1; continue; }
    if (code === 0x5c && cursor + 1 < end && text.charCodeAt(cursor + 1) === 0x5f) {
      count += 1; escaped = true; cursor += 2; continue;
    }
    break;
  }
  return { end: cursor, count, literal: count >= 3 && escaped };
}

/** Tag-like text from the `<` at `start` to the `>` at `close` (§10.4): reported, and still text. */
function reportTagLike(text: InlineText, start: number, end: number, close: number, onAdvisory: Advisory, work: InlineWork): void {
  const nameEnd = tagNameEnd(text, start, end, work);
  if (nameEnd < 0) return;
  const tag = `${text.slice(start, nameEnd)}${text.charCodeAt(nameEnd) === 0x3e ? '>' : ' …>'}`;
  onAdvisory(`\`${tag}\` is shown as written: Markanto reads no HTML, and its only tags are <m>, <i> and <b>`, start, close + 1);
}

/**
 * The end of a tag name after `<` (§10.4): an optional `/`, an ASCII letter, then ASCII letters, digits or `-`,
 * followed by whitespace, `/` or `>`; -1 when the text is not spelled like a tag.
 */
function tagNameEnd(text: InlineText, start: number, end: number, work: InlineWork): number {
  let cursor = start + 1;
  if (text.charCodeAt(cursor) === 0x2f) cursor += 1;
  if (!asciiLetter(text.charCodeAt(cursor))) return -1;
  cursor += 1;
  while (cursor < end && (asciiAlnum(text.charCodeAt(cursor)) || text.charCodeAt(cursor) === 0x2d)) cursor += 1;
  work.step(cursor - start);
  if (cursor >= end) return -1;
  const next = text.charCodeAt(cursor);
  return isUnicodeWhitespace(next) || next === 0x2f || next === 0x3e ? cursor : -1;
}
const KIND_NAMES: Readonly<Record<Kind, string>> = {
  em: 'an emphasis', strong: 'a strong emphasis', deletion: 'a strikethrough', obsolete: 'an obsolete span', insert: 'an insertion', mark: 'a mark',
};
function nestedOpener(kind: Kind, opener: string): string {
  return opener[0] === '<' ? `${capitalized(KIND_NAMES[kind])} is open already where \`${opener}\` opens another: \`\\${opener}\` writes the tag as text`
    : `\`${opener}\` opens ${KIND_NAMES[kind]} inside ${KIND_NAMES[kind]} that is still open: \`${literalDelimiterEscape(opener)}\` writes it as text`;
}
function delimiterKind(d: string): Kind { return d === '*' || d === '_' ? 'em' : d === '**' || d === '__' ? 'strong' : d === '~~' ? 'deletion' : d === '--' ? 'obsolete' : d === '++' ? 'insert' : 'mark'; }
function wrap(kind: Kind, children: Inline[]): Inline {
  const c = children as [Inline, ...Inline[]];
  switch (kind) { case 'em': return { type: 'em', children: c }; case 'strong': return { type: 'strong', children: c }; case 'deletion': return { type: 'deletion', children: c }; case 'obsolete': return { type: 'obsolete', children: c }; case 'insert': return { type: 'insert', children: c }; case 'mark': return { type: 'mark', children: c }; }
}
function capitalized(value: string): string { return value[0]!.toUpperCase() + value.slice(1); }
function asciiLetter(c: number): boolean { return (c >= 65 && c <= 90) || (c >= 97 && c <= 122); }
function error(message: string): { status: 'error'; message: string } { return { status: 'error', message }; }
function unfinished(start: number, message: string): Beginning { return { kind: 'fault', fault: { ...error(message), unfinished: start } }; }
function fault(message: string): Beginning { return { kind: 'fault', fault: error(message) }; }
function resourceError(message: string, category: 'syntax' | 'semantic'): { status: 'error'; message: string; category: 'syntax' | 'semantic' } { return { status: 'error', message, category }; }
