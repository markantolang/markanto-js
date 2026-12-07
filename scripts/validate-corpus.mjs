import assert from 'node:assert/strict';
import { isUtf8 } from 'node:buffer';

import { loadCorpus } from '../test/helpers/corpus.ts';
import { validateSemanticAstSnapshot } from './validate-semantic-ast.mjs';

function checkLines(text, label) {
  assert.ok(!text.includes('\r'), `${label} contains CR`);
  assert.ok(text.endsWith('\n'), `${label} must end in LF`);
}

export function validateCorpus(root, expectedForms) {
  // Loading checks each authored record against case.schema.json before the join.
  const corpus = loadCorpus(root, expectedForms);
  for (const [group, cases] of corpus.families) {
    for (const item of cases) {
      if (Array.isArray(item.input)) {
        assert.equal(group, 'transport', `${item.id}.input: byte arrays belong to transport`);
        assert.ok(!isUtf8(Buffer.from(item.input)), `${item.id}: use a string for UTF-8 text`);
      } else if (group !== 'transport') {
        checkLines(item.input, `${item.id}.input`);
      }
      for (const [mode, outcome] of Object.entries(item.expect)) {
        if (outcome.valid) checkLines(outcome.canonical, `${item.id}.${mode}.canonical`);
      }
      if (item.semanticAst !== undefined) validateSemanticAstSnapshot(item.semanticAst, `${item.id}.semanticAst`);
    }
  }
  return `Conformance corpus OK: ${corpus.fixtures.size} cases across ${corpus.families.size} files.`;
}

if (import.meta.main) console.log(validateCorpus());
