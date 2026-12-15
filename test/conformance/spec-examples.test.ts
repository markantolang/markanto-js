import assert from 'node:assert/strict';
import test from 'node:test';

import { format, parse, walkBlockScopes, type Table } from '../../src/index.ts';
import baseline from '../fixtures/baseline-exceptions.json' with { type: 'json' };
import { blockTree, blocks as blocksOf, type Place } from '../helpers/block-ranges.ts';
import { readCaseSchema } from '../helpers/case-schema.ts';
import { loadCorpus, type Fixture } from '../helpers/corpus.ts';
import { repairInput, runExample as compareExample } from '../helpers/run-examples.ts';
import { extractExamples as scan, type DiagnosticKind, type SpecExample } from '../helpers/spec-examples.ts';
import { readSpecRules } from '../helpers/spec-rules.ts';
import { sectionNumbers, specificationHeadings } from '../helpers/spec-sections.ts';

const { validId } = readCaseSchema(new URL('../../', import.meta.url));
const extractExamples = (source: string) => scan(source, validId);

const { draft, examples, fixtures, rules } = loadCorpus();

function runExample(example: SpecExample, section: string, read = parse): string[] {
  return compareExample(example, fixtures.get(example.id)!, section, read);
}

function parseSpecification(source: string) {
  const result = parse(source, { strict: true });
  assert.equal(result.status, 'ok', JSON.stringify(result.diagnostics));
  return result;
}

const parsed = parseSpecification(draft);
const blocks = parsed.document.children;
const headings = specificationHeadings(draft, parsed).reverse();

function sectionOf(example: SpecExample): string {
  const heading = headings.find(heading => heading.line < example.firstLine);
  return heading ? heading.section ?? `heading on line ${heading.line}` : 'preamble';
}

test('the draft supplies the reviewed count of each rule form', () => {
  const counts = { steps: 0, productions: 0, rows: 0 };
  for (const id of rules) {
    if (id.includes('/step-')) counts.steps += 1;
    else if (id.split('/').length === 2) counts.productions += 1;
    else counts.rows += 1;
  }
  assert.deepEqual(counts, { steps: 85, productions: 29, rows: 121 });
});

test('the rule reader locates every ordered item, table row and EBNF fence in the parsed draft', () => {
  const physicalLine = (node: object) => {
    const range = parsed.annotations.forNode(node)?.range;
    assert.ok(range);
    return range.start.line;
  };
  const expected: { kind: string; line: number; members: number[] }[] = [];
  walkBlockScopes(parsed.document, block => {
    const line = physicalLine(block);
    if (block.type === 'list' && block.kind === 'ordered') {
      expected.push({ kind: 'list', line, members: block.items.map(physicalLine) });
    } else if (block.type === 'table') {
      expected.push({ kind: 'table', line, members: block.body.map(physicalLine) });
    } else if (block.type === 'codeBlock' && block.lang === 'ebnf') {
      expected.push({ kind: 'ebnf', line, members: [] });
    }
  });
  assert.deepEqual(readSpecRules(draft).forms, expected.sort((a, b) => a.line - b.line));
});

test('each exception has one baseline inventory and a published example of its own rule', () => {
  const section = headings.find(heading => heading.section === '1.2');
  assert.ok(section);
  const table = blocks.slice(section.index + 1).find(block => block.type === 'table');
  assert.ok(table);
  const ids = table.body.map((row, index) => {
    const name = row.cells[0]?.children[0];
    const example = row.cells.at(-1)?.children[0];
    assert.ok(name?.type === 'text' && example?.type === 'inlineCode');
    const rule = `1.2/exception-${index + 1}/${name.value}`;
    assert.ok(examples.some(item => item.id === example.value), `${rule}: missing published example`);
    assert.ok(fixtures.get(example.value)?.rules?.includes(rule), `${example.value}: missing citation of ${rule}`);
    return name.value;
  });
  assert.deepEqual(Object.keys(baseline.exceptions).sort(), ids.sort());
  const { exceptions, ...profiles } = baseline;
  assert.deepEqual(Object.keys(profiles).sort(), ['profileBase', 'profileChanges']);
  for (const [id, suites] of Object.entries({ ...profiles, ...exceptions })) {
    const suiteNames = id in profiles ? ['commonmark'] : ['commonmark', 'extensions', 'gfm'];
    assert.deepEqual(Object.keys(suites).sort(), suiteNames, id);
    for (const numbers of Object.values(suites)) {
      assert.ok(numbers.every(n => Number.isSafeInteger(n) && n > 0), id);
      assert.deepEqual(numbers, [...new Set(numbers)].sort((a, b) => a - b), id);
    }
  }
});

function checkBracketLabel(id: string, reading: string): void {
  if (reading.endsWith(" (a wrapper's content):")) return;
  // These two examples have prose readings without a parenthesized label.
  if ((id === 'inline.label.code-with-reference' || id === 'inline.label.wrapper-bounds-caret') &&
      reading.endsWith('.') && !reading.includes(' (')) return;
  const steps = /\(rules? (\d+(?: and \d+)*)\):$/u.exec(reading);
  if (!steps) throw new Error(`${id}: unreadable example label: ${reading}`);
  for (const step of steps[1]!.split(' and ')) {
    assert.ok(fixtures.get(id)?.rules?.some(rule => rule.startsWith(`10.5.1/step-${step}/`)),
      `${id}: missing citation for labelled step ${step}`);
  }
}

test('each labelled bracket example cites the steps named in the draft', () => {
  const lines = draft.split('\n');
  for (const example of examples.filter(example => sectionOf(example) === '10.5.1')) {
    checkBracketLabel(example.id, lines[example.firstLine - 3]!);
  }
});

test('a new bracket example with an unreadable label fails by name', () => {
  for (const [id, reading] of [
    ['inline.label.new', 'A link (step five):'],
    ['inline.label.new', 'Decided by step five.'],
    ['inline.label.wrapper-bounds-caret', 'A link (step five).'],
  ] as const) {
    assert.throws(() => checkBracketLabel(id, reading), { message: `${id}: unreadable example label: ${reading}` });
  }
});

test('the specification is strict-valid and formats byte-identically', () => {
  const formatted = format(parsed.document);
  assert.equal(formatted.status, 'ok', JSON.stringify(formatted.diagnostics));
  assert.equal(formatted.source, draft);
});

function checkPlacement(result: ReturnType<typeof parseSpecification>, scanned: readonly SpecExample[]): void {
  const marked: Pick<SpecExample, 'id' | 'firstLine' | 'lastLine'>[] = [];
  walkBlockScopes(result.document, (block, scope) => {
    if (block.type !== 'codeBlock' || !block.lang?.toLowerCase().startsWith('markanto-')) return;
    const range = result.annotations.forNode(block)?.range;
    assert.ok(range);
    const firstLine = range.start.line;
    assert.equal(block.lang, 'markanto-example', `misspelled example language on line ${firstLine}`);
    assert.equal(scope.owner, 'document', `example on line ${firstLine} must be at the top level`);
    marked.push({ id: block.value.split('\n', 1)[0]!, firstLine, lastLine: range.end.line });
  });
  assert.deepEqual(scanned.map(({ id, firstLine, lastLine }) => ({ id, firstLine, lastLine })), marked,
    'example envelopes must match the top-level code blocks');
}

test('the line scanner finds exactly the top-level example blocks, at their physical lines', () => {
  checkPlacement(parsed, examples);
});

for (const example of examples) {
  const section = sectionOf(example);
  const pending = fixtures.get(example.id)?.pending;
  const expected = pending ? ` (pending ${pending.step}: ${pending.fails.join(', ')})` : '';
  test(`specification §${section}: ${example.id}${expected}`, () => {
    assert.deepEqual(runExample(example, section), []);
  });
}

const indexHeading = headings.find(heading => heading.section === '7.3.1');
assert.ok(indexHeading);
const collisionTable = blocks.slice(indexHeading.index + 1).find(block => block.type === 'table');
assert.ok(collisionTable?.type === 'table');

function checkCollisionIndex(table: Table, published: readonly SpecExample[]): void {
  assert.ok(table.body.length > 0);
  const publishedIds = new Set(published.map(example => example.id));
  for (const row of table.body) {
    const rules = row.cells[2]?.children[0];
    assert.ok(rules?.type === 'text');
    const deciding = sectionNumbers(rules.value);
    for (const section of deciding) assert.ok(headings.some(heading => heading.section === section), `unknown deciding section ${section}`);
    const ids = row.cells[3]?.children.filter(node => node.type === 'inlineCode').map(node => node.value);
    assert.ok(ids?.length, `missing example for ${rules.value}`);
    for (const id of ids) {
      const fixture = fixtures.get(id);
      assert.ok(fixture, id);
      const cited = sectionNumbers(fixture.section);
      assert.ok(cited.some(section => deciding.some(rule => rule === section || rule.startsWith(section + '.'))),
        `${id} cites ${fixture.section}, index cites ${rules.value}`);
      assert.ok(publishedIds.has(id), `${id}: collision index requires a published example`);
    }
  }
}

test('every collision cites its deciding sections and has a published example for each id', () => {
  checkCollisionIndex(collisionTable, examples);
});

test('a collision id still in the corpus needs an example in the specification', () => {
  const remaining = examples.filter(example => example.id !== 'quotes.heading-inside');
  assert.throws(() => checkCollisionIndex(collisionTable, remaining), /quotes.heading-inside: collision index requires/u);
});

test('a collision can cite an example from another section', () => {
  const table = parseSpecification(
    '| Scope | Readings | Rules | Examples |\n| --- | --- | --- | --- |\n' +
    '| Inline | Tag or text | 10.4 | `inline.tag-like.warns` |\n'
  ).document.children[0];
  assert.ok(table?.type === 'table');
  checkCollisionIndex(table, examples);
});

const positionHeading = headings.find(heading => heading.section === '7.9');
assert.ok(positionHeading);
// The headings stand last first, so the heading after this section is the element before it.
const afterPositions = headings[headings.indexOf(positionHeading) - 1]?.index;
const positionTables = blocks.slice(positionHeading.index, afterPositions).filter(block => block.type === 'table');

const ofKind = (...kinds: string[]) => (place: Place): boolean => kinds.includes(place.type);
const withField = (field: string) => (place: Place): boolean => (place.node as Record<string, unknown>)[field] !== undefined;
const inDocument = (place: Place): boolean => /^\/children\/\d+$/u.test(place.pointer);
// A heading and a thematic break carry their ID on their own line (5.1), so their ID is no ID line.
const withIdLine = (place: Place): boolean => withField('id')(place) && !ofKind('heading', 'horizontalRule')(place);

/**
 * The blocks that each row of the boundary table of §7.9 is about, by the name of the row's rule. The record of an
 * example that the row names states the range of every such block of its tree, and its tree has one.
 */
const rowBlocks: Record<string, (place: Place) => boolean> = {
  'block-start': inDocument, 'block-end': inDocument, 'document': ofKind('document'), 'heading': ofKind('heading'),
  'literal-block': ofKind('codeBlock', 'mathBlock', 'commentBlock'), 'container': ofKind('container'),
  'quote-region': ofKind('quoteRegion'), 'quote-block': ofKind('quoteBlock'), 'list': ofKind('list'), 'list-item': ofKind('listItem'),
  'table': ofKind('table'), 'table-row': ofKind('tableRow'), 'table-cell': ofKind('tableCell'),
  'grid': ofKind('grid'), 'grid-row': ofKind('gridRow'), 'grid-cell': ofKind('gridCell'),
  'footnote-definition': ofKind('footnoteDefinition'), 'id-suffix': withIdLine, 'attribution': withField('attribution'),
  'caption': withField('caption'),
};

/**
 * Each row of a table of §7.9 names published examples in its last cell. The record of each example cites the
 * row's rule and states what the row describes: where the error starts for a fault, a range for a term, and for a
 * boundary rule the range of every block that the rule is about (`rowBlocks`).
 */
function checkPositionRows(table: Table, cases: ReadonlyMap<string, Fixture>, published: readonly SpecExample[]): void {
  const header = table.head.cells[0]?.children[0];
  assert.ok(header?.type === 'text');
  const group = header.value.toLowerCase();
  const publishedIds = new Set(published.map(example => example.id));
  for (const [index, row] of table.body.entries()) {
    const rule = [...rules].find(id => id.startsWith(`7.9/${group}-${index + 1}/`));
    assert.ok(rule, `row ${index + 1} of the table ${header.value} has no rule`);
    const about = rowBlocks[rule.slice(rule.lastIndexOf('/') + 1)];
    assert.ok(group !== 'rule' || about, `${rule}: the row names no blocks whose ranges its examples state`);
    const ids = row.cells.at(-1)!.children.filter(node => node.type === 'inlineCode').map(node => node.value);
    assert.ok(ids.length, `${rule}: missing example`);
    for (const id of ids) {
      assert.ok(publishedIds.has(id), `${id}: ${rule} requires a published example`);
      const fixture = cases.get(id);
      assert.ok(fixture, id);
      assert.ok(fixture.rules?.includes(rule), `${id}: missing citation of ${rule}`);
      if (group === 'fault') {
        assert.ok(fixture.expect.normal.diagnostics?.some(item => item.start), `${id}: ${rule} requires the start of an error`);
        continue;
      }
      const stated = Object.keys(fixture.ranges ?? {});
      assert.ok(stated.length, `${id}: ${rule} requires a stated range`);
      if (!about) continue;
      const required = blocksOf(blockTree(fixture.semanticAst!)).filter(about);
      assert.ok(required.length, `${id}: ${rule} requires an example with a block that the rule is about`);
      for (const { pointer, type } of required) {
        assert.ok(stated.includes(pointer), `${id}: ${rule} requires the range of the ${type} at ${JSON.stringify(pointer)}`);
      }
    }
  }
}

test('each row of the position tables has published examples that cite it and state what it describes', () => {
  assert.deepEqual(positionTables.map(table => table.body.length), [5, 20, 7]);
  for (const table of positionTables) checkPositionRows(table, fixtures, examples);
  // Each boundary row has its blocks, and no entry of `rowBlocks` names a row that is gone.
  const boundaryRules = [...rules].filter(id => id.startsWith('7.9/rule-')).map(id => id.slice(id.lastIndexOf('/') + 1));
  assert.deepEqual(Object.keys(rowBlocks).sort(), boundaryRules.sort());
});

test('a position row fails without a published example, a citation, a stated range or the range of a block it is about', () => {
  const [terms, boundaries, faults] = positionTables;
  const changed = (id: string, change: (fixture: Fixture) => Partial<Fixture>) => {
    const fixture = fixtures.get(id)!;
    return new Map([...fixtures, [id, { ...fixture, ...change(fixture) }]]);
  };
  const tab = 'position.column.tab';
  assert.throws(() => checkPositionRows(terms!, fixtures, examples.filter(example => example.id !== tab)),
    { message: `${tab}: 7.9/term-3/column requires a published example` });
  assert.throws(() => checkPositionRows(terms!, changed(tab, () => ({ rules: ['7.9/term-2/line'] })), examples),
    { message: `${tab}: missing citation of 7.9/term-3/column` });
  assert.throws(() => checkPositionRows(terms!, changed(tab, () => ({ ranges: {} })), examples),
    { message: `${tab}: 7.9/term-3/column requires a stated range` });
  const grid = 'position.grid.spans';
  const withoutCells = ({ ranges }: Fixture) =>
    ({ ranges: Object.fromEntries(Object.entries(ranges!).filter(([pointer]) => !/\/cells\/\d+$/u.test(pointer))) });
  assert.throws(() => checkPositionRows(boundaries!, changed(grid, withoutCells), examples),
    { message: `${grid}: 7.9/rule-16/grid-cell requires the range of the gridCell at "/children/0/children/0/header/0/cells/0"` });
  const quote = 'position.quote.prefixes';
  const withoutRecords = ({ ranges }: Fixture) =>
    ({ ranges: Object.fromEntries(Object.entries(ranges!).filter(([pointer]) => !/\/children\/0\/children\/\d+$/u.test(pointer))) });
  assert.throws(() => checkPositionRows(boundaries!, changed(quote, withoutRecords), examples),
    { message: `${quote}: 7.9/rule-8/quote-block requires the range of the quoteBlock at "/children/0/children/0"` });
  // A row that is not named after a kind of block needs its ranges too: the example of the literal blocks cannot
  // keep the document's range alone, nor lose one of its three blocks.
  const fences = 'position.block.fences';
  const only = (...pointers: string[]) => ({ ranges }: Fixture) =>
    ({ ranges: Object.fromEntries(Object.entries(ranges!).filter(([pointer]) => pointers.includes(pointer))) });
  assert.throws(() => checkPositionRows(boundaries!, changed(fences, only('')), examples),
    { message: `${fences}: 7.9/rule-5/literal-block requires the range of the codeBlock at "/children/0"` });
  assert.throws(() => checkPositionRows(boundaries!, changed(fences, only('', '/children/0', '/children/2')), examples),
    { message: `${fences}: 7.9/rule-5/literal-block requires the range of the mathBlock at "/children/1"` });
  const suffix = 'position.container.nested';
  const withoutIdBlock = ({ ranges }: Fixture) =>
    ({ ranges: Object.fromEntries(Object.entries(ranges!).filter(([pointer]) => pointer !== '/children/0/children/1')) });
  assert.throws(() => checkPositionRows(boundaries!, changed(suffix, withoutIdBlock), examples),
    { message: `${suffix}: 7.9/rule-6/container requires the range of the container at "/children/0/children/1"` });
  // An example without a block that its row is about illustrates nothing.
  const start = 'position.block.start';
  const emptied = ({ semanticAst }: Fixture): Partial<Fixture> => ({ semanticAst: { ...semanticAst!, children: [] } });
  assert.throws(() => checkPositionRows(boundaries!, changed(start, emptied), examples),
    { message: `${start}: 7.9/rule-1/block-start requires an example with a block that the rule is about` });
  // `# a {#p}` has its ID on the heading's own line, so it shows no ID line.
  const idLine = 'position.block.id-suffix';
  const sameLine = (): Partial<Fixture> => ({ semanticAst: { type: 'document', footnotes: [],
    children: [{ type: 'heading', level: 1, id: 'p', children: [{ type: 'text', value: 'a' }] }] } });
  assert.throws(() => checkPositionRows(boundaries!, changed(idLine, sameLine), examples),
    { message: `${idLine}: 7.9/rule-18/id-suffix requires an example with a block that the rule is about` });
  const divider = 'container.fenced.grid.header-duplicate-separator-invalid';
  const withoutStart = ({ expect }: Fixture) => ({ expect: { ...expect, normal: { valid: false as const, diagnostics: [{ category: 'syntax' as const, severity: 'error' as const }] } } });
  assert.throws(() => checkPositionRows(faults!, changed(divider, withoutStart), examples),
    { message: `${divider}: 7.9/fault-4/second-divider requires the start of an error` });
});

test('the tilde fence row cites the rules for the fence, its priority and its unclosed error', () => {
  const id = 'inline.deletion-sub.line-start-is-fence';
  const row = collisionTable.body.find(row => row.cells[3]?.children.some(node => node.type === 'inlineCode' && node.value === id));
  assert.deepEqual(row?.cells[2]?.children, [{ type: 'text', value: fixtures.get(id)!.section }]);
});

test('a collision row needs known deciding sections and a citation shared with each fixture', () => {
  const id = 'inline.deletion-sub.line-start-is-fence';
  const example = examples.find(example => example.id === id)!;
  for (const [citations, reason] of [['2.4, 99', /unknown deciding section 99/u], ['11.3', /index cites 11.3/u],
    ['2.4,10.11', /unknown deciding section 2.4,10.11/u]] as const) {
    const source = '| Scope | Readings | Rules | Examples |\n| --- | --- | --- | --- |\n' +
      `| Fence | Tildes | ${citations} | \`${id}\` |\n`;
    const table = parseSpecification(source).document.children[0];
    assert.ok(table?.type === 'table');
    assert.throws(() => checkCollisionIndex(table, [example]), reason);
  }
});

const heading = '## 1.5 Examples\n\n';
const fence = (...lines: string[]): string => ['```markanto-example', ...lines, '```'].join('\n');
const id = 'inline.label.code-close';
const sourceLine = '[a `]` b](u)';
const wrong = fence(id, sourceLine, '.', 'syntax error');
const right = fence(id, sourceLine, '.', 'canonical');

test('a pending example that now passes must lose its marker even when its snapshot was omitted', () => {
  const [example] = extractExamples(heading + right + '\n');
  const failures = compareExample(example!, { pending: { step: 'inline', fails: ['normal: parse status'] } }, '1.5');
  assert.deepEqual(failures, [`${id} (section 1.5, lines 3-8): all checks pass; remove the pending inline marker`]);
});

test('a tree difference alone can be pending when the source has its published outcome', () => {
  const example = extractExamples(heading + right + '\n')[0]!;
  const semanticAst: Fixture['semanticAst'] = { type: 'document', children: [], footnotes: [] };
  const fails = ['normal: source AST', 'strict: source AST'];
  assert.deepEqual(compareExample(example, { semanticAst, pending: { step: 'inline', fails } }, '1.5'), []);
});

test('an exact set of supplement diagnostic, snapshot and range failures keeps an example pending', () => {
  const example = extractExamples(heading + right + '\n')[0]!;
  const record = fixtures.get(id)!;
  const expect: Fixture['expect'] = { ...record.expect, normal: { ...record.expect.normal,
    diagnostics: [{ category: 'advisory', severity: 'warning' }] } };
  const start = { line: 1, column: 1 };
  const fails = ['normal: supplement diagnostics', 'normal: source AST', 'normal: block ranges', 'strict: source AST', 'strict: block ranges'];
  const failures = compareExample(example, { expect, semanticAst: { type: 'document', children: [], footnotes: [] },
    ranges: { '': { start, end: start } }, pending: { step: 'inline', fails } }, '1.5');
  assert.deepEqual(failures, []);
});

test('error positions and repair checks can be the only pending failures on a rejection', () => {
  const example = examples.find(item => item.id === 'grid.marker.indented-divider')!;
  const fixture = fixtures.get(example.id)!;
  const diagnostic = { category: 'syntax', severity: 'error', start: { line: 1, column: 2 } } as const;
  const fails = ['normal: start of the syntax error', 'normal: repaired parse status', 'normal: errors on repaired input'];
  const failures = compareExample(example, { ...fixture,
    expect: { ...fixture.expect, normal: { valid: false, diagnostics: [diagnostic] } },
    repair: { line: 2, from: 'item', to: 'another item' }, pending: { step: 'blocks', fails } }, '1.5');
  assert.deepEqual(failures, []);
});

test('pending expectations require the exact set of failed checks in both modes', () => {
  const example = extractExamples(heading + wrong + '\n')[0]!;
  const fails = ['normal: parse status', 'normal: required parse diagnostic', 'strict: parse status', 'strict: required parse diagnostic'];
  const check = (expected: string[]) => compareExample(example, { pending: { step: 'inline', fails: expected } }, '1.5');
  assert.deepEqual(check([...fails].reverse()), []);
  for (const changed of [fails.slice(1), [...fails, 'strict: canonical bytes'], ['normal: source AST']]) {
    const failures = check(changed);
    assert.match(failures[0]!, /pending inline checks changed/u);
    assert.ok(failures[0]!.includes(JSON.stringify(changed)));
    assert.ok(failures[0]!.includes(JSON.stringify(fails)));
    assert.match(failures[1]!, /normal: parse status/u);
  }
});

test('a wrong outcome fails at its physical source lines', () => {
  const [example] = extractExamples(heading + wrong + '\n');
  const failures = runExample(example!, '1.5');
  for (const mode of ['normal', 'strict']) {
    assert.ok(failures.includes(`${id} (section 1.5, lines 3-8), ${mode}: parse status\n  expected "invalid"\n  actual   "ok"`));
  }
});

test('a repair that leaves a second fault fails the example', () => {
  // Under a paragraph line an indented `::` lacks its marker space, and it indents a list that stands in no item.
  const body = ['grid.marker.indented-divider', ':::', 'A', ' ::', 'B', ':::', '.', 'syntax error'];
  const [example] = extractExamples(heading + fence(...body) + '\n');
  const failures = compareExample(example!, { repair: { line: 3, from: '::', to: ': term' } }, '1.5');
  assert.equal(failures.length, 2);
  assert.match(failures[0]!, /lines 3-12\), normal: repaired parse status\n  expected "ok"\n  actual   "invalid"/u);
  assert.match(failures[1]!, /normal: errors on repaired input\n  expected \[\]\n  actual .*"list marker indented 1 space/u);
});

test('a repaired input that is accepted with an error fails the example', () => {
  const example = examples.find(example => example.id === 'container.fenced.grid.header-empty-invalid')!;
  const repaired = Buffer.from(repairInput(example.input, fixtures.get(example.id)!.repair!)).toString();
  const failures = runExample(example, sectionOf(example), (source, options) => {
    const result = parse(source, options);
    return source === repaired ? { ...result, diagnostics: [{ category: 'syntax', severity: 'error' }] } : result;
  });
  assert.equal(failures.length, 1);
  assert.match(failures[0]!, /normal: errors on repaired input\n  expected \[\]\n  actual   \[\{"category":"syntax"/u);
});

test('a repair names one place in one line and leaves the line with content', () => {
  const input = ':::\n^\n--\nB\n:::\n';
  assert.equal(Buffer.from(repairInput(input, { line: 2, from: '^', to: 'A' })).toString(), ':::\nA\n--\nB\n:::\n');
  assert.deepEqual(repairInput([0xed, 0xa0, 0x80, 0x0a], { line: 1, from: [0xed, 0xa0, 0x80], to: 'é' }), [0xc3, 0xa9, 0x0a]);
  for (const [repair, reason] of [
    [{ line: 1, from: ':', to: '' }, /":" must occur exactly once in line 1/u],
    [{ line: 1, from: '::', to: '' }, /"::" must occur exactly once in line 1/u],
    [{ line: 2, from: 'A', to: 'B' }, /"A" must occur exactly once in line 2/u],
    [{ line: 7, from: '^', to: 'A' }, /"\^" must occur exactly once in line 7/u],
    [{ line: 2, from: '^', to: '' }, /line 2 must keep content/u],
    [{ line: 2, from: '^', to: ' \t' }, /line 2 must keep content/u],
  ] as const) {
    assert.throws(() => repairInput(input, repair), reason);
  }
});

for (const [scope, body, reason] of [
  ['quote', right.split('\n').map(line => '> ' + line).join('\n'), /must be at the top level/u],
  ['container', '::: Box\n' + right + '\n:::', /must be at the top level/u],
  ['comment', '<!--\n' + right + '\n-->', /envelopes must match/u],
  ['code sample', '````text\n' + right + '\n````', /envelopes must match/u],
] as const) {
  test(`publication rejects an example marker in a ${scope}`, () => {
    const source = heading + body + '\n';
    const result = parseSpecification(source);
    assert.throws(() => checkPlacement(result, extractExamples(source)), reason);
  });
}

for (const token of ['markanto-examples', 'markanto-exmaple', 'Markanto-Example', 'markanto-exampl']) {
  test(`publication rejects the misspelled language ${token}`, () => {
    const source = heading + right.replace('markanto-example', token) + '\n';
    assert.throws(() => checkPlacement(parseSpecification(source), extractExamples(source)), /misspelled example language on line 3/u);
  });
}

test('only an exact opener and matching closer delimit a physical-line example', () => {
  for (const prefix of [' ', '> ', 'x']) assert.deepEqual(extractExamples(prefix + right), []);
  for (const suffix of [' ', 's']) assert.deepEqual(extractExamples(right.replace('markanto-example', 'markanto-example' + suffix)), []);
  assert.deepEqual(extractExamples(right.replaceAll('```', '``')), []);
  assert.deepEqual(extractExamples(right.replaceAll('\n', '\r\n')), []);
  for (const suffix of ['`', ' ']) assert.throws(() => extractExamples(right + suffix), /unclosed example fence on line 1/u);
  assert.throws(() => extractExamples('````markanto-example\nx\n' + right + '\n.\ncanonical\n````'), /opener on line 3 inside example/u);
});

test('example ids are unique across sections', () => {
  assert.throws(() => extractExamples(heading + right + '\n\n## 2. Blocks\n\n' + right + '\n'), {
    message: `${id} (lines 12-17): duplicate example id, first used on line 3`,
  });
});

const example = extractExamples(heading + right + '\n')[0]!;

test('both fence lines must match the parsed block even when the id matches', () => {
  const parsed = parseSpecification(heading + right + '\n');
  for (const line of ['firstLine', 'lastLine'] as const) {
    assert.throws(() => checkPlacement(parsed, [{ ...example, [line]: example[line] + 1 }]), /envelopes must match/u);
  }
});

test('accepted sources must match the snapshot and preserve it on strict reparse', () => {
  const failures = compareExample(example, { semanticAst: { type: 'document', children: [], footnotes: [] } }, '1.5');
  for (const mode of ['normal', 'strict']) {
    assert.ok(failures.some(message => message.includes(`${mode}: source AST`)));
  }
  const normalOnly = examples.find(example => example.id === 'tolerance.tab.paragraph-advisory')!;
  const reparseFailures = runExample(normalOnly, sectionOf(normalOnly), (source, options) => {
    if (options?.strict && source !== normalOnly.input) return parse('Different.\n', options);
    return parse(source, options);
  });
  for (const check of ['canonical AST', 'byte stability']) {
    assert.ok(reparseFailures.some(message => message.includes(`normal: ${check}`)));
  }
});

test('a failed formatter or strict reparse fails the accepted example', () => {
  const result = parse(sourceLine + '\n');
  assert.equal(result.status, 'ok');
  result.document.children = [{ type: 'paragraph', children: [{ type: 'text', value: '' }] }];
  const failures = runExample(example, '1.5', () => result);
  for (const mode of ['normal', 'strict']) assert.ok(failures.some(message => message.includes(`${mode}: formatter status`)));

  const normalOnly = examples.find(example => example.id === 'tolerance.tab.paragraph-advisory')!;
  const failedReparse = runExample(normalOnly, sectionOf(normalOnly), (source, options) => {
    if (options?.strict && source !== normalOnly.input) return parse('# \n', options);
    return parse(source, options);
  });
  assert.equal(failedReparse.length, 1);
  assert.match(failedReparse[0]!, /normal: strict reparse\n  expected "ok"\n  actual   "invalid"/u);
});

// The example's own input gets the given lists, each diagnostic where the parser's first one starts, moved by
// `columns`. Its repaired input keeps what the parser reports.
function withReportedDiagnostics(example: SpecExample, normal: DiagnosticKind[], strict: DiagnosticKind[], columns = 0): string[] {
  return runExample(example, sectionOf(example), (source, options) => {
    const result = parse(source, options);
    if (source !== example.input) return result;
    const range = result.diagnostics[0]?.range;
    const moved = range && { ...range, start: { ...range.start, column: range.start.column + columns } };
    return { ...result, diagnostics: (options?.strict ? strict : normal).map(kind => ({ ...kind, ...(moved && { range: moved }) })) };
  });
}

for (const [id, category, severity] of [
  ['inline.tag-like.warns', 'advisory', 'warning'],
  ['tolerance.tab.paragraph-advisory', 'advisory', 'warning'],
  ['inline.link.committed-space', 'syntax', 'error'],
  ['container.fenced.grid.rowspan-first-row-invalid', 'semantic', 'error'],
] as const) {
  test(`${id} requires its diagnostic pair and permits others`, () => {
    const example = examples.find(example => example.id === id)!;
    const other: DiagnosticKind = { category: 'noncanonical', severity };
    const present: DiagnosticKind[] = [other, { category, severity }, { category: 'advisory', severity: 'warning' }, other];
    const missing: DiagnosticKind[] = [other, { category, severity: severity === 'error' ? 'warning' : 'error' }];
    const strict = severity === 'error' ? present : [];
    assert.deepEqual(withReportedDiagnostics(example, present, strict), []);
    assert.ok(withReportedDiagnostics(example, missing, strict).some(message => message.includes('normal: required parse diagnostic')));
    if (severity === 'error') {
      assert.ok(withReportedDiagnostics(example, present, missing).some(message => message.includes('strict: required parse diagnostic')));
    }
  });
}

test('an error that starts elsewhere than its record states fails the example in each mode', () => {
  const example = examples.find(example => example.id === 'container.fenced.grid.header-duplicate-separator-invalid')!;
  const reported: DiagnosticKind[] = [{ category: 'syntax', severity: 'error' }];
  assert.deepEqual(withReportedDiagnostics(example, reported, reported), []);
  const failures = withReportedDiagnostics(example, reported, reported, 1);
  assert.deepEqual(failures.map(message => message.slice(message.indexOf('), ') + 3)), ['normal', 'strict'].map(mode =>
    `${mode}: start of the syntax error\n  expected {"line":5,"column":1}\n  actual   [{"line":5,"column":2}]`));
  // An error of another category at the stated start is not the stated error.
  const other: DiagnosticKind[] = [...reported, { category: 'semantic', severity: 'error' }];
  const withoutRange = compareExample(example, fixtures.get(example.id)!, '2.7.7', (source, options) => {
    const result = parse(source, options);
    return source === example.input ? { ...result, diagnostics: [reported[0]!, { ...other[1]!, range: result.diagnostics[0]!.range! }] } : result;
  });
  assert.equal(withoutRange.length, 2);
  assert.match(withoutRange[0]!, /normal: start of the syntax error\n  expected \{"line":5,"column":1\}\n  actual   \[null\]/u);
});

test('a block range that differs from the stated one fails the example in each accepting mode', () => {
  const example = examples.find(example => example.id === 'position.block.id-suffix')!;
  const fixture = fixtures.get(example.id)!;
  assert.deepEqual(compareExample(example, fixture, '7.9'), []);
  const stated = fixture.ranges!['/children/0']!;
  const shorter = { ...stated, end: { line: stated.end.line - 1, column: 1 } };
  const failures = compareExample(example, { ...fixture, ranges: { ...fixture.ranges, '/children/0': shorter } }, '7.9');
  assert.equal(failures.length, 2);
  for (const [index, mode] of ['normal', 'strict'].entries()) assert.match(failures[index]!, new RegExp(`, ${mode}: block ranges\n`, 'u'));
  // A pointer that names no block of the parsed document has no range to compare.
  const unknown = compareExample(example, { ...fixture, ranges: { '/children/7': stated } }, '7.9');
  assert.match(unknown[0]!, /normal: block ranges\n  expected \{"\/children\/7":.*\n  actual   \{\}/u);
});

test('omitting the warning permits warnings in either accepting form', () => {
  for (const source of [
    fence('inline.tag-like.warns', 'A <br> break.', '.', 'canonical'),
    fence('tolerance.tab.paragraph-advisory', '→Prose.', '.', 'normal mode only, written:', 'Prose.'),
  ]) {
    assert.deepEqual(runExample(extractExamples(source)[0]!, '1.5'), []);
  }
});

test('an accepted parse reporting a syntax error fails even when the required advisory is present', () => {
  const example = examples.find(example => example.id === 'inline.tag-like.warns')!;
  const reported: DiagnosticKind[] = [{ category: 'syntax', severity: 'error' }, { category: 'advisory', severity: 'warning' }];
  const failures = withReportedDiagnostics(example, reported, reported);
  for (const mode of ['normal', 'strict']) {
    assert.ok(failures.some(message => message.includes(`, ${mode}: errors on accepted input`)));
    assert.ok(failures.some(message => message.includes(`, ${mode}: errors on strict reparse`)));
  }
});

test('changed written bytes fail against the formatter', () => {
  const example = extractExamples(heading + fence('tolerance.tab.paragraph-advisory', '→Prose.', '.',
    'normal mode only with advisory warning, written:', 'Different.') + '\n')[0]!;
  const failures = runExample(example, '1.5');
  assert.deepEqual(failures, [
    'tolerance.tab.paragraph-advisory (section 1.5, lines 3-9), normal: canonical bytes\n' +
    '  expected "Different.\\n"\n  actual   "Prose.\\n"',
  ]);
});

test('byte lines concatenate before UTF-8 decoding and preserve literal stand-ins and dots', () => {
  const body = ['id', '⟨EF BB⟩', '⟨BF⟩', '→', '⟨E2 86 92 E2 9F A8 0A⟩', '⟨2E 0A⟩', '⟨61⟩', '.', 'normal mode only, written:', '⟨2E 0A⟩'];
  const [example] = extractExamples(fence(...body) + '\n');
  assert.equal(example?.input, '\uFEFF\t\n→⟨\n.\na');
  assert.equal(example?.expect.normal.valid && example.expect.normal.canonical, '.\n');
});

test('malformed example bodies fail at their source location', () => {
  for (const [body, reason] of [
    [['a b', '.', 'canonical'], 'invalid example id'],
    [['id', 'a', 'canonical'], 'dot separator'],
    [['id', '.', '.', 'canonical'], 'dot separator'],
    [['id', '.'], 'unknown outcome'],
    [['id', '.', 'banana error'], 'unknown outcome'],
    [['id', '.', 'canonical with advisory error'], 'unknown outcome'],
    [['id', '.', 'canonical with syntax warning'], 'unknown outcome'],
    [['id', '.', 'normal mode only with noncanonical warning, written:', 'a'], 'unknown outcome'],
    [['id', '.', 'canonical with advisory warning, advisory warning'], 'unknown outcome'],
    [['id', '.', 'canonical with'], 'unknown outcome'],
    [['id', '.', 'canonical', 'output'], 'output lines'],
    [['id', '.', 'normal mode only, written:'], 'output lines'],
    [['id', '⟨FF0⟩', '.', 'syntax error'], 'invalid byte line'],
    [['id', '⟨ff⟩', '.', 'syntax error'], 'invalid byte line'],
    [['id', '.', 'normal mode only, written:', '⟨FF⟩'], 'canonical output must be UTF-8'],
  ] as const) {
    assert.throws(() => extractExamples(heading + fence(...body) + '\n'), (error: Error) =>
      error.message.startsWith(`${body[0]} (lines 3-${body.length + 4})`) && error.message.includes(reason));
  }
});
