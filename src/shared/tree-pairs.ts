/**
 * The comparison of two semantic values, one pair at a time. `semanticDocumentEquals` states the rules; this module
 * holds them once, for that function and for the search for the first difference.
 */

/** Two values that stand at the same place of two trees, with the field of the object that holds them. */
export interface Pair {
  readonly a: unknown;
  readonly b: unknown;
  readonly key?: string;
}

export type PairOutcome = 'same' | 'different' | 'frame budget';

/**
 * Compare one pair without its parts, and leave the pairs of its parts on `pending`: the entries of an array in
 * their order, the fields of an object in the order of its keys.
 */
export function comparePair({ a, b, key: field }: Pair, pending: Pair[], maxFrames: number): PairOutcome {
  if (a === b) return 'same';

  const ta = typeof a;
  const tb = typeof b;
  if (ta !== tb) return 'different';

  if (a === null || b === null || ta !== 'object') {
    // primitive: string | number | boolean | undefined | bigint | symbol
    return Object.is(a, b) ? 'same' : 'different';
  }

  const aArray = Array.isArray(a);
  const bArray = Array.isArray(b);
  if (aArray !== bArray) return 'different';

  if (aArray) {
    const arrA = a as readonly unknown[];
    const arrB = b as readonly unknown[];
    if (arrA.length !== arrB.length) return 'different';
    if (pending.length + arrA.length > maxFrames) return 'frame budget';
    for (let i = 0; i < arrA.length; i += 1) {
      pending.push({ a: arrA[i], b: arrB[i] });
    }
    return 'same';
  }

  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = semanticKeys(objA, field === 'dataAttrs');
  const keysB = semanticKeys(objB, field === 'dataAttrs');
  if (keysA.length !== keysB.length) return 'different';
  if (pending.length + keysA.length > maxFrames) return 'frame budget';

  // A pair that differs leaves nothing on `pending`.
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(objB, key)) return 'different';
  }
  for (const key of keysA) {
    pending.push({ a: objA[key], b: objB[key], key });
  }
  return 'same';
}

function semanticKeys(obj: Record<string, unknown>, plainMap: boolean): string[] {
  // A `range` sibling of a string `type` is node-level source-location metadata
  // (docs/INVARIANTS.md), never semantic. In a plain map — e.g. `dataAttrs`
  // carrying `data-range` — `range` is an ordinary compared value.
  const isNode = !plainMap && typeof obj['type'] === 'string';
  const keys: string[] = [];
  for (const key of Object.keys(obj)) {
    if (isNode && key === 'range') continue;
    if (obj[key] === undefined) continue;
    keys.push(key);
  }
  return keys;
}

/**
 * The fields that hold the parts of a node, in the order in which the parts stand in a source: a Grid's header
 * before its rows, a quote's records before its attribution, the blocks of a document before its footnote
 * definitions, as it is written. Every other field holds a value of the node itself, which comes before its parts.
 */
export const PART_FIELDS: readonly string[] = [
  'alt', 'label', 'children', 'block', 'items', 'head', 'body', 'header', 'rows', 'cells', 'attribution', 'caption', 'footnotes',
];

/**
 * The holder at the first difference between two trees in source order, or null when they are equal. A holder is
 * `left` or an object below it that `isHolder` accepts, and the one at a difference is the nearest at or around the
 * value that differs. The order of an object's properties does not move the answer. Both trees are bounded by
 * their makers, so the search has no budget: `count` takes one step for each pair it compares.
 */
export function firstDifference(left: object, right: object, isHolder: (node: object) => boolean,
  count: () => void): object | null {
  const pending: Pair[] = [{ a: left, b: right }];
  // The holder around each pending pair.
  const around: object[] = [left];
  const parts: Pair[] = [];
  while (pending.length > 0) {
    count();
    const pair = pending.pop()!;
    const outer = around.pop()!;
    const { a } = pair;
    // An attribute map holds the author's strings: its `type` makes it no node.
    const holder = typeof a === 'object' && a !== null && pair.key !== 'dataAttrs' && isHolder(a) ? a : outer;
    parts.length = 0;
    if (comparePair(pair, parts, Infinity) === 'different') return holder;
    // The entries of an array are in source order. A node has a handful of fields, in any order.
    if (!Array.isArray(a)) parts.sort((first, second) => sourceRank(first.key) - sourceRank(second.key));
    // A stack gives back the last entry first.
    for (let index = parts.length - 1; index >= 0; index -= 1) {
      pending.push(parts[index]!);
      around.push(holder);
    }
  }
  return null;
}

function sourceRank(field: string | undefined): number {
  return field === undefined ? -1 : PART_FIELDS.indexOf(field);
}
