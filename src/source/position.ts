/**
 * Offset → line/column mapping.
 *
 * Source locations are NOT part of the semantic AST (docs/PORTABILITY.md).
 * A `LineMap` is built over one string and reports positions in that string's
 * code-unit space:
 *
 *  - `offset` is a UTF-16 code-unit offset into that string (the unit a
 *    JavaScript string indexes natively);
 *  - `line` is 1-based;
 *  - `column` is 1-based and counts Unicode scalar values from the line start,
 *    so a non-BMP character advances the column by one, not two.
 *
 * All three fields are mandatory. The *unit* is declared once, away from the
 * point — on `SourceAnnotations.offsetUnit` for the parser sidecar. A Rust port
 * may build its `LineMap` over UTF-8 bytes instead.
 */

/** A resolved position. Every field is mandatory. */
export interface Point {
  readonly line: number;
  readonly column: number;
  readonly offset: number;
}

/** A half-open span: `end` is the first position not covered. */
export interface Span {
  readonly start: Point;
  readonly end: Point;
}

// One scalar-aligned starting point for each fixed-width source interval.
const CHECKPOINT_WIDTH = 64;

export class LineMap {
  private readonly text: string;
  /** `lineStarts[n]` is the code-unit offset where 1-based line `n + 1` begins. */
  private readonly lineStarts: readonly number[];
  private readonly checkpoints: Point[] = [];

  constructor(text: string) {
    this.text = text;
    const starts = [0];
    let column = 1;
    let previous = -1;
    for (let offset = 0; offset <= text.length; offset += 1) {
      const code = text.charCodeAt(offset);
      const lowHalf = code >= 0xdc00 && code <= 0xdfff && previous >= 0xd800 && previous <= 0xdbff;
      if (offset % CHECKPOINT_WIDTH === 0) {
        // Both offsets inside and after a surrogate pair have a defined public column.
        const back = lowHalf ? 1 : 0;
        this.checkpoints.push({ offset: offset - back, line: starts.length, column: column - back });
      }
      if (code === 0x0a || (code === 0x0d && text.charCodeAt(offset + 1) !== 0x0a)) {
        starts.push(offset + 1);
        column = 1;
      } else if (!lowHalf) column += 1;
      previous = code;
    }
    this.lineStarts = starts;
  }

  /** Number of line starts; a trailing newline opens a further (empty) line. */
  get lineCount(): number {
    return this.lineStarts.length;
  }

  /** Code-unit offset at which 1-based `line` starts, or `-1` if out of range. */
  lineStart(line: number): number {
    if (line < 1 || line > this.lineStarts.length) return -1;
    return this.lineStarts[line - 1] ?? -1;
  }

  pointAt(offset: number): Point {
    const clamped = Math.max(0, Math.min(offset, this.text.length));
    // A CRLF stands whole where its CR stands (§7.9): the offset of its LF has the line and the column of the CR.
    const insideCrlf = this.text.charCodeAt(clamped) === 0x0a && this.text.charCodeAt(clamped - 1) === 0x0d;
    const counted = insideCrlf ? clamped - 1 : clamped;
    const checkpoint = this.checkpoints[Math.floor(counted / CHECKPOINT_WIDTH)] ?? this.checkpoints[0]!;
    let line = checkpoint.line;
    while (line < this.lineStarts.length && this.lineStarts[line]! <= counted) line += 1;
    const sameLine = line === checkpoint.line;
    const from = sameLine ? checkpoint.offset : this.lineStarts[line - 1]!;
    const column = (sameLine ? checkpoint.column : 1) + codePointCount(this.text, from, counted);
    return { line, column, offset: clamped };
  }

  spanAt(start: number, end: number): Span {
    return { start: this.pointAt(start), end: this.pointAt(end) };
  }
}

/** Count Unicode scalar values in `text` over the code-unit range [from, to). */
export function codePointCount(text: string, from: number, to: number): number {
  let count = 0;
  let i = from;
  while (i < to) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < to) {
      const low = text.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        i += 2;
        count += 1;
        continue;
      }
    }
    i += 1;
    count += 1;
  }
  return count;
}
