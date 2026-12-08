import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from '../../src/index.ts';
import { loadCorpus } from '../helpers/corpus.ts';
import { partition, partitionCases } from '../helpers/grid-partition.mjs';
import { resolve } from '../helpers/grid-spans.mjs';

const prefix = { body: '', item: '  ', quote: '> ' };
const frames = [
  ['standalone', body => ':::\n' + body + ':::\n', document => document.children[0]],
  ['contained', body => '___\n\n:::\n' + body + ':::\n___\n', document => document.children[0].children[0]],
];

// The first procedure's result for these lines, with a Grid's spans resolved by the second.
function expected(input) {
  const read = partition(input);
  if (!read.rows) return read;
  const resolved = resolve(read);
  return resolved.error ? { error: resolved.error } : resolved.grid;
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
  return { columns: grid.columns, ...(grid.header && { header: cells(grid.header) }), rows: cells(grid.rows) };
}

for (const [name, enclose, container] of frames) {
  const title = `Grid classification and partition agree with the reference in a ${name} fenced body`;
  test(title, { timeout: 120_000 }, () => {
    let count = 0;
    for (const input of partitionCases()) {
      const source = enclose(input.map(line => prefix[line.owner] + line.source + '\n').join(''));
      const wanted = expected(input);
      assert.deepEqual(reading(parse(source), container), wanted, JSON.stringify(source));
      // Strict mode reads the same body or rejects its surface. It never reads another one.
      const strict = reading(parse(source, { strict: true }), container);
      const rejectsSurface = strict.error === 'noncanonical' && !wanted.error;
      if (!rejectsSurface) assert.deepEqual(strict, wanted, 'strict: ' + JSON.stringify(source));
      count += 1;
    }
    assert.equal(count, 35_198);
  });
}

// A published example of 2.7.7 is one fenced container, alone or as the only child of an anonymous lined one.
function publishedBody(input) {
  const lines = input.split('\n').slice(0, -1);
  const fencedLines = lines[0] === '___' ? lines.slice(2, -1) : lines;
  if (!fencedLines[0]?.startsWith(':::')) return null;
  const body = fencedLines.slice(1).map(line => {
    if (line.startsWith('> ')) return { owner: 'quote', source: line.slice(2) };
    return line.startsWith('  ') ? { owner: 'item', source: line.slice(2) } : { owner: 'body', source: line };
  });
  return { body, contained: lines[0] === '___' };
}

// Columns and spans only. The examples hold blocks whose kinds the reference does not read.
const spans = cells => cells.map(({ column, rowSpan, colSpan }) => ({ column, rowSpan, colSpan }));
const geometry = (grid, cellsOf) => ({
  columns: grid.columns,
  header: grid.header?.map(row => spans(cellsOf(row))),
  rows: grid.rows.map(row => spans(cellsOf(row))),
});

test('the references give the outcome and the geometry that each published Grid example states', () => {
  const { examples, fixtures } = loadCorpus();
  let checked = 0;
  for (const example of examples) {
    const fixture = fixtures.get(example.id);
    const published = fixture.section.split(', ').includes('2.7.7') ? publishedBody(example.input) : null;
    if (!published) continue;
    const wanted = expected(published.body);
    const given = wanted.error ? wanted : wanted.rows ? geometry(wanted, row => row) : 'ordinary';
    let stated = 'ordinary';
    if (!fixture.semanticAst) {
      const fault = fixture.expect.normal.diagnostics.find(diagnostic => diagnostic.severity === 'error');
      stated = { error: fault.category };
    } else {
      const [outer] = fixture.semanticAst.children;
      const [child] = (published.contained ? outer.children[0] : outer).children;
      if (child.type === 'grid') stated = geometry(child, row => row.cells);
    }
    assert.deepEqual(stated, given, example.id);
    checked += 1;
  }
  assert.ok(checked >= 49, String(checked));
});
