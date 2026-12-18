// The source text of a range of the reader (spec §7.3), for the tests of the independent references. It finds lines
// and columns on its own, apart from the references' reading of lines, so that the two share no fault.
import type { Range } from '../../src/index.ts';

/** The characters of `source` from the start of `range` to its end; a column counts Unicode scalar values (§2.2). */
export function readerSourceText(source: string, range: Range): string {
  const lineStarts = [0];
  for (let at = 0; at < source.length; at += 1) {
    if (source[at] === '\n' || (source[at] === '\r' && source[at + 1] !== '\n')) lineStarts.push(at + 1);
  }
  const offset = ({ line, column }: { line: number; column: number }) => {
    let at = lineStarts[line - 1]!;
    for (let counted = 1; counted < column; counted += 1) at += source.codePointAt(at)! > 0xffff ? 2 : 1;
    return at;
  };
  return source.slice(offset(range.start), offset(range.end));
}
