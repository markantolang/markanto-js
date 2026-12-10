import type { Document } from '../ast.ts';

/** Where a node of a checked tree stands in the tree that was parsed. */
export interface Place {
  /** The block that holds the faults of the node (§7.9, “Where an error starts”). */
  readonly owner: object;
  /** The nearest node at or around it that `hasRange` accepts, or the document. */
  readonly ranged: object;
}

/**
 * The place of each of the `wanted` nodes of `tree`. `parsed` is `tree` itself, or the tree of which `tree` is a
 * copy with the same fields and entries: the node at the same place of `parsed` then stands for each node of `tree`.
 *
 * A block that stands in the document, in a container or in a Grid cell holds its own faults, and so does a footnote
 * definition. Every other object belongs to the nearest such block around it: a list holds the faults of its items,
 * a quote region those of its records and its attribution, a table those of its rows and cells, a container those of
 * the rows and cells of its Grid, and each block those of its inline content. The document holds its own.
 *
 * `count` takes one step for each entry of a field that the search inspects.
 */
export function placesOf(wanted: ReadonlySet<object>, tree: Document, parsed: Document,
  hasRange: (node: object) => boolean, count: () => void): Map<object, Place> {
  const places = new Map<object, Place>();
  const pending: Array<Place & { readonly node: object; readonly twin: object }> =
    [{ node: tree, twin: parsed, owner: parsed, ranged: parsed }];
  while (pending.length > 0 && places.size < wanted.size) {
    const { node, twin, owner, ranged } = pending.pop()!;
    if (wanted.has(node)) places.set(node, { owner, ranged });
    const type = (node as { type?: unknown }).type;
    const holdsBlocks = type === 'document' || type === 'container' || type === 'gridCell';
    for (const [field, value] of Object.entries(node)) {
      const twinValue: unknown = (twin as Record<string, unknown>)[field];
      const parts: readonly unknown[] = Array.isArray(value) ? value : [value];
      const twins: readonly unknown[] = Array.isArray(twinValue) ? twinValue : [twinValue];
      for (const [index, part] of parts.entries()) {
        count();
        const twinPart = twins[index];
        if (part === null || typeof part !== 'object' || twinPart === null || typeof twinPart !== 'object') continue;
        const standsThere = holdsBlocks && (field === 'children' || field === 'footnotes') && (part as { type?: unknown }).type !== 'grid';
        pending.push({ node: part, twin: twinPart, owner: standsThere ? twinPart : owner, ranged: hasRange(twinPart) ? twinPart : ranged });
      }
    }
  }
  return places;
}
