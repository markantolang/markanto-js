/**
 * The comparison of two semantic values, one pair at a time. `semanticDocumentEquals` states the rules; this module
 * holds them once, for that function and for the search for the first difference.
 */

/** Two values that stand at the same place of two trees. */
export interface Pair {
  readonly a: unknown;
  readonly b: unknown;
  readonly dataAttrs?: boolean;
}

export type PairOutcome = 'same' | 'different' | 'frame budget';

/**
 * Compare one pair without its parts, and leave the pairs of its parts on `pending`: the entries of an array in
 * their order, the fields of an object in the order of its keys.
 */
export function comparePair({ a, b, dataAttrs }: Pair, pending: Pair[], maxFrames: number): PairOutcome {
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
  const keysA = semanticKeys(objA, dataAttrs);
  const keysB = semanticKeys(objB, dataAttrs);
  if (keysA.length !== keysB.length) return 'different';
  if (pending.length + keysA.length > maxFrames) return 'frame budget';

  // A pair that differs leaves nothing on `pending`.
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(objB, key)) return 'different';
  }
  for (const key of keysA) {
    pending.push({ a: objA[key], b: objB[key], dataAttrs: key === 'dataAttrs' });
  }
  return 'same';
}

function semanticKeys(obj: Record<string, unknown>, dataAttrs = false): string[] {
  // A `range` sibling of a string `type` is node-level source-location metadata
  // (docs/INVARIANTS.md), never semantic. In a plain map — e.g. `dataAttrs`
  // carrying `data-range` — `range` is an ordinary compared value.
  const isNode = !dataAttrs && typeof obj['type'] === 'string';
  const keys: string[] = [];
  for (const key of Object.keys(obj)) {
    if (isNode && key === 'range') continue;
    if (obj[key] === undefined) continue;
    keys.push(key);
  }
  return keys;
}

/**
 * The object of `left` at the first difference between two trees in document order, or null when they are equal:
 * the object whose own value differs, and for a sequence of another length the object that holds it. Both trees
 * are bounded by their makers, so the search has no budget and no result but these.
 */
export function firstDifference(left: object, right: object): object | null {
  const pending: Pair[] = [{ a: left, b: right }];
  // The object of `left` around each pending pair.
  const around: object[] = [left];
  // A stack takes the last part first, so the last difference it meets is the first in document order.
  let first: object | null = null;
  while (pending.length > 0) {
    const pair = pending.pop()!;
    const outer = around.pop()!;
    const { a } = pair;
    const holder = typeof a === 'object' && a !== null && !Array.isArray(a) ? a : outer;
    if (comparePair(pair, pending, Infinity) === 'different') first = holder;
    while (around.length < pending.length) around.push(holder);
  }
  return first;
}
