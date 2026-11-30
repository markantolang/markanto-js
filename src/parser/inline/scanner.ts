import type { DownloadResourceAttributes, ImageResourceAttributes, Inline, InlineImage, Link, MetadataSpanAttributes, Text } from '../../ast.ts';
import type { SourceAnnotationBuilder } from '../../parser-contract.ts';
import { hasAttrs, parseMOpen, validateAttributeContext, type MOpenResult } from '../resources.ts';
import type { Advisory } from '../blocks.ts';
import { readDestinationParts } from './destinations.ts';
import type { InlineWork } from './work.ts';
import { InlineTables, type InlineClosers } from './boundaries.ts';
import { at, bareUrlEnd, startsInlineMath, urlSchemeLength, literalDelimiterEscape, footnoteEnd, emphasisTag, bracketAutolink, atomic, delimiterAt, canOpen, canClose, escapable } from './tokens.ts';
import { trimText } from './text-edges.ts';
import { scanEntity } from './entities.ts';
import { asciiAlnum, isAsciiBlankCode, characterClass, codePointAt, codePointBefore, isUnicodeWhitespace } from './unicode.ts';

type Kind = 'em' | 'strong' | 'deletion' | 'obsolete' | 'insert' | 'mark';

/**
 * ASCII bytes that can begin an inline construct or close an open frame. A byte
 * that is not flagged here (and every non-ASCII code unit) is ordinary text and
 * is consumed in bulk by the scanner's fast path. Keep in sync with the
 * per-character checks in `parseInline`.
 */
export const inlineStartCharacters = '\\`$![<&*_~+-=^h';
const INLINE_SIGNIFICANT = (() => {
  const table = new Uint8Array(128);
  for (const ch of inlineStartCharacters) table[ch.charCodeAt(0)] = 1;
  return table;
})();
interface Frame {
  kind: Kind | 'root';
  delimiter: string;
  start: number;
  childrenAt: number;
  recovered: boolean;
}
export interface SoftBreakBoundary {
  next: number; sourceStart: number; sourceEnd: number;
  /** The line after this break is a Grid separator that its paragraph took as code-span content (§2.7.7). */
  inCode?: boolean;
}
export interface InlineContext {
  insideLink?: boolean;
  parentKind?: Kind;
  softBreaks?: ReadonlyMap<number, SoftBreakBoundary>;
  /** A table cell (§12.3): `\|` stands for `|` inside atomic tokens, and the cell bounds its label and metadata closers. */
  tableCell?: boolean;
  /** Reports tag-like text (§10.4) and a definition-like paragraph start (§10.5) of ordinary inline text (§7.8). */
  onAdvisory?: Advisory;
  /** Where a paragraph's content begins: a `[label]:` there is reported (§10.5). */
  paragraphStart?: number;
}

/** `value` of an atomic token, with each `\|` read as `|` in a table cell (§12.3), left to right as GFM reads it. */
function cellPipes(value: string, context: InlineContext, work: InlineWork): string {
  if (!context.tableCell) return value;
  work.step(value.length);
  return value.split('\\|').join('|');
}
export type InlineResult = { status: 'ok'; nodes: Inline[]; nodeCount: number } |
  { status: 'error'; message: string; category?: 'syntax' | 'semantic' };

type Fault = Extract<InlineResult, { status: 'error' }>;
type Metadata = Extract<MOpenResult, { status: 'ok' }>;
type Target = Extract<ReturnType<typeof readDestinationParts>, { end: number }>;
interface LabelOwner {
  kind: 'label';
  image: boolean;
  target: Target;
  allowEmpty: boolean;
  wrapper?: Metadata;
  extra?: boolean;
  insideLink?: boolean;
}
type Owner = { kind: 'em' | 'strong' } | { kind: 'metadata'; open: Metadata } |
  LabelOwner;

interface Body {
  from: number; start: number; end: number; after: number;
  context: InlineContext;
  owner?: Owner;
}
function scope(body: Body) {
  const frames: Frame[] = [{ kind: 'root', delimiter: '', start: body.start, childrenAt: 0, recovered: false }];
  return { ...body, frames, nodes: [] as Inline[], openCounts: new Map<string, number>() };
}

export function parseInline(text: string, start: number, end: number,
  annotations: Pick<SourceAnnotationBuilder, 'set'>, context: InlineContext, work: InlineWork): InlineResult {
  return readRun(new InlineTables(text, start, end, work), start, end, annotations, context);
}

export function readRun(tables: InlineTables, start: number, end: number, annotations: Pick<SourceAnnotationBuilder, 'set'>,
  rootContext: InlineContext, primary?: Body): InlineResult {
  const { text, work } = tables;
  const closers = rootContext.tableCell ? tables.cellClosers(start, end) : tables;
  const visit = work.observeReader?.();
  let current = scope({ from: start, start, end: primary?.after ?? end,
    after: end, context: rootContext });
  const parents: (typeof current)[] = [];
  let cursor = start;
  const enter = (body: Body): void => {
    parents.push(current);
    current = scope(body);
    cursor = body.start;
  };
  if (primary) enter(primary);
  const textStarts = new WeakMap<object, number>();
  const textEnds = new WeakMap<object, number>();
  let nodeCount = 0;
  const mergeText = (last: Text, value: string, to: number): void => {
    last.value += value;
    annotations.set(last, textStarts.get(last)!, to);
    textEnds.set(last, to);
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
    if (node.type === 'text') { textStarts.set(node, from); textEnds.set(node, to); }
    nodes.push(node); annotations.set(node, from, to); nodeCount += 1;
  };
  const popFrame = (): Frame => {
    const { frames, openCounts } = current;
    const frame = frames.pop()!;
    openCounts.set(frame.delimiter, openCounts.get(frame.delimiter)! - 1);
    return frame;
  };
  // Leave an unmatched opener and its children in source order. Only the frame that finally owns
  // those children needs to coalesce their text, once, when it closes.
  const recoverTopFrame = (): void => {
    const frame = popFrame();
    const { nodes, frames } = current;
    const opener = nodes[frame.childrenAt - 1]!;
    annotations.set(opener, frame.start, frame.start + frame.delimiter.length);
    textStarts.set(opener, frame.start);
    textEnds.set(opener, frame.start + frame.delimiter.length);
    frames[frames.length - 1]!.recovered = true;
    nodeCount += 1;
  };
  const takeChildren = (frame: Frame): Inline[] => {
    const { nodes } = current;
    work.step(nodes.length - frame.childrenAt);
    const children = frame.childrenAt === 0 ? nodes : nodes.splice(frame.childrenAt);
    if (frame.recovered) {
      let count = 0;
      work.step(children.length);
      for (const child of children) {
        const last = children[count - 1];
        if (last?.type === 'text' && child.type === 'text') {
          mergeText(last, child.value, textEnds.get(child)!);
          nodeCount -= 1;
        } else children[count++] = child;
      }
      children.length = count;
    }
    return children;
  };
  let underscoreEnd = cursor;
  for (;;) {
    work.step();
    visit?.(cursor);
    const { start, end, frames, nodes, openCounts, context } = current;
    const { softBreaks } = context;
    if (cursor >= end) {
      work.step(frames.length - 1);
      while (frames.length > 1) recoverTopFrame();
      const children = takeChildren(frames[0]!);
      if (!current.owner) return { status: 'ok', nodes: children, nodeCount };
      const node = finishBody(current.owner, children, text, work);
      if ('status' in node) return node;
      const { from, after } = current;
      current = parents.pop()!;
      append(node, from, after);
      cursor = after;
      continue;
    }
    const top = frames[frames.length - 1]!;
    const softBreak = softBreaks?.get(cursor);
    if (softBreak !== undefined) {
      // The paragraph asked the code-span lookup of these tables. A reader that stands outside a span here has
      // read another token order than that lookup assumed, and the separator would become paragraph text.
      if (softBreak.inCode) throw new Error('a Grid separator was taken into a paragraph outside inline code');
      while (frames.length > 1) {
        work.step();
        const active = frames[frames.length - 1]!;
        if (active.kind !== 'obsolete' && active.kind !== 'insert' && active.kind !== 'mark') break;
        recoverTopFrame();
      }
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
    if (top.kind !== 'root' && at(text, cursor, end, top.delimiter) && canClose(text, cursor, top.delimiter, start, end)) {
      const longer = delimiterAt(text, cursor, end);
      if (longer !== null && longer !== top.delimiter && (openCounts.get(longer) ?? 0) > 0 &&
          (longer[0] !== top.delimiter[0] || !at(text, cursor, end, longer + top.delimiter))) {
        return error('overlapping inline tokens');
      }
      if (nodes.length === top.childrenAt) return error('empty inline token');
      popFrame();
      const children = takeChildren(top);
      nodes.pop(); // opener
      const closeEnd = cursor + top.delimiter.length;
      const fault = scopeBreakError(top.kind, children);
      if (fault) return fault;
      append(wrap(top.kind, children), top.start, closeEnd);
      cursor = closeEnd; continue;
    }
    const code = text.charCodeAt(cursor);

    // Fast path: consume a run of ordinary text in one slice. Only bytes flagged
    // in `INLINE_SIGNIFICANT` can start a construct or close `top`.
    if (code >= 0x80 || INLINE_SIGNIFICANT[code] === 0) {
      let run = cursor + 1;
      while (run < end) {
        work.step();
        const c = text.charCodeAt(run);
        if (softBreaks?.has(run) === true || c < 0x80 && INLINE_SIGNIFICANT[c] === 1) break;
        run += 1;
      }
      append({ type: 'text', value: text.slice(cursor, run) }, cursor, run);
      cursor = run;
      continue;
    }

    if (code === 0x5c) {
      if (cursor + 1 < end && escapable(text.charCodeAt(cursor + 1))) {
        append({ type: 'text', value: text[cursor + 1]! }, cursor, cursor + 2); cursor += 2;
      } else { append({ type: 'text', value: '\\' }, cursor, cursor + 1); cursor += 1; }
      continue;
    }
    if (code === 0x60) {
      const result = codeSpan(tables, cursor, end, softBreaks);
      if (result.status === 'error') return result;
      append({ type: 'inlineCode', value: cellPipes(result.value, context, work) }, cursor, result.end); cursor = result.end; continue;
    }
    if (startsInlineMath(text, cursor, end)) {
      const close = tables.mathClose(cursor + 2);
      if (close < 0 || close + 2 > end) return error('unclosed inline math');
      if (hasSoftBreakBetween(softBreaks, cursor + 2, close, work)) return error('inline math cannot contain a soft break');
      if (close === cursor + 2) return error('empty inline math');
      append({ type: 'inlineMath', value: cellPipes(text.slice(cursor + 2, close), context, work) }, cursor, close + 2);
      cursor = close + 2; continue;
    }
    if (at(text, cursor, end, '![') || code === 0x5b) {
      const body = labelBody(tables, cursor, end, context, false, closers);
      if (body && 'status' in body) return body;
      if (body) { enter(body); continue; }
    }
    if (code === 0x3c) {
      const opener = emphasisTag(text, cursor, end);
      if (opener) {
        const kind = opener === '<i>' ? 'em' : 'strong';
        if (top.kind === kind || top.kind === 'root' && context.parentKind === kind) {
          return error(`${capitalized(KIND_NAMES[kind])} is open already where \`${opener}\` opens another: \`\\${opener}\` writes the tag as text`);
        }
        const start = cursor + opener.length;
        const close = closers.wrapperEnd(opener, start);
        if (close < 0 || close + 4 > end) return error('unclosed inline wrapper');
        if (close === start) return error('empty inline token');
        enter({ from: cursor, start, end: close, after: close + 4, owner: { kind },
          context: { ...context, parentKind: kind } });
        continue;
      }
      const open = parseMOpen(text, cursor, end, work);
      if (open?.status === 'error') return open;
      if (open) {
        const close = closers.wrapperEnd('<m', open.end);
        if (close < 0 || close + 4 > end) return error('unclosed metadata wrapper');
        const body = metadataBody(tables, cursor, close, open, context, closers);
        if ('status' in body) return body;
        enter(body);
        continue;
      }
      const close = tables.angleClose(cursor);
      const auto = close < 0 || close >= end ? null : bracketAutolink(text, cursor, close, work);
      if (auto !== null) {
        if (context.insideLink === true) return error('nested autolink');
        append({ type: 'autolink', kind: auto.kind, value: cellPipes(auto.value, context, work) }, cursor, close + 1);
        cursor = close + 1; continue;
      }
      // still text, as everything here that is no MIB wrapper or autolink (§10.4)
      if (context.onAdvisory !== undefined) {
        const tagEnd = tables.advisoryClose(cursor);
        if (tagEnd >= 0 && tagEnd < end) reportTagLike(text, cursor, end, tagEnd, context.onAdvisory, work);
      }
    }
    if (urlSchemeLength(text, cursor, end) > 0 &&
        characterClass(codePointBefore(text, cursor, start)) !== 'W') {
      const urlEnd = bareUrlEnd(text, cursor, end, work);
      if (urlEnd === cursor) return error('invalid bare autolink');
      if (context.insideLink === true) return error('nested autolink');
      append({ type: 'autolink', kind: 'url', value: cellPipes(text.slice(cursor, urlEnd), context, work) }, cursor, urlEnd);
      cursor = urlEnd; continue;
    }
    if (at(text, cursor, end, '[^')) {
      const close = footnoteEnd(text, cursor, end, work);
      if (close > 0) {
        if (context.insideLink === true) return error('nested footnote reference');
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
              annotations.set(previous, textStarts.get(previous) ?? triviaStart, triviaStart);
              // A recovered delimiter can later coalesce this text with its neighbour.
              textEnds.set(previous, triviaStart);
            }
          }
        }
        append({ type: 'footnoteReference', identifier: text.slice(cursor + 2, close - 1) }, cursor, close);
        cursor = close; continue;
      }
    }
    if (code === 0x26) {
      const result = scanEntity(text, cursor, end, work);
      if (result.kind === 'error') return error(result.message);
      if (result.kind === 'decoded') { append({ type: 'text', value: result.value }, cursor, result.end); cursor = result.end; continue; }
    }
    if (code === 0x5e || (code === 0x7e && !at(text, cursor, end, '~~'))) {
      const result = atomic(text, cursor, end, code, work);
      if (result !== null) {
        const value = cellPipes(result.value, context, work);
        append(code === 0x5e ? { type: 'sup', value } : { type: 'sub', value }, cursor, result.end);
        cursor = result.end; continue;
      }
      append({ type: 'text', value: text[cursor]! }, cursor, cursor + 1); cursor += 1; continue;
    }

    if (code === 0x5f && cursor >= underscoreEnd) {
      const underscoreRun = literalUnderscoreRun(text, cursor, end, work);
      underscoreEnd = underscoreRun.end;
      if (underscoreRun.literal) {
        // Spec §10.8: an escaped `_` inside a run of three or more underscores
        // makes the whole run literal text (`\___`, `_\__`, `__\_` -> `___`).
        // The closer check above already ran, so this cannot swallow a closer.
        append({ type: 'text', value: '_'.repeat(underscoreRun.count) }, cursor, underscoreEnd);
        cursor = underscoreEnd;
        continue;
      }
    }

    const delimiter = delimiterAt(text, cursor, end);
    if (delimiter !== null) {
      const below = (openCounts.get(delimiter) ?? 0) - (top.delimiter === delimiter ? 1 : 0);
      if (below > 0 && canClose(text, cursor, delimiter, start, end)) return error('overlapping inline tokens');
      if (canOpen(text, cursor, delimiter, start, end)) {
        const kind = delimiterKind(delimiter);
        if (top.kind === kind || top.kind === 'root' && context.parentKind === kind) {
          return error(`\`${delimiter}\` opens ${KIND_NAMES[kind]} inside ${KIND_NAMES[kind]} that is still open: \`${literalDelimiterEscape(delimiter)}\` writes it as text`);
        }
        nodes.push({ type: 'text', value: delimiter });
        frames.push({ kind, delimiter, start: cursor, childrenAt: nodes.length, recovered: false });
        openCounts.set(delimiter, (openCounts.get(delimiter) ?? 0) + 1);
        cursor += delimiter.length;
        continue;
      }
      if (delimiter.length > 1) {
        append({ type: 'text', value: delimiter }, cursor, cursor + delimiter.length);
        cursor += delimiter.length;
        continue;
      }
    }
    append({ type: 'text', value: text[cursor]! }, cursor, cursor + 1); cursor += 1;
  }
}

function codeSpan(tables: InlineTables, start: number, end: number,
  softBreaks: InlineContext['softBreaks']): { status: 'ok'; value: string; end: number } | Fault {
  const { text, work } = tables;
  const span = tables.codeSpan(start, end);
  if (!span) return error('unclosed inline code: write \\` for a literal backtick');
  const { close, length } = span;
  let segment = start + length;
  let value = '';
  if (softBreaks?.size) {
    for (let p = segment; p < close; p += 1) {
      work.step();
      const boundary = softBreaks.get(p);
      if (boundary) {
        value += text.slice(segment, p) + ' ';
        segment = boundary.next;
        p = segment - 1;
      }
    }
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

/** Recognize the carrier before entering its label. Only a committed error needs a cut diagnostic. */
function labelBody(tables: InlineTables, from: number, end: number, context: InlineContext, allowEmpty: boolean, closers: InlineClosers): (Body & { owner: LabelOwner }) | Fault | null {
  const { text, work } = tables;
  const image = at(text, from, end, '![');
  const start = from + (image ? 2 : 1);
  const close = closers.labelEnd(start);
  if (close < 0 || close >= end || text.charCodeAt(close + 1) !== 0x28) {
    if (!image && from === context.paragraphStart && context.onAdvisory) reportDefinitionLike(text, from, close, end, context.onAdvisory);
    return null;
  }
  if (!image && context.insideLink) return error('nested link');
  const destination = tables.destinations.read(close + 1);
  let target = destination.target;
  if (end < tables.end && ('fault' in target || target.end > end)) {
    target = readDestinationParts(text, destination.parts, end, work);
  }
  if ('fault' in target) return error(`invalid link destination after \`](\`: ${target.fault}`);
  const { parentKind: _parentKind, paragraphStart: _paragraph, ...inherited } = context;
  return { from, start, end: close, after: target.end, context: { ...inherited, insideLink: true },
    owner: { kind: 'label', image, target, allowEmpty } };
}

function metadataBody(tables: InlineTables, from: number, close: number, open: Metadata, context: InlineContext, closers: InlineClosers): Body | Fault {
  const { text } = tables;
  const image = at(text, open.end, close, '![');
  if (image || open.kind !== null && at(text, open.end, close, '[')) {
    const primary = labelBody(tables, open.end, close, { ...context, insideLink: false }, true, closers);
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
  return { from, start: open.end, end: close, after: close + 4, owner: { kind: 'metadata', open }, context };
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

function finishBody(owner: Owner, children: Inline[], text: string, work: InlineWork): Inline | Fault {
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
  return labelBody(tables, from, end, {}, true, tables);
}

/** Read the label of a recognised primary, once, with the tables that recognised it. */
export function readDirectResource(tables: InlineTables, primary: DirectResource, annotations: Pick<SourceAnnotationBuilder, 'set'>, onAdvisory: Advisory):
  { status: 'ok'; node: InlineImage | Link; nested: number } | Fault {
  const result = readRun(tables, primary.from, primary.after, annotations, {}, { ...primary, context: { ...primary.context, onAdvisory } });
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
function literalUnderscoreRun(text: string, start: number, end: number, work: InlineWork): { end: number; count: number; literal: boolean } {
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

function hasSoftBreakBetween(softBreaks: ReadonlyMap<number, SoftBreakBoundary> | undefined,
  start: number, end: number, work: InlineWork): boolean {
  if (!softBreaks?.size) return false;
  work.step(end - start);
  for (let position = start; position < end; position += 1) if (softBreaks.has(position)) return true;
  return false;
}
/** Tag-like text from the `<` at `start` to the `>` at `close` (§10.4): reported, and still text. */
function reportTagLike(text: string, start: number, end: number, close: number, onAdvisory: Advisory, work: InlineWork): void {
  const nameEnd = tagNameEnd(text, start, end, work);
  if (nameEnd < 0) return;
  const tag = `${text.slice(start, nameEnd)}${text.charCodeAt(nameEnd) === 0x3e ? '>' : ' …>'}`;
  onAdvisory(`\`${tag}\` is shown as written: Markanto reads no HTML, and its only tags are <m>, <i> and <b>`, start, close + 1);
}

/**
 * `[label]:` at the start of a paragraph, with the label's `]` at `labelEnd` as the label search found it: what
 * CommonMark reads as a link-reference definition (§10.5). A label is non-empty and does not begin with `^`.
 */
function reportDefinitionLike(text: string, start: number, labelEnd: number, end: number, onAdvisory: Advisory): void {
  if (labelEnd <= start + 1 || labelEnd + 1 >= end || text.charCodeAt(start + 1) === 0x5e || text.charCodeAt(labelEnd + 1) !== 0x3a) return;
  onAdvisory(`a paragraph that begins with \`${text.slice(start, labelEnd + 2)}\` is text: Markanto has no link-reference definitions — write the link where it is used, as \`[text](target)\``, start, labelEnd + 2);
}

/**
 * The end of a tag name after `<` (§10.4): an optional `/`, an ASCII letter, then ASCII letters, digits or `-`,
 * followed by whitespace, `/` or `>`; -1 when the text is not spelled like a tag.
 */
function tagNameEnd(text: string, start: number, end: number, work: InlineWork): number {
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
function delimiterKind(d: string): Kind { return d === '*' || d === '_' ? 'em' : d === '**' || d === '__' ? 'strong' : d === '~~' ? 'deletion' : d === '--' ? 'obsolete' : d === '++' ? 'insert' : 'mark'; }
function wrap(kind: Kind, children: Inline[]): Inline {
  const c = children as [Inline, ...Inline[]];
  switch (kind) { case 'em': return { type: 'em', children: c }; case 'strong': return { type: 'strong', children: c }; case 'deletion': return { type: 'deletion', children: c }; case 'obsolete': return { type: 'obsolete', children: c }; case 'insert': return { type: 'insert', children: c }; case 'mark': return { type: 'mark', children: c }; }
}
function capitalized(value: string): string { return value[0]!.toUpperCase() + value.slice(1); }
function asciiLetter(c: number): boolean { return (c >= 65 && c <= 90) || (c >= 97 && c <= 122); }
function error(message: string): { status: 'error'; message: string } { return { status: 'error', message }; }
function resourceError(message: string, category: 'syntax' | 'semantic'): { status: 'error'; message: string; category: 'syntax' | 'semantic' } { return { status: 'error', message, category }; }
