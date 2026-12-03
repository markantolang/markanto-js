/**
 * Reference ID tooling (spec §6). `adoptDocument` returns a deep clone of the
 * document with a generated `id` on every ID-eligible position that lacks one:
 * document-level blocks, direct container children (recursing through
 * `lined -> fenced` nesting), and footnote definitions — every block type
 * except `commentBlock`.
 *
 * Explicit IDs are never overwritten, so the operation is idempotent. Blocks
 * inside quotes, lists, and Grid cells are never assigned an ID — that is a
 * validator invariant, not a tooling choice. Collision checking stays with the
 * validator; `adoptDocument` only avoids re-emitting an ID that is already
 * present in the input.
 */
import type { AdoptResult, BudgetedAdoptResult, Document, IdGenerator, ResourceBudget } from '../ast.ts';
import { isIdentifier } from '../parser/block-id.ts';
import { checkShape } from './shape.ts';

/**
 * Attempts allowed per position before `createId` is judged non-conforming.
 * `createId` must return values matching the block-ID grammar and must
 * eventually yield one not already present; a generator that violates this is a
 * caller bug and raises a descriptive `Error` (never a silent bad ID).
 */
const MAX_ID_ATTEMPTS = 1_000;

export function adoptDocument(doc: Document, createId: IdGenerator): AdoptResult;
export function adoptDocument(doc: Document, createId: IdGenerator, budget: ResourceBudget): BudgetedAdoptResult;
export function adoptDocument(doc: Document, createId: IdGenerator, budget?: ResourceBudget): AdoptResult | BudgetedAdoptResult {
  if (budget !== undefined) {
    const shape = checkShape(doc, budget);
    if (shape.status !== 'ok') return shape;
  }
  const used = new Set<string>();
  const document = cloneDocument(doc, used);

  let addedIds = 0;
  const assign = (block: { id?: string }): void => {
    if (block.id !== undefined) return;
    let candidate: string | undefined;
    for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt += 1) {
      const next = createId();
      if (!isIdentifier(next)) {
        throw new Error(`adoptDocument: createId returned ${JSON.stringify(next)}, which is not a valid block identifier`);
      }
      if (!used.has(next)) { candidate = next; break; }
    }
    if (candidate === undefined) {
      throw new Error(`adoptDocument: createId did not produce a fresh identifier within ${MAX_ID_ATTEMPTS} attempts`);
    }
    used.add(candidate);
    block.id = candidate;
    addedIds += 1;
  };

  const pending = document.children.slice().reverse();
  while (pending.length > 0) {
    const block = pending.pop()!;
    if (block.type !== 'commentBlock') assign(block);
    if (block.type === 'container') {
      for (let i = block.children.length - 1; i >= 0; i -= 1) {
        const child = block.children[i]!;
        if (child.type !== 'grid') pending.push(child);
      }
    }
  }
  for (const definition of document.footnotes) assign(definition);

  return budget === undefined ? { document, addedIds } : { status: 'ok', document, addedIds };
}

/** Copy the plain-data tree and reserve all existing IDs before drawing the first new one. */
function cloneDocument(doc: Document, used: Set<string>): Document {
  const document = { ...doc };
  const ancestors = new Set<object>();
  // `attrs` and everything below it hold the author's strings: `<m data-id=x>` reserves no block ID.
  const pending: { source: object; copy?: object; attrs?: boolean }[] = [{ source: doc, copy: document }];
  while (pending.length > 0) {
    const { source, copy, attrs = false } = pending.pop()!;
    if (copy === undefined) {
      ancestors.delete(source);
      continue;
    }
    if (ancestors.has(source)) throw new Error('adoptDocument: cyclic document');
    ancestors.add(source);
    pending.push({ source }); // leave this path after copying its children
    const record = copy as Record<string, unknown>;
    for (const [key, value] of Object.entries(record)) {
      if (!attrs && key === 'id' && typeof value === 'string') used.add(value);
      if (value === null || typeof value !== 'object') continue;
      const child = Array.isArray(value) ? value.slice() : { ...value };
      record[key] = child;
      pending.push({ source: value, copy: child, attrs: attrs || key === 'attrs' });
    }
  }
  return document;
}
