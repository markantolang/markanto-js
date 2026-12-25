/**
 * One writing (spec chapter 6): check a caller's tree (§7.2), put its canonical text together, read it once, and give it
 * when it reads as the same tree.
 */

import type { Document, ResourceBudget } from '../ast.ts';
import { read, type ReadResource } from '../reader/read.ts';
import type { BlockLike } from '../reader/walk.ts';
import { resourceFailure } from '../shared/resource.ts';
import { checkTree, type ValidateInvalid } from '../validator/validate.ts';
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

export type WriteResult = FormatOk | FormatDiffers | ReadResource;

export type FormatResult = WriteResult | ValidateInvalid;

/**
 * The canonical writing of `document`, or every condition of §7.2 that it breaks. What is written is the copy that was
 * checked, so that a tree that changes while it is read is written as it was checked. The `budget` holds for the check
 * of the tree, as it does for `validate`, and for the reading of the writing, as it does for `parse`.
 */
export function format(document: Document, budget: ResourceBudget = {}): FormatResult {
  const checked = checkTree(document, budget);
  if (checked.status !== 'ok') return checked;
  const written = writeTree(checked.document, budget);
  if (written.status !== 'differs') return written;
  const { source } = checked.places.find(({ node }) => node === written.block)!;
  return { ...written, block: source as BlockLike };
}

/** The canonical writing of a tree that meets the conditions of §7.2, as every tree of a reading does. */
export function writeTree(document: Document, budget: ResourceBudget): WriteResult {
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
