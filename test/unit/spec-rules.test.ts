import assert from 'node:assert/strict';
import test from 'node:test';

import { specificationRules } from '../helpers/spec-rules.ts';

test('rules use original wording and ignore other fences, headings and tables', () => {
  const source = [
    '### 1.4 Metasyntax', '', '```ebnf', 'sample = "word"', '```', '',
    '### 7.8 Diagnostics', '', '| Category | Meaning |', '| --- | --- |', '| syntax | Error |', '',
    '| Surface | Section |', '| --- | --- |', '| A `code\\|span` here | 10 |', '',
    '#### 12.3.1 Recognition and extent', '', '1. Read *one*', '  more ASCII word.', '',
    '````markanto-example', 'id', '## 4.7 Grammar', '```ebnf', 'fake = "sample"', '```', '.', 'canonical', '````', '',
    '## Appendix', '', '1. Some other list.', '',
  ].join('\n');
  assert.deepEqual([...specificationRules(source)], ['7.8/surface-1/a-code-span-here', '12.3.1/step-1/read-one-more-ascii']);
});

test('each numbered group needs distinct nonempty openings and each production a unique name', () => {
  const section = '### 4.7 Attribute grammar\n\n';
  assert.throws(() => specificationRules(section + '1. The first FOUR words differ.\n2. The first four words repeat.\n'),
    /duplicate rule opening 4\.7\/step\/the-first-four-words/u);
  assert.deepEqual([...specificationRules(section + '2. First.\n5. Last.\n')], ['4.7/step-2/first', '4.7/step-5/last']);
  assert.throws(() => specificationRules(section + '2. Second.\n1. First.\n'), /step 1 is out of order/u);
  assert.throws(() => specificationRules(section + '1. `+`\n'), /4\.7\/step-1: empty rule opening/u);
  assert.throws(() => specificationRules(section + '```ebnf\nname = a\nname = b\n```\n'), /duplicate rule 4\.7\/name/u);
  assert.throws(() => specificationRules(section + '```ebnf\nname := a\n```\n'), /expected EBNF production/u);
});
