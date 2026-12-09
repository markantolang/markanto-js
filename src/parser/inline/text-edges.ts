import type { Inline, Text } from '../../ast.ts';
import type { InlineWork } from './work.ts';
import type { InlineText } from './text.ts';
import { isAsciiBlankCode, isUnicodeWhitespace } from './unicode.ts';

export const BLANK_BEFORE_REFERENCE = 'space or tab written as a character reference before a footnote reference — remove the character reference';

/**
 * Whether `node` is a footnote reference directly after a Text that ends in a space or tab. A reader discards such
 * whitespace of the source (§11.7), so no surface writes this sequence and it is not a valid semantic AST.
 */
export function blankBeforeReference(before: Inline | undefined, node: Inline | undefined): boolean {
  return node?.type === 'footnoteReference' && before?.type === 'text'
    && isAsciiBlankCode(before.value.charCodeAt(before.value.length - 1));
}

export function skipLeadingWhitespace(text: string, start: number, end: number, work: InlineWork): number {
  let cursor = start;
  while (cursor < end && isUnicodeWhitespace(text.charCodeAt(cursor))) cursor += 1;
  work.step(cursor - start);
  return cursor;
}

export function trimTrailingWhitespace(text: InlineText, start: number, end: number, work: InlineWork): number {
  let cursor = end;
  while (cursor > start && isUnicodeWhitespace(text.charCodeAt(cursor - 1))) cursor -= 1;
  work.step(end - cursor);
  return cursor;
}

/** Keep the annotation of the contributing source run when decoded Text loses padding (§7.7). */
export function trimText(node: Text, edge: 'start' | 'end' | 'both', work: InlineWork): void {
  const value = node.value;
  const start = edge !== 'end' ? skipLeadingWhitespace(value, 0, value.length, work) : 0;
  const end = edge !== 'start' ? trimTrailingWhitespace(value, start, value.length, work) : value.length;
  if (start !== 0 || end !== value.length) {
    work.step(end - start);
    node.value = value.slice(start, end);
  }
}

export function stripTextEdges(nodes: Inline[], work: InlineWork): number {
  const before = nodes.length;
  const first = nodes[0];
  const last = nodes.at(-1);
  if (first?.type === 'text') {
    trimText(first, first === last ? 'both' : 'start', work);
    if (!first.value) { work.step(nodes.length); nodes.shift(); }
  }
  if (last !== first && last?.type === 'text') {
    trimText(last, 'end', work);
    if (!last.value) nodes.pop();
  }
  return before - nodes.length;
}
