/**
 * Runs an example of the specification (spec §1.4) with its three checks: the tree, the warnings and the outcome.
 *
 * A check this build does not reach is pending: it names the build that reaches it (`own` for Markanto's own
 * constructs, `writer` for canonical writing) and the section it waits for. A pending check must fail, so that the
 * pending set stays closed: one that passes is reported until its entry goes.
 */

import { isDeepStrictEqual } from 'node:util';

import { parse } from '../../src/index.ts';
import type { SpecExample } from './spec-examples.ts';

export type Check = 'tree' | 'warnings' | 'outcome';

export interface Pending {
  readonly build: 'own' | 'writer';
  readonly section: string;
}

export type PendingChecks = Partial<Readonly<Record<Check, Pending>>>;

/** The outcome check waits for the writer of a later build, for every example. */
export function outcomePending(example: SpecExample): Pending {
  return { build: 'writer', section: example.section };
}

/** The failures of one example: each check that fails without a pending entry, and each pending one that passes. */
export function runExample(example: SpecExample, pending: PendingChecks): string[] {
  const location = `${example.id} (section ${example.section}, lines ${example.firstLine}-${example.lastLine})`;
  const result = parse(example.source);
  if (result.status !== 'ok') return [`${location}: the reading gives ${result.status}: ${result.message}`];

  const outcomes: Record<Check, { pass: boolean; detail: string }> = {
    tree: {
      // A JSON round trip leaves out absent optional fields, as the tree lines of §1.4 do.
      pass: isDeepStrictEqual(JSON.parse(JSON.stringify(result.document)), example.tree),
      detail: `expected ${JSON.stringify(example.tree)}\n  actual   ${JSON.stringify(result.document)}`,
    },
    warnings: {
      pass: isDeepStrictEqual(result.warnings.map((warning) => warning.code).sort(), [...example.warnings].sort()),
      detail: `expected ${JSON.stringify(example.warnings)}\n  actual   ${JSON.stringify(result.warnings.map((w) => w.code))}`,
    },
    // No writer in this build: the outcome is never reached.
    outcome: { pass: false, detail: 'no writer' },
  };

  const failures: string[] = [];
  for (const check of ['tree', 'warnings', 'outcome'] as const) {
    const waiting = check === 'outcome' ? outcomePending(example) : pending[check];
    const { pass, detail } = outcomes[check];
    if (waiting === undefined && !pass) failures.push(`${location}: ${check}\n  ${detail}`);
    if (waiting !== undefined && pass) {
      failures.push(`${location}: the ${check} check passes; remove its pending ${waiting.build} entry`);
    }
  }
  return failures;
}
