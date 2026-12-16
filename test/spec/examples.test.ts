// Every example of the specification (decision 4): its tree, warnings and outcome, each passing or pending.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { extractExamples, readTree, sectionNumbers } from '../helpers/spec-examples.ts';
import { runExample } from '../helpers/run-examples.ts';
import { pendingChecks } from './pending.ts';

const specification = readFileSync(join(import.meta.dirname, '../../vendor/spec/spec.md'), 'utf8');
const examples = extractExamples(specification);

test('the specification holds examples, each with a unique id', () => {
  assert.ok(examples.length > 0);
  assert.equal(new Set(examples.map((example) => example.id)).size, examples.length);
});

test('every pending entry names an example of the specification', () => {
  const ids = new Set(examples.map((example) => example.id));
  assert.deepEqual(Object.keys(pendingChecks).filter((id) => !ids.has(id)), []);
});

test('every pending check waits for a section of the specification', () => {
  const sections = sectionNumbers(specification);
  const unknown = Object.entries(pendingChecks).flatMap(([id, checks]) => Object.values(checks)
    .filter((pending) => !sections.has(pending.section)).map((pending) => `${id}: ${pending.build} §${pending.section}`));
  assert.deepEqual(unknown, []);
  assert.ok(sections.has('3.1') && !sections.has('9.99'));
});

test('every example reads as it states, or its check is pending', () => {
  const failures = examples.flatMap((example) => runExample(example, pendingChecks[example.id] ?? {}));
  assert.equal(failures.length, 0, failures.join('\n'));
});

test('a field line alone holds no nodes (§1.4, tree rule 4)', () => {
  const lines = ['document', '  paragraph', '    image url="u" title=""', '      alt:', '    text "x"'];
  assert.deepEqual(readTree(lines), {
    type: 'document',
    children: [{ type: 'paragraph', children: [{ type: 'image', url: 'u', title: '', alt: [] }, { type: 'text', value: 'x' }] }],
  });
});
