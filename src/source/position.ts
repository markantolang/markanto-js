/**
 * Offset in the text to a position in the source: line, column (spec §2.2) and the index in the source string.
 *
 * Positions are not part of the tree (§7.3). A `LineMap` is built over one text and maps a UTF-16 code-unit offset,
 * the unit a JavaScript string indexes, to a position:
 *
 *  - `line` is 1 plus the number of line endings before it;
 *  - `column` is 1 plus the number of characters between the start of its line and it, counting Unicode scalar
 *    values, so a non-BMP character advances the column by one, not two.
 *
 * A line ending is a line feed, a carriage return not followed by a line feed, or a carriage return and a following
 * line feed. A Rust port may build its map over UTF-8 bytes instead.
 */

/** A place in the source: a line and a column, both 1-based, and the index of the same place. */
export interface Position {
  readonly line: number;
  readonly column: number;
  /**
   * The index in the source string, in UTF-16 code units; a byte order mark at its start counts 1. For a source of
   * bytes, the index in what `new TextDecoder().decode(bytes)` gives, which leaves the mark out.
   */
  readonly offset: number;
}

/** A source range (§7.3): `end` is the position after the last character. */
export interface Range {
  readonly start: Position;
  readonly end: Position;
}

interface Checkpoint {
  /** The offset in the text, not yet in the source. */
  readonly offset: number;
  readonly line: number;
  readonly column: number;
}

// One scalar-aligned starting point for each fixed-width source interval.
const CHECKPOINT_WIDTH = 64;

interface LineIndex {
  /** `lineStarts[n]` is the code-unit offset where 1-based line `n + 1` begins. */
  readonly lineStarts: readonly number[];
  readonly checkpoints: readonly Checkpoint[];
}

/** The lines and columns of a text. The first question builds the index, since most readings are asked for none. */
export class LineMap {
  private readonly text: string;
  /** The index in the source string where the text starts: 1 after a byte order mark. */
  private readonly textStart: number;
  private builtIndex: LineIndex | undefined;

  constructor(text: string, textStart: number) {
    this.text = text;
    this.textStart = textStart;
  }

  private index(): LineIndex {
    return this.builtIndex ??= this.buildIndex();
  }

  private buildIndex(): LineIndex {
    const { text } = this;
    const checkpoints: Checkpoint[] = [];
    const starts = [0];
    let column = 1;
    let previous = -1;
    for (let offset = 0; offset <= text.length; offset += 1) {
      const code = text.charCodeAt(offset);
      const lowHalf = code >= 0xdc00 && code <= 0xdfff && previous >= 0xd800 && previous <= 0xdbff;
      if (offset % CHECKPOINT_WIDTH === 0) {
        // Both offsets inside and after a surrogate pair have a defined column.
        const back = lowHalf ? 1 : 0;
        checkpoints.push({ offset: offset - back, line: starts.length, column: column - back });
      }
      if (code === 0x0a || (code === 0x0d && text.charCodeAt(offset + 1) !== 0x0a)) {
        starts.push(offset + 1);
        column = 1;
      } else if (!lowHalf) column += 1;
      previous = code;
    }
    return { lineStarts: starts, checkpoints };
  }

  /** Number of line starts; a trailing line ending opens a further (empty) line. */
  get lineCount(): number {
    return this.index().lineStarts.length;
  }

  /** Code-unit offset at which 1-based `line` starts, or `-1` if out of range. */
  lineStart(line: number): number {
    return this.index().lineStarts[line - 1] ?? -1;
  }

  positionAt(offset: number): Position {
    const clamped = Math.max(0, Math.min(offset, this.text.length));
    // A CRLF stands whole where its CR stands: the offset of its LF has the position of the CR.
    const insideCrlf = this.text.charCodeAt(clamped) === 0x0a && this.text.charCodeAt(clamped - 1) === 0x0d;
    const counted = insideCrlf ? clamped - 1 : clamped;
    const { lineStarts, checkpoints } = this.index();
    const checkpoint = checkpoints[Math.floor(counted / CHECKPOINT_WIDTH)] ?? checkpoints[0]!;
    let line = checkpoint.line;
    while (line < lineStarts.length && lineStarts[line]! <= counted) line += 1;
    const sameLine = line === checkpoint.line;
    const from = sameLine ? checkpoint.offset : lineStarts[line - 1]!;
    const column = (sameLine ? checkpoint.column : 1) + codePointCount(this.text, from, counted);
    return { line, column, offset: this.textStart + counted };
  }

  rangeAt(start: number, end: number): Range {
    return { start: this.positionAt(start), end: this.positionAt(end) };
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
