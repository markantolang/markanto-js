/** Grid code-span lookahead (§2.7.7). */
import type { InlineTables } from './boundaries.ts';
import { OpenBrackets, bracketAt, wrapperExtent } from './brackets.ts';
import { tokenAt } from './lexemes.ts';
import { characterClass, codePointBefore } from './unicode.ts';

interface WrapperScope { end: number; after: number; brackets: OpenBrackets }

/**
 * Walks a paragraph's lines as the bracket pass walks a sequence, with the same step, and enters a wrapper only when
 * its content could carry code onto the next line.
 */
export class GridCodeSpans {
  private readonly scopes: WrapperScope[] = [];
  private readonly brackets = new OpenBrackets();
  private readonly tables: InlineTables;
  private cursor: number;
  /** The end of the last closing run that the inline sequence is known to reach. */
  private confirmed = 0;

  constructor(tables: InlineTables) {
    this.tables = tables;
    this.cursor = tables.start;
  }

  /**
   * Whether a code span opened on the scanned lines holds the line at `start`. The range's tables can find a
   * closing run beyond the end of the paragraph's inline sequence, so `runsOnTo` must confirm that the sequence
   * reaches the end of that run (§2.7.7, step 2). A later line inside the same span needs no second answer.
   */
  crosses(start: number, runsOnTo: (close: number) => boolean): boolean {
    if (this.cursor <= start) return false;
    if (this.cursor > this.confirmed && !runsOnTo(this.cursor)) return false;
    this.confirmed = this.cursor;
    return true;
  }

  scanLine(start: number, end: number): void {
    const { tables, scopes } = this;
    const { text, work } = tables;
    let cursor = Math.max(start, this.cursor);
    while (cursor < end) {
      work.step();
      const scope = scopes.at(-1);
      if (scope && cursor === scope.end) {
        scopes.pop();
        cursor = scope.after;
        continue;
      }
      const limit = scope?.end ?? tables.end;
      const brackets = scope?.brackets ?? this.brackets;
      const open = brackets.any;
      const bracket = bracketAt(tables, brackets, cursor, limit);
      if (bracket >= 0) {
        cursor = bracket;
        continue;
      }
      const code = text.charCodeAt(cursor);
      const word = code === 0x68 && characterClass(codePointBefore(text, cursor, start)) === 'W';
      const token = word ? null : tokenAt(tables, cursor, code === 0x60 ? limit : Math.min(limit, end), open);
      const wrapper = token && wrapperExtent(tables, token, limit);
      if (wrapper && wrapper.after > end) {
        scopes.push({ end: wrapper.end, after: wrapper.after, brackets: new OpenBrackets() });
        cursor = wrapper.body;
      } else {
        cursor = wrapper?.after ?? Math.max(cursor + 1, token?.end ?? 0);
      }
    }
    this.cursor = cursor;
  }
}
