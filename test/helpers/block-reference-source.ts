/** Source coordinates shared by the block references (spec §2, CommonMark §2.2). */
export interface Line {
  readonly number: number;
  readonly text: string;
  readonly start: number;
  /** Tabs expanded to the next four-column stop for block indentation. */
  readonly columns: string;
  /** Original string index of each expanded column, including end of line. */
  readonly indices: readonly number[];
}

export const plainText = /^[A-Za-z0-9 .éÉΩ字]*$/u;
export const orderedListMarker = /^[0-9]{1,9}[.)](?:[ \t]|$)/u;
export const horizontal = /^[ \t]*$/u;
export const trimEnd = (text: string) => text.replace(/[ \t]+$/u, '');
export const trimStart = (text: string) => text.replace(/^[ \t]+/u, '');

export class OutsideDomain extends Error {
  constructor(line: Line) {
    super(`line ${line.number} is outside the domain: ${JSON.stringify(line.text)}`);
  }
}

export function sourceLines(source: string): Line[] {
  const lines: Line[] = [];
  for (const match of source.matchAll(/([^\r\n]*)(\r\n|\r|\n|$)/gu)) {
    if (match[0] === '') break;
    const text = match[1]!;
    let columns = '';
    const indices: number[] = [];
    for (let index = 0; index < text.length; index += 1) {
      const width = text[index] === '\t' ? 4 - columns.length % 4 : 1;
      columns += text[index] === '\t' ? ' '.repeat(width) : text[index];
      for (let space = 0; space < width; space += 1) indices.push(index);
    }
    indices.push(text.length);
    lines.push({ number: lines.length + 1, start: match.index, text, columns, indices });
  }
  return lines;
}

/** First non-space column, or end of line. */
export function contentColumn(line: Line, column = 0): number {
  while (line.columns[column] === ' ') column += 1;
  return column;
}

export interface SourceText {
  readonly first: number;
  readonly last: number;
  readonly text: string;
}

export function sourceText(source: string, first: Line, start: number, last: Line, end: number): SourceText {
  return { first: first.number, last: last.number, text: source.slice(first.start + start, last.start + end) };
}

export interface WarningLine {
  readonly code: string;
  readonly first: number;
  readonly last: number;
}

export function warningLine(code: string, first: number, last = first): WarningLine {
  return { code, first, last };
}

export function warningOrder(a: WarningLine, b: WarningLine): number {
  return a.first - b.first || a.last - b.last || (a.code < b.code ? -1 : Number(a.code > b.code));
}

export type Witness = (name: string) => void;

export const identifier = /^[A-Za-z0-9_-]+$/u;
// Include malformed IDs made from the generated text, nested openers and lined header fields.
const idBrace = /\{#(?:[A-Za-z0-9 .éÉΩ字_\-\t#=]|\{#)*\}$/u;

export function wholeId(text: string): string | undefined {
  const brace = idBrace.exec(trimEnd(text));
  return brace?.index === 0 ? brace[0].slice(2, -1) : undefined;
}

export function trailingId(text: string): { id: string; before: string } | undefined {
  // Work from the last opener: two braces can share their closing character (§3.1).
  for (let start = text.lastIndexOf('{#'); start >= 0; start = start === 0 ? -1 : text.lastIndexOf('{#', start - 1)) {
    if (start === 0 || !horizontal.test(text[start - 1]!)) continue;
    const id = wholeId(text.slice(start));
    if (id !== undefined) return { id, before: trimEnd(text.slice(0, start)) };
  }
  return undefined;
}

type InlineId =
  | { kind: 'whole'; id: string }
  | { kind: 'trailing'; id: string; before: string }
  | { kind: 'unattached' };

/** §3.1 steps 4–7, on the last line of inline content after its indentation has been removed. */
export function inlineId(text: string, hasEarlierLine: boolean): InlineId | undefined {
  const whole = wholeId(text);
  if (whole !== undefined && hasEarlierLine) return { kind: 'whole', id: whole };
  const trailing = trailingId(text);
  if (trailing !== undefined) return { kind: 'trailing', ...trailing };
  if (whole !== undefined) return { kind: 'unattached' };
  return undefined;
}

/** The one-line subset of CommonMark §4.7 used in block reference sources. */
export const linkDefinition = /^\[[A-Za-z0-9]+\]: +\/[A-Za-z0-9.]+ *$/u;
