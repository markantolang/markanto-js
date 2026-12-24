/**
 * Runs an example of the specification (spec §1.4): its tree, its warnings and its outcome, the canonical writing of
 * its tree.
 */

import { isDeepStrictEqual } from 'node:util';

import type { Document } from '../../src/ast.ts';
import { format, parse } from '../../src/index.ts';
import { orderedAttrs, type SpecExample } from './spec-examples.ts';

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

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

  if (example.outcome === 'canonical') {
    check('writing', writingOf(result.document), decoder.decode(example.source));
    return failures;
  }
  const lines = decoder.decode(example.outcome);
  check('writing', writingOf(result.document), lines);
  // §1.4: the written lines read as the same tree and are their own writing.
  const again = parse(example.outcome);
  if (again.status !== 'ok') return [...failures, `${location}: the written lines give ${again.status}: ${again.message}`];
  check('tree of the written lines', orderedAttrs(again.document), orderedAttrs(example.tree));
  check('writing of the written lines', writingOf(again.document), lines);
  return failures;
}

/** The canonical writing, or the result that is none. */
function writingOf(document: Document): unknown {
  const result = format(document);
  return result.status === 'ok' ? result.source : result;
}
