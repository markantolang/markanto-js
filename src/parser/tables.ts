/** Pipe tables (§12). Cut the row before reading any inline token. Each cell has its own inline sequence. */
import type { CellAlignment, Table, TableCell, TableRow } from '../ast.ts';
import type { LineCursor, PhysicalLine } from '../source/index.ts';
import { blockStart, type BlockResult, type BlockState, type NextLine } from './blocks.ts';
import { parseInline } from './inline/scanner.ts';
import { tokenAt } from './inline/lexemes.ts';
import { wrapperAfter } from './inline/brackets.ts';
import type { InlineWork } from './inline/work.ts';
import { isAsciiBlankCode } from './inline/unicode.ts';
import { trimAsciiBlankEnd } from './block-id.ts';
import { skipLeadingWhitespace, stripTextEdges, trimTrailingWhitespace } from './inline/text-edges.ts';
import { type CellSpan, type LineFacts, type LineSpan, type RowCells } from './line-facts.ts';

/** A pipe delimits cells unless it is the second character of a backslash pair (§12.3).
 * Keep the source offsets too: a writer protecting a header must escape those exact pipes. */
export function rowCells(facts: LineFacts): RowCells | null {
  if (facts.row !== undefined) return facts.row;
  facts.row = scanRow(facts);
  return facts.row;
}

function scanRow(facts: LineFacts): RowCells | null {
  const { text, start, end, work } = facts;
  const pipes: number[] = [];
  work.step(end - start);
  for (let p = start; p < end; p += 1) {
    const code = text.charCodeAt(p);
    if (code === 0x5c) p += 1;
    else if (code === 0x7c) pipes.push(p);
  }
  if (!pipes.length) return null;
  const spans = cellSpans(text, start, end, pipes, work);
  return spans.length ? { pipes, spans } : null;
}

function cellSpans(text: string, start: number, end: number, pipes: readonly number[], work: InlineWork): CellSpan[] {
  // One to three leading ASCII spaces may indent the outer pipe on this baseline.
  const indent = pipes[0]! - start;
  let first = indent <= 3 && text.startsWith(' '.repeat(indent), start) ? 1 : 0;
  let last = pipes.length;
  if (first) start = pipes[0]! + 1;
  if (pipes[last - 1] === end - 1) { end -= 1; last -= 1; }
  // A lone outer pipe has already consumed both edges: first is past last.
  const spans: CellSpan[] = [];
  for (; first <= last; first += 1) {
    work.step();
    const delimiter = first === last ? end : pipes[first]!;
    const from = skipLeadingWhitespace(text, start, delimiter, work);
    spans.push({ start: from, end: trimTrailingWhitespace(text, from, delimiter, work), opener: pipes[first - 1], closer: pipes[first] });
    start = delimiter + 1;
  }
  return spans;
}

/** One trimmed separator cell. */
function cellAlignment(text: string, start: number, end: number, work: InlineWork): CellAlignment | null {
  let cursor = start;
  const left = text.charCodeAt(cursor) === 0x3a;
  if (left) cursor += 1;
  const dashStart = cursor;
  while (cursor < end && text.charCodeAt(cursor) === 0x2d) cursor += 1;
  work.step(cursor - dashStart);
  if (cursor === dashStart) return null;
  const right = cursor < end && text.charCodeAt(cursor) === 0x3a;
  if (right) cursor += 1;
  if (cursor !== end) return null;
  return left && right ? 'center' : left ? 'left' : right ? 'right' : 'default';
}

/**
 * The alignments of a separator row, or null. A separator holds only pipes, alignment markers and padding, so no
 * escape and no inline token can hide one of its pipes: the line is judged on its characters alone, before any
 * question about the row above it (§12.3).
 */
export function rowAlignments(text: string, start: number, end: number, work: InlineWork): CellAlignment[] | null {
  const pipes: number[] = [];
  for (let p = start; p < end; p += 1) {
    work.step();
    const code = text.charCodeAt(p);
    if (code === 0x7c) pipes.push(p);
    else if (code !== 0x2d && code !== 0x3a && !isAsciiBlankCode(code)) return null;
  }
  if (!pipes.length) return null;
  const alignments: CellAlignment[] = [];
  for (const cell of cellSpans(text, start, end, pipes, work)) {
    work.step();
    const alignment = cellAlignment(text, cell.start, cell.end, work);
    if (!alignment) return null;
    alignments.push(alignment);
  }
  return alignments.length ? alignments : null;
}

export interface TableHeader {
  readonly alignments: CellAlignment[];
  readonly cells: RowCells;
}

/** Test the cheap separator first. Only a row over a separator can start a table. */
export function tableHeader(facts: LineFacts, next: LineSpan | null): TableHeader | null {
  if (!next) return null;
  const end = trimAsciiBlankEnd(next.text, next.start, next.end);
  facts.work.step(next.end - end);
  const alignments = rowAlignments(next.text, next.start, end, facts.work);
  if (!alignments) return null;
  const cells = rowCells(facts);
  return cells && { alignments, cells };
}

/** Explain only a token with an actual end beyond the internal delimiter. For a destination
 * the cell reader supplies its own matched `]`; this lookup never pairs brackets across cells. */
function cutToken(facts: LineFacts, start: number, cut: number, end: number): string | null {
  const { tables, text } = facts;
  if (text.charCodeAt(start) === 0x5d) {
    const target = tables.destinations.afterLabel(start, end);
    return target && 'value' in target && target.end > cut ? 'link destination' : null;
  }
  const token = tokenAt(tables, start, end, false, true);
  if (!token) return null;
  if (token.kind === 'metadata' && token.end > cut) return 'resource opener';
  const after = wrapperAfter(tables, token, end, true);
  if (after !== null && after > cut) return token.kind === 'metadata' ? 'metadata wrapper' : 'inline wrapper';
  if ((token.kind === 'code' || token.kind === 'math') && token.close >= cut && token.end > cut) {
    return token.kind === 'code' ? 'inline code' : 'inline math';
  }
  return null;
}

export function readTable(lines: LineCursor, state: BlockState, facts: LineFacts, headerRow: TableHeader,
  bodyLine: () => NextLine | null): BlockResult {
  const { annotations, onAdvisory, inlineWork } = state;
  const { alignments, cells } = headerRow;
  const header = lines.current!;
  const separator = lines.peek(1)!;
  lines.advance();
  lines.advance();
  let nodeCount = 1;

  // The separator on line 2 confirms the block (§12.3); a cell-count mismatch
  // against the header is then a syntax error, not a paragraph fallback.
  type RowResult =
    | { readonly status: 'ok'; readonly row: TableRow; readonly count: number }
    | { readonly status: 'error'; readonly message: string; readonly category: 'syntax' | 'semantic'; readonly safeEnd: number };

  const cellRow = (line: PhysicalLine, facts: LineFacts, cells: readonly CellSpan[]): RowResult => {
    const rowStart = blockStart(facts.text, line.start, line.contentEnd, inlineWork);
    const parsedCells: TableCell[] = [];
    let count = 0;
    for (const span of cells) {
      inlineWork.step();
      const parsed = parseInline(facts.text, span.start, span.end, annotations, { onAdvisory }, inlineWork, true);
      if (parsed.status === 'error') {
        // The line already owns the lookahead needed to explain a cut. Ask only at the failed opener.
        const cut = parsed.unfinished !== undefined && span !== cells.at(-1)
          ? cutToken(facts, parsed.unfinished, span.end, cells.at(-1)!.end) : null;
        const message = cut ? `unclosed ${cut} at the column delimiter — write \`\\|\` to keep a pipe in the cell` : parsed.message;
        return { status: 'error', message, category: parsed.category ?? 'syntax', safeEnd: line.contentEnd };
      }
      parsed.nodeCount -= stripTextEdges(parsed.nodes, inlineWork);
      const cell: TableCell = { type: 'tableCell', children: parsed.nodes as TableCell['children'] };
      // A cell holds what stands between its pipes, and reaches the edge of a row that has no outer pipe there (§7.9).
      annotations.set(cell, span.opener === undefined ? rowStart : span.opener + 1, span.closer ?? line.contentEnd);
      parsedCells.push(cell);
      count += 1 + parsed.nodeCount;
    }
    const row: TableRow = { type: 'tableRow', cells: parsedCells };
    annotations.set(row, rowStart, line.contentEnd);
    return { status: 'ok', row, count: count + 1 };
  };

  const head = cellRow(header, facts, cells.spans);
  if (head.status === 'error') {
    // the separator was read too: the recovery keeps it (review 2026-11-09)
    return { status: 'error', message: head.message, start: header.start, safeEnd: Math.max(head.safeEnd, separator.contentEnd), category: head.category };
  }
  if (alignments.length !== cells.spans.length) {
    return { status: 'error', message: 'table separator cell count differs from the header', start: header.start, safeEnd: separator.contentEnd, category: 'syntax' };
  }
  nodeCount += head.count;

  const body: TableRow[] = [];
  let tableEnd = separator.contentEnd;
  let next: NextLine | undefined;
  while (lines.current !== null) {
    const line = lines.current;
    const candidate = bodyLine();
    if (!candidate) break;
    const row = candidate.facts;
    const cells = candidate.block ? null : rowCells(row);
    if (!cells) { next = candidate; break; }
    lines.advance();
    const parsed = cellRow(line, row, cells.spans);
    if (parsed.status === 'error') {
      return { status: 'error', message: parsed.message, start: header.start, safeEnd: parsed.safeEnd, category: parsed.category };
    }
    if (cells.spans.length !== alignments.length) {
      return { status: 'error', message: 'table row cell count differs from the header', start: header.start, safeEnd: line.contentEnd, category: 'syntax' };
    }
    body.push(parsed.row);
    nodeCount += parsed.count;
    tableEnd = line.contentEnd;
  }

  const node: Table = {
    type: 'table',
    alignments: alignments as Table['alignments'],
    head: head.row,
    body,
  };
  return { status: 'ok', node, start: header.start, end: tableEnd, nodeCount, ...(next && { next }) };
}
