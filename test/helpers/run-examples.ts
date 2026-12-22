/**
 * Runs an example of the specification (spec §1.4) with its checks of the tree and the warnings. Its outcome, the
 * canonical writing, waits for the writer of a later build.
 */

import { isDeepStrictEqual } from 'node:util';

import { parse } from '../../src/index.ts';
import { orderedAttrs, type SpecExample } from './spec-examples.ts';

/** The checks of one example that fail. */
export function runExample(example: SpecExample): string[] {
  const location = `${example.id} (section ${example.section}, lines ${example.firstLine}-${example.lastLine})`;
  const result = parse(example.source);
  if (result.status !== 'ok') return [`${location}: the reading gives ${result.status}: ${result.message}`];

  const failures: string[] = [];
  const check = (name: string, actual: unknown, expected: unknown) => {
    if (isDeepStrictEqual(actual, expected)) return;
    failures.push(`${location}: ${name}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
  };
  check('tree', orderedAttrs(result.document), orderedAttrs(example.tree));
  check('warnings', result.warnings.map((warning) => warning.code).sort(), [...example.warnings].sort());
  return failures;
}
