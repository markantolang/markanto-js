import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { format, parse, semanticDocumentEquals } from '../../src/index.ts';
import { parseSource, type Fixture } from '../helpers/run-examples.ts';

/**
 * Checks validity and the ordered diagnostics for every fixture and mode,
 * then the four §7.2 laws for each accepted surface.
 *
 *  1. canonical form parses back to the same semantic AST (normal and strict);
 *  2. `format` is byte-idempotent;
 *  3. tolerated surface and canonical form converge;
 *  4. canonical output is valid strict input.
 */

const fixturesDir = new URL('../fixtures/', import.meta.url);
const cases: Fixture[] = [];
for (const entry of readdirSync(fixturesDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const file = new URL(`${entry.name}/cases.json`, fixturesDir);
  const parsed = JSON.parse(readFileSync(file, 'utf8')) as { cases: Fixture[] };
  for (const fixture of parsed.cases) cases.push(fixture);
}

assert.ok(cases.length > 300, `expected the full corpus, found ${cases.length}`);

function checkFixture(fixture: Fixture): void {
  for (const mode of ['normal', 'strict'] as const) {
    const expected = fixture.expect[mode];
    const first = parseSource(fixture.source, mode === 'strict');
    assert.equal(first.status, expected.valid ? 'ok' : 'invalid', `${mode} parse: ${describe(first)}`);
    assert.deepEqual(first.diagnostics.map(({ category, severity }) => ({ category, severity })), expected.diagnostics ?? [],
      `${mode} diagnostics: ${first.diagnostics.map((diagnostic) => diagnostic.message).join(' | ')}`);
    if (!expected.valid || first.status !== 'ok') continue;

    const formatted = format(first.document);
    assert.equal(formatted.status, 'ok', `${mode} format: ${describe(formatted)}`);
    if (formatted.status !== 'ok') continue;

    if (expected.canonical !== undefined) {
      assert.equal(formatted.source, expected.canonical, `${mode} canonical output`);
    }

    // Law 4.
    const strict = parse(formatted.source, { strict: true });
    assert.equal(strict.status, 'ok', `${mode} LAW4 canonical not valid strict input: ${describe(strict)}`);
    if (strict.status !== 'ok') continue;

    // Law 2.
    const again = format(strict.document);
    assert.equal(again.status === 'ok' && again.source, formatted.source, `${mode} LAW2 idempotence`);

    // Law 1.
    const eq = semanticDocumentEquals(first.document, strict.document);
    assert.equal(eq.status === 'ok' && eq.equal, true, `${mode} LAW1 closure: ${JSON.stringify(eq)}`);

    // Law 1 from the stored AST, when present.
    if (mode === 'normal' && fixture.semanticAst !== undefined) {
      const roundtrip = semanticDocumentEquals(first.document, fixture.semanticAst);
      assert.equal(roundtrip.status === 'ok' && roundtrip.equal, true, 'stored semanticAst mismatch');
    }
  }
}

for (const fixture of cases) {
  test(`corpus law sweep: ${fixture.id}`, () => checkFixture(fixture));
}

test('the sweep catches a record missing a diagnostic required by a specification example', () => {
  for (const [id, mode] of [['inline.tag-like.warns', 'normal'], ['inline.link.committed-space', 'strict']] as const) {
    const fixture = cases.find(fixture => fixture.id === id)!;
    const expect = { ...fixture.expect, [mode]: { ...fixture.expect[mode], diagnostics: [] } };
    assert.throws(() => checkFixture({ ...fixture, expect }), { message: new RegExp(`^${mode} diagnostics:`, 'u') });
  }
});

function describe(result: { status: string; diagnostics?: readonly { message?: string; category?: string }[] }): string {
  const first = result.diagnostics?.[0];
  return first === undefined ? result.status : `${result.status} ${first.category ?? ''} ${first.message ?? ''}`.trim();
}
