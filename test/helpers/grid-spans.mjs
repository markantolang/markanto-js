// Span resolution and canonical writing (specification 2.7.7, steps 8 to 12) on a partitioned Grid: its rows of
// slots and the number of header rows. A slot is '^', '<' or the lines its anchor's blocks are written with.
// A refused Grid names its first fault in the order of the steps.

const isMarker = slot => slot === '^' || slot === '<';

// Follow the arrows from one slot to their end. Nothing is carried along a row.
function anchorOf(rows, first, row, column) {
  while (isMarker(rows[row][column])) {
    if (rows[row][column] === '^') row -= 1;
    else column -= 1;
    if (row < first || column < 0) return null;
  }
  return row + ',' + column;
}

// Steps 9 to 11 for one region: find every slot's anchor, then visit every position of each anchor's rectangle.
// The result is the region's rows of cells, or the name of its first fault.
function regionCells(rows, first, end, owner) {
  const width = rows[0].length;
  const reach = new Map();
  for (let row = first; row < end; row++) for (let column = 0; column < width; column++) {
    const anchor = anchorOf(rows, first, row, column);
    if (anchor === null) return rows[row][column] === '^' ? 'no slot above' : 'no slot to the left';
    owner[row][column] = anchor;
    const corner = reach.get(anchor) ?? [row, column];
    reach.set(anchor, [Math.max(corner[0], row), Math.max(corner[1], column)]);
  }
  const region = rows.slice(first, end).map(() => []);
  for (let row = first; row < end; row++) for (let column = 0; column < width; column++) {
    const anchor = row + ',' + column;
    if (owner[row][column] !== anchor) continue;
    const [lastRow, lastColumn] = reach.get(anchor);
    for (let r = row; r <= lastRow; r++) for (let c = column; c <= lastColumn; c++) {
      if (owner[r][c] !== anchor) return 'no rectangle';
    }
    const cell = { column: column + 1, content: rows[row][column] };
    if (lastRow > row) cell.rowSpan = lastRow - row + 1;
    if (lastColumn > column) cell.colSpan = lastColumn - column + 1;
    region[row - first].push(cell);
  }
  return region;
}

// Step 8, then each region on its own: no slot finds its anchor in the other region.
export function resolve({ headerRows, rows }) {
  const refused = fault => ({ error: 'semantic', fault });
  const columns = rows[0].length;
  if (rows.some(row => row.length !== columns)) return refused('width');
  const owner = rows.map(() => []);
  const header = regionCells(rows, 0, headerRows, owner);
  if (typeof header === 'string') return refused(header);
  const body = regionCells(rows, headerRows, rows.length, owner);
  if (typeof body === 'string') return refused(body);
  return { grid: { columns, ...(headerRows > 0 && { header }), rows: body }, owner };
}

// Step 12. A covered slot points up when the slot above has its owner. A lone marker as text gets a backslash.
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
