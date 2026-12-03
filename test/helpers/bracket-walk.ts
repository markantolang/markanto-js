import assert from 'node:assert/strict';
import { InlineTables } from '../../src/parser/inline/boundaries.ts';
import type { Candidate, Sequence } from '../../src/parser/inline/brackets.ts';
import { tokenAt } from '../../src/parser/inline/lexemes.ts';
import { beginsAt } from '../../src/parser/inline/scanner.ts';
import { footnoteEnd } from '../../src/parser/inline/tokens.ts';
import { characterClass, codePointBefore } from '../../src/parser/inline/unicode.ts';
import { InlineWork } from '../../src/parser/inline/work.ts';

/** Only brackets exposed in the script payload participate in these reference walks. */
export function scriptBracketsPair(value: string): boolean {
  let depth = 0;
  for (const char of value.replace(/\\[\s\S]/gu, '')) {
    if (char === '[') depth++;
    if (char === ']') {
      if (!depth) return false;
      depth--;
    }
  }
  return depth === 0;
}

/** Reference for short generated lines. Each call returns to the opener it answers.
 * Only lexical readers are shared. Always request the unrestricted script and check
 * its brackets here, so a change to the reader's script predicate cannot mask a difference. */
export function checkBracketWalk(source: string): number {
  const tables = new InlineTables(source, 0, source.length, new InlineWork(Infinity));
  let openers = 0;
  function sequence(start: number, end: number, outerOpen: boolean): void {
    const scope: Sequence = { start, end };
    const answers = new Map<number, Candidate>();
    function scan(from: number, open: boolean): number {
      let p = from;
      while (p < end) {
        assert.equal(tables.open(p, scope), open, source + ' at ' + p);
        if (source[p] === ']') {
          const crossing = !open && outerOpen && source[p + 1] === '(' && p + 1 < end;
          const found = beginsAt({ tables, closers: tables, underscoreEnd: 0 }, {
            start, end, outerOpen, sequence: scope, context: {}, frames: [{ kind: 'root', delimiter: '' }], openCounts: new Map(),
          }, p);
          assert.equal(found.kind === 'fault', crossing, source);
          if (open) return p;
          p++;
          continue;
        }
        const bracket = source[p] === '[' ? p : source.startsWith('![', p) && p + 1 < end ? p + 1 : -1;
        if (bracket >= 0) {
          const note = footnoteEnd(source, bracket, end, tables.work);
          if (note > bracket && (note === end || source[note] !== '(')) {
            p = note;
            continue;
          }
          tables.carrier(p, scope);
          const close = scan(bracket + 1, true);
          const target = tables.destinations.afterLabel(close, end);
          answers.set(p, { start: bracket + 1, close, target });
          if (close < 0) return -1;
          p = target && 'value' in target ? target.end : close + 1;
          continue;
        }
        const word = source[p] === 'h' && characterClass(codePointBefore(source, p, start)) === 'W';
        const token = word ? null : tokenAt(tables, p, end, false);
        if (open && (token?.kind === 'sup' || token?.kind === 'sub') && !scriptBracketsPair(token.value)) {
          p++; continue;
        }
        if (open && token?.kind === 'bare') {
          let stop = p;
          while (stop < end && source[stop] !== '[' && source[stop] !== ']') stop++;
          const scheme = source.startsWith('https:', p) ? 8 : 7;
          p = Math.max(p + 1, tables.bareEnd(p, stop, scheme));
        } else if (token?.kind === 'tag' || token?.kind === 'metadata') {
          const close = tables.wrapperEnd(token.kind === 'tag' ? token.tag : '<m', token.end);
          if (close >= token.end && close + 4 <= end && (close > token.end || token.kind === 'metadata')) {
            sequence(token.end, close, outerOpen || open);
            p = close + 4;
          } else p = token.end;
        } else p = Math.max(p + 1, token?.end ?? 0);
      }
      return -1;
    }
    scan(start, false);
    // Include bracket-looking positions in tokens and in nested wrappers. They have no fate in this sequence.
    for (let p = start; p < end; p++) {
      if (source[p] !== '[' && !source.startsWith('![', p)) continue;
      assert.deepEqual(tables.carrier(p, scope), answers.get(p) ?? null, source + ' at ' + p);
    }
    openers += answers.size;
  }
  sequence(0, source.length, false);
  return openers;
}
