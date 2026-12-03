import { parseMOpen, type MOpenResult } from '../resources.ts';
import type { InlineTables } from './boundaries.ts';
import { scanEntity } from './entities.ts';
import { codePointAt, isUnicodeWhitespace } from './unicode.ts';
import { at, isEmailAutolink, emphasisTag, escapable, footnoteEnd, startsInlineMath, urlSchemeLength } from './tokens.ts';

export type Lexeme =
  | { kind: 'code'; end: number; length: number; close: number }
  | { kind: 'math'; end: number; close: number }
  | { kind: 'bare'; end: number }
  | { kind: 'escape' | 'note' | 'pair'; end: number }
  | { kind: 'entity' | 'sup' | 'sub'; end: number; value: string }
  | { kind: 'autolink'; end: number; domain: 'url' | 'email'; value: string }
  | { kind: 'tag'; end: number; tag: '<i>' | '<b>' }
  | { kind: 'metadata'; end: number; open: Extract<MOpenResult, { status: 'ok' }> }
  | { kind: 'fault'; end: number; message: string; category?: 'syntax' | 'semantic' };

/**
 * The token at a position of a sequence (§10.4). With a bracket open, a script keeps only brackets that pair
 * within its value and a bare URL ends before the next bracket. Rule 1 tokens are independent of this state.
 */
export function tokenAt(tables: InlineTables, p: number, end: number, open: boolean, tableCell = tables.tableCell): Lexeme | null {
  const { text, work } = tables;
  const code = text.charCodeAt(p);
  switch (code) {
    case 0x68: {
      const scheme = urlSchemeLength(text, p, end);
      return scheme ? { kind: 'bare', end: tables.bareEnd(p, end, scheme, open) } : null;
    }
    case 0x5b: {
      const after = footnoteEnd(text, p, end, work);
      return after > p ? { kind: 'note', end: after } : null;
    }
    case 0x5e: case 0x7e: return scriptAt(tables, p, end, code, open);
    case 0x5c:
      return p + 1 < end && escapable(text.charCodeAt(p + 1)) ? { kind: 'escape', end: p + 2 } : null;
    case 0x60: {
      const { length, close } = tables.codeRun(p);
      const complete = close >= 0 && close + length <= end;
      return { kind: 'code', length, close: complete ? close : -1, end: complete ? close + length : p + length };
    }
    case 0x24: {
      if (!startsInlineMath(text, p, end)) return null;
      const close = tables.mathClose(p + 2);
      return { kind: 'math', close, end: close >= p + 2 && close + 2 <= end ? close + 2 : p + 1 };
    }
    case 0x3c: {
      const tag = emphasisTag(text, p, end);
      if (tag) return { kind: 'tag', tag, end: p + tag.length };
      const opener = parseMOpen(text, p, end, work, tableCell);
      if (opener?.status === 'error') return { kind: 'fault', end: p + 1, message: opener.message, category: opener.category };
      if (opener) return { kind: 'metadata', end: opener.end, open: opener };
      const close = tables.angleClose(p);
      if (close < 0 || close >= end) return null;
      const scheme = urlSchemeLength(text, p + 1, close);
      if (scheme && (p + 1 + scheme === close || tables.url(p + 1).stop !== close)) return null;
      work.step(close - p);
      const value = text.slice(p + 1, close);
      return scheme || isEmailAutolink(value, work)
        ? { kind: 'autolink', end: close + 1, domain: scheme ? 'url' : 'email', value } : null;
    }
    case 0x26: {
      const entity = scanEntity(text, p, end, work);
      if (entity.kind === 'error') return { kind: 'fault', end: p + 1, message: entity.message };
      return entity.kind === 'decoded' ? { kind: 'entity', end: entity.end, value: entity.value } : null;
    }
    default: return null;
  }
}

/** Backslashes in a superscript or subscript are literal, but escape a bracket
 * for the open brackets of its sequence. Skipping the next unit also pairs consecutive backslashes. */
export function hasUnpairedBracket(value: string): boolean {
  let depth = 0;
  for (let p = 0; p < value.length; p++) {
    switch (value.charCodeAt(p)) {
      case 0x5c: p++; break;
      case 0x5b: depth++; break;
      case 0x5d:
        if (depth === 0) return true;
        depth--;
        break;
    }
  }
  return depth !== 0;
}

function scriptAt(tables: InlineTables, start: number, end: number, delimiter: number, open: boolean): Lexeme | null {
  const { text, work } = tables;
  if (delimiter === 0x7e && at(text, start, end, '~~')) return { kind: 'pair', end: start + 2 };
  let p = start + 1;
  while (p < end && text.charCodeAt(p) !== delimiter) {
    work.step();
    const cp = codePointAt(text, p, end);
    if (isUnicodeWhitespace(cp)) return null;
    p += cp > 0xffff ? 2 : 1;
  }
  if (p === start + 1 || p === end) return null;
  const value = text.slice(start + 1, p);
  if (open && hasUnpairedBracket(value)) return null;
  return { kind: delimiter === 0x7e ? 'sub' : 'sup', value, end: p + 1 };
}
