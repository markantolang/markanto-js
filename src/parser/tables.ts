/**
 * GFM-near pipe tables (spec §12). Column recognition delegates every
 * "is this `|` inside an atomic inline token" decision to the shared
 * `atomicTokenEnd` scanner, so the row tokenizer and the inline scanner cannot
 * disagree: an unescaped `|` is a column delimiter only outside a `\|` escape
 * and outside a complete inline-code span, direct link/image, autolink, MIB
 * wrapper, `<m>` wrapper, or inline math. Cells are positional inline-only
 * content; `^` / `<` carry no span meaning. Table confirmation uses exactly one
 * line of lookahead (the separator row).
 */
import type { CellAlignment, Table, TableCell, TableRow } from '../ast.ts';
import { findInSlice } from '../source/search.ts';
import type { LineCursor, PhysicalLine } from '../source/index.ts';
import type { BlockResult, BlockState } from './blocks.ts';
import { readRun } from './inline/scanner.ts';
import type { InlineWork } from './inline/work.ts';
import { atomicTokenEnd } from './inline/atomic.ts';
import { isAsciiBlankCode, characterClass, codePointBefore } from './inline/unicode.ts';
import { trimAsciiBlankEnd } from './block-id.ts';
import { skipLeadingWhitespace, stripTextEdges, trimTrailingWhitespace } from './inline/text-edges.ts';
import { type CellSpan, type LineFacts, type LineSpan, type RowCells, type TakeLine } from './line-facts.ts';

/** A pipe delimits cells only outside escapes and complete, line-local tokens (§12.3).
 * Keep the source offsets too: a writer protecting a header must escape those exact pipes. */
export function rowCells(facts: LineFacts): RowCells | null {
  if (facts.row !== undefined) return facts.row;
  facts.row = scanRow(facts);
  return facts.row;
}

function scanRow(facts: LineFacts): RowCells | null {
  const { text, start, end, work, tables } = facts;
  work.step(end - start);
  if (findInSlice(text, '|', start, end) < 0) return null;
  const pipes: number[] = [];
  let scan = start;
  while (scan < end) {
    work.step();
    const code = text.charCodeAt(scan);
    if (code === 0x5c) {
      scan += 2;
    } else if (code === 0x7c) {
      pipes.push(scan);
      scan += 1;
    } else {
      const precededByWord = scan > start && characterClass(codePointBefore(text, scan, start)) === 'W';
      const after = atomicTokenEnd(tables, scan, end, precededByWord);
      scan = after > scan ? after : scan + 1;
    }
  }
  return pipes.length ? { pipes, spans: cellSpans(text, start, end, pipes, work) } : null;
}

function cellSpans(text: string, start: number, end: number, pipes: readonly number[], work: InlineWork): CellSpan[] {
  let first = pipes[0] === start ? 1 : 0;
  let last = pipes.length;
  if (first) start += 1;
  if (last > first && pipes[last - 1] === end - 1) { end -= 1; last -= 1; }
  const spans: CellSpan[] = [];
  for (; first <= last; first += 1) {
    work.step();
    const delimiter = first === last ? end : pipes[first]!;
    const from = skipLeadingWhitespace(text, start, delimiter, work);
    spans.push({ start: from, end: trimTrailingWhitespace(text, from, delimiter, work) });
    start = delimiter + 1;
  }
  return spans;
}

/** A separator row: every cell is `:?-+:?`. Returns the alignments or null. */
function separatorAlignments(text: string, cells: readonly CellSpan[], work: InlineWork): CellAlignment[] | null {
  const alignments: CellAlignment[] = [];
  work.step(cells.length);
  for (const cell of cells) {
    let cursor = cell.start;
    const left = text.charCodeAt(cursor) === 0x3a;
    if (left) cursor += 1;
    const dashStart = cursor;
    while (cursor < cell.end && text.charCodeAt(cursor) === 0x2d) cursor += 1;
    work.step(cursor - dashStart);
    if (cursor === dashStart) return null;
    const right = cursor < cell.end && text.charCodeAt(cursor) === 0x3a;
    if (right) cursor += 1;
    if (cursor !== cell.end) return null;
    alignments.push(left && right ? 'center' : left ? 'left' : right ? 'right' : 'default');
  }
  return alignments;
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
  return pipes.length ? separatorAlignments(text, cellSpans(text, start, end, pipes, work), work) : null;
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

export function readTable(lines: LineCursor, state: BlockState, facts: LineFacts, headerRow: TableHeader, take: TakeLine): BlockResult {
  const { annotations, onAdvisory, inlineWork } = state;
  const { alignments, cells } = headerRow;
  const header = lines.current!;
  const separator = lines.peek(1)!;
  lines.advance();
  lines.advance();
  let nodeCount = 1;

  // The separator on line 2 confirms the block (§12.3); a cell-count mismatch
  // against the header is then a syntax error, not a paragraph fallback.
  if (alignments.length !== cells.spans.length) {
    return { status: 'error', message: 'table separator cell count differs from the header', start: header.start, safeEnd: separator.contentEnd, category: 'syntax' };
  }

  type RowResult =
    | { readonly status: 'ok'; readonly row: TableRow; readonly count: number }
    | { readonly status: 'error'; readonly message: string; readonly category: 'syntax' | 'semantic'; readonly safeEnd: number };

  // A cell is a scope of the row's run: the tables that found its delimiters are the ones its reader asks.
  const cellRow = (line: PhysicalLine, facts: LineFacts, cells: readonly CellSpan[]): RowResult => {
    const parsedCells: TableCell[] = [];
    let count = 0;
    for (const span of cells) {
      inlineWork.step();
      const parsed = readRun(facts.tables, span.start, span.end, annotations, { tableCell: true, onAdvisory });
      if (parsed.status === 'error') {
        return { status: 'error', message: parsed.message, category: parsed.category ?? 'syntax', safeEnd: line.contentEnd };
      }
      parsed.nodeCount -= stripTextEdges(parsed.nodes, inlineWork);
      const cell: TableCell = { type: 'tableCell', children: parsed.nodes as TableCell['children'] };
      annotations.set(cell, span.start, span.end);
      parsedCells.push(cell);
      count += 1 + parsed.nodeCount;
    }
    const row: TableRow = { type: 'tableRow', cells: parsedCells };
    annotations.set(row, line.start, line.contentEnd);
    return { status: 'ok', row, count: count + 1 };
  };

  const head = cellRow(header, facts, cells.spans);
  if (head.status === 'error') {
    // the separator was read too: the recovery keeps it (review 2026-11-09)
    return { status: 'error', message: head.message, start: header.start, safeEnd: Math.max(head.safeEnd, separator.contentEnd), category: head.category };
  }
  nodeCount += head.count;

  const body: TableRow[] = [];
  let tableEnd = separator.contentEnd;
  let next: LineFacts | undefined;
  while (lines.current !== null) {
    const line = lines.current;
    const row = take();
    const cells = rowCells(row);
    if (!cells) { next = row; break; }
    if (cells.spans.length !== alignments.length) {
      lines.advance();
      return { status: 'error', message: 'table row cell count differs from the header', start: header.start, safeEnd: line.contentEnd, category: 'syntax' };
    }
    const parsed = cellRow(line, row, cells.spans);
    if (parsed.status === 'error') {
      lines.advance();
      return { status: 'error', message: parsed.message, start: header.start, safeEnd: parsed.safeEnd, category: parsed.category };
    }
    body.push(parsed.row);
    nodeCount += parsed.count;
    tableEnd = line.contentEnd;
    lines.advance();
  }

  const node: Table = {
    type: 'table',
    alignments: alignments as Table['alignments'],
    head: head.row,
    body,
  };
  annotations.set(node, header.start, tableEnd);
  return { status: 'ok', node, start: header.start, end: tableEnd, nodeCount, ...(next && { next: { facts: next } }) };
}
