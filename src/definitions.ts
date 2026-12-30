/** Which definition of a tree a label binds to (spec §3.4). */

import type { Definition, Document, FootnoteDefinition } from './ast.ts';
import { normalizeLabel } from './reader/common.ts';
import { blocksInOrder } from './reader/walk.ts';

/** The definitions of one kind that bind, by the key of their label: of those with one key, the first that is added. */
export class Bindings<T> {
  private readonly byKey = new Map<string, T>();

  /** Add the next definition in document order. */
  add(label: string, definition: T): void {
    const key = normalizeLabel(label);
    if (!this.byKey.has(key)) this.byKey.set(key, definition);
  }

  get(label: string): T | undefined {
    return this.byKey.get(normalizeLabel(label));
  }
}

/** The definitions of a tree that bind (spec §3.4), by label as written. */
export interface Definitions {
  link(label: string): Definition | undefined;
  footnote(label: string): FootnoteDefinition | undefined;
}

/**
 * The definitions of `document` that bind, as the nodes of the tree itself, as they stand at the call. It takes a tree
 * that meets the conditions of spec §7.2, as every tree of a reading does, and promises nothing for any other.
 */
export function definitions(document: Document): Definitions {
  const links = new Bindings<Definition>();
  const footnotes = new Bindings<FootnoteDefinition>();
  for (const block of blocksInOrder(document)) {
    if (block.type === 'definition') links.add(block.label, block);
    else if (block.type === 'footnoteDefinition') footnotes.add(block.label, block);
  }
  return { link: (label) => links.get(label), footnote: (label) => footnotes.get(label) };
}
