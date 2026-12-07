import assert from 'node:assert/strict';
import test from 'node:test';

import { format, semanticDocumentEquals } from '../../src/index.ts';
import { loadCorpus, type Fixture } from '../helpers/corpus.ts';
import { parseInput } from '../helpers/run-examples.ts';

const fixtures = loadCorpus().family('resources').cases;
assert.equal(fixtures.length, 64, 'all 64 resource fixtures are covered');

for (const fixture of fixtures) {
  test(`Phase 4 conformance: ${fixture.id}`, () => {
    checkMode(fixture, false);
    checkMode(fixture, true);
  });
}

function checkMode(fixture: Fixture, strict: boolean): void {
  const expected = strict ? fixture.expect.strict : fixture.expect.normal;
  const result = parseInput(fixture.input, strict);
  assert.equal(result.status === 'ok', expected.valid, `${fixture.id}: ${strict ? 'strict' : 'normal'} validity`);
  if (result.status === 'ok') {
    if (expected.canonical !== undefined) {
      const formatted = format(result.document);
      assert.equal(formatted.status, 'ok');
      if (formatted.status === 'ok') assert.equal(formatted.source, expected.canonical);
    }
    if (!strict && fixture.semanticAst !== undefined) {
      assert.deepEqual(semanticDocumentEquals(result.document, fixture.semanticAst), { status: 'ok', equal: true });
    }
  } else if (expected.diagnostics !== undefined) {
    assert.equal(result.diagnostics[0]?.category, expected.diagnostics[0]?.category);
  }
}
