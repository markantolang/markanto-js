import type { InlineText } from './inline/text.ts';
import type { DocumentBlock } from '../ast.ts';
import type { InlineWork } from './inline/work.ts';
import { isIdentifierChar } from '../source/index.ts';

export interface SameLineIdResult {
  readonly bodyEnd: number;
  readonly id?: string;
  readonly error?: string;
}

export function isIdentifier(value: string): boolean {
  if (value.length === 0) return false;
  for (let index = 0; index < value.length; index += 1) {
    if (!isIdentifierChar(value.charCodeAt(index))) return false;
  }
  return true;
}

/** Headings and thematic breaks carry their ID on the marker line. Comments have no ID slot. */
export function attachStandaloneId(block: DocumentBlock, id: string | undefined): boolean {
  if (id === undefined || block.type === 'heading' || block.type === 'horizontalRule' || block.type === 'commentBlock') return false;
  block.id = id;
  return true;
}

/** A same-line ID commits at the last such introducer when the trimmed line ends in a brace. */
export function headingSuffixAt(text: InlineText, space: number, end: number): boolean {
  return text.charCodeAt(end - 1) === 0x7d && space + 2 < end && text.startsWith(' {#', space);
}

/** Split the committed trailing ` {#...}` envelope from a single-line block. */
export function splitSameLineId(text: string, start: number, end: number, work?: InlineWork): SameLineIdResult {
  const trimmedEnd = trimAsciiBlankEnd(text, start, end);
  work?.step(end - trimmedEnd);
  if (trimmedEnd <= start || text.charCodeAt(trimmedEnd - 1) !== 0x7d) {
    return { bodyEnd: trimmedEnd };
  }
  work?.step(trimmedEnd - start);
  let suffixStart = -1;
  for (let index = start; index + 2 < trimmedEnd; index += 1) {
    if (headingSuffixAt(text, index, trimmedEnd)) {
      suffixStart = index;
    }
  }
  if (suffixStart < 0) return { bodyEnd: trimmedEnd };
  const suffix = text.slice(suffixStart + 1, trimmedEnd);
  const id = suffix.slice(2, -1);
  if (!isIdentifier(id)) {
    return { bodyEnd: suffixStart, error: 'invalid block id suffix' };
  }
  return { bodyEnd: suffixStart, id };
}

export function parseStandaloneSuffix(text: string, start = 0, limit = text.length, work?: InlineWork):
  | { readonly kind: 'not-suffix' }
  | { readonly kind: 'valid'; readonly id: string }
  | { readonly kind: 'invalid' } {
  if (text.charCodeAt(start) !== 0x7b) return { kind: 'not-suffix' };
  const end = trimAsciiBlankEnd(text, start, limit);
  work?.step(limit - end);
  if (text.charCodeAt(end - 1) !== 0x7d) return { kind: 'not-suffix' };
  if (text.charCodeAt(start + 1) === 0x23) {
    work?.step(end - start);
    const id = text.slice(start + 2, end - 1);
    return isIdentifier(id) ? { kind: 'valid', id } : { kind: 'invalid' };
  }
  return { kind: 'invalid' };
}

export function trimAsciiBlankEnd(text: string, start: number, end: number): number {
  let index = end;
  while (index > start) {
    const code = text.charCodeAt(index - 1);
    if (code !== 0x20 && code !== 0x09) break;
    index -= 1;
  }
  return index;
}
