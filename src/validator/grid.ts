import type { Grid, GridCell, GridRow } from '../ast.ts';

export interface RegionModel {
  readonly occupancy: Array<Array<number | null>>;
  readonly cells: readonly GridCell[];
  readonly anchorRow: readonly number[];
  readonly anchorCol: readonly number[];
}

export interface GridGeometry {
  readonly headerModel: RegionModel | null;
  readonly bodyModel: RegionModel;
}

/** The part whose value breaks the geometry: a cell, the row of a slot that no cell covers, or the Grid as a whole. */
export interface BrokenGeometry {
  readonly brokenAt: object;
}

function broken(part: object): BrokenGeometry {
  return { brokenAt: part };
}

export function gridGeometry(grid: Grid): GridGeometry | BrokenGeometry {
  const columns = grid.columns;
  if (!Number.isInteger(columns) || columns < 1) return broken(grid);
  if (grid.rows.length === 0) return broken(grid);
  const headerRows: readonly GridRow[] = grid.header === undefined ? [] : grid.header;
  const hasHeader = grid.header !== undefined;
  if (hasHeader && headerRows.length === 0) return broken(grid);
  if (!hasHeader && columns === 1 && grid.rows.length === 1) return broken(grid);
  const bodyRows = grid.rows;

  const buildRegion = (rows: readonly GridRow[]): RegionModel | BrokenGeometry => {
    const occupancy: Array<Array<number | null>> = rows.map(() =>
      Array.from({ length: columns }, () => null),
    );
    const cells: GridCell[] = [];
    const anchorRow: number[] = [];
    const anchorCol: number[] = [];
    for (let r = 0; r < rows.length; r += 1) {
      const row = rows[r]!;
      let previous = 0;
      for (const cell of row.cells) {
        if (!cell.children.length) return broken(cell);
        if (!Number.isInteger(cell.column) || cell.column < 1 || cell.column > columns) return broken(cell);
        if (cell.column <= previous) return broken(cell);
        previous = cell.column;
        if (cell.rowSpan !== undefined && (!Number.isInteger(cell.rowSpan) || cell.rowSpan < 2)) return broken(cell);
        if (cell.colSpan !== undefined && (!Number.isInteger(cell.colSpan) || cell.colSpan < 2)) return broken(cell);
        const rowSpan = cell.rowSpan ?? 1;
        const colSpan = cell.colSpan ?? 1;
        const base = cell.column - 1;
        if (r + rowSpan > rows.length || base + colSpan > columns) return broken(cell);
        const cellIndex = cells.length;
        cells.push(cell);
        anchorRow.push(r);
        anchorCol.push(base);
        for (let rr = r; rr < r + rowSpan; rr += 1) {
          for (let cc = base; cc < base + colSpan; cc += 1) {
            if (occupancy[rr]![cc] !== null) return broken(cell);
            occupancy[rr]![cc] = cellIndex;
          }
        }
      }
    }
    for (let r = 0; r < rows.length; r += 1) {
      for (let c = 0; c < columns; c += 1) {
        if (occupancy[r]![c] === null) return broken(rows[r]!);
      }
    }
    return { occupancy, cells, anchorRow, anchorCol };
  };

  const headerModel = hasHeader ? buildRegion(headerRows) : null;
  if (headerModel !== null && 'brokenAt' in headerModel) return headerModel;
  const bodyModel = buildRegion(bodyRows);
  if ('brokenAt' in bodyModel) return bodyModel;

  return { headerModel, bodyModel };
}
