/** Physical and prefix-stripped lines share the offsets of one normalized source. */
export interface PhysicalLine {
  /** First non-space offset, when already scanned while matching an outer prefix. */
  readonly indentEnd?: number;
  /** 1-based line number. */
  readonly number: number;
  /** Code-unit offset of the first character of the line. */
  readonly start: number;
  /** Code-unit offset just past the line content, before any terminator. */
  readonly contentEnd: number;
  /** Code-unit offset just past the line terminator (== next line `start`). */
  readonly end: number;
  /** True when the line was terminated by an LF (false only for a final line without one). */
  readonly terminated: boolean;
}

/** A logical line in a constructed surface, using the same offsets as a source line. */
export function wholeLine(value: string, start = 0, number = 1, terminated = false): PhysicalLine {
  const contentEnd = start + value.length;
  return { number, start, contentEnd, end: contentEnd + Number(terminated), terminated };
}

type Literal = 'comment' | 'fence';
type PrefixMatch = PrefixedLine | { kind: 'error'; line: null; error: string } | null;

/** A logical line and the prefix to match on its successor. Previewing a prefix has no effect on consumption. */
export interface PrefixedLine {
  kind: 'line';
  line: PhysicalLine;
  /** Spaces removed from a blank successor. Repeated blanks leave the prefix in the same state. */
  blankIndent: number;
  following: (line: PhysicalLine, literal?: Literal) => PrefixMatch;
}

/** Cursors over half-open ranges of one line table. Once an owning frame consumes a
 * prefix, only its child reads that line again, at the new logical start. */
export class LineCursor {
  private index: number;
  private readonly limit: number;
  private readonly text: string;
  private readonly lines: PhysicalLine[];
  // Outer to inner. The second stack caches one logical line of lookahead at each open prefix.
  private prefixes: PrefixMatch[] = [];
  private preview: PrefixMatch[] = [];

  constructor(text: string, lines: PhysicalLine[], start: number, end: number) {
    this.text = text;
    this.lines = lines;
    this.index = start;
    this.limit = end;
  }

  region(first: number, last: number): LineCursor {
    return new LineCursor(this.text, this.lines, first - 1, last);
  }

  strip(line: PhysicalLine, start: number): void {
    this.lines[line.number - 1] = { number: line.number, start, contentEnd: line.contentEnd, end: line.end, terminated: line.terminated };
  }

  enterPrefix(first: PrefixedLine): void {
    this.prefixes.push(first);
  }

  /** An ill-formed prefix stops the child at the offending physical line. Its owner reports the fault. */
  leavePrefix(): string | undefined {
    const match = this.prefixes.pop();
    if (this.preview.length > this.prefixes.length) this.preview.pop();
    return match?.kind === 'error' ? match.error : undefined;
  }

  private following(literal?: Literal): PhysicalLine | null {
    const depth = this.prefixes.length;
    const physical = this.index + 1 < this.limit ? this.lines[this.index + 1]! : null;
    if (literal && this.preview.length === depth && depth > 0) this.preview.pop();
    while (this.preview.length < depth) {
      const level = this.preview.length;
      const parent = level === 0 ? physical : this.preview[level - 1]?.line;
      const prefix = this.prefixes[level];
      this.preview.push(parent && prefix?.kind === 'line' ? prefix.following(parent, level === depth - 1 ? literal : undefined) : null);
    }
    return depth === 0 ? physical : this.preview[depth - 1]?.line ?? null;
  }

  /** Once a blank has matched all open prefixes, the remaining blanks only lose their indentation.
   * A long blank run inside deep items costs its own length plus one visit to the open prefixes. */
  takeBlankLines(literal?: { kind: Literal; parts: string[] }): PhysicalLine {
    let last = this.current!;
    if (literal) literal.parts.push(this.contentOf(last));
    let strip = 0;
    if (literal) {
      for (const prefix of this.prefixes) if (prefix?.kind === 'line') strip += prefix.blankIndent;
    }
    while (this.index + 1 < this.limit) {
      const line = this.lines[this.index + 1]!;
      if (!this.isWhitespaceOnly(line)) break;
      let start = line.start;
      if (literal) {
        while (start < line.contentEnd && start - line.start < strip && this.text.charCodeAt(start) === 32) start += 1;
        literal.parts.push(this.text.slice(start, line.contentEnd));
      }
      this.index += 1;
      last = line;
    }
    this.preview.length = 0;
    this.advance(literal?.kind);
    return last;
  }

  lineAt(number: number): PhysicalLine | null {
    return this.lines[number - 1] ?? null;
  }

  get lineCount(): number {
    return this.lines.length;
  }

  get hasPrefix(): boolean { return this.prefixes.length > 0; }

  get atEnd(): boolean {
    return this.prefixes.length ? !this.prefixes.at(-1)?.line : this.index >= this.limit;
  }

  /** The line the reader is positioned on, or `null` at end. */
  get current(): PhysicalLine | null {
    if (this.prefixes.length) return this.prefixes.at(-1)?.line ?? null;
    return this.index < this.limit ? this.lines[this.index]! : null;
  }

  /**
   * Bounded lookahead: the line `ahead` (a non-negative integer) positions on,
   * without advancing. `ahead` of 0 is the current line. Negative lookahead is
   * rejected rather than silently reaching already-consumed lines.
   */
  peek(ahead = 1): PhysicalLine | null {
    if (!Number.isInteger(ahead) || ahead < 0) {
      throw new RangeError(`LineReader.peek: ahead must be a non-negative integer, got ${ahead}`);
    }
    if (this.prefixes.length && ahead > 0) {
      // A structural prefix breaks a contiguous text range. Only the grammar's single-line preview is needed.
      if (ahead !== 1) throw new RangeError('prefixed lookahead exceeds one logical line');
      return this.following();
    }
    if (ahead === 0) return this.current;
    return this.index + ahead < this.limit ? this.lines[this.index + ahead]! : null;
  }

  /** Advance past `current`; returns the line advanced over, or `null` at end. */
  advance(literal?: Literal): PhysicalLine | null {
    const line = this.current;
    if (line !== null) {
      if (this.prefixes.length) {
        this.following(literal);
        const consumed = this.prefixes;
        this.prefixes = this.preview;
        this.preview = consumed;
        this.preview.length = 0;
      }
      this.index += 1;
    }
    return line;
  }

  /** Line content without its terminator. Allocates. */
  contentOf(line: PhysicalLine): string {
    return this.text.slice(line.start, line.contentEnd);
  }

  /** True when the line has no content before its terminator. */
  isBlank(line: PhysicalLine): boolean {
    return line.contentEnd === line.start;
  }

  /** True when the line is empty or only ASCII spaces/tabs. */
  isWhitespaceOnly(line: PhysicalLine): boolean {
    for (let i = line.start; i < line.contentEnd; i += 1) {
      const code = this.text.charCodeAt(i);
      if (code !== 0x20 && code !== 0x09) return false;
    }
    return true;
  }
}

export class LineReader extends LineCursor {
  constructor(text: string) {
    const lines: PhysicalLine[] = [];
    let start = 0;
    let number = 1;
    for (let i = 0; i < text.length; i += 1) {
      if (text.charCodeAt(i) === 0x0a) {
        lines.push({ number, start, contentEnd: i, end: i + 1, terminated: true });
        start = i + 1;
        number += 1;
      }
    }
    if (start < text.length) {
      lines.push({ number, start, contentEnd: text.length, end: text.length, terminated: false });
    }
    super(text, lines, 0, lines.length);
  }
}
