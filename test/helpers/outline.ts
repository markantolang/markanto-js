/**
 * A reading written as lines, for tests that state ranges: each node in tree order as its name, its `value` or `url`
 * when it has one, and its range as `line:column-line:column`, indented 2 spaces per level.
 */

import type { Node } from '../../src/ast.ts';
import { parse, type ParseOk } from '../../src/index.ts';
import type { Range } from '../../src/source/position.ts';

export function showRange({ start, end }: Range): string {
  return `${start.line}:${start.column}-${end.line}:${end.column}`;
}

export function outline(source: string | Uint8Array): string[] {
  const result = parse(source);
  if (result.status !== 'ok') throw new Error(`the reading gives ${result.status}`);
  return outlineOf(result);
}

export function outlineOf({ document, annotations }: ParseOk): string[] {
  const lines: string[] = [];
  const stack: { node: Node; depth: number }[] = [{ node: document, depth: 0 }];
  while (stack.length > 0) {
    const { node, depth } = stack.pop()!;
    const fields = node as unknown as Record<string, unknown>;
    const range = annotations.forNode(node);
    if (range === undefined) throw new Error(`a ${node.type} without a range`);
    const detail = typeof fields['value'] === 'string' ? ` ${JSON.stringify(fields['value'])}` :
      typeof fields['url'] === 'string' ? ` ${fields['url']}` : '';
    lines.push(`${'  '.repeat(depth)}${node.type}${detail} ${showRange(range)}`);
    // The nodes of every field, in the order of the source: a term before its details, an attribution after the
    // blocks of its quote.
    const children: Node[] = [];
    if (node.type === 'table') children.push(node.head, ...node.body);
    if (node.type === 'image') children.push(...node.alt);
    if (node.type === 'definitionItem') children.push(...node.term);
    if (Array.isArray(fields['children'])) children.push(...(fields['children'] as Node[]));
    if (node.type === 'blockQuote' && node.attribution !== undefined) children.push(...node.attribution);
    for (let index = children.length - 1; index >= 0; index -= 1) stack.push({ node: children[index]!, depth: depth + 1 });
  }
  return lines;
}
