import { rawTagLength, urlPunctuation, type RawOpener } from './tokens.ts';
import { DestinationTables } from './destinations.ts';
import type { InlineWork } from './work.ts';
import type { InlineText } from './text.ts';
import { MarkerPositions, type GrowingFill, type Marker, type Cell, type Lookup } from './markers.ts';
import { isUnicodeWhitespace } from './unicode.ts';
import { passOf, type Candidate, type InlineClosers, type Sequence } from './brackets.ts';
export type { Lookup } from './markers.ts';

interface CodeRun { length: number; close: number }
/**
 * A backtick with the run that begins at it. It counts as the start of a run of its length until the backtick
 * before it joins the run: `before` is the run start of that length it took the place of, `joined` the start of the
 * shorter run it ended, so that a growing table can take the cell back.
 */
interface CodeCell extends CodeRun { position: number; before: CodeCell | undefined; joined: CodeCell | undefined }
const NO_CODE_RUN: CodeCell = { length: 0, close: -1, position: -1, before: undefined, joined: undefined };

interface UrlSuffix { stop: number; bracketStop: number; excess: number }

/**
 * The facts about the text after a position, each in a table filled once from the end of the run. What depends on
 * the text before a position (which brackets are open there) is not here: a sequence's bracket pass has it
 * (`brackets.ts`).
 */
export class InlineTables implements InlineClosers {
  readonly text: InlineText;
  readonly start: number;
  readonly end: number;
  readonly work: InlineWork;
  readonly tableCell: boolean;
  readonly destinations: DestinationTables;
  private readonly growing?: GrowingFill;
  private markers?: MarkerPositions;
  private urls?: Lookup<UrlSuffix>;
  private readonly urlTails = new Map<number, ReturnType<typeof urlPunctuation> & { suffix: UrlSuffix }>();
  private angles?: Lookup<number>;
  private tagEnds?: Lookup<number>;
  private math?: Lookup<number>;
  private code?: Lookup<CodeCell>;
  private readonly wrappers = new Map<RawOpener | 'cell metadata', Lookup<number>>();

  /**
   * The tables of a source are filled at once, each on its first question. With `growing`, they are the tables of a
   * run that the formatter writes from its end: a cell is computed when a question first reaches it, so no table
   * reads a position before it is written.
   */
  constructor(text: InlineText, start: number, end: number, work: InlineWork, options: { growing?: GrowingFill; tableCell?: boolean } = {}) {
    this.text = text;
    this.start = start;
    this.end = end;
    this.work = work;
    this.destinations = new DestinationTables(this);
    this.tableCell = options.tableCell === true;
    if (options.growing) this.growing = options.growing;
  }

  /** Absolute positions beyond the run read the terminal cell. */
  sweep<T>(terminal: T, cell: (position: number, right: Lookup<T>) => T): Lookup<T> {
    if (this.growing) return this.growing.dense(terminal, cell);
    const { start, end, work } = this;
    const cells = new Array<T>(end - start);
    const lookup = (p: number): T => p < start || p >= end ? terminal : cells[p - start]!;
    for (let p = end - 1; p >= start; p -= 1) {
      work.step();
      cells[p - start] = cell(p, lookup);
    }
    return lookup;
  }

  /** `undo` takes back what a cell changed outside itself: a growing table calls it for a cell it forgets. */
  closerSweep<T>(markers: readonly Marker[], terminal: T, cell: Cell<T>, undo?: (cell: T) => void): Lookup<T> {
    if (this.growing) return this.growing.table(markers, terminal, cell, undo);
    this.markers ??= new MarkerPositions(this.text, this.start, this.end, this.work);
    return this.markers.sweep(markers, terminal, cell);
  }

  /** All schemes in one URL share its stop. Subtract the balances of two
   * suffixes to get the excess closing parentheses in any visible prefix. */
  url(start: number): UrlSuffix {
    this.urls ??= this.sweep({ stop: this.end, bracketStop: this.end, excess: 0 }, (p, right) => {
      const code = this.text.charCodeAt(p);
      if (code === 0x3c || code === 0x3e || isUnicodeWhitespace(code)) return { stop: p, bracketStop: p, excess: 0 };
      const next = right(p + 1);
      const change = code === 0x29 ? 1 : code === 0x28 ? -1 : 0;
      return { stop: next.stop, bracketStop: code === 0x5b || code === 0x5d ? p : next.bracketStop, excess: next.excess + change };
    });
    return this.urls(start);
  }

  bareEnd(start: number, end: number, scheme: number, open = false): number {
    const suffix = this.url(start);
    const stop = Math.min(end, open ? suffix.bracketStop : suffix.stop);
    let tail = this.urlTails.get(stop);
    // A rewritten unit invalidates its suffix cell and all earlier ones.
    // The final slash of this scheme bounds every leftward punctuation scan.
    if (!tail || tail.suffix !== this.url(tail.from)) {
      const punctuation = urlPunctuation(this.text, stop, this.work);
      tail = { ...punctuation, suffix: this.url(punctuation.from) };
      this.urlTails.set(stop, tail);
    }
    const excess = suffix.excess - this.url(stop).excess;
    const trimmed = Math.max(tail.parens, tail.stop - Math.max(0, excess));
    const after = trimmed === tail.parens ? tail.entity : trimmed;
    return after > start + scheme ? after : start;
  }

  carrier(position: number, sequence: Sequence): Candidate | null {
    return passOf(this, sequence).fate(position);
  }

  /** The reader visits an opener through carrier before asking whether a bracket is open. */
  open(position: number, sequence: Sequence): boolean {
    return sequence.pass !== undefined && sequence.pass.open(position);
  }

  wrapperEnd(opener: RawOpener, body: number, tableCell = this.tableCell): number {
    const key = tableCell && opener === '<m' ? 'cell metadata' : opener;
    const known = this.wrappers.get(key);
    if (known) return known(body);
    const closer = '</' + opener[1] + '>';
    const lookup = this.closerSweep(['<'], -1, (p, right) => {
      const marker = rawTagLength(this.text, p, this.end, opener, closer, this.work, tableCell);
      if (marker < 0) return p;
      if (!marker) return right(p + 1);
      const nested = right(p + marker);
      return nested < 0 ? -1 : right(nested + closer.length);
    });
    this.wrappers.set(key, lookup);
    return lookup(body);
  }

  codeRun(start: number): CodeRun {
    if (start < this.start || start >= this.end || this.text.charCodeAt(start) !== 0x60) return NO_CODE_RUN;
    if (!this.code) {
      // The latest run start of each length. A cell reads only the text from its position on.
      const starts = new Map<number, CodeCell>();
      const put = (length: number, start: CodeCell | undefined): void => {
        if (start) starts.set(length, start);
        else starts.delete(length);
      };
      this.code = this.closerSweep<CodeCell>(['`'], NO_CODE_RUN, (p, right) => {
        const inner = p + 1 < this.end && this.text.charCodeAt(p + 1) === 0x60 ? right(p + 1).length : 0;
        const joined = inner > 0 ? starts.get(inner) : undefined;
        if (joined) put(inner, joined.before);
        const before = starts.get(inner + 1);
        const cell: CodeCell = { length: inner + 1, close: before === undefined ? -1 : before.position, position: p, before, joined };
        starts.set(inner + 1, cell);
        return cell;
      }, cell => {
        put(cell.length, cell.before);
        if (cell.joined) starts.set(cell.length - 1, cell.joined);
      });
    }
    return this.code(start);
  }

  angleClose(start: number): number {
    this.angles ??= this.closerSweep(['<', '>'], -1, p => this.text.charCodeAt(p) === 0x3e ? p : -1);
    return this.angles(start + 1);
  }

  advisoryClose(start: number): number {
    this.tagEnds ??= this.closerSweep(['escapePair', '>'], -1, (p, right) => {
      const code = this.text.charCodeAt(p);
      return code === 0x3e ? p : right(p + 2);
    });
    return this.tagEnds(start + 1);
  }

  mathClose(start: number): number {
    this.math ??= this.closerSweep(['`'], -1, (p, right) =>
      p + 1 < this.end && this.text.startsWith('`$', p) ? p : right(p + 1));
    return this.math(start);
  }
}
