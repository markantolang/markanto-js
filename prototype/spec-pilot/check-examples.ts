/**
 * Runs the marked examples of a specification through the parser and prints every failure, then the totals.
 *
 *   bun prototype/spec-pilot/check-examples.ts dot prototype/spec-pilot/spec.md
 *   bun prototype/spec-pilot/check-examples.ts json prototype/spec-pilot/section-10.5.1.json-form.md
 *
 * Exits 1 when an example fails and 2 on a wrong call; a malformed example stops the run with its place.
 */
import { readFileSync } from 'node:fs';

import { extractDotExamples } from './dot-form.ts';
import { extractJsonExamples } from './json-form.ts';
import { describeFailure, loadFixtures, runExamples } from './run-examples.ts';

const extractors = { dot: extractDotExamples, json: extractJsonExamples };
const [form, path] = process.argv.slice(2);
if (path === undefined || (form !== 'dot' && form !== 'json')) {
  console.error('usage: check-examples.ts <dot|json> <specification.md>');
  process.exit(2);
}
const examples = extractors[form](readFileSync(path, 'utf8'));
const failures = runExamples(examples, loadFixtures());
for (const failure of failures) console.log(describeFailure(failure));
const failed = new Set(failures.map((failure) => failure.example.id)).size;
console.log(`${examples.length - failed} of ${examples.length} examples passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
