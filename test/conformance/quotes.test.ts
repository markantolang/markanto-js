import assert from 'node:assert/strict';
import test from 'node:test';
import { format, semanticDocumentEquals } from '../../src/index.ts';
import { loadCorpus, type Fixture } from '../helpers/corpus.ts';
import { parseInput } from '../helpers/run-examples.ts';

const fixtures = loadCorpus().family('quotes').cases;
assert.equal(fixtures.length, 52);
const skipped = new Set<string>();
for (const fixture of fixtures) test(`Phase 5 conformance: ${fixture.id}`, { skip: skipped.has(fixture.id) ? 'lists (Phase 6) / tables (Phase 7) inside quotes not yet implemented' : false }, () => {
  check(fixture, false); check(fixture, true);
});
function check(fixture: Fixture, strict: boolean): void {
  const expected = strict ? fixture.expect.strict : fixture.expect.normal;
  const result = parseInput(fixture.input, strict);
  assert.equal(result.status === 'ok', expected.valid);
  if (result.status === 'ok') {
    if (expected.canonical !== undefined) { const formatted = format(result.document); assert.equal(formatted.status, 'ok'); if (formatted.status === 'ok') assert.equal(formatted.source, expected.canonical); }
    if (!strict && fixture.semanticAst !== undefined) assert.deepEqual(semanticDocumentEquals(result.document, fixture.semanticAst), { status: 'ok', equal: true });
  } else if (expected.diagnostics !== undefined) assert.equal(result.diagnostics[0]?.category, expected.diagnostics[0]?.category);
}
