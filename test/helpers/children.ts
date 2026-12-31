/** The nodes that a node holds, read from the fields of spec §7.1 apart from the walk of the reader. */

import type { Node } from '../../src/ast.ts';
import type { ParseOk } from '../../src/index.ts';

// In the order of the source: a term before its details, an attribution and a caption last. A `label` that is a string
// holds no nodes.
const nodeFields = ['head', 'body', 'term', 'alt', 'label', 'children', 'attribution', 'caption'];

export function childrenOf(node: Node): Node[] {
  const fields = node as unknown as Record<string, unknown>;
  return nodeFields.flatMap((name) => {
    const value = fields[name];
    if (Array.isArray(value)) return value as Node[];
    return typeof value === 'object' ? [value as Node] : [];
  });
}

/** Every node of a tree, in the order of the source, a node before those it holds. */
export function nodesOf(root: Node): Node[] {
  const nodes: Node[] = [];
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop()!;
    nodes.push(node);
    // One by one: the children can be more than a call takes arguments.
    for (const child of childrenOf(node).reverse()) stack.push(child);
  }
  return nodes;
}

/** Ask a reading for every range that it finds on demand: those of its nodes, their destinations and their attributes. */
export function askForRanges({ document, annotations }: Pick<ParseOk, 'document' | 'annotations'>): void {
  for (const node of nodesOf(document)) {
    annotations.forNode(node);
    annotations.forUrl(node);
    if ('attrs' in node && node.attrs !== undefined) {
      for (const name of Object.keys(node.attrs)) annotations.forAttribute(node, name);
    }
  }
}
