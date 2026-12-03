import { reportDefinitionLike } from './definition-label.ts';
import type { InlineWork } from './inline/work.ts';
import type { Inline, Paragraph } from '../ast.ts';
import type { SourceAnnotationBuilder } from '../parser-contract.ts';
import type { PhysicalLine } from '../source/index.ts';
import type { Advisory } from './blocks.ts';
import { parseInline, readRun, type InlineContext, type SoftBreakBoundary } from './inline/scanner.ts';
import { stripTextEdges, trimTrailingWhitespace } from './inline/text-edges.ts';
import type { InlineTables } from './inline/boundaries.ts';
import type { InlineText } from './inline/text.ts';

export type ParagraphInlineResult = { status: 'ok'; children: Paragraph['children']; nodeCount: number } |
  { status: 'error'; message: string; category?: 'syntax' | 'semantic' };

export interface ParagraphLine extends PhysicalLine {
  inlineStart: number;
  inlineEnd: number;
  /** A Grid separator that the paragraph took as content of a code span (§2.7.7). */
  inCode?: boolean;
}

/** Parse one paragraph's physical slices; Phase 3+ reuses this entry point. */
export function parseParagraphInline(text: string, lines: readonly ParagraphLine[],
  annotations: SourceAnnotationBuilder, onAdvisory: Advisory | undefined, work: InlineWork, tables: InlineTables): ParagraphInlineResult {
  // Lookahead inside an inline token can cross a soft break (even the search for `>`
  // in tag-like text). Give it just this leaf's content, free of outer quote markers.
  // Most paragraphs are contiguous and need neither a buffer nor a projection.
  work.step(lines.length);
  if (lines.every((line, i) => i === 0 || lines[i - 1]!.end === line.start)) {
    return readParagraph(text, lines, annotations, onAdvisory, work, tables);
  }
  work.step(lines.length);
  const size = lines.reduce((n, line) => n + line.end - line.start, 0);
  work.step(size);
  const origin = new Uint32Array(size + 1);
  const parts: string[] = [];
  const logical: ParagraphLine[] = [];
  let offset = 0;
  for (const line of lines) {
    parts.push(text.slice(line.start, line.end));
    const start = offset;
    for (let i = line.start; i < line.end; i += 1) origin[offset++] = i;
    origin[offset] = line.end;
    logical.push({ number: line.number, start, contentEnd: start + line.contentEnd - line.start,
      inlineStart: start + line.inlineStart - line.start, inlineEnd: start + line.inlineEnd - line.start,
      end: offset, terminated: line.terminated, ...(line.inCode && { inCode: true }) });
  }
  return readParagraph(parts.join(''), logical, {
    set: (node, start, end) => annotations.set(node, origin[start]!, origin[end]!),
  }, onAdvisory === undefined ? undefined : (message, start, end) => onAdvisory(message, origin[start]!, origin[end]!), work, undefined, origin);
}

function readParagraph(text: string, lines: readonly ParagraphLine[], annotations: Pick<SourceAnnotationBuilder, 'set'>,
  onAdvisory: Advisory | undefined, work: InlineWork, tables?: InlineTables, origin?: Uint32Array): ParagraphInlineResult {
  const children: Inline[] = [];
  let nodeCount = 0;
  let chunkStart = 0;
  reportDefinitionLike(text, lines[0]!.inlineStart, lines.at(-1)!.inlineEnd, onAdvisory, work);
  for (let index = 0; index < lines.length; index += 1) {
    work.step();
    const line = lines[index]!;
    if (line.inlineStart === line.inlineEnd) return { status: 'error', message: 'paragraph line contains only Unicode whitespace' };
    const hasNext = index + 1 < lines.length;
    const boundary = hasNext ? hardBreakStart(text, line, line.contentEnd, work) : null;
    const hard = boundary !== null;
    const inlineEnd = boundary ?? line.inlineEnd;
    if (lines.length === 1 && equalsOnly(text, line.inlineStart, inlineEnd, work)) {
      const node: Inline = { type: 'text', value: text.slice(line.inlineStart, inlineEnd) };
      children.push(node); nodeCount += 1; annotations.set(node, line.inlineStart, inlineEnd);
      continue;
    }
    if (!hard && hasNext) continue;

    const context: InlineContext = origin === undefined ? {} : { origin };
    if (chunkStart < index) {
      const softBreaks = new Map<number, SoftBreakBoundary>();
      for (let inner = chunkStart; inner < index; inner += 1) {
        const current = lines[inner]!;
        const next = lines[inner + 1]!;
        work.step();
        softBreaks.set(current.inlineEnd, { next: next.inlineStart, sourceStart: current.contentEnd, sourceEnd: next.start,
          ...(next.inCode && { inCode: true }) });
      }
      context.softBreaks = softBreaks;
    }
    const firstStart = lines[chunkStart]!.inlineStart;
    if (onAdvisory !== undefined) context.onAdvisory = onAdvisory;
    // A run inside the text range block recognition asked about is a scope of that range's tables.
    const parsed = tables && inlineEnd <= tables.end ? readRun(tables, firstStart, inlineEnd, annotations, context) : parseInline(text, firstStart, inlineEnd, annotations, context, work);
    if (parsed.status === 'error') return parsed;
    parsed.nodeCount -= stripTextEdges(parsed.nodes, work);
    if (!parsed.nodes.length || parsed.nodes[0]!.type === 'softBreak' || parsed.nodes.at(-1)!.type === 'softBreak') {
      return { status: 'error', message: 'paragraph line contains only Unicode whitespace' };
    }
    for (const node of parsed.nodes) children.push(node);
    nodeCount += parsed.nodeCount;
    if (hard) {
      const node: Inline = { type: 'hardBreak' };
      children.push(node); nodeCount += 1;
      annotations.set(node, inlineEnd, line.inlineEnd);
      chunkStart = index + 1;
    }
  }
  if (children.length === 0) return { status: 'error', message: 'empty paragraph' };
  return { status: 'ok', children: children as Paragraph['children'], nodeCount };
}

export function equalsOnly(text: string, start: number, end: number, work: InlineWork): boolean {
  if (start === end) return false;
  for (let index = start; index < end; index += 1) {
    work.step();
    if (text.charCodeAt(index) !== 0x3d) return false;
  }
  return true;
}

// Only literal ASCII spaces count towards a two-space hard break.
export function hardBreakStart(text: InlineText, line: Pick<ParagraphLine, 'inlineStart' | 'inlineEnd'>, contentEnd: number,
  work: InlineWork): number | null {
  if (countTrailing(text, line.inlineStart, contentEnd, 0x20, work) >= 2) return line.inlineEnd;
  const slashes = countTrailing(text, line.inlineStart, line.inlineEnd, 0x5c, work);
  return slashes % 2 === 1 && line.inlineStart < line.inlineEnd - slashes
    ? trimTrailingWhitespace(text, line.inlineStart, line.inlineEnd - 1, work) : null;
}

function countTrailing(text: InlineText, start: number, end: number, code: number, work: InlineWork): number {
  let count = 0;
  while (end - count > start && text.charCodeAt(end - count - 1) === code) count += 1;
  work.step(count);
  return count;
}

/**
 * A paragraph line that is a block resource (§4.4): one that begins with a download, or that an image fills. A line
 * begins after a break at any depth; inside a wrapper, the first and the last line also hold the wrapper's own
 * delimiters. An image before a hard break is inline content: the line after it is no caption, or it would have
 * been read as one.
 */
export function blockResourceLine(children: readonly Inline[], work: InlineWork): string | null {
  const pending: { nodes: readonly Inline[]; nested: boolean }[] = [{ nodes: children, nested: false }];
  while (pending.length > 0) {
    const { nodes, nested } = pending.pop()!;
    work.step(nodes.length);
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i]!;
      const lines = multilineContent(node);
      if (lines !== null) pending.push({ nodes: lines, nested: true });
      const before = nodes[i - 1];
      if (before === undefined ? nested : before.type !== 'softBreak' && before.type !== 'hardBreak') continue;
      if (node.type === 'link' && node.download) return 'a paragraph line starts with a block download';
      const after = nodes[i + 1];
      if (node.type === 'inlineImage' && (after === undefined ? !nested : after.type === 'softBreak')) return 'a paragraph line consists of a block image';
    }
  }
  return null;
}

/** The inline content of a node that may cross a soft break (§10.7). */
function multilineContent(node: Inline): readonly Inline[] | null {
  switch (node.type) {
    case 'em': case 'strong': case 'deletion': case 'metadataSpan': case 'link': return node.children;
    case 'inlineImage': return node.alt;
    default: return null;
  }
}
