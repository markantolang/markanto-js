/**
 * Fenced-container Grid (spec §2.7.7). Deferred commitment: the body is read once, cell by cell, by the block
 * reader's own sequence. A `::`/`--`/`==` marker that the sequence meets on the body's baseline makes it a Grid;
 * the slots are then partitioned, the `^`/`<` continuations resolved and the rectangle geometry validated.
 * `^` and `<` alone never trigger Grid mode.
 */
import type { InlineWork } from './inline/work.ts';
import type { DocumentBlock, FencedContainer, Grid, GridCell, GridRow, NonEmptyArray, ResourceBudget } from '../ast.ts';
import { DEFAULT_MAX_MATRIX_SLOTS, HARD_MAX_MATRIX_SLOTS } from '../ast.ts';
import type { InlineTables } from './inline/boundaries.ts';
import { LineFacts } from './line-facts.ts';
import { sequenceBoundary } from './line-start.ts';
import type { LineCursor, PhysicalLine } from '../source/index.ts';
import { onlyAsciiBlank, parseBlockSequence, sequenceScope, type BlockState, type BlockSequenceResult, type BlockWork } from './blocks.ts';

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

/** Largest Grid occupancy matrix anywhere in the document (0 when there is none). */
export function maxGridSlots(document: { children: readonly unknown[]; footnotes: readonly unknown[] }): number {
  let maximum = 0;
  const stack: unknown[] = [...document.children, ...document.footnotes];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === null || typeof node !== 'object') continue;
    const record = node as Record<string, unknown>;
    if (record['type'] === 'grid') {
      const slots = gridSlotCount(record as unknown as Grid);
      if (slots > maximum) maximum = slots;
    }
    for (const value of Object.values(record)) {
      if (Array.isArray(value)) for (const child of value) if (child !== null && typeof child === 'object') stack.push(child);
      else if (value !== null && typeof value === 'object') stack.push(value);
    }
  }
  return maximum;
}

/**
 * The single matrix-budget gate shared by `parse`, `validate`, and `format` so
 * the three paths cannot drift to different effective limits (spec §7.5). True
 * when some Grid in `document` would need a larger occupancy matrix than the
 * caller may have. The result is resource exhaustion, never invalidity.
 *
 * Two limits, kept apart on purpose:
 *
 * - {@link HARD_MAX_MATRIX_SLOTS} is an implementation ceiling the caller cannot
 *   lift. A matrix past it — including one whose slot count is not a usable
 *   finite number — never reaches an `Array` allocation.
 * - {@link DEFAULT_MAX_MATRIX_SLOTS} is the normal policy. A caller's
 *   `maxMatrixSlots` may raise it (up to, never past, the hard ceiling) or lower
 *   it. An unusable budget value (NaN, Infinity, negative, non-number) is
 *   ignored — it falls back to the default, it never disables the gate.
 */
export function exceedsGridMatrixBudget(
  document: { children: readonly unknown[]; footnotes: readonly unknown[] },
  budget: ResourceBudget | undefined,
): boolean {
  const slots = maxGridSlots(document);
  return slots > matrixSlotLimit(budget);
}

export function matrixSlotLimit(budget: ResourceBudget | undefined): number {
  const requested = budget?.maxMatrixSlots;
  return typeof requested === 'number' && Number.isFinite(requested) && requested >= 0
      ? Math.min(requested, HARD_MAX_MATRIX_SLOTS)
      : DEFAULT_MAX_MATRIX_SLOTS;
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
  let header: HeaderDivider;
  let tables: InlineTables | undefined;
  while (lines.current) {
    if (state.work) state.work.steps += 1;
    const first = lines.current;
    const following = lines.peek(1);
    const mark = gridContinuation(text, first, inlineWork);
    const slot: Slot = { first: null, last: null, marker: null, blocks: [], nodeCount: 0, rowSpan: 1, colSpan: 1 };
    // A continuation is the one line of its cell, in a body that a separator makes a Grid.
    let boundary = following && mark ? sequenceBoundary(text, following, scope) : null;
    if (boundary && mark && (boundary.separator || scope.context === 'grid-cell')) {
      slot.marker = mark;
      lines.advance();
    } else {
      const inherited = tables && first.start >= tables.start && first.contentEnd <= tables.end
        ? { facts: new LineFacts(text, first.start, first.contentEnd, inlineWork, tables) } : undefined;
      const parsed = parseBlockSequence(lines, state, scope, depth, inherited);
      if (parsed.status !== 'ok') return parsed;
      boundary = parsed.boundary ?? null;
      tables = parsed.next?.facts.tables;
      slot.blocks = parsed.blocks;
      slot.nodeCount = parsed.nodeCount;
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
    if (!boundary.separator) return finishGrid(rows, header, opener, line, state);
    if (boundary.separator === '::') header = header ? 'duplicate' : { rows: rows.length, line };
    if (scope.context === 'fenced-body') scope = sequenceScope(state, 'grid-cell', end);
    lines.advance();
  }
  return error('unclosed fenced container', 'syntax', lines.lineAt(lines.lineCount)!.contentEnd);
}

type HeaderDivider = { rows: number; line: PhysicalLine } | 'duplicate' | undefined;

/** Every slot has been read. Check the row boundaries and matrix budget before resolving spans. */
function finishGrid(rows: Slot[][], divider: HeaderDivider, opener: PhysicalLine,
  closer: PhysicalLine, state: BlockState): FencedBody {
  function geometryError(message: string, category: 'syntax' | 'semantic'): FencedBody {
    return { status: 'error', message, category, start: opener.start, safeEnd: closer.contentEnd, atCloser: true };
  }
  if (divider === 'duplicate') return geometryError('duplicate grid header separator', 'syntax');
  if (divider?.line.number === opener.number + 1) return geometryError('empty grid header', 'syntax');
  if (divider?.line.number === closer.number - 1) return geometryError('empty grid body', 'syntax');
  const headerRows = divider?.rows ?? 0;
  let hasSpans = false;
  const columns = rows[0]!.length;
  for (const cells of rows) {
    if (state.work) state.work.steps += 1 + cells.length;
    if (cells.length !== columns) return geometryError('ragged grid', 'semantic');
    for (const slot of cells) {
      if (slot.marker) hasSpans = true;
      else if (!slot.blocks.length) return geometryError('empty grid cell', 'semantic');
    }
  }
  if (columns * rows.length > state.matrixLimit) return { status: 'resource', message: 'grid matrix slot budget exceeded' };
  if (hasSpans) {
    const spanError = resolveRegion(rows, 0, headerRows, state.work) ?? resolveRegion(rows, headerRows, rows.length, state.work);
    if (spanError !== null) return geometryError(spanError, 'semantic');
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
