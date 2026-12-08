import assert from 'node:assert/strict';
import test from 'node:test';
import { format, parse } from '../../src/index.ts';
import { partition } from '../helpers/grid-partition.mjs';
import { resolve, write } from '../helpers/grid-spans.mjs';

const frame = lines => ':::\n' + lines.map(line => line + '\n').join('') + ':::\n';
const kinds = result => result.diagnostics.map(diagnostic => [diagnostic.category, diagnostic.severity]);

// A slot has its source lines and the lines its paragraph is written with when it is an anchor.
const anchor = (row, column) => ({ source: ['r' + row + 'c' + column], text: ['r' + row + 'c' + column] });
const up = { source: ['^'] };
const left = { source: ['<'] };

// The body lines of a matrix of slots. A divider stands before each listed row, or after the last one.
function bodyLines(slots, dividers) {
  const lines = [];
  slots.forEach((row, r) => {
    if (dividers.includes(r)) lines.push('::');
    else if (r > 0) lines.push('==');
    row.forEach((slot, c) => lines.push(...(c > 0 ? ['--'] : []), ...slot.source));
  });
  if (dividers.includes(slots.length)) lines.push('::');
  return lines;
}

// The lines of a cell's paragraphs as the tree holds them.
function textLines(blocks) {
  return blocks.flatMap((block, index) => {
    assert.equal(block.type, 'paragraph');
    const text = block.children.map(node => node.type === 'softBreak' ? '\n' : node.value).join('');
    return [...(index > 0 ? [''] : []), ...text.split('\n')];
  });
}

function geometry(grid) {
  const cells = rows => rows.map(row => row.cells.map(({ type, children, ...cell }) => {
    return { ...cell, content: textLines(children) };
  }));
  return { columns: grid.columns, ...(grid.header && { header: cells(grid.header) }), rows: cells(grid.rows) };
}

function check(slots, dividers) {
  const lines = bodyLines(slots, dividers);
  const source = frame(lines);
  const normal = parse(source);
  const strict = parse(source, { strict: true });
  const read = partition(lines.map(line => ({ owner: 'body', source: line })));
  // The first procedure classifies each slot. An anchor then carries the text its label names.
  const partitioned = read.error ? null : {
    headerRows: read.headerRows,
    rows: read.rows.map((row, r) => row.map((slot, c) => typeof slot === 'string' ? slot : slots[r][c].text)),
  };
  const resolved = partitioned ? resolve(partitioned) : read;
  if (resolved.error) {
    for (const result of [normal, strict]) {
      assert.deepEqual(kinds(result), [[resolved.error, 'error']], JSON.stringify(source));
    }
    return false;
  }
  assert.equal(normal.status, 'ok', JSON.stringify(source));
  assert.deepEqual(geometry(normal.document.children[0].children[0]), resolved.grid, JSON.stringify(source));
  const canonical = frame(write(partitioned, resolved.owner));
  assert.equal(format(normal.document).source, canonical, JSON.stringify(source));
  assert.deepEqual(kinds(strict), source === canonical ? [] : [['noncanonical', 'error']], JSON.stringify(source));
  return true;
}

// Every assignment of the given slots to a matrix of this size.
function* matrices(height, width, choices) {
  const total = height * width;
  const pick = Array(total).fill(0);
  for (;;) {
    yield Array.from({ length: height }, (_, r) => {
      return Array.from({ length: width }, (_, c) => choices(r + 1, c + 1)[pick[r * width + c]]);
    });
    let at = 0;
    while (at < total && ++pick[at] === choices(1, 1).length) pick[at++] = 0;
    if (at === total) return;
  }
}

const limit = { timeout: 120_000 };

test('span resolution and canonical writing agree with the reference on every small matrix', limit, () => {
  let count = 0;
  let valid = 0;
  for (let height = 1; height <= 3; height++) for (let width = 1; width <= 3; width++) {
    for (const slots of matrices(height, width, (r, c) => [anchor(r, c), up, left])) {
      // Every header split. A single slot without a divider has no trigger.
      for (let headerRows = height * width === 1 ? 1 : 0; headerRows < height; headerRows++) {
        if (check(slots, headerRows ? [headerRows] : [])) valid += 1;
        count += 1;
      }
    }
  }
  assert.deepEqual([count, valid], [62_991, 925]);
});

// What stands in a slot besides a bare marker or plain text.
const malformed = [
  { source: ['', '^'] }, { source: ['<', '', ''] }, { source: [' ', '^', '\t'] },
  { source: ['^ \t'] }, { source: ['< '] },
  { source: [' ^'], text: ['^'] }, { source: [' <'], text: ['<'] }, { source: ['^\u00a0'], text: ['^'] },
  { source: ['\\^'], text: ['^'] }, { source: ['\\<'], text: ['<'] }, { source: ['', '\\^', ''], text: ['^'] },
  { source: ['&#94;'], text: ['^'] }, { source: ['&lt;'], text: ['<'] },
  { source: ['^', 'x'], text: ['^', 'x'] }, { source: ['x', '', '<'], text: ['x', '', '<'] },
  { source: [] }, { source: [''] },
];

test('one malformed slot among anchors and markers, under every placement of dividers', limit, () => {
  let count = 0;
  for (const slots of matrices(2, 2, (r, c) => [anchor(r, c), up, left])) {
    for (const slot of malformed) for (const [r, c] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
      const changed = slots.map(row => [...row]);
      changed[r][c] = slot;
      // No divider, one in each place, and each second divider.
      for (const dividers of [[], [0], [1], [2], [0, 1], [0, 2], [1, 2], [0, 1, 2]]) {
        check(changed, dividers);
        count += 1;
      }
    }
  }
  assert.equal(count, 44_064);
});
