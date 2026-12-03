/**
 * The text the inline reader reads: what a source string and a run that the formatter is still writing share.
 * The formatter writes a run from its end, so the text after a position is final while that position is decided;
 * the reader's recognisers read both through these methods, and the writer asks them about what it has written.
 */
export interface InlineText {
  readonly length: number;
  charCodeAt(index: number): number;
  codePointAt(index: number): number | undefined;
  startsWith(value: string, position?: number): boolean;
  slice(start?: number, end?: number): string;
}
