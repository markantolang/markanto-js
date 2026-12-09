/**
 * The blocks of a document with the JSON Pointers (RFC 6901) that name them, the coordinate space of an input,
 * and the laws of §7.9 over the ranges of the blocks.
 */
import { isDeepStrictEqual } from 'node:util';

import type { Diagnostic } from '../../src/diagnostics.ts';
import type { AnnotatedRange, ParseResult } from '../../src/parser-contract.ts';

export interface Position { line: number; column: number }
export interface Range { start: Position; end: Position }

/** A block in its tree, with the lists of its parts. */
export interface Place {
  pointer: string;
  /** The node's `type`. An entry of a quote region has none and is a `quoteBlock`. */
  type: string;
  node: object;
  lists: { key: string; parts: Place[] }[];
}

/**
 * The fields that hold the parts of each block, in source order. A block that is not listed holds inline content
 * or none. No field name needs escaping in a pointer.
 */
const partLists: Record<string, readonly string[]> = {
  document: ['children', 'footnotes'], recoveryDocument: ['children', 'footnotes'],
  quoteRegion: ['children'], quoteBlock: ['block'], container: ['children'],
  grid: ['header', 'rows'], gridRow: ['cells'], gridCell: ['children'],
  list: ['items'], listItem: ['children'], table: ['head', 'body'], tableRow: ['cells'],
};

export function blockTree(root: object, pointer = '', type = String((root as Record<string, unknown>)['type'])): Place {
  const partType = type === 'quoteRegion' ? 'quoteBlock' : undefined;
  const lists = (partLists[type] ?? []).flatMap(key => {
    const value: unknown = (root as Record<string, unknown>)[key];
    if (value === undefined) return [];
    const parts = Array.isArray(value)
      ? value.map((part: object, index) => blockTree(part, `${pointer}/${key}/${index}`, partType))
      : [blockTree(value as object, `${pointer}/${key}`, partType)];
    return [{ key, parts }];
  });
  return { pointer, type, node: root, lists };
}

/** A block and every block below it, each before its parts. */
export function blocks(place: Place): Place[] {
  return [place, ...place.lists.flatMap(list => list.parts.flatMap(blocks))];
}

/**
 * The number of scalar values on each line of an input (§7.9): a leading byte order mark is no part of it, and
 * CRLF, CR and LF each end one line. This reader is independent of the parser's, so that the two can disagree.
 */
export function lineLengths(input: string | readonly number[]): number[] {
  const text = typeof input === 'string' ? input : Buffer.from(input).toString('utf8');
  return text.replace(/^\uFEFF/u, '').split(/\r\n|\r|\n/u).map(line => [...line].length);
}

/**
 * Whether a position names a character of the input or the place after the last character of a line. A line and
 * a column are whole numbers counted from 1.
 */
export function insideInput({ line, column }: Position, lengths: readonly number[]): boolean {
  if (!Number.isInteger(line) || !Number.isInteger(column) || column < 1) return false;
  const length = lengths[line - 1];
  return length !== undefined && column <= length + 1;
}

/** Negative when `a` stands before `b`, zero when they are the same position. */
export function comparePositions(a: Position, b: Position): number {
  return a.line - b.line || a.column - b.column;
}

const notAfter = (a: Position, b: Position): boolean => comparePositions(a, b) <= 0;

/** The part of a parser's range that the specification promises: lines and columns without offsets. */
export function lineColumns(range: AnnotatedRange | undefined): Range | undefined {
  return range && {
    start: { line: range.start.line, column: range.start.column },
    end: { line: range.end.line, column: range.end.column },
  };
}

/**
 * The first `syntax` or `semantic` error whose start is no position of the input (§7.9), or null. `lengths` are the
 * line lengths of the input, from `lineLengths`.
 */
export function errorStartFault(diagnostics: readonly Diagnostic[], lengths: readonly number[]): string | null {
  for (const { category, severity, range } of diagnostics) {
    if (severity !== 'error' || (category !== 'syntax' && category !== 'semantic')) continue;
    if (!range) return `${category} error without a start`;
    const { line, column } = range.start;
    if (!insideInput({ line, column }, lengths)) return `${category} error starts at ${line}:${column}, which the input does not have`;
  }
  return null;
}

const show = ({ start, end }: Range): string => `${start.line}:${start.column}-${end.line}:${end.column}`;
const name = (place: Place): string => `${place.type} at ${JSON.stringify(place.pointer)}`;

/**
 * The first breach of the laws of §7.9 in a tree, or null when the tree keeps them. `lengths` are the line lengths
 * of the input, from `lineLengths`. Every block has a range whose two ends are positions of the input and that does
 * not end before it starts. The root covers the coordinate space, from 1:1 to the end of the input. A part lies
 * inside the block that holds it. The parts of a block stand in source order and do not overlap. Two kinds of part
 * only do not overlap: footnote definitions, which the tree lists in the order of §11.7, and the error blocks of a
 * recovery tree, where the one of a duplicate footnote definition follows the other blocks.
 */
export function rangeLawFault(root: Place, rangeOf: (node: object) => Range | undefined, lengths: readonly number[]): string | null {
  const ranges = new Map<Place, Range>();
  for (const place of blocks(root)) {
    const range = rangeOf(place.node);
    if (!range) return `${name(place)} has no range`;
    for (const { line, column } of [range.start, range.end]) {
      if (!insideInput({ line, column }, lengths)) return `${name(place)} ${show(range)} names ${line}:${column}, which the input does not have`;
    }
    if (!notAfter(range.start, range.end)) return `${name(place)} ${show(range)} ends before it starts`;
    ranges.set(place, range);
  }
  const whole = { start: { line: 1, column: 1 }, end: { line: lengths.length, column: lengths.at(-1)! + 1 } };
  if (!isDeepStrictEqual(ranges.get(root), whole)) return `${name(root)} ${show(ranges.get(root)!)} does not cover the input ${show(whole)}`;
  for (const holder of ranges.keys()) {
    const outer = ranges.get(holder)!;
    const parts = holder.lists.flatMap(list => list.parts);
    for (const part of parts) {
      const inner = ranges.get(part)!;
      if (notAfter(outer.start, inner.start) && notAfter(inner.end, outer.end)) continue;
      return `${name(part)} ${show(inner)} outside ${name(holder)} ${show(outer)}`;
    }
    const listed = holder.lists.filter(list => list.key !== 'footnotes').flatMap(list => list.parts)
      .filter(part => part.type !== 'errorBlock');
    const byStart = [...parts].sort((a, b) => comparePositions(ranges.get(a)!.start, ranges.get(b)!.start));
    for (const [sequence, breach] of [[listed, 'starts before the end of'], [byStart, 'overlaps']] as const) {
      for (const [index, part] of sequence.entries()) {
        const previous = sequence[index - 1];
        if (!previous || notAfter(ranges.get(previous)!.end, ranges.get(part)!.start)) continue;
        return `${name(part)} ${show(ranges.get(part)!)} ${breach} ${name(previous)} ${show(ranges.get(previous)!)}`;
      }
    }
  }
  return null;
}

type Ok = Extract<ParseResult, { status: 'ok' }>;

/**
 * The first line `::`, `--` or `==` on the baseline of a fenced container that a paragraph holds (§2.7.7), or
 * null. Such a line is a Grid separator or content of a literal block, whatever inline content stands around it.
 */
export function separatorAsText(result: Ok, source: string): string | null {
  const paragraphs: [number, number][] = [];
  const fenced: [number, number][] = [];
  for (const { node, type } of blocks(blockTree(result.document))) {
    const range = result.annotations.forNode(node)!.range;
    if (type === 'paragraph') paragraphs.push([range.start.offset, range.end.offset]);
    if (type === 'container' && (node as { form?: unknown }).form === 'fenced') fenced.push([range.start.offset, range.end.offset]);
  }
  const inside = (ranges: readonly [number, number][], start: number, end: number): boolean =>
    ranges.some(([from, to]) => from <= start && end <= to);
  let offset = 0;
  for (const line of source.split('\n')) {
    const end = offset + line.length;
    if (/^(?:::|--|==)[ \t]*$/u.test(line) && inside(fenced, offset, end) && inside(paragraphs, offset, end)) {
      return `the line ${JSON.stringify(line)} at ${offset} is paragraph text`;
    }
    offset = end + 1;
  }
  return null;
}
