import assert from 'node:assert/strict';
import test from 'node:test';

import { format, semanticDocumentEquals } from '../../src/index.ts';
import { loadCorpus, type Fixture } from '../helpers/corpus.ts';
import { parseInput } from '../helpers/run-examples.ts';

const corpus = loadCorpus();
const math = corpus.family('math');
const fixtures = [
  ...corpus.family('inline').cases,
  ...math.cases.filter((fixture) => fixture.id.startsWith('math.inline')),
];

assert.equal(fixtures.filter(fixture => fixture.id.startsWith('math.inline')).length,
  math.entry.inlineCases, 'all inline-math fixtures must run');

for (const fixture of fixtures) {
  test(`Phase 2 conformance: ${fixture.id}`, () => {
    checkMode(fixture, false);
    checkMode(fixture, true);
  });
}

function checkMode(fixture: Fixture, strict: boolean): void {
  const expected = strict ? fixture.expect.strict : fixture.expect.normal;
  const result = parseInput(fixture.input, strict);
  assert.equal(result.status === 'ok', expected.valid, `${strict ? 'strict' : 'normal'} validity`);
  if (result.status === 'ok') {
    if (expected.canonical !== undefined) {
      const formatted = format(result.document);
      assert.equal(formatted.status, 'ok');
      if (formatted.status === 'ok') assert.equal(formatted.source, expected.canonical);
    }
    if (!strict && fixture.semanticAst !== undefined) {
      const equality = semanticDocumentEquals(result.document, fixture.semanticAst);
      assert.deepEqual(equality, { status: 'ok', equal: true });
    }
  } else if (expected.diagnostics !== undefined) {
    assert.equal(result.diagnostics[0]?.category, expected.diagnostics[0]?.category);
  }
}
