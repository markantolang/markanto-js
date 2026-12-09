import assert from 'node:assert/strict';
import test from 'node:test';
import { format, parse } from '../../src/index.ts';
import { partition } from '../helpers/grid-partition.mjs';
import { resolve, write } from '../helpers/grid-spans.mjs';

const frame = lines => ':::\n' + lines.map(line => line + '\n').join('') + ':::\n';
const errors = result => result.diagnostics.filter(diagnostic => diagnostic.severity === 'error').map(d => d.category);
// What a parse decides: its status, and the categories of its errors.
const outcome = result => [result.status, errors(result)];

// A refusal is `invalid` with at least one error, and each error has one of these categories. How many of the
// faults a parser reports, and which, is not specified (7.8).
function assertRefused(result, categories, source) {
  assert.equal(result.status, 'invalid', JSON.stringify(source));
  const reported = errors(result);
  const among = reported.length > 0 && reported.every(category => categories.includes(category));
  assert.ok(among, JSON.stringify([source, reported, categories]));
}

// A slot is built as a marker or as an anchor with the lines its blocks are written with.
const anchor = (row, column) => ({ source: ['r' + row + 'c' + column], written: ['r' + row + 'c' + column] });
const up = { source: ['^'], marker: '^' };
const left = { source: ['<'], marker: '<' };

// The body lines of rows of slots. A divider stands before each listed row, or after the last one.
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

const text = inlines => inlines.map(node => node.type === 'softBreak' ? '\n' : node.value).join('');

// The lines that the blocks of these tests are written with, read off the tree. A marker as text has no
// backslash here.
function writtenLines(blocks) {
  return blocks.flatMap((block, index) => {
    const separation = index > 0 ? [''] : [];
    switch (block.type) {
      case 'paragraph': return [...separation, ...text(block.children).split('\n')];
      case 'heading': return [...separation, '#'.repeat(block.level) + ' ' + text(block.children)];
      case 'list': return [...separation, ...block.items.map(item => '- ' + text(item.children[0].children))];
      case 'quoteRegion': return [...separation, ...block.children.map(entry => '> ' + text(entry.block.children))];
      case 'codeBlock': return [...separation, '```', ...block.value.split('\n'), '```'];
      default: throw new Error('no written form for ' + block.type);
    }
  });
}

function geometry(grid) {
  const cells = rows => rows.map(row => row.cells.map(({ type, children, ...cell }) => {
    return { ...cell, content: writtenLines(children) };
  }));
  return { columns: grid.columns, ...(grid.header && { header: cells(grid.header) }), rows: cells(grid.rows) };
}

function check(slots, dividers) {
  const lines = bodyLines(slots, dividers);
  const source = frame(lines);
  const normal = parse(source);
  const strict = parse(source, { strict: true });
  const read = partition(lines);
  assert.equal(read.unknown, undefined, JSON.stringify(source));
  let partitioned = read;
  if (read.faults.length === 0) {
    // Step 5 by itself: each slot holds the marker it was built with, or an anchor.
    const markers = rows => rows.map(row => row.map(slot => typeof slot === 'string' ? slot : null));
    const built = slots.map(row => row.map(slot => slot.marker ?? null));
    assert.deepEqual(markers(read.rows), built, JSON.stringify(source));
    // An anchor then carries the lines it is written with.
    const written = (slot, r, c) => typeof slot === 'string' ? slot : slots[r][c].written;
    const rows = read.rows.map((row, r) => row.map((slot, c) => written(slot, r, c)));
    partitioned = { headerRows: read.headerRows, rows };
  }
  const resolved = resolve(partitioned);
  const faults = [...read.faults, ...resolved.faults];
  if (faults.length > 0) {
    // Both modes refuse a body with a fault that the references found.
    for (const result of [normal, strict]) assertRefused(result, faults, source);
    return false;
  }
  assert.deepEqual(outcome(normal), ['ok', []], JSON.stringify(source));
  assert.deepEqual(geometry(normal.document.children[0].children[0]), resolved.grid, JSON.stringify(source));
  const canonical = frame(write(partitioned, resolved.owner));
  assert.equal(format(normal.document).source, canonical, JSON.stringify(source));
  // Strict mode accepts exactly the canonical bytes, with no error and as the same tree. It refuses every other
  // surface as noncanonical.
  if (source !== canonical) assertRefused(strict, ['noncanonical'], source);
  else {
    assert.deepEqual(outcome(strict), ['ok', []], JSON.stringify(source));
    assert.deepEqual(strict.document, normal.document, JSON.stringify(source));
  }
  return true;
}

test('the references give exactly the fault categories of a body, for each kind of fault alone and for faults of both categories', () => {
  // The other tests require each error of the parser to have one of these categories, so that a category too many
  // passes them. Here each kind of fault stands alone and has its one category. Where a later fault can have the
  // other category, the search goes on. The set is no count: a reference may name a category once or for each
  // fault.
  const categories = lines => {
    const read = partition(lines);
    return new Set([...read.faults, ...(read.rows ? resolve(read).faults : [])]);
  };
  for (const [lines, expected] of [
    // In the spans: rows of unequal width, an anchor whose slots leave a gap in its rectangle, and two arrows with
    // no slot to point at.
    [['A', '==', 'B', '--', 'C'], ['semantic']],
    [['A', '--', '<', '==', '^', '--', 'B'], ['semantic']],
    [['^', '--', '^'], ['semantic']],
    // In the partition of a Grid: an empty slot, an ID, and a second divider.
    [['A', '--', ''], ['semantic']],
    [['# h {#i}', '--', 'B'], ['semantic']],
    [['A', '::', 'B', '::', 'C'], ['syntax']],
    // In a block: a broken marker at the baseline and in two items of one list, an underline, a table row of
    // another width, and a literal without its closing line. In an ordinary body: an ID line that follows no block.
    [['-:', '--', 'B'], ['syntax']],
    [['- i', '  :bad', '- j', '  :oops', '--', 'B'], ['syntax']],
    [['a', ' ==', '--', 'B'], ['syntax']],
    [['| A |', '| - | - |', '--', 'B'], ['syntax']],
    [['A', '--', '```'], ['syntax']],
    [['a', '', '{#i}'], ['syntax']],
    // An ID in a cell and an empty slot, and then a second divider. A broken marker, which the partition finds
    // at the baseline or in a list item, and then an arrow in the first row, which the spans find.
    [['# h {#i}', '::', '', '::', 'b'], ['semantic', 'syntax']],
    [['-:', '--', '^'], ['semantic', 'syntax']],
    [['- i', '  :bad', '--', '^'], ['semantic', 'syntax']],
  ]) assert.deepEqual(categories(lines), new Set(expected), JSON.stringify(lines));
});

// Every assignment of the given slots to rows of these widths.
function* assignments(widths, choices) {
  const total = widths.reduce((sum, width) => sum + width, 0);
  const pick = Array(total).fill(0);
  for (;;) {
    let next = 0;
    yield widths.map((width, r) => Array.from({ length: width }, (_, c) => choices(r + 1, c + 1)[pick[next++]]));
    let at = 0;
    while (at < total && ++pick[at] === choices(1, 1).length) pick[at++] = 0;
    if (at === total) return;
  }
}

const limit = { timeout: 120_000 };
const plain = (row, column) => [anchor(row, column), up, left];

test('span resolution and canonical writing agree with the reference on every small matrix', limit, () => {
  let count = 0;
  let valid = 0;
  for (let height = 1; height <= 3; height++) for (let width = 1; width <= 3; width++) {
    for (const slots of assignments(Array(height).fill(width), plain)) {
      // Every header split. A single slot without a divider has no trigger.
      for (let headerRows = height * width === 1 ? 1 : 0; headerRows < height; headerRows++) {
        if (check(slots, headerRows ? [headerRows] : [])) valid += 1;
        count += 1;
      }
    }
  }
  assert.deepEqual([count, valid], [62_991, 925]);
});

test('rows of different widths are refused', limit, () => {
  let count = 0;
  const ragged = [[1, 2], [2, 1], [1, 3], [3, 1], [2, 3], [3, 2],
    [1, 1, 2], [1, 2, 1], [2, 1, 1], [1, 2, 2], [2, 1, 2], [2, 2, 1]];
  for (const widths of ragged) for (const slots of assignments(widths, plain)) {
    for (let headerRows = 0; headerRows < widths.length; headerRows++) {
      assert.equal(check(slots, headerRows ? [headerRows] : []), false);
      count += 1;
    }
  }
  assert.equal(count, 4_320);
});

// Anchors that are no single paragraph, each with the lines it is written with.
const blocks = [
  { source: ['# h'], written: ['# h'] }, { source: ['- i'], written: ['- i'] }, { source: ['> q'], written: ['> q'] },
  { source: ['```', '--', '```'], written: ['```', '--', '```'] }, { source: ['# h', 'p'], written: ['# h', '', 'p'] },
];

test('anchors of other block kinds keep their place, their spans and their written form', limit, () => {
  let count = 0;
  for (const slots of assignments([2, 2], () => [...blocks, up, left])) {
    for (const dividers of [[], [1]]) {
      check(slots, dividers);
      count += 1;
    }
  }
  assert.equal(count, 4_802);
});

// What stands in a slot besides a bare marker or plain text.
const malformed = [
  { source: ['', '^'], marker: '^' }, { source: ['<', '', ''], marker: '<' }, { source: [' ', '^', '\t'], marker: '^' },
  { source: ['^ \t'], marker: '^' }, { source: ['< '], marker: '<' },
  { source: [' ^'], written: ['^'] }, { source: [' <'], written: ['<'] }, { source: ['^\u00a0'], written: ['^'] },
  { source: ['\\^'], written: ['^'] }, { source: ['\\<'], written: ['<'] }, { source: ['', '\\^', ''], written: ['^'] },
  { source: ['&#94;'], written: ['^'] }, { source: ['&lt;'], written: ['<'] },
  { source: ['^', 'x'], written: ['^', 'x'] }, { source: ['x', '', '<'], written: ['x', '', '<'] },
  { source: [] }, { source: [''] },
];

test('one malformed slot among anchors and markers, under every placement of dividers', limit, () => {
  let count = 0;
  for (const slots of assignments([2, 2], plain)) {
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
