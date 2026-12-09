import { decodeCellPipes } from './inline/cell.ts';
import { destinationControl } from './inline/markers.ts';
import type { InlineWork } from './inline/work.ts';
import type { InlineText } from './inline/text.ts';
import type {
  AudioBlock, DataAttributes, DocumentBlock, DownloadBlock, DownloadResourceAttributes,
  EmbedBlock, ImageBlock, ImageResourceAttributes, Inline, InlineWithoutBreak,
  Link, MediaResourceAttributes, MetadataSpanAttributes, VideoBlock,
} from '../ast.ts';
import type { LineCursor } from '../source/index.ts';
import type { BlockResult, BlockState } from './blocks.ts';
import { trimAsciiBlankEnd } from './block-id.ts';
import { BLANK_BEFORE_REFERENCE, blankBeforeReference, skipLeadingWhitespace } from './inline/text-edges.ts';
import type { LineFacts, LineSpan } from './line-facts.ts';
import { parseInline, readDirectResource, readRun, recognizeDirectResource, type DirectResource } from './inline/scanner.ts';
import { scanEntity } from './inline/entities.ts';
import { codePointAt, isUnicodeWhitespace } from './inline/unicode.ts';

export type MKind = 'video' | 'audio' | 'embed' | 'download';
export function isBlockOnlyKind(kind: MKind | null): boolean {
  return kind !== null && kind !== 'download';
}

export type AttributeContext = MKind | 'image' | 'generic';
export interface ParsedAttributes {
  readonly group?: string;
  readonly lang?: string;
  readonly preview?: string;
  readonly dataAttrs?: DataAttributes;
}
export type ResourceError = { readonly status: 'error'; readonly message: string; readonly category: 'syntax' | 'semantic' };
export type MOpenResult =
  | { readonly status: 'ok'; readonly kind: MKind | null; readonly attrs: ParsedAttributes; readonly end: number }
  | ResourceError;
type Metadata = Extract<MOpenResult, { status: 'ok' }>;

export function normalizeGroup(value: string): string { return value.normalize('NFC'); }

export function startsMOpen(text: InlineText, start: number, end: number): boolean {
  return start + 2 < end && text.startsWith('<m', start) &&
    (text.charCodeAt(start + 2) === 0x20 || text.charCodeAt(start + 2) === 0x3e);
}

export function parseMOpen(text: InlineText, start: number, end: number, work: InlineWork, tableCell = false): MOpenResult | null {
  if (!startsMOpen(text, start, end)) return null;
  let cursor = start + 2;
  if (text.charCodeAt(cursor) === 0x3e) return { status: 'ok', kind: null, attrs: {}, end: cursor + 1 };
  cursor += 1;
  let kind: MKind | null = null;
  const values = new Map<string, string>();
  let first = true;
  while (cursor < end) {
    work.step();
    if (text.charCodeAt(cursor) === 0x3e) {
      work.step(values.size);
      const attrs = storedAttributes(values, work);
      return { status: 'ok', kind, attrs, end: cursor + 1 };
    }
    const tokenStart = cursor;
    while (cursor < end) {
      work.step();
      const code = text.charCodeAt(cursor);
      if (code === 0x3d || code === 0x20 || code === 0x3e) break;
      cursor += 1;
    }
    work.step(cursor - tokenStart);
    const key = text.slice(tokenStart, cursor);
    if (key.length === 0) return syntax('invalid resource opener spacing');
    const delimiter = cursor < end ? text.charCodeAt(cursor) : -1;
    if (first && delimiter !== 0x3d) {
      if (isKind(key)) kind = key;
      else if (isKind(key.toLowerCase())) return syntax('resource kind must be lowercase');
      else return syntax('unknown resource attribute');
      first = false;
      if (delimiter === 0x3e) return { status: 'ok', kind, attrs: {}, end: cursor + 1 };
      if (delimiter !== 0x20) return syntax('invalid resource opener');
      cursor += 1;
      if (cursor < end && text.charCodeAt(cursor) === 0x3e) return syntax('trailing space in resource opener');
      continue;
    }
    first = false;
    if (!validAttributeKey(key)) return syntax('unknown resource attribute');
    if (values.has(key)) return syntax('duplicate resource attribute');
    if (delimiter !== 0x3d) return syntax('resource attribute requires a value');
    cursor += 1;
    const valueResult = parseAttributeValue(text, cursor, end, work, tableCell);
    if (valueResult.status === 'error') return valueResult;
    values.set(key, valueResult.value);
    cursor = valueResult.end;
    if (cursor >= end) return syntax('invalid resource attribute separator');
    if (text.charCodeAt(cursor) === 0x3e) continue;
    if (text.charCodeAt(cursor) !== 0x20) return syntax('invalid resource attribute separator');
    cursor += 1;
    if (cursor < end && text.charCodeAt(cursor) === 0x3e) return syntax('trailing space in resource opener');
  }
  return syntax('unclosed resource opener');
}

function parseAttributeValue(text: InlineText, start: number, end: number, work: InlineWork, tableCell: boolean):
  { status: 'ok'; value: string; end: number } | ResourceError {
  if (start >= end) return syntax('empty bare resource attribute');
  if (text.charCodeAt(start) === 0x27) return syntax('single-quoted resource attributes are not supported');
  if (text.charCodeAt(start) === 0x22) {
    let cursor = start + 1;
    let value = '';
    while (cursor < end) {
      work.step();
      const code = text.charCodeAt(cursor);
      if (code === 0x22) return { status: 'ok', value, end: cursor + 1 };
      if (code === 0x0a || code === 0x0d) return syntax('resource attribute crosses physical line');
      if (code === 0x5c) {
        const next = cursor + 1 < end ? text.charCodeAt(cursor + 1) : -1;
        if (next !== 0x22 && next !== 0x5c && !(tableCell && next === 0x7c)) return syntax('invalid quoted resource escape');
        value += String.fromCharCode(next); cursor += 2; continue;
      }
      const cp = codePointAt(text, cursor, end);
      value += String.fromCodePoint(cp); cursor += cp > 0xffff ? 2 : 1;
    }
    return syntax('unclosed quoted resource attribute');
  }
  let cursor = start;
  while (cursor < end) {
    work.step();
    const cp = codePointAt(text, cursor, end);
    if (cp === 0x20 || cp === 0x3e) break;
    if (tableCell && cp === 0x5c && cursor + 1 < end && text.charCodeAt(cursor + 1) === 0x7c) {
      cursor += 2;
      continue;
    }
    if (!bareAttributeCharacter(cp)) {
      return syntax('invalid bare resource attribute');
    }
    cursor += cp > 0xffff ? 2 : 1;
  }
  if (cursor === start) return syntax('empty bare resource attribute');
  const value = text.slice(start, cursor);
  return { status: 'ok', value: tableCell ? decodeCellPipes(value, work) : value, end: cursor };
}

export function bareAttributeCharacter(cp: number): boolean {
  return !isUnicodeWhitespace(cp) && cp !== 0x22 && cp !== 0x27 && cp !== 0x5c && cp !== 0x3c && cp !== 0x3e;
}

function validAttributeKey(key: string): boolean {
  if (key === 'group' || key === 'lang' || key === 'preview') return true;
  if (!key.startsWith('data-') || key.length === 5) return false;
  const first = key.charCodeAt(5);
  if (first < 0x61 || first > 0x7a) return false;
  for (let index = 6; index < key.length; index += 1) {
    const code = key.charCodeAt(index);
    if (!((code >= 0x61 && code <= 0x7a) || (code >= 0x30 && code <= 0x39) || code === 0x5f || code === 0x2d)) return false;
  }
  return true;
}

function storedAttributes(values: ReadonlyMap<string, string>, work: InlineWork): ParsedAttributes {
  const dataAttrs: DataAttributes = {};
  let group: string | undefined;
  let lang: string | undefined;
  let preview: string | undefined;
  for (const [key, value] of values) {
    if (key === 'group') group = normalizeGroup(value);
    else if (key === 'lang') lang = asciiLower(value, work);
    else if (key === 'preview') preview = value;
    else dataAttrs[key.slice(5)] = value;
  }
  return {
    ...(group === undefined ? {} : { group }),
    ...(lang === undefined ? {} : { lang }),
    ...(preview === undefined ? {} : { preview }),
    ...(Object.keys(dataAttrs).length === 0 ? {} : { dataAttrs }),
  };
}

export function validateAttributeContext(context: AttributeContext, attrs: ParsedAttributes, work: InlineWork): ResourceError | null {
  if (attrs.group !== undefined && attrs.group.length === 0) return semantic('resource group must be non-empty');
  if (attrs.lang !== undefined && !isWellFormedBcp47(attrs.lang, work)) return semantic('invalid BCP 47 language tag');
  if (attrs.preview !== undefined && !validDestinationValue(attrs.preview, work)) return semantic('invalid resource preview destination');
  if (context === 'generic' && (attrs.group !== undefined || attrs.preview !== undefined)) return semantic('attribute is not allowed on generic metadata');
  if (context === 'image' && attrs.preview !== undefined) return semantic('attribute is not allowed on image');
  if (context === 'download' && (attrs.group !== undefined || attrs.preview !== undefined)) return semantic('attribute is not allowed on download');
  return null;
}

export function canonicalAttributes(context: AttributeContext, attrs: ParsedAttributes, work: InlineWork): boolean {
  if (validateAttributeContext(context, attrs, work) !== null) return false;
  if (attrs.group !== undefined) {
    work.step(attrs.group.length);
    if (normalizeGroup(attrs.group) !== attrs.group || /[\n\r]/u.test(attrs.group)) return false;
  }
  if (attrs.lang !== undefined && attrs.lang !== asciiLower(attrs.lang, work)) return false;
  if (attrs.dataAttrs) {
    const entries = Object.entries(attrs.dataAttrs);
    if (!entries.length) return false;
    for (const [key, value] of entries) {
      work.step(1 + key.length + value.length);
      if (!validAttributeKey('data-' + key) || /[\n\r]/u.test(value)) return false;
    }
  }
  return context !== 'generic' || hasAttrs(attrs);
}

export function isWellFormedBcp47(value: string, work: InlineWork): boolean {
  work.step(value.length);
  if (value.length === 0 || value.endsWith('-')) return false;
  const parts: string[] = [];
  let start = 0;
  for (let index = 0; index <= value.length; index += 1) {
    if (index !== value.length && value.charCodeAt(index) !== 0x2d) continue;
    const part = value.slice(start, index);
    if (part.length < 1 || part.length > 8 || !asciiAlnumString(part)) return false;
    parts.push(part); start = index + 1;
  }
  const first = parts[0]!;
  if (first === 'x' || first === 'i') return parts.length > 1;
  if (first.length < 2 || first.length > 8 || !asciiAlphaString(first)) return false;
  let index = 1;
  if (first.length <= 3) {
    let extlangs = 0;
    while (index < parts.length && parts[index]!.length === 3 && asciiAlphaString(parts[index]!) && extlangs < 3) { index += 1; extlangs += 1; }
  }
  if (index < parts.length && parts[index]!.length === 4 && asciiAlphaString(parts[index]!)) index += 1;
  if (index < parts.length && (parts[index]!.length === 2 && asciiAlphaString(parts[index]!) || parts[index]!.length === 3 && asciiDigitString(parts[index]!))) index += 1;
  while (index < parts.length && isVariant(parts[index]!)) index += 1;
  const singletons = new Set<string>();
  while (index < parts.length && parts[index]!.length === 1 && parts[index] !== 'x') {
    const singleton = parts[index]!;
    if (singletons.has(singleton)) return false;
    singletons.add(singleton); index += 1;
    const extensionStart = index;
    while (index < parts.length && parts[index]!.length >= 2) index += 1;
    if (index === extensionStart) return false;
  }
  if (index < parts.length && parts[index] === 'x') {
    index += 1;
    if (index >= parts.length) return false;
    while (index < parts.length) index += 1;
  }
  return index === parts.length;
}

interface Caption { readonly start: number; readonly end: number }

/**
 * A line that block recognition gives to the resources (§4.4, §15.1 step 11), with what its tables say of it:
 * the wrapper, where the primary may end, and the primary as recognised there.
 */
export type ResourceClaim =
  | { readonly error: ResourceError; readonly withNext: boolean }
  | { readonly open: Metadata | null; readonly primary: DirectResource;
      readonly bodyEnd: number; readonly caption: Caption | null };

/**
 * Where the padding ends that the paragraph reader strips at a line's edge or beside a break (§7.7): Unicode
 * whitespace, written or as an entity. It is read forwards from a position where inline content begins or a token
 * has just ended, so an entity there is an entity to the reader too.
 */
function paddingEnd(text: string, start: number, end: number, work: InlineWork): number {
  let cursor = start;
  for (;;) {
    cursor = skipLeadingWhitespace(text, cursor, end, work);
    if (cursor >= end || text.charCodeAt(cursor) !== 0x26) return cursor;
    work.step();
    const entity = scanEntity(text, cursor, end, work);
    if (entity.kind !== 'decoded' || skipLeadingWhitespace(entity.value, 0, entity.value.length, work) !== entity.value.length) return cursor;
    cursor = entity.end;
  }
}

/** The caption carrier on the line after a hard break (§4.5): one line `*…*`, before the closer of a wrapper. */
function captionCarrier(next: LineSpan | null, wrapped: boolean, work: InlineWork): Caption | null {
  if (next === null || next.text.charCodeAt(next.start) !== 0x2a) return null;
  const lineEnd = trimAsciiBlankEnd(next.text, next.start, next.end);
  work.step(next.end - lineEnd);
  const end = wrapped ? lineEnd - 4 : lineEnd;
  if (wrapped && (end < next.start || !next.text.startsWith('</m>', end))) return null;
  return end > next.start + 1 && next.text.charCodeAt(end - 1) === 0x2a ? { start: next.start + 1, end: end - 1 } : null;
}

/** The primary ends at its wrapper's closer, at the caption break, or at line end. */
function primaryExtent(facts: LineFacts, next: LineSpan | null, start: number, open: Metadata | null, blockOnly: boolean):
  { bodyEnd: number; caption: Caption | null; closed: boolean } | Extract<ResourceClaim, { error: ResourceError }> | null {
  const { text, inlineEnd: end, work } = facts;
  const close = open && facts.tables.wrapperEnd('<m', start);
  const onLine = close !== null && close >= 0 && close + 4 <= end;
  if (onLine && paddingEnd(text, close + 4, end, work) === end) return { bodyEnd: close, caption: null, closed: true };
  const caption = end > start && text.charCodeAt(end - 1) === 0x5c ? captionCarrier(next, open !== null, work) : null;
  if (caption && (blockOnly || !onLine)) return { bodyEnd: end - 1, caption, closed: false };
  if (open === null) return { bodyEnd: end, caption: null, closed: false };
  if (blockOnly) return { error: syntax('unclosed <m> wrapper'), withNext: false };
  return onLine ? { bodyEnd: close, caption: null, closed: false } : null;
}

/**
 * Whether a line is a block resource, decided from its own tables before anything is read (§4.4): its primary
 * fills the line apart from the wrapper and the hard break of a caption. Two rules about the line's extent:
 *
 * - Padding at the two ends of the line is no content to the paragraph reader (§7.7), so a line that holds a
 *   primary and such padding has no reading as a paragraph line. It is an error, never a block.
 * - A caption follows its primary immediately (§4.5): the backslash directly after the primary, the carrier from
 *   the first character of the next line. Padding at either place leaves an image before a hard break, which is
 *   inline content.
 *
 * Two openers commit to a block they may fail to complete, and claim the line as an error: a wrapper of a
 * block-only kind, and a primary whose `](` is followed by a malformed destination (§10.5.1). Every other line is
 * inline content: null.
 */
export function resourceLine(facts: LineFacts, next: LineSpan | null): ResourceClaim | null {
  const { text, work } = facts;
  const end = facts.inlineEnd;
  const start = paddingEnd(text, facts.start, end, work);
  const bare = text.startsWith('![', start);
  const open = bare ? null : parseMOpen(text, start, end, work);
  if (!bare && open === null) return null;
  if (open?.status === 'error') return { error: open, withNext: false };

  const bodyStart = open?.end ?? start;
  const blockOnly = open !== null && isBlockOnlyKind(open.kind);
  if ((open === null || open.kind === null) && !text.startsWith('![', bodyStart)) return null;

  const extent = primaryExtent(facts, next, bodyStart, open, blockOnly);
  if (extent === null || 'error' in extent) return extent;
  const { bodyEnd, caption, closed } = extent;
  const primary = recognizeDirectResource(facts.tables, bodyStart, bodyEnd);
  const withNext = caption !== null;
  if (primary === null) return blockOnly ? { error: semantic('typed resource requires one primary link'), withNext } : null;
  if ('status' in primary) return { error: { ...primary, category: primary.category ?? 'syntax' }, withNext };

  // Only a bare primary without a caption ends at the end of the line, where padding may follow it.
  const atLineEnd = open === null && caption === null;
  const filled = (atLineEnd ? paddingEnd(text, primary.after, bodyEnd, work) : primary.after) === bodyEnd;
  if (filled && (open === null || caption !== null || closed)) {
    // Stripping paragraph edges cannot promote the primary to a block (§4.4, §7.7).
    const lineEnd = closed ? bodyEnd + 4 : caption ? bodyEnd + 1 : primary.after;
    if (start !== facts.start || lineEnd !== facts.end) return { error: semantic('a block resource must occupy its logical line'), withNext };
    return { open, primary, bodyEnd, caption };
  }
  if (blockOnly) return { open, primary, bodyEnd, caption };
  if (open === null && primary.after === end - 1 && text.charCodeAt(primary.after) === 0x5c && next !== null && next.text.charCodeAt(next.start) === 0x2a) {
    // A carrier followed by padding has a different fault from extra caption content.
    for (let cursor = next.start + 1; cursor < next.end; cursor += 1) {
      work.step();
      if (next.text.charCodeAt(cursor) === 0x2a && paddingEnd(next.text, cursor + 1, next.end, work) === next.end) {
        return { error: syntax('resource caption line ends in padding'), withNext: true };
      }
    }
    return { error: syntax('resource caption is single-line'), withNext: true };
  }
  return null;
}

export function readBlockResource(lines: LineCursor, state: BlockState, facts: LineFacts, claim: ResourceClaim): BlockResult {
  const { text, annotations, onAdvisory, inlineWork: work } = state;
  const line = lines.current!;
  lines.advance();
  const withNext = 'error' in claim ? claim.withNext : claim.caption !== null;
  const blockEnd = withNext ? lines.advance()!.contentEnd : line.contentEnd;
  const fail = (message: string, category: 'syntax' | 'semantic'): BlockResult => ({ status: 'error', message, start: line.start, safeEnd: blockEnd, category });
  if ('error' in claim) return fail(claim.error.message, claim.error.category);

  const { open, primary } = claim;
  const read = readDirectResource(facts.tables, primary, annotations, onAdvisory);
  if (read.status === 'error') return fail(read.message, read.category ?? 'syntax');
  if (primary.after !== claim.bodyEnd) return fail('extra text in typed resource', 'semantic');
  const expectedImage = open === null || open.kind === null;
  if (expectedImage !== (read.node.type === 'inlineImage')) return fail('resource primary type conflict', 'semantic');
  // A kindless `<m>` around an image must carry image metadata (§4.2, §4.3);
  // an attribute-free wrapper adds no semantics.
  if (open !== null && open.kind === null && !hasAttrs(open.attrs)) return fail('metadata wrapper adds no semantics', 'semantic');
  const context: AttributeContext = open?.kind ?? 'image';
  const attrs = open?.attrs ?? {};
  const attrError = validateAttributeContext(context, attrs, work);
  if (attrError !== null) return fail(attrError.message, attrError.category);

  let caption: InlineWithoutBreak[] | undefined;
  let captionNodes = 0;
  if (claim.caption !== null) {
    // The caption line belongs to the text range of the line above it, when no outer prefix stands between them.
    const { start, end } = claim.caption;
    const parsed = end <= facts.tables.end ? readRun(facts.tables, start, end, annotations, { onAdvisory })
      : parseInline(text, start, end, annotations, { onAdvisory }, work);
    if (parsed.status === 'error') return fail(parsed.message, parsed.category ?? 'syntax');
    if (parsed.nodes.length === 0) {
      return fail('invalid resource caption', 'semantic');
    }
    // A caption keeps the whitespace at its start, as an attribution does, so the scanner left this edge to it.
    if (blankBeforeReference(parsed.nodes[0], parsed.nodes[1])) return fail(BLANK_BEFORE_REFERENCE, 'semantic');
    caption = parsed.nodes as InlineWithoutBreak[]; captionNodes = parsed.nodeCount;
  }
  const node = makeBlock(open?.kind ?? null, read.node, attrs, caption) as DocumentBlock;
  annotations.set(node, line.start, blockEnd);
  return { status: 'ok', node, start: line.start, end: blockEnd, nodeCount: 1 + read.nested + captionNodes };
}

function makeBlock(kind: MKind | null, primary: import('../ast.ts').InlineImage | Link, attrs: ParsedAttributes, caption?: InlineWithoutBreak[]): ImageBlock | VideoBlock | AudioBlock | EmbedBlock | DownloadBlock {
  const cap = caption === undefined ? {} : { caption: caption as [InlineWithoutBreak, ...InlineWithoutBreak[]] };
  if (primary.type === 'inlineImage') return { type: 'imageBlock', src: primary.src, alt: primary.alt, ...(primary.title === undefined ? {} : { title: primary.title }), ...cap, ...(hasAttrs(attrs) ? { attrs: attrs as ImageResourceAttributes } : {}) };
  const base = { ...(primary.title === undefined ? {} : { title: primary.title }), ...cap };
  if (kind === 'video') return { type: 'videoBlock', src: primary.href, label: primary.children, ...base, ...(hasAttrs(attrs) ? { attrs: attrs as MediaResourceAttributes } : {}) };
  if (kind === 'audio') return { type: 'audioBlock', src: primary.href, label: primary.children, ...base, ...(hasAttrs(attrs) ? { attrs: attrs as MediaResourceAttributes } : {}) };
  if (kind === 'embed') return { type: 'embedBlock', target: primary.href, label: primary.children, ...base, ...(hasAttrs(attrs) ? { attrs: attrs as MediaResourceAttributes } : {}) };
  return { type: 'downloadBlock', href: primary.href, label: primary.children, ...base, ...(hasAttrs(attrs) ? { attrs: attrs as DownloadResourceAttributes } : {}) };
}

export function hasAttrs(attrs: ParsedAttributes): boolean {
  return attrs.group !== undefined || attrs.lang !== undefined || attrs.preview !== undefined || attrs.dataAttrs !== undefined;
}
function isKind(value: string): value is MKind { return value === 'video' || value === 'audio' || value === 'embed' || value === 'download'; }
function asciiLower(value: string, work: InlineWork): string {
  work.step(value.length);
  let lower = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    lower += String.fromCharCode(code >= 0x41 && code <= 0x5a ? code + 0x20 : code);
  }
  return lower;
}
function asciiAlphaString(value: string): boolean { for (let i = 0; i < value.length; i += 1) { const c = value.charCodeAt(i); if (!((c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a))) return false; } return true; }
function asciiDigitString(value: string): boolean { for (let i = 0; i < value.length; i += 1) { const c = value.charCodeAt(i); if (c < 0x30 || c > 0x39) return false; } return true; }
function asciiAlnumString(value: string): boolean { for (let i = 0; i < value.length; i += 1) { const c = value.charCodeAt(i); if (!((c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a))) return false; } return true; }
function isVariant(value: string): boolean { return value.length >= 5 && value.length <= 8 || value.length === 4 && value.charCodeAt(0) >= 0x30 && value.charCodeAt(0) <= 0x39; }
export function validDestinationValue(value: string, work: InlineWork): boolean {
  for (let i = 0; i < value.length; i += 1) {
    work.step();
    if (destinationControl(value.charCodeAt(i))) return false;
  }
  return true;
}
function syntax(message: string): ResourceError { return { status: 'error', message, category: 'syntax' }; }
function semantic(message: string): ResourceError { return { status: 'error', message, category: 'semantic' }; }
