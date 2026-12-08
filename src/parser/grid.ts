/**
 * Fenced-container Grid (spec §2.7.7). Deferred commitment: the body is read once, cell by cell, by the block
 * reader's own sequence. A `::`/`--`/`==` marker that the sequence meets on the body's baseline makes it a Grid;
 * the slots are then partitioned, the `^`/`<` continuations resolved and the rectangle geometry validated.
 * `^` and `<` alone never trigger Grid mode.
 */
import type { InlineWork } from './inline/work.ts';
import type { DocumentBlock, FencedContainer, Grid, GridCell, GridRow, NonEmptyArray } from '../ast.ts';
import { checkMatrixSlots } from '../shared/resource.ts';
import type { InlineTables } from './inline/boundaries.ts';
import { LineFacts } from './line-facts.ts';
import { sequenceBoundary, type LineScope } from './line-start.ts';
import type { LineCursor, PhysicalLine } from '../source/index.ts';
import { onlyAsciiBlank, parseBlockSequence, sequenceScope, type BlockState, type BlockSequenceResult, type BlockWork, type NextLine } from './blocks.ts';

export type GridSeparator = '::' | '==' | '--';

/**
 * Occupancy-matrix slot count for one Grid — `columns × (header + body rows)`.
 * This is the transient rectangle the parser, validator, and formatter each
 * allocate to resolve `^`/`<` spans; `ResourceBudget.maxMatrixSlots` bounds it.
 *
 * A `columns` that is not a finite value at or below `Number.MAX_SAFE_INTEGER`
 * cannot describe a real Grid and must never reach an `Array` allocation, so it
 * counts as an unbounded (`Infinity`) matrix — every caller then converts it to
 * a `resource` result. A finite-but-malformed `columns` (negative, fractional)
 * multiplies through small and is left for the shape / geometry checks to
 * reject as `invalid`.
 */
export function gridSlotCount(grid: Grid): number {
  const columns = grid.columns as unknown;
  if (typeof columns !== 'number' || !Number.isFinite(columns) || columns > Number.MAX_SAFE_INTEGER) {
    return Number.POSITIVE_INFINITY;
  }
  return columns * ((grid.header?.length ?? 0) + grid.rows.length);
}

export function gridSeparator(text: string, line: PhysicalLine, work?: InlineWork): GridSeparator | null {
  work?.step();
  const start = line.start;
  if (start + 2 > line.contentEnd) return null;
  const char = text[start];
  if ((char !== ':' && char !== '-' && char !== '=') || text[start + 1] !== char ||
      !onlyAsciiBlank(text, start + 2, line.contentEnd, work)) return null;
  if (char === ':') return '::';
  return char === '-' ? '--' : '==';
}

export function gridContinuation(text: string, line: PhysicalLine, work?: InlineWork): '^' | '<' | null {
  work?.step();
  const token = text[line.start];
  return (token === '^' || token === '<') && onlyAsciiBlank(text, line.start + 1, line.contentEnd, work) ? token : null;
}

/**
 * A lone `^` or `<` line with only blank lines after it, up to the line the cursor then stands on. The marker line
 * is consumed without a reading, which waits for that line: a continuation before a boundary, a paragraph before
 * anything else (§2.7.7, step 6). The preview is one line, and each blank line is passed once.
 */
function takeLoneMarker(lines: LineCursor, text: string, scope: LineScope, work: InlineWork):
  { marker: '^' | '<'; line: PhysicalLine } | null {
  const line = lines.current;
  const marker = line && gridContinuation(text, line, work);
  const next = marker ? lines.peek(1) : null;
  if (!line || !marker || !next) return null;
  const blank = lines.isWhitespaceOnly(next);
  if (!blank && !sequenceBoundary(text, next, scope)) return null;
  lines.advance();
  if (blank) lines.takeBlankLines();
  return { marker, line };
}

/** What the continuation markers resolve: a slot that owns a rectangle, or that joins the one above or to its left. */
interface Span {
  marker: '^' | '<' | null;
  rowSpan: number;
  colSpan: number;
}

/** A continuation inherits the anchor above it or to its left. Each anchor must
 * fill its bounding rectangle. Header and body each start with a fresh owner row. */
function resolveRegion(rows: Span[][], start: number, end: number, work?: BlockWork): string | null {
  interface Anchor { slot: Span; row: number; column: number; count: number }
  const owners: Anchor[] = [];
  const anchors: Anchor[] = [];
  for (let r = start; r < end; r += 1) {
    const row = rows[r]!;
    if (work) work.steps += 1 + row.length;
    for (const [c, slot] of row.entries()) {
      let anchor: Anchor;
      if (slot.marker === '^') {
        if (r === start) return 'rowspan in first row';
        anchor = owners[c]!;
      } else if (slot.marker === '<') {
        if (c === 0) return 'colspan in first column';
        anchor = owners[c - 1]!;
      } else {
        anchor = { slot, row: r, column: c, count: 0 };
        anchors.push(anchor);
      }
      owners[c] = anchor;
      anchor.count += 1;
      anchor.slot.rowSpan = r - anchor.row + 1;
      anchor.slot.colSpan = Math.max(anchor.slot.colSpan, c - anchor.column + 1);
    }
  }
  if (work) work.steps += anchors.length;
  for (const { count, slot } of anchors) {
    if (count !== slot.rowSpan * slot.colSpan) return 'non-rectangular grid span';
  }
  return null;
}

type FencedBody = (Exclude<BlockSequenceResult, { status: 'ok' }> & { atCloser?: true }) |
  { status: 'ok'; children: FencedContainer['children']; nodeCount: number };

/** One cell candidate: the lines between two boundaries of the body, and the blocks its one reading gave. */
interface Slot extends Span {
  first: PhysicalLine | null;
  last: PhysicalLine | null;
  blocks: DocumentBlock[];
  nodeCount: number;
}

/**
 * Read a fenced body once, as the cells its own sequence finds (§2.7.7). A cell ends where that sequence, on the
 * body's baseline, meets a separator or the closer; the classifier names both, and a line that a literal or a code
 * span holds is never asked. A body in which no separator was met is ordinary content.
 */
export function readFencedBody(lines: LineCursor, opener: PhysicalLine, run: number, state: BlockState, depth: number): FencedBody {
  const { text, inlineWork } = state;
  function error(message: string, category: 'syntax' | 'semantic', safeEnd: number): FencedBody {
    return { status: 'error', message, category, start: opener.start, safeEnd };
  }
  const end = { closer: { kind: 'fenced', run }, grid: true } as const;
  let scope = sequenceScope(state, 'fenced-body', end);
  const rows: Slot[][] = [];
  let row: Slot[] = [];
  let headerRows = 0;
  let tables: InlineTables | undefined;
  while (lines.current) {
    if (state.work) state.work.steps += 1;
    const first = lines.current;
    const slot: Slot = { first: null, last: null, marker: null, blocks: [], nodeCount: 0, rowSpan: 1, colSpan: 1 };
    // Blank lines before a slot's first line with content belong to it under either reading.
    if (lines.isWhitespaceOnly(first)) lines.takeBlankLines();
    const lone = takeLoneMarker(lines, text, scope, inlineWork);
    let boundary = lone && lines.current ? sequenceBoundary(text, lines.current, scope) : null;
    // A continuation needs a body that a separator makes a Grid. The closer alone leaves the body ordinary.
    if (lone && boundary && (boundary.separator || scope.context === 'grid-cell')) {
      slot.marker = lone.marker;
    } else {
      const inherited = (line: PhysicalLine | null): NextLine | undefined =>
        tables && line && line.start >= tables.start && line.contentEnd <= tables.end
          ? { facts: new LineFacts(text, line.start, line.contentEnd, inlineWork, tables) } : undefined;
      // The marker line was no continuation: it is read now, once, as the paragraph it is.
      const paragraph = lone && parseBlockSequence(lines.region(lone.line.number, lone.line.number), state, scope, depth,
        inherited(lone.line));
      if (paragraph && paragraph.status !== 'ok') return paragraph;
      const parsed = parseBlockSequence(lines, state, scope, depth, inherited(lines.current));
      if (parsed.status !== 'ok') return parsed;
      boundary = parsed.boundary ?? null;
      tables = parsed.next?.facts.tables;
      slot.blocks = paragraph ? [...paragraph.blocks, ...parsed.blocks] : parsed.blocks;
      slot.nodeCount = (paragraph ? paragraph.nodeCount : 0) + parsed.nodeCount;
    }
    if (!boundary) break; // The sequence exhausted its lines without finding a closer.
    const line = lines.current!;
    if (first.number < line.number) {
      slot.first = first;
      slot.last = lines.lineAt(line.number - 1);
    }
    if (scope.context === 'fenced-body' && !boundary.separator) {
      if (!slot.blocks.length) {
        return error('empty container', 'semantic', line.contentEnd);
      }
      return { status: 'ok', children: slot.blocks as FencedContainer['children'], nodeCount: slot.nodeCount };
    }
    row.push(slot);
    if (boundary.separator !== '--') {
      rows.push(row);
      row = [];
    }
    if (!boundary.separator) return finishGrid(rows, headerRows, opener, line, state);
    lines.advance();
    if (boundary.separator === '::') {
      // The grammar admits one divider. A second one is a fault at its own line (§2.7.7, step 7).
      if (headerRows > 0) return error('duplicate grid header separator', 'syntax', line.contentEnd);
      headerRows = rows.length;
    }
    if (scope.context === 'fenced-body') scope = sequenceScope(state, 'grid-cell', end);
  }
  return error('unclosed fenced container', 'syntax', lines.lineAt(lines.lineCount)!.contentEnd);
}

/**
 * Every slot has been read. The checks follow in the order of §2.7.7, steps 7 to 10: a block in every anchor slot,
 * one width, then the spans. A region that the divider leaves empty is an empty slot like any other.
 */
function finishGrid(rows: Slot[][], headerRows: number, opener: PhysicalLine,
  closer: PhysicalLine, state: BlockState): FencedBody {
  function geometryError(message: string): FencedBody {
    return { status: 'error', message, category: 'semantic', start: opener.start, safeEnd: closer.contentEnd, atCloser: true };
  }
  let hasSpans = false;
  for (const cells of rows) {
    if (state.work) state.work.steps += 1 + cells.length;
    for (const slot of cells) {
      if (slot.marker) hasSpans = true;
      else if (!slot.blocks.length) return geometryError('empty grid cell');
    }
  }
  const columns = rows[0]!.length;
  for (const cells of rows) {
    if (cells.length !== columns) return geometryError('ragged grid');
  }
  const slots = columns * rows.length;
  checkMatrixSlots(slots, slots, state.matrixLimit, state.remainingSlots);
  state.remainingSlots -= slots;
  if (hasSpans) {
    const spanError = resolveRegion(rows, 0, headerRows, state.work) ?? resolveRegion(rows, headerRows, rows.length, state.work);
    if (spanError !== null) return geometryError(spanError);
  }

  const header: GridRow[] = [];
  const body: GridRow[] = [];
  let nodeCount = 1;
  for (const [r, cells] of rows.entries()) {
    const gridCells: GridCell[] = [];
    for (const [c, slot] of cells.entries()) {
      if (state.work) state.work.steps += 1;
      if (slot.marker !== null) continue;
      const cell: GridCell = { type: 'gridCell', column: c + 1, children: slot.blocks as GridCell['children'] };
      if (slot.rowSpan > 1) cell.rowSpan = slot.rowSpan;
      if (slot.colSpan > 1) cell.colSpan = slot.colSpan;
      state.annotations.set(cell, slot.first!.start, slot.last!.contentEnd);
      gridCells.push(cell);
      nodeCount += 1 + slot.nodeCount;
    }
    const node: GridRow = { type: 'gridRow', cells: gridCells };
    state.annotations.set(node, cells[0]!.first!.start, cells[cells.length - 1]!.last!.contentEnd);
    (r < headerRows ? header : body).push(node);
    nodeCount += 1;
  }
  const grid: Grid = { type: 'grid', columns,
    ...(header.length > 0 ? { header: header as NonEmptyArray<GridRow> } : {}),
    rows: body as NonEmptyArray<GridRow> };
  // The body lies between the opener's LF and the LF before the closer in normalized source.
  state.annotations.set(grid, opener.end, closer.start - 1);
  return { status: 'ok', children: [grid], nodeCount };
}
