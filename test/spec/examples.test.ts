// Every example of the specification: its tree, its warnings and its outcome.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { type CodeBlock, parse } from '../../src/index.ts';
import { extractExamples, readTree } from '../helpers/spec-examples.ts';
import { runExample } from '../helpers/run-examples.ts';

const specification = readFileSync(join(import.meta.dirname, '../../vendor/spec/spec.md'), 'utf8');
const examples = extractExamples(specification);

test('the specification holds examples, each with a unique id', () => {
  assert.ok(examples.length > 0);
  assert.equal(new Set(examples.map((example) => example.id)).size, examples.length);
});

test('every example reads and is written as it states', () => {
  const failures = examples.flatMap((example) => runExample(example));
  assert.equal(failures.length, 0, failures.join('\n'));
});

test('the specification reads without a warning', () => {
  const result = parse(specification);
  assert.ok(result.status === 'ok');
  assert.deepEqual(result.warnings, []);
});

test('the guide and each of its examples are canonical and read without a warning', () => {
  const guide = parse(readFileSync(join(import.meta.dirname, '../../vendor/spec/guide.md')), { strict: true });
  assert.ok(guide.status === 'ok');
  assert.deepEqual(guide.warnings, []);
  const shown = guide.document.children.filter((block) => block.type === 'codeBlock' && block.info === 'markdown');
  assert.equal(shown.length, 8);
  for (const { value } of shown as CodeBlock[]) {
    const example = parse(value, { strict: true });
    assert.deepEqual(example.status === 'ok' && example.warnings, [], value);
  }
});

test('a field line alone holds no nodes (§1.4, tree rule 4)', () => {
  const lines = ['document', '  paragraph', '    image url="u" title=""', '      alt:', '    text "x"'];
  assert.deepEqual(readTree(lines), {
    type: 'document',
    children: [{ type: 'paragraph', children: [{ type: 'image', url: 'u', title: '', alt: [] }, { type: 'text', value: 'x' }] }],
  });
});

test('the fields of a node line stand once each, in the order of §7.1 (§1.4, tree rule 2)', () => {
  assert.doesNotThrow(() => readTree(['document', '  list ordered=false tight=true']));
  for (const line of ['list tight=true ordered=false', 'list tight=true tight=true', 'list loose=true', 'embedBlock label=[]']) {
    assert.throws(() => readTree(['document', `  ${line}`]), /unknown, repeated or misplaced field/u, line);
  }
});
