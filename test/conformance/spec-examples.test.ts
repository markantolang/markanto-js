import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { format, parse, walkBlockScopes, type Table } from '../../src/index.ts';
import { decodeSource } from '../../src/source/decode.ts';
import { loadFixtures, runExample, specification, type Fixture } from '../helpers/run-examples.ts';
import { extractExamples, type DiagnosticKind, type SpecExample } from '../helpers/spec-examples.ts';

const draft = decodeSource(readFileSync(specification));
if (typeof draft !== 'string') throw new Error(draft.message);
const examples = extractExamples(draft);
const fixtures = loadFixtures();

function parseSpecification(source: string) {
  const result = parse(source, { strict: true });
  assert.equal(result.status, 'ok', JSON.stringify(result.diagnostics));
  return result;
}

const parsed = parseSpecification(draft);
const blocks = parsed.document.children;
const headings = blocks.flatMap((block, index) => {
  if (block.type !== 'heading') return [];
  const range = parsed.annotations.forNode(block)?.range;
  assert.ok(range);
  const title = block.children[0];
  const section = title.type === 'text' && /^(\d+(?:\.\d+)*[a-z]?)\.? /u.exec(title.value);
  return [{ index, line: range.start.line, section: section ? section[1]! : `heading on line ${range.start.line}` }];
}).reverse();

function sectionOf(example: SpecExample): string {
  return headings.find(heading => heading.line < example.firstLine)?.section ?? 'preamble';
}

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
  test(`specification §${section}: ${example.id}`, () => {
    assert.deepEqual(runExample(example, fixtures, section), []);
  });
}

const indexHeading = headings.find(heading => heading.section === '7.3.1');
assert.ok(indexHeading);
const collisionTable = blocks[indexHeading.index + 2];
assert.ok(collisionTable?.type === 'table');

function checkCollisionIndex(table: Table, localExamples: readonly SpecExample[]): void {
  assert.ok(table.body.length > 0);
  const indexed: string[] = [];
  for (const row of table.body) {
    const rules = row.cells[2]?.children[0];
    assert.ok(rules?.type === 'text');
    const deciding = rules.value.split(', ');
    for (const section of deciding) assert.ok(headings.some(heading => heading.section === section), `unknown deciding section ${section}`);
    const ids = row.cells[3]?.children.filter(node => node.type === 'inlineCode').map(node => node.value);
    assert.ok(ids?.length, `missing example for ${rules.value}`);
    for (const id of ids) {
      const fixture = fixtures.get(id);
      assert.ok(fixture, id);
      const cited = fixture.spec.split(', ');
      assert.ok(cited.some(section => deciding.some(rule => rule === section || rule.startsWith(section + '.'))),
        `${id} cites ${fixture.spec}, index cites ${rules.value}`);
      indexed.push(id);
    }
  }
  assert.deepEqual(indexed.sort(), localExamples.map(example => example.id).sort(), 'collision index ids must match the local examples');
}

const collisions = examples.filter(example => sectionOf(example) === '7.3.1');
test('every collision cites its deciding sections and exercises its fixtures beside the table', () => {
  checkCollisionIndex(collisionTable, collisions);
});

test('a collision id still in the corpus needs an example in the specification', () => {
  assert.throws(() => checkCollisionIndex(collisionTable, collisions.slice(1)), /collision index ids must match/u);
});

test('the tilde fence row cites the rules for the fence, its priority and its unclosed error', () => {
  const id = 'inline.deletion-sub.line-start-is-fence';
  const row = collisionTable.body.find(row => row.cells[3]?.children.some(node => node.type === 'inlineCode' && node.value === id));
  assert.deepEqual(row?.cells[2]?.children, [{ type: 'text', value: fixtures.get(id)!.spec }]);
});

test('a collision row needs known deciding sections and a citation shared with each fixture', () => {
  const id = 'inline.deletion-sub.line-start-is-fence';
  const example = collisions.find(example => example.id === id)!;
  for (const [citations, reason] of [['2.4, 99', /unknown deciding section 99/u], ['11.3', /index cites 11.3/u]] as const) {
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

test('a wrong outcome fails at its physical source lines', () => {
  const [example] = extractExamples(heading + wrong + '\n');
  const failures = runExample(example!, fixtures, '1.5');
  for (const mode of ['normal', 'strict']) {
    assert.ok(failures.includes(`${id} (section 1.5, lines 3-8), ${mode}: parse status\n  expected "invalid"\n  actual   "ok"`));
    assert.ok(failures.some(message => message.includes(`${mode}: fixture expectation`)));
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
const fixture = fixtures.get(id)!;

test('both fence lines must match the parsed block even when the id matches', () => {
  const parsed = parseSpecification(heading + right + '\n');
  for (const line of ['firstLine', 'lastLine'] as const) {
    assert.throws(() => checkPlacement(parsed, [{ ...example, [line]: example[line] + 1 }]), /envelopes must match/u);
  }
});

test('a missing fixture fails with the id, section and fence lines', () => {
  assert.deepEqual(runExample(example, new Map(), '1.5'), [
    `${id} (section 1.5, lines 3-8), both modes: fixture id\n  expected "${id}"\n  actual   null`,
  ]);
});

test('a missing fixture expectation reports each missing mode at its fence', () => {
  const { expect, ...rest } = fixture;
  for (const [record, missing] of [
    [rest, ['normal', 'strict']],
    [{ ...rest, expect: { normal: expect.normal } }, ['strict']],
    [{ ...rest, expect: { strict: expect.strict } }, ['normal']],
  ] as const) {
    const failures = runExample(example, new Map([[id, record as Fixture]]), '1.5');
    assert.deepEqual(failures, missing.map(mode => `${id} (section 1.5, lines 3-8), ${mode}: fixture expectation\n` +
      `  expected ${JSON.stringify({ valid: true, canonical: sourceLine + '\n' })}\n  actual   null`));
  }
});

test('an example and its fixture must have identical source bytes', () => {
  const changed = { ...fixture, source: sourceLine + '\r\n' };
  const failures = runExample(example, new Map([[id, changed]]), '1.5');
  assert.equal(failures.length, 1);
  assert.match(failures[0]!, /both modes: fixture source/u);
});

test('accepted sources require a matching fixture AST and must preserve it on strict reparse', () => {
  const { semanticAst, ...withoutTree } = fixture;
  assert.deepEqual(runExample(example, new Map([[id, withoutTree]]), '1.5'), [
    `${id} (section 1.5, lines 3-8), normal: fixture semantic AST\n  expected "document"\n  actual   null`,
  ]);
  const different: Fixture = { ...fixture, semanticAst: { type: 'document', children: [], footnotes: [] } };
  const failures = runExample(example, new Map([[id, different]]), '1.5');
  for (const mode of ['normal', 'strict']) {
    assert.ok(failures.some(message => message.includes(`${mode}: source AST`)));
  }
  const normalOnly = examples.find(example => example.id === 'tolerance.tab.paragraph-advisory')!;
  const reparseFailures = runExample(normalOnly, fixtures, sectionOf(normalOnly), (source, options) => {
    if (options?.strict && source !== normalOnly.source) return parse('Different.\n', options);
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
  const failures = runExample(example, fixtures, '1.5', () => result);
  for (const mode of ['normal', 'strict']) assert.ok(failures.some(message => message.includes(`${mode}: formatter status`)));

  const normalOnly = examples.find(example => example.id === 'tolerance.tab.paragraph-advisory')!;
  const failedReparse = runExample(normalOnly, fixtures, sectionOf(normalOnly), (source, options) => {
    if (options?.strict && source !== normalOnly.source) return parse('# \n', options);
    return parse(source, options);
  });
  assert.equal(failedReparse.length, 1);
  assert.match(failedReparse[0]!, /normal: strict reparse\n  expected "ok"\n  actual   "invalid"/u);
});

function withReportedDiagnostics(example: SpecExample, normal: DiagnosticKind[], strict: DiagnosticKind[]): string[] {
  return runExample(example, fixtures, sectionOf(example), (source, options) => ({
    ...parse(source, options), diagnostics: options?.strict ? strict : normal,
  }));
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

test('omitting the warning permits warnings in either accepting form', () => {
  for (const source of [
    fence('inline.tag-like.warns', 'A <br> break.', '.', 'canonical'),
    fence('tolerance.tab.paragraph-advisory', '→Prose.', '.', 'normal mode only, written:', 'Prose.'),
  ]) {
    assert.deepEqual(runExample(extractExamples(source)[0]!, fixtures, '1.5'), []);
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

test('changed written bytes fail against both the fixture and the formatter', () => {
  const example = extractExamples(heading + fence('tolerance.tab.paragraph-advisory', '→Prose.', '.',
    'normal mode only with advisory warning, written:', 'Different.') + '\n')[0]!;
  const failures = runExample(example, fixtures, '1.5');
  assert.equal(failures.length, 2);
  for (const check of ['fixture expectation', 'canonical bytes']) {
    assert.ok(failures.some(message => message.startsWith('tolerance.tab.paragraph-advisory (section 1.5, lines 3-9), normal: ' + check)));
  }
});

test('byte lines concatenate before UTF-8 decoding and preserve literal stand-ins and dots', () => {
  const body = ['id', '⟨EF BB⟩', '⟨BF⟩', '→', '⟨E2 86 92 E2 9F A8 0A⟩', '⟨2E 0A⟩', '⟨61⟩', '.', 'normal mode only, written:', '⟨2E 0A⟩'];
  const [example] = extractExamples(fence(...body) + '\n');
  assert.equal(example?.source, '\uFEFF\t\n→⟨\n.\na');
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
