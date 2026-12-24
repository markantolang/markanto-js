/**
 * One writing (spec chapter 6): put the canonical text of a tree together, read it once, and give it when it reads as
 * the same tree (§7.2).
 */

import type { Document, ResourceBudget } from '../ast.ts';
import { read, type ReadResource } from '../reader/read.ts';
import { resourceFailure } from '../shared/resource.ts';
import { BlockWriter } from './blocks.ts';
import { type Difference, firstDifference } from './first-difference.ts';

export interface FormatOk {
  readonly status: 'ok';
  /** The canonical writing of the document. */
  readonly source: string;
}

/**
 * The tree has no writing that reads back (`writing/differs`): `block` is the first block, in document order, that
 * reads otherwise and none of whose child blocks does, and `path` the indexes that lead to it from the document. The
 * annotations of the reading that gave the tree have the range of `block`.
 */
export interface FormatDiffers extends Difference {
  readonly status: 'differs';
}

export type FormatResult = FormatOk | FormatDiffers | ReadResource;

/**
 * The canonical writing of `document`, which meets the conditions of §7.2, as every tree of a reading does. For any
 * other tree, nothing is promised. The `budget` holds for the reading of the writing, as it does for `parse`.
 */
export function format(document: Document, budget: ResourceBudget = {}): FormatResult {
  try {
    const source = new BlockWriter(document).write();
    const reading = read(source, budget);
    if (reading.status !== 'ok') return reading;
    const difference = firstDifference(document, reading.document);
    return difference === null ? { status: 'ok', source } : { status: 'differs', ...difference };
  } catch (error) {
    return resourceFailure(error);
  }
}
