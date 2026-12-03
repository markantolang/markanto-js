import type { LineCursor, PhysicalLine } from '../source/index.ts';
import { trimAsciiBlankEnd } from './block-id.ts';
import { InlineTables } from './inline/boundaries.ts';
import { skipLeadingWhitespace, trimTrailingWhitespace } from './inline/text-edges.ts';
import type { InlineWork } from './inline/work.ts';
import type { LineStart } from './line-start.ts';

export interface LineSpan { readonly text: string; readonly start: number; readonly end: number }
export interface CellSpan { readonly start: number; readonly end: number }
export interface RowCells {
  readonly pipes: readonly number[];
  readonly spans: readonly CellSpan[];
}

/** One logical line. Resources and paragraphs read scopes of the same inline tables. */
export class LineFacts {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly inlineStart: number;
  readonly inlineEnd: number;
  readonly work: InlineWork;
  readonly tables: InlineTables;
  row?: RowCells | null;

  constructor(text: string, start: number, end: number, work: InlineWork, tables?: InlineTables) {
    this.text = text;
    this.start = start;
    this.end = trimAsciiBlankEnd(text, start, end);
    work.step(end - this.end);
    this.inlineStart = skipLeadingWhitespace(text, start, this.end, work);
    this.inlineEnd = trimTrailingWhitespace(text, this.inlineStart, this.end, work);
    this.work = work;
    this.tables = tables ?? new InlineTables(text, start, end, work);
  }
}

export type TakeLine = () => LineFacts;
export type StartOf = (line: PhysicalLine, next: PhysicalLine | null, position: 'first' | 'continuation') => LineStart;

/** Take up the current line after any outer prefixes have been removed. Consecutive
 * text lines share tables until a line that is not text to the classifier, or a prefix, intervenes.
 * In a fenced body the tables reach across the Grid's separators, and each cell reads its part of them. */
export function takeLine(lines: LineCursor, text: string, work: InlineWork, startOf: StartOf, range?: InlineTables): LineFacts {
  const line = lines.current!;
  if (!range || line.start < range.start || line.contentEnd > range.end) {
    // A body row can look like a structural opener. If it declines the line,
    // the opener reads only that line on this baseline (e.g. a heading).
    if (lines.hasPrefix || startOf(line, lines.peek(1), 'first').kind !== 'text') return new LineFacts(text, line.start, line.contentEnd, work);
    let last = line;
    for (let ahead = 1; ; ahead += 1) {
      work.step();
      const next = lines.peek(ahead);
      if (next === null || next.start !== last.end) break;
      // A Grid separator can be content of a code span that this range's tables find (§2.7.7).
      const start = startOf(next, lines.peek(ahead + 1), 'continuation');
      if (start.kind !== 'text' && !(start.kind === 'boundary' && start.separator !== undefined)) break;
      last = next;
    }
    range = new InlineTables(text, line.start, last.contentEnd, work);
  }
  return new LineFacts(text, line.start, line.contentEnd, work, range);
}
