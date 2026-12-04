import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { format, parse, walkBlockScopes } from '../../src/index.ts';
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
  const marked: Pick<SpecExample, 'id' | 'body' | 'firstLine' | 'lastLine'>[] = [];
  walkBlockScopes(result.document, (block, scope) => {
    if (block.type !== 'codeBlock' || !block.lang?.startsWith('markanto-example')) return;
    const range = result.annotations.forNode(block)?.range;
    assert.ok(range);
    const firstLine = range.start.line;
    assert.equal(block.lang, 'markanto-example', `misspelled example language on line ${firstLine}`);
    assert.equal(scope.owner, 'document', `example on line ${firstLine} must be at the top level`);
    // A block ID belongs to the range but follows the closing fence on its own line.
    const lastLine = range.end.line - (block.id === undefined ? 0 : 1);
    marked.push({ id: block.value.split('\n', 1)[0]!, firstLine, lastLine, body: block.value });
  });
  assert.deepEqual(scanned.map(({ id, firstLine, lastLine, body }) => ({ id, firstLine, lastLine, body })), marked,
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

function checkCollisionIndex(localExamples: readonly SpecExample[]): void {
  const heading = headings.find(heading => heading.section === '7.3.1');
  assert.ok(heading);
  const table = blocks[heading.index + 2];
  assert.ok(table?.type === 'table');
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
  checkCollisionIndex(collisions);
});

test('a collision id still in the corpus needs an example in the specification', () => {
  assert.throws(() => checkCollisionIndex(collisions.slice(1)), /collision index ids must match/u);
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
  ['misspelled language', right.replace('markanto-example', 'markanto-examples'), /misspelled example language/u],
] as const) {
  test(`publication rejects an example marker in a ${scope}`, () => {
    const source = heading + body + '\n';
    const result = parseSpecification(source);
    assert.throws(() => checkPlacement(result, extractExamples(source)), reason);
  });
}

test('only an exact opener and matching closer delimit a physical-line example', () => {
  for (const prefix of [' ', '> ', 'x']) assert.deepEqual(extractExamples(prefix + right), []);
  for (const suffix of [' ', 's']) assert.deepEqual(extractExamples(right.replace('markanto-example', 'markanto-example' + suffix)), []);
  assert.throws(() => extractExamples(right + '`'), /unclosed example fence on line 1/u);
  assert.throws(() => extractExamples('````markanto-example\nx\n' + right + '\n.\ncanonical\n````'), /opener on line 3 inside example/u);
});

test('example ids are unique across sections', () => {
  assert.throws(() => extractExamples(heading + right + '\n\n## 2. Blocks\n\n' + right + '\n'), {
    message: `${id} (lines 12-17): duplicate example id, first used on line 3`,
  });
});

const example = extractExamples(heading + right + '\n')[0]!;
const fixture = fixtures.get(id)!;

test('a missing fixture fails with the id, section and fence lines', () => {
  assert.deepEqual(runExample(example, new Map(), '1.5'), [
    `${id} (section 1.5, lines 3-8), both modes: fixture id\n  expected "${id}"\n  actual   null`,
  ]);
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

test('an omitted diagnostic list and an empty one compare equal', () => {
  const candidate = { ...fixture, expect: { normal: { ...fixture.expect.normal, diagnostics: [] }, strict: fixture.expect.strict } };
  assert.deepEqual(runExample(example, new Map([[id, candidate]]), '1.5'), []);
});

// Vary what a parser reports without changing its reading or the corpus's exact-list check.
function withReportedDiagnostics(example: SpecExample, normal: DiagnosticKind[], strict: DiagnosticKind[]): string[] {
  const record = fixtures.get(example.id)!;
  const expect = {
    normal: { ...record.expect.normal, diagnostics: normal },
    strict: { ...record.expect.strict, diagnostics: strict },
  };
  return runExample(example, new Map([[record.id, { ...record, expect }]]), sectionOf(example), (source, options) => ({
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
    const present = [other, { category, severity }, other];
    const missing: DiagnosticKind[] = [other, { category, severity: severity === 'error' ? 'warning' : 'error' }];
    const strict = severity === 'error' ? present : [];
    assert.deepEqual(withReportedDiagnostics(example, present, strict), []);
    function assertMissing(mode: string, failures: string[]): void {
      for (const check of ['required fixture diagnostic', 'required parse diagnostic']) {
        assert.ok(failures.some(message => message.includes(`${mode}: ${check}`)));
      }
    }
    assertMissing('normal', withReportedDiagnostics(example, missing, strict));
    if (severity === 'error') assertMissing('strict', withReportedDiagnostics(example, present, missing));
  });
}

test('omitting warnings asserts no silence in either accepting form', () => {
  for (const id of ['inline.tag-like.warns', 'tolerance.tab.paragraph-advisory']) {
    const original = examples.find(example => example.id === id)!;
    const [example] = extractExamples(fence(original.body.replace(' with advisory warning', '')));
    assert.deepEqual(runExample(example!, fixtures, sectionOf(original)), []);
  }
});

test('the corpus keeps checking the exact diagnostic list for the reference parser', () => {
  const candidate = { ...fixture, expect: { ...fixture.expect, normal: { ...fixture.expect.normal,
    diagnostics: [{ category: 'advisory', severity: 'warning' } as const] } } };
  const failures = runExample(example, new Map([[id, candidate]]), '1.5');
  assert.equal(failures.length, 1);
  assert.match(failures[0]!, /normal: corpus diagnostics/u);
});

test('changed written bytes and warning lists fail independently against fixture and implementation', () => {
  const example = extractExamples(heading + fence('tolerance.tab.paragraph-advisory', '→Prose.', '.',
    'normal mode only with advisory warning, syntax warning, written:', 'Different.') + '\n')[0]!;
  const failures = runExample(example, fixtures, '1.5');
  for (const check of ['fixture expectation', 'required fixture diagnostic', 'required parse diagnostic', 'canonical bytes']) {
    assert.ok(failures.some(message => message.startsWith('tolerance.tab.paragraph-advisory (section 1.5, lines 3-9), normal: ' + check)));
  }
  assert.deepEqual(example.expect.normal.diagnostics, [{ category: 'advisory', severity: 'warning' }, { category: 'syntax', severity: 'warning' }]);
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
    [['id', '.', 'canonical with advisory error'], 'unknown warning'],
    [['id', '.', 'canonical with'], 'unknown outcome'],
    [['id', '.', 'canonical', 'output'], 'output lines'],
    [['id', '.', 'normal mode only, written:'], 'output lines'],
    [['id', '⟨FF0⟩', '.', 'syntax error'], 'invalid byte line'],
  ] as const) {
    assert.throws(() => extractExamples(heading + fence(...body) + '\n'), (error: Error) =>
      error.message.startsWith(`${body[0]} (lines 3-${body.length + 4})`) && error.message.includes(reason));
  }
});
