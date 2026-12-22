// Every example of the specification: its tree and its warnings. Its outcome waits for the writer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { extractExamples, readTree } from '../helpers/spec-examples.ts';
import { runExample } from '../helpers/run-examples.ts';

const specification = readFileSync(join(import.meta.dirname, '../../vendor/spec/spec.md'), 'utf8');
const examples = extractExamples(specification);

test('the specification holds examples, each with a unique id', () => {
  assert.ok(examples.length > 0);
  assert.equal(new Set(examples.map((example) => example.id)).size, examples.length);
});

test('every example reads as it states', () => {
  const failures = examples.flatMap((example) => runExample(example));
  assert.equal(failures.length, 0, failures.join('\n'));
});

test('a field line alone holds no nodes (§1.4, tree rule 4)', () => {
  const lines = ['document', '  paragraph', '    image url="u" title=""', '      alt:', '    text "x"'];
  assert.deepEqual(readTree(lines), {
    type: 'document',
    children: [{ type: 'paragraph', children: [{ type: 'image', url: 'u', title: '', alt: [] }, { type: 'text', value: 'x' }] }],
  });
});
