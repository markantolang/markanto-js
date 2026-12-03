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

  constructor(tables: InlineTables) {
    this.tables = tables;
    this.cursor = tables.start;
  }

  crosses(start: number): boolean { return this.cursor > start; }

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
