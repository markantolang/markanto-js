/**
 * Two laws of an `ok` parse about where a block ends, read from the source annotations.
 */
import type { ParseResult } from '../../src/parser-contract.ts';

type Ok = Extract<ParseResult, { status: 'ok' }>;
type Node = Record<string, unknown>;

const blockLists = ['children', 'items', 'rows', 'header', 'cells', 'head', 'body', 'alt'];
const inlineTypes = new Set(['text', 'softBreak', 'hardBreak']);

/** Visit every annotated node below `node` with its range and the type and range of the node that holds it. */
function walk(result: Ok, node: Node, from: number, to: number, owner: string,
  visit: (child: Node, start: number, end: number, owner: string, from: number, to: number, previousEnd: number) => void): void {
  for (const key of blockLists) {
    const value = node[key];
    const list = Array.isArray(value) ? value as Node[] : value !== null && typeof value === 'object' ? [value as Node] : [];
    let previousEnd = from;
    for (const entry of list) {
      // A quote's children are entries of a level and a block, annotated as the entry.
      const child = (entry['block'] ?? entry) as Node;
      if (typeof child['type'] !== 'string' || inlineTypes.has(child['type'])) continue;
      const range = result.annotations.forNode(entry['block'] ? entry : child)?.range;
      if (!range) continue;
      visit(child, range.start.offset, range.end.offset, owner, from, to, previousEnd);
      previousEnd = range.end.offset;
      walk(result, child, range.start.offset, range.end.offset, child['type'], visit);
    }
  }
}

/**
 * The first block whose source range leaves the range of the block, cell, row, item or container that holds it, or
 * that overlaps the block before it; null when there is none. A reader that runs past the end of its container,
 * or a container that ends before its content does, breaks this.
 */
export function blockOutsideParent(result: Ok, length: number): string | null {
  let fault: string | null = null;
  walk(result, result.document as unknown as Node, 0, length, 'document', (child, start, end, owner, from, to, previousEnd) => {
    if (fault !== null) return;
    if (start < from || end > to) fault = `${String(child['type'])} [${start},${end}] outside its ${owner} [${from},${to}]`;
    else if (start < previousEnd) fault = `${String(child['type'])} [${start},${end}] overlaps the block before it in ${owner}`;
  });
  return fault;
}

/**
 * The first line `::`, `--` or `==` on the baseline of a fenced container that a paragraph holds outside inline
 * code (§2.7.7), or null. Such a line is a Grid separator, or content of a literal or of a code span.
 */
export function separatorAsText(result: Ok, source: string): string | null {
  const paragraphs: [number, number][] = [];
  const code: [number, number][] = [];
  const fenced: [number, number][] = [];
  walk(result, result.document as unknown as Node, 0, source.length, 'document', (child, start, end) => {
    if (child['type'] === 'paragraph') paragraphs.push([start, end]);
    if (child['type'] === 'inlineCode') code.push([start, end]);
    if (child['type'] === 'container' && child['form'] === 'fenced') fenced.push([start, end]);
  });
  const inside = (ranges: readonly [number, number][], start: number, end: number): boolean =>
    ranges.some(([from, to]) => from <= start && end <= to);
  let offset = 0;
  for (const line of source.split('\n')) {
    const end = offset + line.length;
    if (/^(?:::|--|==)[ \t]*$/u.test(line) && inside(fenced, offset, end) && inside(paragraphs, offset, end) && !inside(code, offset, end)) {
      return `the line ${JSON.stringify(line)} at ${offset} is paragraph text`;
    }
    offset = end + 1;
  }
  return null;
}
