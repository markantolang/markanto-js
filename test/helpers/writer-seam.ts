/**
 * The seam of the writer (`blockWriter` in `src/formatter/write.ts`): while `run` executes, the writing of a
 * chosen block fails in one of the three ways in which a spelling can fail. The real writer fails so only through
 * faults that later versions repair; the seam keeps each path reachable.
 */
import type { DocumentBlock } from '../../src/ast.ts';
import { blockWriter, leafLines, type BlockLines } from '../../src/formatter/write.ts';

/** A carrier collision that normal parsing accepts but the writer cannot spell, in prose or in a table. */
export const carrierCollision = '*^</i>^*<i>x</i>';
export const unwritableTable = [`| ${carrierCollision} |`, '| --- |'] as const;

/**
 * What becomes of a block in place of its writing:
 *  - `refused`: the writer gives up at the block, as for a value without a spelling;
 *  - `written`: the block is written as this text, with the prefixes of its place. Text that does not parse makes
 *    the candidate unreadable; text that parses to something else makes it read as another tree.
 */
export type WritingFault = 'refused' | { readonly written: string };

function* refuse(): BlockLines {
  return false;
}

export function withWritingFaults<T>(faultOf: (block: DocumentBlock) => WritingFault | undefined, run: () => T): T {
  const expand = blockWriter.expand;
  blockWriter.expand = (plan, task, documentStart, work) => {
    const fault = faultOf(task.block);
    if (fault === undefined) return expand(plan, task, documentStart, work);
    return fault === 'refused' ? refuse() : leafLines(fault.written, task.first, task.rest);
  };
  try {
    return run();
  } finally {
    blockWriter.expand = expand;
  }
}

/** The text of a paragraph that holds one Text node, and of no other block. */
export function paragraphText(block: DocumentBlock): string | undefined {
  const only = block.type === 'paragraph' && block.children.length === 1 ? block.children[0] : undefined;
  return only?.type === 'text' ? only.value : undefined;
}
