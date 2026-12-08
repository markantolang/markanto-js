import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { format, parse } from '../../src/index.ts';
import { loadCorpus } from '../helpers/corpus.ts';
import { partition, partitionCases } from '../helpers/grid-partition.mjs';
import { resolve } from '../helpers/grid-spans.mjs';

const frames = [
  ['standalone', body => ':::\n' + body + ':::\n', document => document.children[0]],
  ['contained', body => '___\n\n:::\n' + body + ':::\n___\n', document => document.children[0].children[0]],
];

// What the two procedures give for these lines: the category of every fault they find or, for a body without a
// fault, its blocks or its Grid.
function expected(lines) {
  const read = partition(lines);
  const resolved = read.rows ? resolve(read) : { faults: [] };
  const faults = [...read.faults, ...resolved.faults];
  if (faults.length > 0) return { faults };
  return read.rows ? resolved.grid : { blocks: read.blocks };
}

// The kinds of the blocks of an ordinary body, or a Grid's cells with their spans and the kinds of their blocks.
function bodyOf(children) {
  const [grid] = children;
  if (grid.type !== 'grid') return { blocks: children.map(child => child.type) };
  assert.equal(children.length, 1);
  const cells = rows => rows.map(row => row.cells.map(({ type, children, ...geometry }) => {
    return { ...geometry, content: children.map(child => child.type) };
  }));
  return { columns: grid.columns, ...(grid.header && { header: cells(grid.header) }), rows: cells(grid.rows) };
}

function reading(result, container) {
  if (result.status === 'ok') return bodyOf(container(result.document).children);
  assert.equal(result.status, 'invalid');
  return { error: result.diagnostics.find(diagnostic => diagnostic.severity === 'error').category };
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
    assert.equal(count, 50_109);
  });
}

// A published example of 2.7.7 is one fenced container, alone or as the only child of an anonymous lined one.
function publishedBody(input) {
  const lines = input.split('\n').slice(0, -1);
  const fencedLines = lines[0] === '___' ? lines.slice(2, -1) : lines;
  return fencedLines[0]?.startsWith(':::') ? { body: fencedLines.slice(1), contained: lines[0] === '___' } : null;
}

// The published faults that lie in a cell's inline content, which the references do not read.
const inlineFaults = new Set(['grid.owner.span-cut', 'grid.owner.span-cut-by-closer']);

// A cross-check of the published examples, which certifies nothing about their number of faults: the repair of
// each rejecting example is the evidence for that (1.5, docs/CONFORMANCE.md).
test('each published Grid example states the body that the references read, or a fault category among theirs', () => {
  const { examples, fixtures } = loadCorpus();
  let checked = 0;
  for (const example of examples) {
    const fixture = fixtures.get(example.id);
    const published = fixture.section.split(', ').includes('2.7.7') ? publishedBody(example.input) : null;
    if (!published) continue;
    const wanted = expected(published.body);
    checked += 1;
    if (!fixture.semanticAst) {
      const fault = fixture.expect.normal.diagnostics.find(diagnostic => diagnostic.severity === 'error');
      if (inlineFaults.has(example.id)) assert.equal(wanted.faults, undefined, example.id);
      else assert.ok(wanted.faults?.includes(fault.category), JSON.stringify([example.id, wanted.faults]));
      continue;
    }
    const [outer] = fixture.semanticAst.children;
    assert.deepEqual(bodyOf((published.contained ? outer.children[0] : outer).children), wanted, example.id);
  }
  assert.ok(checked >= 52, String(checked));
});

test('the partition reference has no expression that JavaScript and RE2 read differently', () => {
  // `\s` and `\S` differ on U+00A0, a dot on CR and the Unicode line separators. RE2 has no lookaround and no
  // backreference. Each expression of the reference is a literal with the `u` flag on one line.
  const source = readFileSync(new URL('../helpers/grid-partition.mjs', import.meta.url), 'utf8');
  const expressions = source.match(/\/(?:\\.|[^/\\\n])+\/u/gu);
  assert.equal(expressions.length, 10);
  for (const expression of expressions) {
    assert.doesNotMatch(expression, /\\[sS1-9]|\(\?[=!<]/u);
    const outsideClasses = expression.replaceAll(/\\.|\[[^\]]*\]/gu, '');
    assert.ok(!outsideClasses.includes('.'), expression);
  }
});
