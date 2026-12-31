import type { Span } from './reading.ts';

/**
 * Where the content of a block stands in the source text.
 *
 * The block phase joins the lines of a paragraph, heading or table cell into one content string, without the
 * container prefixes and indentation that stood between them in the source. A content map records, for each verbatim
 * stretch of the content, the source offset where it starts, so that the inline phase can give its nodes source
 * ranges (spec §7.3). A stretch may instead be one character that stands for a longer stretch of the source: the `|`
 * of a table cell's `\|`, whose backslash the content leaves out.
 */
export class ContentMap {
  private readonly contentOffsets: number[] = [];
  private readonly sourceOffsets: number[] = [];
  /** For each stretch, where the source of its one character ends when it stands for a longer stretch, or -1. */
  private readonly replacedEnds: number[] = [];
  private readonly source: string;
  private readonly content: () => string;

  /**
   * @param source the decoded text the offsets refer to
   * @param content the block's content string, which the block phase may still be extending
   */
  constructor(source: string, content: () => string) {
    this.source = source;
    this.content = content;
  }

  /** From `contentOffset` on, the content copies the source from `sourceOffset` on. Stretches come in content order. */
  add(contentOffset: number, sourceOffset: number): void {
    this.addStretch(contentOffset, sourceOffset, -1);
  }

  /**
   * The content character at `contentOffset` stands for the source [sourceStart, sourceEnd), which it does not copy.
   * The character after it starts a stretch of its own.
   */
  addReplaced(contentOffset: number, sourceStart: number, sourceEnd: number): void {
    this.addStretch(contentOffset, sourceStart, sourceEnd);
  }

  private addStretch(contentOffset: number, sourceOffset: number, replacedEnd: number): void {
    this.contentOffsets.push(contentOffset);
    this.sourceOffsets.push(sourceOffset);
    this.replacedEnds.push(replacedEnd);
  }

  /** The index of the stretch that holds the content character at `contentOffset`. */
  private stretchAt(contentOffset: number): number {
    let low = 0;
    let high = this.contentOffsets.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.contentOffsets[middle]! <= contentOffset) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  /** The source offset of the content character at `contentOffset`. */
  sourceAt(contentOffset: number): number {
    const stretch = this.stretchAt(contentOffset);
    return this.sourceOffsets[stretch]! + contentOffset - this.contentOffsets[stretch]!;
  }

  /**
   * The stretches of content [from, to) that stand for the source without a gap, each as its source and its length in
   * the content; a stretch that copies the source is `verbatim`.
   */
  chunks(from: number, to: number): { sourceStart: number; sourceEnd: number; length: number; verbatim: boolean }[] {
    const chunks = [];
    let contentStart = from;
    for (let stretch = this.stretchAt(from); contentStart < to; stretch += 1) {
      const stretchEnd = stretch + 1 < this.contentOffsets.length ? this.contentOffsets[stretch + 1]! : to;
      const chunkEnd = Math.min(stretchEnd, to);
      const sourceStart = this.sourceOffsets[stretch]! + contentStart - this.contentOffsets[stretch]!;
      const replacedEnd = this.replacedEnds[stretch]!;
      const length = chunkEnd - contentStart;
      chunks.push(replacedEnd < 0
        ? { sourceStart, sourceEnd: sourceStart + length, length, verbatim: true }
        : { sourceStart, sourceEnd: replacedEnd, length, verbatim: false });
      contentStart = chunkEnd;
    }
    return chunks;
  }

  /** The source offset after the content character before `contentOffset`: the end of a range that ends there. */
  sourceAfter(contentOffset: number): number {
    const replacedEnd = this.replacedEnds[this.stretchAt(contentOffset - 1)]!;
    if (replacedEnd >= 0) return replacedEnd;
    const last = this.sourceAt(contentOffset - 1);
    if (this.content().charCodeAt(contentOffset - 1) !== 0x0a) return last + 1;
    // A line feed of the content stands for the line ending of the source, which may be a CR LF.
    return this.source.charCodeAt(last) === 0x0d && this.source.charCodeAt(last + 1) === 0x0a ? last + 2 : last + 1;
  }

  /** The source of content [from, to), with what the content leaves out between its lines; empty for no character. */
  spanOf(from: number, to: number): Span {
    const start = this.sourceAt(from);
    return { start, end: to > from ? this.sourceAfter(to) : start };
  }
}
