import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { readSpecRules } from '../helpers/spec-rules.ts';

test('removing an excluded table leaves a stale classification', () => {
  const draft = readFileSync(new URL('../../prototype/spec-pilot/spec.md', import.meta.url), 'utf8');
  const start = draft.indexOf('\n|', draft.indexOf('### 13.4 '));
  const end = draft.indexOf('\n\n', start);
  assert.throws(() => readSpecRules(draft.slice(0, start) + draft.slice(end)),
    { message: 'unused classification: 13.4/table (empty header)' });
});

test('rules use original wording and skip overviews and sample fences', () => {
  const source = [
    '### 1.4 Metasyntax', '', '```ebnf', 'sample = "word"', '```', '',
    '### 7.3 Parser phases and logical lines', '', '1. Read the physical line.', '',
    '### 7.8 Diagnostics', '', '| Category | Meaning |', '| --- | --- |', '| syntax | Error |', '',
    '| Surface | Section |', '| --- | --- |', '| A `code\\|span` here | 10 |', '',
    '#### 12.3.1 Recognition and extent', '', '1. Read *one*', '  more ASCII word.', '',
    '````markanto-example', 'id', '## 4.7 Grammar', '```ebnf', 'fake = "sample"', '```', '.', 'canonical', '````', '',
    '## Appendix', '',
  ].join('\n');
  const forms = ['1.4/ebnf', '7.3/list', '7.8/table Category', '7.8/table Surface', '12.3.1/list'];
  const scanned = readSpecRules(source, forms);
  assert.deepEqual(readSpecRules('\uFEFF' + source.replaceAll('\n', '\r\n'), forms), scanned);
  assert.deepEqual([...scanned.rules], ['7.8/surface-1/a-code-span-here', '12.3.1/step-1/read-one-more-ascii']);
});

test('each numbered group needs distinct nonempty openings and each production a unique name', () => {
  const section = '### 4.7 Attribute grammar\n\n';
  assert.throws(() => readSpecRules(section + '1. The first FOUR words differ.\n2. The first four words repeat.\n'),
    /duplicate rule opening 4\.7\/step\/the-first-four-words/u);
  assert.deepEqual([...readSpecRules(section + '2. First.\n5. Last.\n', ['4.7/list']).rules], ['4.7/step-2/first', '4.7/step-5/last']);
  assert.throws(() => readSpecRules(section + '2. Second.\n1. First.\n'), /step 1 is out of order/u);
  assert.throws(() => readSpecRules(section + '1. `+`\n'), /4\.7\/step-1: empty rule opening/u);
  assert.throws(() => readSpecRules(section + '```ebnf\nname = a\nname = b\n```\n'), /duplicate rule 4\.7\/name/u);
  assert.throws(() => readSpecRules(section + '```ebnf\nname := a\n```\n'), /expected EBNF production/u);
});

test('every physical form outside sample fences needs its own classification', () => {
  const table = '| No. | Description |\n| --- | --- |\n| 1 | Something happens |\n';
  for (const [section, body, name] of [
    ['2.4', '1. Decide this.\n', '2.4/list'],
    ['2.4', '```ebnf\nnewRule = x\n```\n', '2.4/ebnf'],
    ['2.4', table, '2.4/table No.'],
    ['7.8', '| Surface | Result |\n| --- | --- |\n| Test | Warn |\n\n' + table, '7.8/table No.'],
    ['3.16', table + '\n' + table, '3.16/table No. (2)'],
    ['3.17', '1. A condition.\n  1. Another step.\n', '3.17/indented 2 list'],
    ['3.17', '1. A condition.\n  A | B\n  --- | ---\n', '3.17/indented 2 table A'],
    ['7.3', '> 1. A quoted step.\n', '7.3/quoted list'],
    ['7.3', '1. Read.\n\nAnother procedure.\n\n1. Read again.\n', '7.3/list (2)'],
  ]) {
    assert.throws(() => readSpecRules(`### ${section} Section\n\n${body}`),
      (error: Error) => error.message.includes('unclassified ' + name));
  }
});
