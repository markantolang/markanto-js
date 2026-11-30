import { rawTagLength, footnoteEnd, type RawOpener } from './tokens.ts';
import { DestinationTables } from './destinations.ts';
import type { InlineWork } from './work.ts';
import { MarkerPositions, type Marker, type Cell, type Lookup } from './markers.ts';
export type { Lookup } from './markers.ts';

interface CodeRun { length: number; close: number }
const NO_CODE_RUN: CodeRun = { length: 0, close: -1 };

export type InlineClosers = Pick<InlineTables, 'labelEnd' | 'wrapperEnd'>;

export class InlineTables {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly work: InlineWork;
  readonly destinations: DestinationTables;
  private readonly literalBrackets?: ArrayLike<number>;
  private markers?: MarkerPositions;
  private labels?: Lookup<number>;
  private literalLabels?: Lookup<number>;
  private angles?: Lookup<number>;
  private tagEnds?: Lookup<number>;
  private math?: Lookup<number>;
  private code?: Lookup<CodeRun>;
  private readonly wrappers = new Map<RawOpener, Lookup<number>>();

  constructor(text: string, start: number, end: number, work: InlineWork, literalBrackets?: ArrayLike<number>) {
    this.text = text;
    this.start = start;
    this.end = end;
    this.work = work;
    this.destinations = new DestinationTables(this);
    if (literalBrackets) this.literalBrackets = literalBrackets;
  }

  /** Absolute positions beyond the run read the terminal cell. */
  sweep<T>(terminal: T, cell: (position: number, right: Lookup<T>) => T): Lookup<T> {
    const { start, end, work } = this;
    const cells = new Array<T>(end - start);
    const lookup = (p: number): T => p < start || p >= end ? terminal : cells[p - start]!;
    for (let p = end - 1; p >= start; p -= 1) {
      work.step();
      cells[p - start] = cell(p, lookup);
    }
    return lookup;
  }

  closerSweep<T>(markers: readonly Marker[], terminal: T, cell: Cell<T>, start = this.start, end = this.end): Lookup<T> {
    this.markers ??= new MarkerPositions(this.text, this.start, this.end, this.work);
    return this.markers.sweep(markers, terminal, cell, start, end);
  }

  labelEnd(start: number): number {
    this.labels ??= this.labelTable(this.start, this.end);
    return this.labels(start);
  }

  /** The writer also needs the label end after Text-owned opening brackets are escaped. */
  literalLabelEnd(start: number): number {
    this.literalLabels ??= this.labelTable(this.start, this.end, this.literalBrackets);
    return this.literalLabels(start);
  }

  private labelTable(start: number, end: number, literalBrackets?: ArrayLike<number>): Lookup<number> {
    return this.closerSweep(['[', ']', '!', '\\'], -1, (p, right) => {
      const code = this.text.charCodeAt(p);
      if (code === 0x5c) return right(p + 2);
      if (code === 0x5d) return p;
      const image = code === 0x21 && p + 1 < end && this.text.charCodeAt(p + 1) === 0x5b;
      const bracket = image ? p + 1 : p;
      if ((!image && code !== 0x5b) || literalBrackets?.[bracket] === 1) return right(p + 1);

      const note = footnoteEnd(this.text, bracket, end, this.work);
      if (note > 0 && !image) return right(note);
      const inner = note > 0 ? note - 1 : right(bracket + 1);
      if (inner >= 0 && inner + 1 < end && this.text.charCodeAt(inner + 1) === 0x28) {
        const { target } = this.destinations.read(inner + 1);
        if ('end' in target && target.end <= end) return right(target.end);
      }
      return note > 0 ? right(note) : inner;
    }, start, end);
  }

  /** A direct carrier that is complete before `end`, before any of its label content is read. */
  groupEnd(labelStart: number, end: number): number {
    const close = this.labelEnd(labelStart);
    if (close < 0 || close + 1 >= end || this.text.charCodeAt(close + 1) !== 0x28) return -1;
    const { target } = this.destinations.read(close + 1);
    return 'end' in target && target.end <= end ? target.end : -1;
  }

  wrapperEnd(opener: RawOpener, body: number): number {
    let lookup = this.wrappers.get(opener);
    if (!lookup) {
      lookup = this.wrapperTable(opener, this.start, this.end);
      this.wrappers.set(opener, lookup);
    }
    return lookup(body);
  }

  private wrapperTable(opener: RawOpener, start: number, end: number): Lookup<number> {
    const closer = '</' + opener[1] + '>';
    return this.closerSweep(['<'], -1, (p, right) => {
      const marker = rawTagLength(this.text, p, end, opener, closer, this.work);
      if (marker < 0) return p;
      if (!marker) return right(p + 1);
      const nested = right(p + marker);
      return nested < 0 ? -1 : right(nested + closer.length);
    }, start, end);
  }

  /** A nested destination or quoted metadata opener can become incomplete at a cell
   * delimiter. Evaluate those two recurrences within the cell on the shared marker index. */
  cellClosers(start: number, end: number): InlineClosers {
    let labels: Lookup<number> | undefined;
    let metadata: Lookup<number> | undefined;
    return {
      labelEnd: body => (labels ??= this.labelTable(start, end))(body),
      wrapperEnd: (opener, body) => opener === '<m'
        ? (metadata ??= this.wrapperTable(opener, start, end))(body) : this.wrapperEnd(opener, body),
    };
  }

  codeRun(start: number): CodeRun {
    if (start < this.start || start >= this.end || this.text.charCodeAt(start) !== 0x60) return NO_CODE_RUN;
    if (!this.code) {
      const next = new Map<number, number>();
      this.code = this.closerSweep(['`'], NO_CODE_RUN, (p, right) => {
        const length = p + 1 < this.end && this.text.charCodeAt(p + 1) === 0x60 ? right(p + 1).length + 1 : 1;
        const close = next.get(length) ?? -1;
        if (p === this.start || this.text.charCodeAt(p - 1) !== 0x60) next.set(length, p);
        return { length, close };
      });
    }
    return this.code(start);
  }

  /** One inline-code token, bounded by its owning label, wrapper or soft-break run. */
  codeSpan(start: number, end: number): CodeRun | null {
    const run = this.codeRun(start);
    return run.close >= 0 && run.close + run.length <= end ? run : null;
  }

  angleClose(start: number): number {
    this.angles ??= this.closerSweep(['<', '>'], -1, p => this.text.charCodeAt(p) === 0x3e ? p : -1);
    return this.angles(start + 1);
  }

  advisoryClose(start: number): number {
    this.tagEnds ??= this.closerSweep(['\\', '>'], -1, (p, right) => {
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
