/**
 * Semantic AST equality.
 *
 * Compares two semantic ASTs by their semantic fields only. It:
 *
 *  - ignores a `range` key only on an AST node (an object with a string `type`
 *    discriminator), where it is tooling source-location metadata; a `range`
 *    key inside a plain map such as `dataAttrs` (i.e. a `data-range` attribute)
 *    stays a compared semantic value;
 *  - ignores keys whose value is `undefined`, so an omitted optional and an
 *    explicit `undefined` compare equal (relevant under exactOptionalPropertyTypes);
 *  - is order-sensitive for arrays — `Document.footnotes` and every `children`
 *    list are already in canonical order in a valid AST (docs/INVARIANTS.md);
 *  - uses an explicit work stack, never call-stack recursion, so deeply nested
 *    list/quote structures cannot overflow (docs/INVARIANTS.md, "Lists");
 *  - returns an operational `resource` result if the traversal exceeds its
 *    budget, never `equal: false` on that basis.
 *
 * It assumes both inputs are already valid, normalised semantic ASTs. It does
 * not coalesce Text nodes, reorder footnotes, or otherwise repair input — that
 * is the validator's and formatter's job.
 *
 * Structural only: no per-node-type logic, so it ports directly and stays
 * correct as the AST grows.
 */

import type { Document, ResourceBudget, SemanticEqualityResult } from './ast.ts';
import { diagnostic, type Diagnostic } from './diagnostics.ts';
import { comparePair, type Pair } from './shared/tree-pairs.ts';

const DEFAULT_MAX_FRAMES = 200_000;
const DEFAULT_MAX_NODES = 20_000_000;

export function semanticDocumentEquals(
  left: Document,
  right: Document,
  budget?: ResourceBudget,
): SemanticEqualityResult {
  const maxFrames = budget?.maxFrames ?? DEFAULT_MAX_FRAMES;
  const maxNodes = budget?.maxNodes ?? DEFAULT_MAX_NODES;

  const stack: Pair[] = [{ a: left, b: right }];
  let visited = 0;

  while (stack.length > 0) {
    if (stack.length > maxFrames) {
      return { status: 'resource', diagnostics: [resourceDiagnostic('frame budget')] };
    }

    const pair = stack.pop()!;
    visited += 1;
    if (visited > maxNodes) {
      return { status: 'resource', diagnostics: [resourceDiagnostic('node budget')] };
    }

    const outcome = comparePair(pair, stack, maxFrames);
    if (outcome === 'different') return { status: 'ok', equal: false };
    if (outcome === 'frame budget') return { status: 'resource', diagnostics: [resourceDiagnostic(outcome)] };
  }

  return { status: 'ok', equal: true };
}

function resourceDiagnostic(which: string): Diagnostic {
  return diagnostic('resource', 'error', {
    message: `semantic equality traversal exceeded its ${which}`,
  });
}
