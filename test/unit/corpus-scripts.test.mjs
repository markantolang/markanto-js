import assert from 'node:assert/strict';
import test from 'node:test';

import { auditCorpus } from '../../scripts/audit-corpus.mjs';
import { validateCorpus } from '../../scripts/validate-corpus.mjs';
import { sampleCorpus } from '../helpers/sample-corpus.ts';

const record = {
  id: 'case', section: '7.3.1', input: 'Text.\n',
  expect: { normal: { valid: true, canonical: 'Text.\n' }, strict: { valid: false } },
};

test('the section audit uses numbered headings in the loaded draft', t => {
  const draft = '## 7.3.1 Collisions\n\n```text\n## 99 Sample\n```\n';
  assert.match(auditCorpus(sampleCorpus(t, [record], draft), []), /7\.3\.1 +1 +Collisions/u);
  const sample = sampleCorpus(t, [{ ...record, section: '7.3.1, 99' }], draft);
  assert.throws(() => auditCorpus(sample, []), /unknown spec section 99/u);
});

test('only transport accepts byte arrays, and canonical output in every group uses LF', t => {
  const bytes = { ...record, input: [255], expect: { normal: { valid: false }, strict: { valid: false } } };
  validateCorpus(sampleCorpus(t, [bytes], '', 'transport'), []);
  assert.throws(() => validateCorpus(sampleCorpus(t, [bytes], '', 'blocks'), []), /byte arrays belong to transport/u);
  for (const group of ['transport', 'blocks']) {
    for (const [canonical, reason] of [['Text.', /must end in LF/u], ['Text.\r\n', /contains CR/u]]) {
      const expect = { ...record.expect, strict: { valid: true, canonical } };
      assert.throws(() => validateCorpus(sampleCorpus(t, [{ ...record, expect }], '', group), []), reason);
    }
  }
});
