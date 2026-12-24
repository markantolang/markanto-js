/**
 * The comparison of the tree that was written with the tree that its writing reads as (spec §7.2): the first block, in
 * document order, that differs and none of whose child blocks does. Two trees are equal without ranges and warnings,
 * which are no part of them (§7.3).
 */

import type { Document } from '../ast.ts';
import { type BlockLike, partsOf } from '../reader/walk.ts';

export interface Difference {
  /** The block of the tree that was written. */
  readonly block: BlockLike;
  /**
   * The index of each block on the way from the document to it, among the blocks that its parent holds. The rows of a
   * table count from its head on; the document has the empty path.
   */
  readonly path: readonly number[];
}

/** A block whose child blocks are being compared. */
interface Frame {
  readonly written: BlockLike;
  readonly read: BlockLike;
  readonly children: readonly BlockLike[];
  readonly readChildren: readonly BlockLike[];
  index: number;
}

/** The blocks that a block holds: the items of a list and the rows and cells of a table among them. */
function childBlocks(node: BlockLike): BlockLike[] {
  return partsOf(node).filter((part): part is BlockLike => !Array.isArray(part));
}

function frameOf(written: BlockLike, read: BlockLike): Frame {
  return { written, read, children: childBlocks(written), readChildren: childBlocks(read), index: 0 };
}

export function firstDifference(written: Document, read: Document): Difference | null {
  const stack = [frameOf(written, read)];
  for (;;) {
    const frame = stack[stack.length - 1];
    if (frame === undefined) return null;
    const child = frame.children[frame.index];
    if (child === undefined) {
      if (frame.children.length !== frame.readChildren.length || !haveSameFields(frame.written, frame.read)) {
        return { block: frame.written, path: stack.slice(0, -1).map((outer) => outer.index - 1) };
      }
      stack.pop();
      continue;
    }
    const counterpart = frame.readChildren[frame.index];
    frame.index += 1;
    // The child blocks of a block that is not there, or is another one, have nothing to be compared with.
    if (counterpart?.type !== child.type) return { block: child, path: stack.map((outer) => outer.index - 1) };
    stack.push(frameOf(child, counterpart));
  }
}

/** The fields that hold the child blocks of a block, which are compared for themselves. */
function blockFieldsOf(node: BlockLike): readonly string[] {
  if (node.type === 'table') return ['head', 'body'];
  return childBlocks(node).length > 0 ? ['children'] : [];
}

/** Whether two blocks of one type and with as many child blocks have the same fields, their child blocks aside. */
function haveSameFields(written: BlockLike, read: BlockLike): boolean {
  const blockFields = blockFieldsOf(written);
  const own = (node: BlockLike): object =>
    Object.fromEntries(Object.entries(node).filter(([name]) => !blockFields.includes(name)));
  return areEqual(own(written), own(read));
}

/** The names of the fields that have a value: an absent title and an empty one are the same (§7.1). */
function fieldsOf(value: object): string[] {
  const fields = value as Record<string, unknown>;
  return Object.keys(fields).filter((name) => fields[name] !== undefined && !(name === 'title' && fields[name] === ''));
}

/** Whether two values of the tree are equal; the entries of an `attrs` stand in the same order (§1.4). */
function areEqual(written: unknown, read: unknown): boolean {
  const pairs: { readonly a: unknown; readonly b: unknown; readonly isOrdered: boolean }[] =
    [{ a: written, b: read, isOrdered: false }];
  while (pairs.length > 0) {
    const { a, b, isOrdered } = pairs.pop()!;
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
      if (a !== b) return false;
      continue;
    }
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const names = isOrdered ? Object.keys(a) : fieldsOf(a);
    const others = isOrdered ? Object.keys(b) : fieldsOf(b);
    if (names.length !== others.length) return false;
    if (isOrdered && names.some((name, index) => name !== others[index])) return false;
    const [left, right] = [a, b] as [Record<string, unknown>, Record<string, unknown>];
    for (const name of names) pairs.push({ a: left[name], b: right[name], isOrdered: name === 'attrs' });
  }
  return true;
}
