/** The check of a tree that a program built or changed against the conditions of spec §7.2. */

import type { Document, ResourceBudget } from '../ast.ts';
import type { ReadResource } from '../reader/read.ts';
import { limitsOf, resourceFailure } from '../shared/resource.ts';
import { checkConditions, definitionsOf } from './conditions.ts';
import { copyTree, pathOf, type Place, type Problem } from './copy.ts';

export interface ValidateOk {
  readonly status: 'ok';
}

/** Every condition that the tree breaks, at each place. */
export interface ValidateInvalid {
  readonly status: 'invalid';
  readonly problems: readonly Problem[];
}

export type ValidateResult = ValidateOk | ValidateInvalid | ReadResource;

/** A tree that meets the conditions, as the copy that was checked. */
export interface CheckedTree {
  readonly status: 'ok';
  readonly document: Document;
  /** The nodes of the tree, the document first. */
  readonly places: readonly Place[];
}

/** Copy `tree` and check the copy: the faults of its fields come first, then its other faults, each in document order. */
export function checkTree(tree: unknown, budget: ResourceBudget): CheckedTree | ValidateInvalid | ReadResource {
  const limits = limitsOf(budget);
  try {
    const { places, problems } = copyTree(tree, limits);
    const definitions = definitionsOf(places);
    for (const place of places) {
      if (!place.hasSoundFields) continue;
      checkConditions(place, definitions, (condition, path, message) => {
        problems.push({ condition, path: [...pathOf(place), ...path], message });
      });
    }
    if (problems.length > 0) return { status: 'invalid', problems };
    return { status: 'ok', document: places[0]!.node as Document, places };
  } catch (error) {
    return resourceFailure(error);
  }
}

/**
 * Whether `document` meets the conditions of §7.2, as every tree of a reading does. It reads the own enumerable fields
 * of an object and the elements of an array by their index. An error that a getter of the caller throws passes through,
 * but a `RangeError` or an `OutOfMemoryError`, which count as a refusal of the host. Of the `budget`, `maxNodes` bounds
 * the nodes of the tree and `maxFrames` the nesting of its blocks.
 */
export function validate(document: unknown, budget: ResourceBudget = {}): ValidateResult {
  const checked = checkTree(document, budget);
  return checked.status === 'ok' ? { status: 'ok' } : checked;
}
