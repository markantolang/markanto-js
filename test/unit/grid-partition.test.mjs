import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import { format, parse } from '../../src/index.ts';
import { loadCorpus } from '../helpers/corpus.ts';
import { inertSpellings, partition, partitionCases } from '../helpers/grid-partition.mjs';
import { resolve } from '../helpers/grid-spans.mjs';

const frames = [
  ['standalone', body => ':::\n' + body + ':::\n', document => document.children[0]],
  ['contained', body => '___\n\n:::\n' + body + ':::\n___\n', document => document.children[0].children[0]],
];

// What the two procedures give for these lines: no verdict outside the reference's domain, the categories of the
// faults they find or, for a body without a fault, its blocks or its Grid.
function expected(lines) {
  const read = partition(lines);
  if (read.unknown) return read;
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

// An accepted body has no error. A rejected one has the categories of its errors.
function reading(result, container) {
  const errors = result.diagnostics.filter(diagnostic => diagnostic.severity === 'error').map(d => d.category);
  if (result.status === 'ok') {
    assert.deepEqual(errors, []);
    return bodyOf(container(result.document).children);
  }
  assert.equal(result.status, 'invalid');
  return { errors };
}

// A body without a fault is read as the reference reads it. A body with faults is rejected with at least one
// error, each with the category of one of the faults. Which of them a parser reports is not specified (7.8).
function assertAgrees(read, wanted, source) {
  if (!wanted.faults) return assert.deepEqual(read, wanted, JSON.stringify(source));
  const agrees = read.errors?.length > 0 && read.errors.every(category => wanted.faults.includes(category));
  assert.ok(agrees, JSON.stringify([source, read, wanted.faults]));
}

// Holds the parser to the reference's verdict on these lines, in both modes. The result tells whether there is
// one: a body outside the reference's domain has none, and nothing is asserted about it.
function check(lines, [, enclose, container]) {
  const wanted = expected(lines);
  if (wanted.unknown) return false;
  const source = enclose(lines.map(line => line + '\n').join(''));
  const normal = parse(source);
  assertAgrees(reading(normal, container), wanted, source);
  // Strict mode reads the same body. It rejects exactly the surface that the formatter writes differently.
  const strict = reading(parse(source, { strict: true }), container);
  const canonical = wanted.faults || format(normal.document).source === source;
  assertAgrees(strict, canonical ? wanted : { faults: ['noncanonical'] }, source);
  return true;
}

// A pass covers the generated bodies and no others: for each of them the parser and the reference agree on Grid
// classification, on the cells with their spans and block kinds, and on a fault category. A generated body
// outside the reference's domain is a fault of the generator or of the reference, so none may be.
for (const frame of frames) {
  const title = `parser and reference agree on every generated body in a ${frame[0]} fenced container, and none is outside the model`;
  test(title, { timeout: 120_000 }, () => {
    let judged = 0;
    const outside = [];
    for (const lines of partitionCases()) {
      if (check(lines, frame)) judged += 1;
      else outside.push(lines);
    }
    assert.deepEqual({ judged, outside: outside.length }, { judged: 50_109, outside: 0 }, JSON.stringify(outside.slice(0, 3)));
  });
}

// One line of each text form that the reference admits: words, the shape of a marker at each indentation and
// before a blank, and the listed spellings.
const markers = ['^', '<', '--', '=='];
const markerShapes = [0, 1, 2, 3, 4].flatMap(spaces => markers.map(marker => ' '.repeat(spaces) + marker));
const textForms = ['a', ...markerShapes, '^ ', '<\t', ...inertSpellings];
// Where text lines stand together: in a paragraph, in a Grid cell and under a list item.
const places = [lines => lines, lines => [...lines, '--', 'B'], lines => ['- i', ...lines.map(line => '  ' + line)]];

test('parser and reference agree on every ordered pair of text forms in a paragraph, a Grid cell and a list item, wherever the reference gives a verdict', () => {
  // The reference admits a text line by its own form, and its verdict is on the assembled body. A pair stands in
  // sequence, where one line can open what the other closes, and doubled, where such a construct stands in
  // itself: the two halves of a link are one link in sequence, and doubled a nested link, which is a fault.
  let composed = 0;
  let judged = 0;
  for (const first of textForms) for (const second of textForms) {
    for (const lines of [[first, second], [first, first, second, second]]) for (const place of places) {
      if (check(place(lines), frames[0])) judged += 1;
      composed += 1;
    }
  }
  assert.deepEqual({ composed, judged }, { composed: 9_600, judged: 6_418 });
});

test('the reference gives no verdict on a body with a line whose owner it does not model', () => {
  for (const [lines, reason] of [
    // An escaped pipe in a table row, a code fence and a comment in a list item, and a second table row that
    // is no row of hyphen cells. The corpus holds what the specification gives for these four, as
    // grid.cell.table-escaped-pipe, grid.owner.item-code-fence, grid.owner.item-comment and
    // grid.cell.table-unconfirmed.
    [['| a\\|b |', '| - |', '--', 'B'], 'a pipe outside the rows of a table'],
    [['- i', '', '  ~~~', '  ::', '  ~~~', '--', 'B'], 'a list item holds more than text'],
    [['- i', '', '  <!--', '  ::', '  -->', '--', 'B'], 'a list item holds more than text'],
    [['| a |', '| : |', '--', 'B'], 'a pipe outside the rows of a table'],
    // Two rows of the model make no table without a row of hyphen cells. Then one body for each other reason.
    [['| A |', '| B |'], 'a pipe outside the rows of a table'],
    [['```', '````', '```'], 'a literal holds another spelling of its closer'],
    [['<!--', 'x -->'], 'a literal holds another spelling of its closer'],
    [['> ```', '--', 'B'], 'a quote holds more than text'],
    [['# h', '{#i}'], 'an ID line under a block that is no paragraph'],
    [['# h {#i}', '', 'a', '{#i}'], 'an ordinary body holds two IDs'],
    [['1. a', '--', 'B'], 'a line begins no block of the domain'],
    // What can fail where the reference does not read: an underline under an item's or a quote's paragraph, and
    // inline content in a heading, an item, an attribution or a table cell.
    [['- i', '  ==', '--', 'B'], 'a list item holds more than text'],
    [['> a', '> ==', '--', 'B'], 'a quote holds more than text'],
    [['# `a', '--', 'B'], 'a line begins no block of the domain'],
    [['- `a', '--', 'B'], 'a line begins no block of the domain'],
    [['> q', '-- `a'], 'a line begins no block of the domain'],
    [['| <m |', '| - |'], 'a pipe outside the rows of a table'],
    [['`a', '--', 'b`'], 'a line begins no block of the domain'],
    [['A', '--', '==a --b== c--'], 'a line begins no block of the domain'],
    // The two halves of a link, which nest in one paragraph where each stands twice. Then a thematic break of
    // hyphens around a tab, which a broken list marker begins as well, at the baseline and under a list item:
    // the corpus holds the outcomes of these two, as grid.cell.thematic-break-tab and
    // grid.owner.item-thematic-break-tab.
    [['[a', '[a', 'b](u)', 'b](u)', '--', 'B'], 'a line begins no block of the domain'],
    [['-\t--', '--', 'B'], 'a line begins no block of the domain'],
    [['- a', '  -\t--'], 'a list item holds more than text'],
    // A code fence of more than three characters.
    [['~~~~', 'x', '~~~~'], 'a line begins no block of the domain'],
    // A line that closes the body, after which the document goes on outside it.
    [['a', ':::'], 'a line begins no block of the domain'],
    [['a', '--', '::::\t', 'b'], 'a line begins no block of the domain'],
    // A letter outside ASCII as a paragraph, in a quote, in a table cell, in an ID and in an attribution.
    [['é'], 'a line begins no block of the domain'],
    [['> Å'], 'a quote holds more than text'],
    [['| é |', '| - |'], 'a pipe outside the rows of a table'],
    [['A', '{#é}'], 'a line begins no block of the domain'],
    [['# h {#é}'], 'a line begins no block of the domain'],
    [['> a', '-- é'], 'a line begins no block of the domain'],
  ]) {
    assert.deepEqual(partition(lines), { unknown: reason }, JSON.stringify(lines));
  }
});

test('words begin no other block and fail as no inline content, in every form that takes them', () => {
  // The reference takes words on trust: with digits, full stops and spaces they look like an ordered marker, an
  // abbreviation or an address, and stay text.
  const samples = ['a1', 'a. b', 'I. One', 'No. 1', 'e.g. this', 'www.example.com', 'a  b', 'x 1. y'];
  const forms = [
    words => [words], words => ['# ' + words], words => ['# ' + words + ' {#i}'], words => ['- ' + words],
    words => [': ' + words], words => ['- a', '  ' + words], words => ['> ' + words], words => ['> q', '-- ' + words],
  ];
  for (const form of forms) for (const words of samples) assert.ok(check(form(words), frames[0]), words);
});

test('the forms of the model that no generated body holds are judged, and the parser agrees', () => {
  const bodies = [
    // An ID with each character of 5.2, and a tilde fence and a comment that the body does not close.
    ['A', '{#i-j}'], ['# h {#a_B-1}'], ['{#-}', '--', 'B'], ['~~~', 'x'], ['<!--', 'x', '--', 'B'],
    // A backtick fence in a Grid cell that holds a separator, a closer and an arrow. The generated fence with
    // these lines is of tildes.
    ['A', '--', '```', '--', ':::', '^', '```'],
  ];
  for (const frame of frames) for (const lines of bodies) assert.ok(check(lines, frame), JSON.stringify(lines));
});

// A published example of 2.7.7 is one fenced container, alone or as the only child of an anonymous lined one.
// Its body stands between the opener and the last line, which is the closer.
function publishedBody(input) {
  const lines = input.split('\n').slice(0, -1);
  const fencedLines = lines[0] === '___' ? lines.slice(2, -1) : lines;
  return fencedLines[0]?.startsWith(':::') ? { body: fencedLines.slice(1, -1), contained: lines[0] === '___' } : null;
}

// The published examples outside the reference's domain. Each holds half of a code span or of a link, which is
// inline content that can fail or go on in another line, and which the reference does not read.
const outsideModel = ['grid.owner.label-cut', 'grid.owner.span-cut', 'grid.owner.span-cut-by-closer'];

// A cross-check of the published examples, which certifies nothing about their number of faults: the repair of
// each rejecting example is the evidence for that (1.5, docs/CONFORMANCE.md).
test('each published Grid example states the body that the references read or a fault category among theirs, and only the listed ones are outside the model', () => {
  const { examples, fixtures } = loadCorpus();
  let judged = 0;
  const outside = [];
  for (const example of examples) {
    const fixture = fixtures.get(example.id);
    const published = fixture.section.split(', ').includes('2.7.7') ? publishedBody(example.input) : null;
    if (!published) continue;
    const wanted = expected(published.body);
    if (wanted.unknown) {
      outside.push(example.id);
      continue;
    }
    judged += 1;
    if (!fixture.semanticAst) {
      const fault = fixture.expect.normal.diagnostics.find(diagnostic => diagnostic.severity === 'error');
      assert.ok(wanted.faults?.includes(fault.category), JSON.stringify([example.id, wanted.faults]));
      continue;
    }
    const [outer] = fixture.semanticAst.children;
    assert.deepEqual(bodyOf((published.contained ? outer.children[0] : outer).children), wanted, example.id);
  }
  // The listed examples are the ones outside: each of them is published and has no verdict, and no other is.
  assert.deepEqual(outside.sort(), outsideModel);
  assert.ok(judged >= 49, String(judged));
});

test('each expression of the partition reference is a literal with the `u` flag, no dot outside a class, no group with a question mark and four escapes', () => {
  // This test holds these rules and claims no general equivalence of the two engines. `\s` and `\S` differ
  // between JavaScript and RE2 on U+00A0, and a dot on CR and the Unicode line separators. RE2 has no lookaround,
  // no backreference and no `\u` escape. The escapes in use are `\t` and an escaped brace or pipe. The parser of
  // TypeScript finds every literal of the reference, whatever its flags, and no constructor builds another.
  const source = readFileSync(new URL('../helpers/grid-partition.mjs', import.meta.url), 'utf8');
  assert.ok(!source.includes('RegExp'));
  const expressions = [];
  const collect = node => {
    if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) expressions.push(node.getText());
    ts.forEachChild(node, collect);
  };
  collect(ts.createSourceFile('grid-partition.mjs', source, ts.ScriptTarget.Latest, true));
  assert.ok(expressions.length > 0);
  for (const expression of expressions) {
    assert.ok(expression.endsWith('/u'), expression);
    for (const [escape] of expression.matchAll(/\\./gu)) assert.match(escape, /^\\[t{}|]$/u, expression);
    assert.doesNotMatch(expression, /\(\?/u);
    const outsideClasses = expression.replaceAll(/\\.|\[[^\]]*\]/gu, '');
    assert.ok(!outsideClasses.includes('.'), expression);
  }
});
