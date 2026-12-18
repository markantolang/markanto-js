/**
 * What the independent references of build 2a share: the lines of a source, indentation with tabs, the alphabet of
 * their text, the source text of a span, and the refusal of a line outside a reference's domain. It shares no code
 * with src/; each reference reads its own constructs. Its regular expressions, as the references', are RE2-compatible.
 */

/** A line of a source: its characters without its line ending, and the offset in the source where it starts. */
export interface SourceLine {
  readonly text: string;
  readonly start: number;
}

/** The lines of a source: a line ending is LF, CR LF, or CR not followed by LF (spec §2, CommonMark §2.1). */
export function sourceLines(source: string): SourceLine[] {
  const lines: SourceLine[] = [];
  let start = 0;
  for (let at = 0; at <= source.length; at += 1) {
    if (at < source.length && source[at] !== '\n' && source[at] !== '\r') continue;
    lines.push({ text: source.slice(start, at), start });
    if (source[at] === '\r' && source[at + 1] === '\n') at += 1;
    start = at + 1;
  }
  return lines;
}

/**
 * The source text from character `fromIndex` of line `fromLine` to character `toIndex` of line `toLine`, lines
 * counted from 1: line endings and container markers between them included.
 */
export function sourceText(
  source: string,
  lines: readonly SourceLine[],
  [fromLine, fromIndex]: readonly [number, number],
  [toLine, toIndex]: readonly [number, number],
): string {
  return source.slice(lines[fromLine - 1]!.start + fromIndex, lines[toLine - 1]!.start + toIndex);
}

/** The error by which a reference refuses a line outside its domain, `what` naming what the line holds. */
export function outsideDomain(number: number, line: string, what: string): Error {
  return new Error(`line ${number} ${what}, outside the domain: ${JSON.stringify(line)}`);
}

/**
 * Text of the alphabet the references share: letters (ASCII and `Ü`, `é`, `ß`, `日`), digits, spaces, tabs and `.`;
 * but not the start of an ordered list item, digits and `.` before a space, a tab or the end (CommonMark §5.2). Of
 * inline syntax it forms only extended autolinks (`www.a.co`, GFM §6.9), which leave a span's source text as it is.
 * Each reference adds the syntax of its own procedure where its steps name it.
 */
export function isPlainText(text: string): boolean {
  return /^[A-Za-zÜéß日0-9 \t.]*$/u.test(text) && !/^[ \t]*[0-9]+\.(?:[ \t]|$)/u.test(text);
}

/** A blank line holds nothing but spaces and tabs (CommonMark §4.9). */
export function isBlank(text: string): boolean {
  return /^[ \t]*$/u.test(text);
}

/** `text` without the spaces and tabs at its end. */
export function trimEnd(text: string): string {
  return text.replace(/[ \t]+$/u, '');
}

/** The number of spaces at `position` of `line`. */
export function spacesAt(line: string, position: number): number {
  let count = 0;
  while (line[position + count] === ' ') count += 1;
  return count;
}

/**
 * `line` with the spaces and tabs from `position` on written as spaces, a tab up to the next column that is a
 * multiple of 4 (CommonMark §2.2). The characters before `position` are container markers and spaces, so that
 * `position` is a column. What follows the spaces and tabs keeps its place at the end of the line, so that a content
 * found in the result is the same characters at the end of the source line.
 */
export function expandTabs(line: string, position: number): string {
  let end = position;
  let spaces = '';
  while (line[end] === ' ' || line[end] === '\t') {
    spaces += line[end] === ' ' ? ' ' : ' '.repeat(4 - ((position + spaces.length) % 4));
    end += 1;
  }
  return line.slice(0, position) + spaces + line.slice(end);
}
