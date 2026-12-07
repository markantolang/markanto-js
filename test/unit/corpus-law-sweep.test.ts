import assert from 'node:assert/strict';
import test from 'node:test';

import { format, parse, semanticDocumentEquals } from '../../src/index.ts';
import { resolveReference } from '../helpers/case-schema.ts';
import { loadCorpus, type Fixture } from '../helpers/corpus.ts';
import { parseInput } from '../helpers/run-examples.ts';

/**
 * Checks validity and the ordered diagnostics for every fixture and mode,
 * then the four §7.2 laws for each accepted surface.
 *
 *  1. canonical form parses back to the same semantic AST (normal and strict);
 *  2. `format` is byte-idempotent;
 *  3. tolerated surface and canonical form converge;
 *  4. canonical output is valid strict input.
 */

const { families, fixtures } = loadCorpus();
assert.ok(fixtures.size > 300, `expected the full corpus, found ${fixtures.size}`);

function checkFixture(fixture: Fixture, group: string, read = parse): void {
  for (const mode of ['normal', 'strict'] as const) {
    const expected = fixture.expect[mode];
    if (typeof fixture.input !== 'string') assert.equal(expected.valid, false, 'byte array must be rejected');
    const first = parseInput(fixture.input, mode === 'strict', read);
    assert.equal(first.status, expected.valid ? 'ok' : 'invalid', `${mode} parse: ${describe(first)}`);
    assert.deepEqual(first.diagnostics.map(({ category, severity }) => ({ category, severity })), expected.diagnostics ?? [],
      `${mode} diagnostics: ${first.diagnostics.map((diagnostic) => diagnostic.message).join(' | ')}`);
    if (!expected.valid || first.status !== 'ok') continue;

    if (fixture.sourceStart) {
      const { node, line, column } = fixture.sourceStart;
      const target = resolveReference(first.document, node);
      assert.ok(target && typeof target === 'object', `${fixture.id}: expected a node at ${node}`);
      const start = first.annotations.forNode(target)?.range.start;
      assert.deepEqual(start && [start.line, start.column], [line, column], `${fixture.id}: source start of ${node}`);
    }

    const formatted = format(first.document);
    assert.equal(formatted.status, 'ok', `${mode} format: ${describe(formatted)}`);
    assert.equal(formatted.source, expected.canonical, `${mode} canonical output`);

    // Law 4.
    const strict = parse(formatted.source, { strict: true });
    assert.equal(strict.status, 'ok', `${mode} LAW4 canonical not valid strict input: ${describe(strict)}`);

    // Law 2.
    const again = format(strict.document);
    assert.deepEqual(again, formatted, `${mode} LAW2 idempotence`);

    // Law 1.
    const eq = semanticDocumentEquals(first.document, strict.document);
    assert.deepEqual(eq, { status: 'ok', equal: true }, `${mode} LAW1 closure`);

    // Tolerance records pin the exact tree of every accepted input.
    if (fixture.semanticAst !== undefined || group === 'tolerance') {
      assert.deepEqual(first.document, fixture.semanticAst, `${mode} stored semanticAst mismatch`);
    }
  }
}

for (const [group, cases] of families) {
  for (const fixture of cases) test(`corpus law sweep: ${fixture.id}`, () => checkFixture(fixture, group));
}

test('the sweep catches a record missing a diagnostic required by a specification example', () => {
  for (const [id, mode] of [['inline.tag-like.warns', 'normal'], ['inline.link.committed-space', 'strict']] as const) {
    const fixture = fixtures.get(id)!;
    const expect = { ...fixture.expect, [mode]: { ...fixture.expect[mode], diagnostics: [] } };
    assert.throws(() => checkFixture({ ...fixture, expect }, 'inline'), { message: new RegExp(`^${mode} diagnostics:`, 'u') });
  }
});

test('every accepting tolerance case supplies an exact snapshot', () => {
  const { semanticAst: _, ...fixture } = families.get('tolerance')!.find(item => item.expect.normal.valid)!;
  assert.throws(() => checkFixture(fixture, 'tolerance'), /normal stored semanticAst mismatch/u);
});

test('a byte array cannot describe an accepting transport case', () => {
  const fixture = fixtures.get('transport.final-lf.single-canonical')!;
  assert.ok(typeof fixture.input === 'string');
  const input = Array.from(Buffer.from(fixture.input));
  assert.throws(() => checkFixture({ ...fixture, input }, 'transport'), /byte array must be rejected/u);
});

function describe(result: { status: string; diagnostics?: readonly { message?: string; category?: string }[] }): string {
  const first = result.diagnostics?.[0];
  return first === undefined ? result.status : `${result.status} ${first.category ?? ''} ${first.message ?? ''}`.trim();
}

test('the physical start of a quoted heading survives prefix removal', () => {
  const fixture = fixtures.get('quote.physical-line.heading-start')!;
  assert.throws(() => checkFixture(fixture, 'quotes', (source, options) => {
    const result = parse(source, options);
    if (result.status !== 'ok') return result;
    const origin = result.annotations.forNode(result.document);
    return { ...result, annotations: { ...result.annotations, forNode: () => origin } };
  }), /quote\.physical-line\.heading-start: source start/u);
  assert.throws(() => checkFixture(fixture, 'quotes', (source, options) =>
    parse(source.replaceAll('\u2028', '\n'), options)), /normal (parse|diagnostics|canonical output)/u);
});
