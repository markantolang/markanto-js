import type { InlineTables } from './boundaries.ts';
import type { Target } from './destinations.ts';
import { tokenAt, type Lexeme } from './lexemes.ts';
import { footnoteEnd, isInlineStart } from './tokens.ts';
import { characterClass, codePointBefore } from './unicode.ts';

/**
 * One inline sequence (§10.5.1): the content of a run, of a table cell or of a wrapper. Its brackets are decided by
 * one pass, made when the first question about them is asked.
 */
export interface Sequence { readonly start: number; readonly end: number; pass?: BracketPass }

/** The fate of a `[` or `![`: its body, the `]` that answered it (-1 for none), and the destination a `](` committed to. */
export interface Candidate { start: number; close: number; target: Target | null }

/** The bracket decisions the reader asks of its pass or the writer's plan. */
export interface InlineClosers {
  /** The fate of the `[` or `![` at a position, null where the reader opens no bracket there. */
  carrier(position: number, sequence: Sequence): Candidate | null;
  /** Whether a bracket of the sequence is open at a position. */
  open(position: number, sequence: Sequence): boolean;
}

/**
 * The brackets that are open in one inline sequence: the whole rule of who owns a bracket (§10.5.1). The reader's
 * pass, the Grid walk and the writer's plan change it by these three operations and by no other.
 */
export class OpenBrackets {
  /** The position of each `[` or `![` that no `]` has answered, the last one last. */
  private readonly openers: number[] = [];

  get any(): boolean { return this.openers.length > 0; }

  /** A `[` or `![`. */
  open(position: number): void { this.openers.push(position); }

  /** Every exposed `]` answers the innermost open bracket. */
  answer(): number | undefined { return this.openers.pop(); }

  /** At a boundary every remaining opener is text. */
  clear(each: (opener: number) => void): void {
    for (const opener of this.openers) each(opener);
    this.openers.length = 0;
  }
}

/**
 * What a `[`, `![` or `]` at `position` does to the open brackets of its sequence, and where reading goes on: -1
 * where none of them stands. A group `[^identifier]` that no `(` follows is a footnote reference and opens nothing.
 */
export function bracketAt(tables: InlineTables, brackets: OpenBrackets, position: number, end: number,
  decided?: (opener: number, candidate: Candidate) => void): number {
  const { text, work } = tables;
  const code = text.charCodeAt(position);
  if (code === 0x5d) {
    const opener = brackets.answer();
    if (opener === undefined) return position + 1;
    const target = tables.destinations.afterLabel(position, end);
    decided?.(opener, { start: bodyStart(tables, opener), close: position, target });
    if (target && 'value' in target) return target.end;
    return position + 1;
  }
  const image = code === 0x21 && position + 1 < end && text.charCodeAt(position + 1) === 0x5b;
  if (code !== 0x5b && !image) return -1;
  const bracket = image ? position + 1 : position;
  const note = footnoteEnd(text, bracket, end, work);
  if (note > bracket && (note >= end || text.charCodeAt(note) !== 0x28)) return image ? bracket : note;
  brackets.open(position);
  return bracket + 1;
}

function bodyStart(tables: InlineTables, opener: number): number {
  return tables.text.charCodeAt(opener) === 0x21 ? opener + 2 : opener + 1;
}

/** Where a wrapper that opens with this tag ends, null for one the reader does not enter (unclosed, or empty). */
export function wrapperExtent(tables: InlineTables, token: Lexeme, end: number, tableCell = tables.tableCell): { body: number; end: number; after: number } | null {
  if (token.kind !== 'tag' && token.kind !== 'metadata') return null;
  const close = tables.wrapperEnd(token.kind === 'tag' ? token.tag : '<m', token.end, tableCell);
  return close < token.end || close + 4 > end || token.kind === 'tag' && close === token.end
    ? null : { body: token.end, end: close, after: close + 4 };
}

/**
 * The one pass that decides the brackets of a sequence. It walks the sequence once from the left, reads at each
 * position what the reader reads there, in the mode the open brackets give, and passes it whole: a wrapper with its
 * content, which is a sequence of its own. It walks only as far as a question needs and goes on from there.
 */
class BracketPass {
  private readonly tables: InlineTables;
  private readonly sequence: Sequence;
  private readonly brackets = new OpenBrackets();
  private readonly fates = new Map<number, Candidate>();
  /** The stretches in which a bracket is open: from `opened[i]` up to `emptied[i]`, the last one still open when it has no end. */
  private readonly opened: number[] = [];
  private readonly emptied: number[] = [];
  private cursor: number;
  /** The stretch the last question about open brackets looked at: questions come in reading order. */
  private stretch = -1;
  private readonly record = (opener: number, candidate: Candidate): void => { this.fates.set(opener, candidate); };

  constructor(tables: InlineTables, sequence: Sequence) {
    this.tables = tables;
    this.sequence = sequence;
    this.cursor = sequence.start;
  }

  /**
   * The fate of the opener at `position`. The walk stops at `limit`: an opener that is not decided before it has no
   * fate there (a primary that does not end on its line, §4.4).
   */
  fate(position: number, limit = this.sequence.end): Candidate | null {
    while (this.cursor < limit && !this.fates.has(position) && (this.cursor <= position || this.brackets.any)) this.step();
    if (this.cursor >= this.sequence.end && this.brackets.any) {
      this.emptied.push(this.sequence.end);
      this.brackets.clear(opener => this.record(opener, { start: bodyStart(this.tables, opener), close: -1, target: null }));
    }
    return this.fates.get(position) ?? null;
  }

  /** Whether a bracket is open at `position`: one opened before it that no `]` before it has answered. */
  open(position: number): boolean {
    if (position <= this.sequence.start) return false;
    while (this.cursor < position && this.cursor < this.sequence.end) this.step();
    const { opened, emptied } = this;
    const { work } = this.tables;
    // The last stretch that begins before the position.
    let stretch = this.stretch;
    while (stretch + 1 < opened.length && opened[stretch + 1]! < position) { work.step(); stretch += 1; }
    while (stretch >= 0 && opened[stretch]! >= position) { work.step(); stretch -= 1; }
    this.stretch = stretch;
    return stretch >= 0 && (stretch >= emptied.length || emptied[stretch]! >= position);
  }

  private step(): void {
    const { tables, brackets, sequence } = this;
    const { text, work } = tables;
    const { end } = sequence;
    work.step();
    const position = this.cursor;
    const wasOpen = brackets.any;
    const next = bracketAt(tables, brackets, position, end, this.record);
    if (next >= 0) {
      if (brackets.any !== wasOpen) (wasOpen ? this.emptied : this.opened).push(position);
      this.cursor = next;
      return;
    }
    const code = text.charCodeAt(position);
    if (!isInlineStart(code)) {
      let plain = position + 1;
      while (plain < end) {
        const next = text.charCodeAt(plain);
        if (next === 0x5d || isInlineStart(next)) break;
        plain += 1;
      }
      work.step(plain - position);
      this.cursor = plain;
      return;
    }
    const word = code === 0x68 && characterClass(codePointBefore(text, position, sequence.start)) === 'W';
    const token = word ? null : tokenAt(tables, position, end, wasOpen);
    this.cursor = token === null ? position + 1
      : wrapperExtent(tables, token, end)?.after ?? Math.max(position + 1, token.end);
  }
}

/** The pass of a sequence, made at the first bracket the sequence is asked about. */
export function passOf(tables: InlineTables, sequence: Sequence): BracketPass {
  return sequence.pass ??= new BracketPass(tables, sequence);
}
