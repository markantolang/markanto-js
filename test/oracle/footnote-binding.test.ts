// The reader's footnote binding against the independent reference of test/helpers/footnote-binding.ts, over every
// recorded input and every spec example. The warnings of the definitions show the binding: a definition that does not
// bind is a duplicate, and a binding one that no reference uses is unused (spec §3.4).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { parse } from '../../src/index.ts';
import { Reading } from '../../src/reader/reading.ts';
import { expectedFootnoteWarnings } from '../helpers/footnote-binding.ts';
import { showRange } from '../helpers/outline.ts';
import { bytesOf, readRecordings, recordingSets } from '../helpers/recordings.ts';
import { extractExamples } from '../helpers/spec-examples.ts';

const spec = readFileSync(join(import.meta.dirname, '../../vendor/spec/spec.md'), 'utf8');
const inputs: { id: string; source: Uint8Array }[] = [
  ...recordingSets.flatMap((set) => readRecordings(set).map((recording) => ({ id: recording.id, source: bytesOf(recording) }))),
  ...extractExamples(spec).map((example) => ({ id: `spec ${example.id}`, source: example.source })),
];

/** The inputs whose footnote warnings differ from the reference's. */
function disagreements(): string[] {
  const found: string[] = [];
  for (const { id, source } of inputs) {
    const result = parse(source);
    if (result.status !== 'ok') { found.push(`${id}: ${result.status}`); continue; }
    const show = (warning: { code: string; range: Parameters<typeof showRange>[0] }) => `${warning.code} ${showRange(warning.range)}`;
    const actual = result.warnings.filter(({ code }) => code === 'footnote/duplicate' || code === 'footnote/unused').map(show);
    let expected: string[];
    try {
      expected = expectedFootnoteWarnings(result.document, result.annotations).map(show);
    } catch (error) {
      found.push(`${id}: ${(error as Error).message}`);
      continue;
    }
    if (JSON.stringify(actual) !== JSON.stringify(expected)) found.push(`${id}: ${actual.join(', ')} ≠ ${expected.join(', ')}`);
  }
  return found;
}

test('every input binds its footnotes as the independent reference says', () => {
  assert.ok(inputs.length > 1000);
  assert.deepEqual(disagreements(), []);
});

test('a reader whose last footnote definition binds fails the reference', () => {
  const define = Reading.prototype.define;
  Reading.prototype.define = function (this: Reading, record, target) {
    define.call(this, record, target);
    if (record.kind === 'footnote') this.footnotes.set(record.key, record);
  };
  try {
    const found = disagreements();
    assert.ok(found.some((line) => line.startsWith('spec definitions.footnote-duplicate:')), found.join('\n'));
  } finally {
    Reading.prototype.define = define;
  }
});
