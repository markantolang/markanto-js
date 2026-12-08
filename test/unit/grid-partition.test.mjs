import assert from 'node:assert/strict';
import test from 'node:test';
import { format, parse } from '../../src/index.ts';
import { loadCorpus } from '../helpers/corpus.ts';
import { partition, partitionCases } from '../helpers/grid-partition.mjs';
import { resolve } from '../helpers/grid-spans.mjs';

const frames = [
  ['standalone', body => ':::\n' + body + ':::\n', document => document.children[0]],
  ['contained', body => '___\n\n:::\n' + body + ':::\n___\n', document => document.children[0].children[0]],
];

// What the two procedures give for these lines: every fault they find, an ordinary body's blocks, or the Grid.
function expected(lines) {
  const read = partition(lines);
  if (!read.rows) return read;
  const resolved = resolve(read);
  // Step 5 by itself: which slots hold a marker, before any span is resolved.
  const markers = read.rows.map(row => row.map(slot => typeof slot === 'string'));
  return resolved.faults ? resolved : { ...resolved.grid, markers };
}

function reading(result, container) {
  if (result.status !== 'ok') {
    assert.equal(result.status, 'invalid');
    return { error: result.diagnostics.find(diagnostic => diagnostic.severity === 'error').category };
  }
  const children = container(result.document).children;
  const [grid] = children;
  if (grid.type !== 'grid') return { blocks: children.map(child => child.type) };
  assert.equal(children.length, 1);
  const cells = rows => rows.map(row => row.cells.map(({ type, children, ...geometry }) => {
    return { ...geometry, content: children.map(child => child.type) };
  }));
  // A slot with no cell anchored at it held a marker.
  const markers = [...grid.header ?? [], ...grid.rows].map(row => {
    return Array.from({ length: grid.columns }, (_, c) => !row.cells.some(cell => cell.column === c + 1));
  });
  return { columns: grid.columns, ...(grid.header && { header: cells(grid.header) }), rows: cells(grid.rows), markers };
}

// A body without a fault is read as the reference reads it. A body with faults is rejected with the category of
// one of them. Which one a parser reports is not specified (7.8).
function assertAgrees(read, wanted, source) {
  if (wanted.faults) assert.ok(wanted.faults.includes(read.error), JSON.stringify([source, read, wanted.faults]));
  else assert.deepEqual(read, wanted, JSON.stringify(source));
}

for (const [name, enclose, container] of frames) {
  const title = `Grid classification and partition agree with the reference in a ${name} fenced body`;
  test(title, { timeout: 120_000 }, () => {
    let count = 0;
    for (const lines of partitionCases()) {
      const source = enclose(lines.map(line => line + '\n').join(''));
      const wanted = expected(lines);
      const normal = parse(source);
      assertAgrees(reading(normal, container), wanted, source);
      // Strict mode reads the same body. It rejects exactly the surface that the formatter writes differently.
      const strict = reading(parse(source, { strict: true }), container);
      const canonical = wanted.faults || format(normal.document).source === source;
      assertAgrees(strict, canonical ? wanted : { faults: ['noncanonical'] }, source);
      count += 1;
    }
    assert.equal(count, 36_655);
  });
}

// A published example of 2.7.7 is one fenced container, alone or as the only child of an anonymous lined one.
function publishedBody(input) {
  const lines = input.split('\n').slice(0, -1);
  const fencedLines = lines[0] === '___' ? lines.slice(2, -1) : lines;
  return fencedLines[0]?.startsWith(':::') ? { body: fencedLines.slice(1), contained: lines[0] === '___' } : null;
}

// Columns and spans only. The examples hold blocks whose kinds the reference does not read.
const spans = cells => cells.map(({ column, rowSpan, colSpan }) => ({ column, rowSpan, colSpan }));
const geometry = (grid, cellsOf) => ({
  columns: grid.columns,
  header: grid.header?.map(row => spans(cellsOf(row))),
  rows: grid.rows.map(row => spans(cellsOf(row))),
});

// The one published fault that lies in a cell's inline content, which the references do not read.
const inlineFaults = new Set(['grid.owner.span-cut']);

test('each published Grid example states the geometry or the one fault that the references find', () => {
  const { examples, fixtures } = loadCorpus();
  let checked = 0;
  for (const example of examples) {
    const fixture = fixtures.get(example.id);
    const published = fixture.section.split(', ').includes('2.7.7') ? publishedBody(example.input) : null;
    if (!published) continue;
    const wanted = expected(published.body);
    checked += 1;
    if (!fixture.semanticAst) {
      // Every published example that rejects has exactly one fault (1.5).
      const fault = fixture.expect.normal.diagnostics.find(diagnostic => diagnostic.severity === 'error');
      assert.deepEqual(wanted.faults ?? [], inlineFaults.has(example.id) ? [] : [fault.category], example.id);
      continue;
    }
    assert.equal(wanted.faults, undefined, example.id);
    const [outer] = fixture.semanticAst.children;
    const [child] = (published.contained ? outer.children[0] : outer).children;
    const stated = child.type === 'grid' ? geometry(child, row => row.cells) : 'ordinary';
    assert.deepEqual(stated, wanted.rows ? geometry(wanted, row => row) : 'ordinary', example.id);
  }
  assert.ok(checked >= 51, String(checked));
});
