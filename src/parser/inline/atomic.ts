/** Atomic row tokens (§12.3) share the inline reader's run tables and lexical recognizers. */
import type { InlineTables } from './boundaries.ts';
import { at, atomic, escapable, bareUrlEnd, urlSchemeLength, footnoteEnd, bracketAutolink, emphasisTag, startsInlineMath } from './tokens.ts';
import { characterClass, codePointBefore } from './unicode.ts';
import { parseMOpen } from '../resources.ts';
import { scanEntity } from './entities.ts';

interface Carrier { body: number; end: number; after: number }

/** The same label and wrapper extents as the inline reader. Their syntax is opaque;
 * their bodies own inline content in a new scope. */
function carrierAt(tables: InlineTables, start: number, end: number): Carrier | null {
  const { text } = tables;
  if (text[start] === '[' || at(text, start, end, '![')) {
    const body = start + (text[start] === '[' ? 1 : 2);
    const after = tables.groupEnd(body, end);
    return after < 0 ? null : { body, end: tables.labelEnd(body), after };
  }
  if (text[start] !== '<') return null;
  const tag = emphasisTag(text, start, end);
  const open = tag ? null : parseMOpen(text, start, end, tables.work);
  if (!tag && open?.status !== 'ok') return null;
  const body = open?.status === 'ok' ? open.end : start + tag!.length;
  const close = tables.wrapperEnd(tag ?? '<m', body);
  return close < body || close + 4 > end || tag && close === body ? null : { body, end: close, after: close + 4 };
}

/** Exclusive end of an atomic row token (§12.3), or its starting position. */
export function atomicTokenEnd(tables: InlineTables, start: number, end: number, precededByWord: boolean): number {
  const { text } = tables;
  if (text[start] === '`') {
    const span = tables.codeSpan(start, end);
    return span ? span.close + span.length : start;
  }
  if (at(text, start, end, '[^')) {
    const note = footnoteEnd(text, start, end, tables.work);
    if (note > 0) return note;
  }
  return carrierAt(tables, start, end)?.after ?? leafEnd(tables, start, end, precededByWord);
}

function leafEnd(tables: InlineTables, start: number, end: number, precededByWord: boolean): number {
  const { text, work } = tables;
  const code = text.charCodeAt(start);
  if (startsInlineMath(text, start, end)) {
    const close = tables.mathClose(start + 2);
    return close > start + 2 && close + 2 <= end ? close + 2 : start;
  }
  if (code === 0x3c) {
    const close = tables.angleClose(start);
    return close > start && close < end && bracketAutolink(text, start, close, work) ? close + 1 : start;
  }

  if (!precededByWord && code === 0x68 && urlSchemeLength(text, start, end)) {
    return bareUrlEnd(text, start, end, work);
  }

  if (code === 0x26) {
    const entity = scanEntity(text, start, end, work);
    if (entity.kind === 'decoded') return entity.end;
  }

  return start;
}

/** Lexical scopes of a paragraph run that could carry code across a Grid separator (§2.7.7).
 * Direct carriers enter their labels and resume after their destinations. The paragraph scans
 * the lines it takes and asks at a separator whether a span reaches across its start.
 * No inline nodes or delimiter frames are built here. */
export class GridCodeSpans {
  private readonly scopes: Carrier[] = [];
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
      const local = Math.min(limit, end);
      const code = text.charCodeAt(cursor);
      if (code === 0x60) {
        const span = tables.codeSpan(cursor, limit);
        cursor = span ? span.close + span.length : cursor + tables.codeRun(cursor).length;
      } else if (code === 0x5c) {
        cursor += cursor + 1 < local && escapable(text.charCodeAt(cursor + 1)) ? 2 : 1;
      } else if (code === 0x7e && at(text, cursor, local, '~~')) {
        cursor += 2;
      } else if (code === 0x5e || code === 0x7e) {
        cursor = atomic(text, cursor, local, code, work)?.end ?? cursor + 1;
      } else {
        const carrier = carrierAt(tables, cursor, limit);
        if (carrier) {
          if (carrier.after <= end) cursor = carrier.after;
          else {
            scopes.push(carrier);
            cursor = carrier.body;
          }
          continue;
        }
        const note = code === 0x5b ? footnoteEnd(text, cursor, local, work) : -1;
        const word = code === 0x68 && characterClass(codePointBefore(text, cursor, start)) === 'W';
        const after = note > 0 ? note : leafEnd(tables, cursor, local, word);
        cursor = after > cursor ? after : cursor + 1;
      }
    }
    this.cursor = cursor;
  }
}
