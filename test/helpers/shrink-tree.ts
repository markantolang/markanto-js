import type { Document } from '../../src/ast.ts';
import { checkShape } from '../../src/validator/shape.ts';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

function* children(node: Record<string, Json>): Generator<Json> {
  if (node['type'] === 'document') return;
  for (const key of ['children', 'alt', 'label', 'items']) {
    const entries = node[key];
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      if (!entry || Array.isArray(entry) || typeof entry !== 'object') continue;
      if (key === 'items' && Array.isArray(entry['children'])) yield* entry['children'];
      else yield entry['block'] ?? entry;
    }
  }
}

/** Drop one wrapper, array entry, optional field or character. */
function* smaller(node: Json, rebuild: (replacement: Json) => Json): Generator<Json> {
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i += 1) yield rebuild([...node.slice(0, i), ...node.slice(i + 1)]);
    for (let i = 0; i < node.length; i += 1) yield* smaller(node[i]!, child => rebuild([...node.slice(0, i), child, ...node.slice(i + 1)]));
  } else if (typeof node === 'string') {
    for (let i = 0; i < node.length; i += 1) yield rebuild(node.slice(0, i) + node.slice(i + 1));
  } else if (node !== null && typeof node === 'object') {
    for (const child of children(node)) yield rebuild(child);
    for (const key of Object.keys(node)) {
      if (key === 'type') continue;
      const { [key]: _removed, ...rest } = node;
      yield rebuild(rest);
      // A quote block gives way to level 1.
      if (key === 'level' && node[key] !== 1) yield rebuild({ ...node, level: 1 });
      yield* smaller(node[key]!, child => rebuild({ ...node, [key]: child }));
    }
  }
}

export function shrink(tree: Document, keeps: (candidate: Document) => boolean): Document {
  let current = tree;
  for (let improved = true; improved;) {
    improved = false;
    for (const candidate of smaller(current as unknown as Json, replacement => replacement)) {
      if (checkShape(candidate).status === 'ok' && keeps(candidate as unknown as Document)) {
        current = candidate as unknown as Document;
        improved = true;
        break;
      }
    }
  }
  return current;
}
