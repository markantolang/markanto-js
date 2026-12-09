// Span resolution and canonical writing (specification 2.7.7, steps 7 to 11) on a partitioned Grid: its rows of
// slots and the number of header rows. A slot is '^', '<' or the lines its anchor's blocks are written with.
// The result holds the category of each fault found, and the Grid when there is none. A finding does not end the
// search. The claim is the set of these categories, as for the partition (grid-partition.mjs).

const isMarker = slot => slot === '^' || slot === '<';

// The slot an arrow points at, or null where its region or the row above has none.
function pointsAt(rows, first, row, column) {
  const [r, c] = rows[row][column] === '^' ? [row - 1, column] : [row, column - 1];
  return r >= first && c >= 0 && c < rows[r].length ? [r, c] : null;
}

// Follow the arrows from one slot to their end. Nothing is carried along a row.
function anchorOf(rows, first, row, column) {
  while (isMarker(rows[row][column])) {
    const target = pointsAt(rows, first, row, column);
    if (target === null) return null;
    [row, column] = target;
  }
  return row + ',' + column;
}

// Steps 8 to 10 for one region: find every slot's anchor, then visit every position of each anchor's rectangle.
// The result is the region's rows of cells and its faults: each arrow with no slot to point at, and each anchor
// whose slots leave a gap in their rectangle.
function regionCells(rows, first, end, owner) {
  const reach = new Map();
  const faults = [];
  for (let row = first; row < end; row++) for (let column = 0; column < rows[row].length; column++) {
    if (isMarker(rows[row][column]) && pointsAt(rows, first, row, column) === null) faults.push('semantic');
    const anchor = anchorOf(rows, first, row, column);
    owner[row][column] = anchor;
    if (anchor === null) continue;
    const corner = reach.get(anchor) ?? [row, column];
    reach.set(anchor, [Math.max(corner[0], row), Math.max(corner[1], column)]);
  }
  const cells = rows.slice(first, end).map(() => []);
  for (let row = first; row < end; row++) for (let column = 0; column < rows[row].length; column++) {
    const anchor = row + ',' + column;
    if (owner[row][column] !== anchor) continue;
    const [lastRow, lastColumn] = reach.get(anchor);
    let filled = true;
    for (let r = row; r <= lastRow; r++) for (let c = column; c <= lastColumn; c++) {
      if (owner[r][c] !== anchor) filled = false;
    }
    if (!filled) faults.push('semantic');
    const cell = { column: column + 1, content: rows[row][column] };
    if (lastRow > row) cell.rowSpan = lastRow - row + 1;
    if (lastColumn > column) cell.colSpan = lastColumn - column + 1;
    cells[row - first].push(cell);
  }
  return { faults, cells };
}

// Step 7, then each region on its own: no slot finds its anchor in the other region. Rows of unequal width are a
// fault, and the regions are still resolved.
export function resolve({ headerRows, rows }) {
  const columns = rows[0].length;
  const owner = rows.map(() => []);
  const header = regionCells(rows, 0, headerRows, owner);
  const body = regionCells(rows, headerRows, rows.length, owner);
  const faults = [...rows.some(row => row.length !== columns) ? ['semantic'] : [], ...header.faults, ...body.faults];
  if (faults.length > 0) return { faults };
  return { faults, grid: { columns, ...(headerRows > 0 && { header: header.cells }), rows: body.cells }, owner };
}

// Step 11. A covered slot points up when the slot above has its owner. A lone marker as text gets a backslash.
export function write({ headerRows, rows }, owner) {
  const lines = [];
  rows.forEach((row, r) => {
    if (r > 0) lines.push(r === headerRows ? '::' : '==');
    row.forEach((slot, c) => {
      if (c > 0) lines.push('--');
      const above = r !== 0 && r !== headerRows && owner[r - 1][c] === owner[r][c];
      if (isMarker(slot)) lines.push(above ? '^' : '<');
      else lines.push(...(slot.length === 1 && isMarker(slot[0]) ? ['\\' + slot[0]] : slot));
    });
  });
  return lines;
}
