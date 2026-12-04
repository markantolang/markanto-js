import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { format, parse } from '../../src/index.ts';
import { loadFixtures, runExample, specification, withDiagnostics } from '../helpers/run-examples.ts';
import { extractExamples, writeExample } from '../helpers/spec-examples.ts';
import type { Fixture } from '../helpers/spec-examples.ts';

const draft = readFileSync(specification, 'utf8');
const examples = extractExamples(draft);
const fixtures = loadFixtures();

test('the specification is strict-valid and formats byte-identically', () => {
  const result = parse(draft, { strict: true });
  assert.equal(result.status, 'ok', JSON.stringify(result.diagnostics));
  const formatted = format(result.document);
  assert.equal(formatted.status, 'ok', JSON.stringify(formatted.diagnostics));
  assert.equal(formatted.source, draft);
});

for (const example of examples) {
  test(`specification §${example.section}: ${example.id}`, () => {
    assert.deepEqual(runExample(example, fixtures), []);
  });
}

test('every collision cites its deciding sections and exercises its fixtures beside the table', () => {
  const result = parse(draft);
  assert.equal(result.status, 'ok');
  const sections = new Set<string>();
  const blocks = result.document.children;
  for (const block of blocks) {
    if (block.type !== 'heading') continue;
    const first = block.children[0];
    if (first.type === 'text') sections.add(first.value.split(' ')[0]!.replace(/\.$/u, ''));
  }
  const heading = blocks.findIndex(block => block.type === 'heading' && block.children[0].type === 'text'
    && block.children[0].value.startsWith('7.3.1 '));
  const table = blocks[heading + 1];
  assert.ok(heading >= 0 && table?.type === 'table');
  assert.ok(table.body.length > 0);
  const indexed: string[] = [];
  for (const row of table.body) {
    const rules = row.cells[2]?.children[0];
    assert.ok(rules?.type === 'text');
    const deciding = rules.value.split(', ');
    for (const section of deciding) assert.ok(sections.has(section), `unknown deciding section ${section}`);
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
  assert.deepEqual(indexed.sort(), examples.filter(example => example.section === '7.3.1').map(example => example.id).sort());
});

test('the whole file corpus round-trips through executable fences', () => {
  const unrepresentable = [];
  for (const fixture of fixtures.values()) {
    const fence = writeExample(fixture);
    if (fence === undefined) {
      unrepresentable.push(fixture.id);
      continue;
    }
    const [example] = extractExamples(fence);
    assert.ok(example, fixture.id);
    assert.equal(example.id, fixture.id);
    assert.deepEqual(example.source, fixture.source, fixture.id); // Includes the leading BOM or the original ill-formed bytes.
    for (const mode of ['normal', 'strict'] as const) {
      assert.deepEqual(withDiagnostics(example.expect[mode]), withDiagnostics(fixture.expect[mode]), `${fixture.id} ${mode}`);
    }
  }
  assert.deepEqual(unrepresentable, ['transport.surrogate.lone-invalid']);
});

const heading = '## 1.5 Examples\n\n';
const fence = (...lines: string[]): string => ['```markanto-example', ...lines, '```'].join('\n');
const id = 'inline.label.code-close';
const sourceLine = '[a `]` b](u)';
const wrong = fence(id, sourceLine, '.', 'syntax error');
const right = fence(id, sourceLine, '.', 'canonical');

for (const [scope, body, firstLine] of [
  ['document', wrong, 3],
  ['quote', wrong.split('\n').map(line => '> ' + line).join('\n'), 3],
  ['list item', '- item\n\n' + wrong.split('\n').map(line => '  ' + line).join('\n'), 5],
  ['container', '::: Box\n' + wrong + '\n:::', 4],
  ['Grid cell', '::: Box\nfirst\n--\n' + wrong + '\n:::', 6],
] as const) {
  test(`a wrong outcome in a ${scope} fails at its physical source lines`, () => {
    const found = extractExamples(heading + body + '\n');
    assert.equal(found.length, 1);
    const failures = runExample(found[0]!, fixtures);
    for (const mode of ['normal', 'strict']) {
      assert.ok(failures.includes(`${id} (section 1.5, lines ${firstLine}-${firstLine + 5}), ${mode}: parse status\n  expected "invalid"\n  actual   "ok"`));
      assert.ok(failures.some(message => message.includes(`${mode}: fixture expectation`)));
    }
  });
}

test('a comment or code sample may show an example fence', () => {
  assert.deepEqual(extractExamples(heading + '<!--\n' + wrong + '\n-->\n\n````text\n' + wrong + '\n````\n'), []);
});

test('example ids are unique across sections and nesting scopes', () => {
  const nested = right.split('\n').map(line => '> ' + line).join('\n');
  assert.throws(() => extractExamples(heading + right + '\n\n## 2. Blocks\n\n' + nested + '\n'), {
    message: `${id} (section 2, lines 12-17), both modes: expected a unique id, actual duplicate of section 1.5, lines 3-8`,
  });
});

const example = extractExamples(heading + right + '\n')[0]!;
const fixture = fixtures.get(id)!;

test('a missing fixture and a miskeyed fixture each fail with the expected and actual id', () => {
  for (const candidate of [undefined, { ...fixture, id: 'another.id' }]) {
    const input = new Map<string, Fixture>();
    if (candidate) input.set(id, candidate);
    assert.deepEqual(runExample(example, input), [
      `${id} (section 1.5, lines 3-8), both modes: fixture id\n  expected "${id}"\n  actual   ${JSON.stringify(candidate?.id ?? null)}`,
    ]);
  }
});

test('accepted sources require a matching fixture AST', () => {
  const { semanticAst, ...withoutTree } = fixture;
  assert.deepEqual(runExample(example, new Map([[id, withoutTree]])), [
    `${id} (section 1.5, lines 3-8), normal: fixture semantic AST\n  expected "document"\n  actual   null`,
  ]);
  const different: Fixture = { ...fixture, semanticAst: { type: 'document', children: [], footnotes: [] } };
  const failures = runExample(example, new Map([[id, different]]));
  for (const mode of ['normal', 'strict']) {
    for (const check of ['source AST', 'canonical AST']) {
      assert.ok(failures.some(message => message.includes(`${mode}: ${check}`)));
    }
  }
});

test('an omitted diagnostic list and an empty one compare equal', () => {
  const candidate = { ...fixture, expect: { normal: { ...fixture.expect.normal, diagnostics: [] }, strict: fixture.expect.strict } };
  assert.deepEqual(runExample(example, new Map([[id, candidate]])), []);
});

test('changed written bytes and warning lists fail independently against fixture and implementation', () => {
  const example = extractExamples(heading + fence('tolerance.tab.paragraph-advisory', '→Prose.', '.',
    'normal mode only with syntax warning, advisory warning, written:', 'Different.') + '\n')[0]!;
  const failures = runExample(example, fixtures);
  for (const check of ['fixture expectation', 'diagnostics', 'canonical bytes']) {
    assert.ok(failures.some(message => message.startsWith('tolerance.tab.paragraph-advisory (section 1.5, lines 3-9), normal: ' + check)));
  }
  assert.deepEqual(example.expect.normal.diagnostics, [{ category: 'syntax', severity: 'warning' }, { category: 'advisory', severity: 'warning' }]);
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
      error.message.startsWith(`${body[0]} (section 1.5, lines 3-${body.length + 4})`) && error.message.includes(reason));
  }
});
