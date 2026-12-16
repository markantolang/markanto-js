/**
 * Where the content of a block stands in the source text.
 *
 * The block phase joins the lines of a paragraph, heading or table cell into one content string, without the
 * container prefixes, indentation and escaped pipes that stood between them in the source. A content map records,
 * for each verbatim stretch of the content, the source offset where it starts, so that the inline phase can give its
 * nodes source ranges (spec §7.3).
 */
export class ContentMap {
  private readonly contentOffsets: number[] = [];
  private readonly sourceOffsets: number[] = [];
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

  /** From `contentOffset` on, the content copies the source from `sourceOffset` on. */
  add(contentOffset: number, sourceOffset: number): void {
    const last = this.contentOffsets.length - 1;
    if (last >= 0 && this.contentOffsets[last] === contentOffset) this.sourceOffsets[last] = sourceOffset;
    else {
      this.contentOffsets.push(contentOffset);
      this.sourceOffsets.push(sourceOffset);
    }
  }

  /** The source offset of the content character at `contentOffset`. */
  sourceAt(contentOffset: number): number {
    let low = 0;
    let high = this.contentOffsets.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.contentOffsets[middle]! <= contentOffset) low = middle;
      else high = middle - 1;
    }
    return this.sourceOffsets[low]! + contentOffset - this.contentOffsets[low]!;
  }

  /**
   * The stretches of content [from, to) that copy the source without a gap, each as its first content offset, its
   * first source offset and its length.
   */
  chunks(from: number, to: number): { contentStart: number; sourceStart: number; length: number }[] {
    const chunks = [];
    let low = 0;
    let high = this.contentOffsets.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.contentOffsets[middle]! <= from) low = middle;
      else high = middle - 1;
    }
    let contentStart = from;
    for (let segment = low; contentStart < to; segment += 1) {
      const segmentEnd = segment + 1 < this.contentOffsets.length ? this.contentOffsets[segment + 1]! : to;
      const chunkEnd = Math.min(segmentEnd, to);
      const sourceStart = this.sourceOffsets[segment]! + contentStart - this.contentOffsets[segment]!;
      chunks.push({ contentStart, sourceStart, length: chunkEnd - contentStart });
      contentStart = chunkEnd;
    }
    return chunks;
  }

  /** The source offset after the content character before `contentOffset`: the end of a range that ends there. */
  sourceAfter(contentOffset: number): number {
    const last = this.sourceAt(contentOffset - 1);
    if (this.content().charCodeAt(contentOffset - 1) !== 0x0a) return last + 1;
    // A line feed of the content stands for the line ending of the source, which may be a CR LF.
    return this.source.charCodeAt(last) === 0x0d && this.source.charCodeAt(last + 1) === 0x0a ? last + 2 : last + 1;
  }
}
