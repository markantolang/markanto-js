import type { InlineWork } from './work.ts';
import type { InlineText } from './text.ts';

export type Lookup<T> = (position: number) => T;
export type Cell<T> = (position: number, right: Lookup<T>) => T;

export function destinationControl(code: number): boolean {
  return (code >= 0 && code <= 0x1f && code !== 0x09) || (code >= 0x7f && code <= 0x9f);
}

// The characters a closer table has a cell at. Brackets are none of them: they are decided from the left (`brackets.ts`).
// Each mask covers 32 UTF-16 units. Its high bit represents the first unit.
const MARKERS = ['`', '<', '>', '\\', '"', "'", ')', 'control'] as const;
// 'escapePair' marks a backslash whose cell skips a following backslash.
export type Marker = typeof MARKERS[number] | 'escapePair';
const markerIndex = new Map(MARKERS.map((name, index) => [name, index]));
const escapeColumn = markerIndex.get('\\')!;
const byCode = new Int8Array(160).fill(-1);
for (const [marker, index] of markerIndex) {
  if (marker !== 'control') byCode[marker.charCodeAt(0)] = index;
}
for (let code = 0; code < byCode.length; code += 1) {
  if (destinationControl(code)) byCode[code] = markerIndex.get('control')!;
}

interface Group<T> { mask: number; cells: T[]; after: T; escapedPairs?: true }

/** At an ordinary character a closer lookup inherits its right neighbour's answer.
 * Index the possible transitions once. Each requested closer then needs one cell
 * per marked position and one boundary answer per group. */
export class MarkerPositions {
  private readonly masks: Uint32Array;
  private readonly start: number;
  private readonly end: number;
  private readonly work: InlineWork;

  constructor(text: InlineText, start: number, end: number, work: InlineWork) {
    this.start = start;
    this.end = end;
    this.work = work;
    const count = Math.ceil((end - start) / 32);
    this.masks = new Uint32Array(count * MARKERS.length);
    work.step(end - start);
    for (let i = count - 1; i >= 0; i -= 1) {
      work.step();
      const base = i * MARKERS.length;
      const first = start + i * 32;
      for (let p = Math.min(end, first + 32) - 1; p >= first; p -= 1) {
        const code = text.charCodeAt(p);
        const index = code < byCode.length ? byCode[code]! : -1;
        if (index >= 0) this.masks[base + index] = this.masks[base + index]! | (0x80000000 >>> (p - first));
      }
    }
  }

  sweep<T>(markers: readonly Marker[], terminal: T, cell: Cell<T>): Lookup<T> {
    const { start, end } = this;
    const paired = markers.includes('escapePair');
    const columns = markers.map(marker => marker === 'escapePair' ? escapeColumn : markerIndex.get(marker)!);
    const limit = Math.ceil((end - start) / 32);
    const groups = new Array<Group<T>>(limit);
    const lookup = (p: number): T => {
      if (p < start || p >= end) return terminal;
      const index = p - start;
      const group = groups[Math.floor(index / 32)]!;
      if (group.escapedPairs) return group.cells[index % 2]!;
      const remaining = group.mask & (0xffffffff >>> (index % 32));
      return remaining ? group.cells[Math.clz32(remaining)]! : group.after;
    };
    let after = terminal;
    for (let i = limit - 1; i >= 0; i -= 1) {
      this.work.step(1 + markers.length);
      let mask = 0;
      for (const column of columns) mask |= this.masks[i * MARKERS.length + column]!;
      const base = start + i * 32;
      // In a group made entirely of backslashes each pair escapes itself.
      // Starting at either parity gives the answer at the last such pair.
      if (paired && mask === -1 && this.masks[i * MARKERS.length + escapeColumn] === 0xffffffff) {
        this.work.step(2);
        const odd = cell(base + 31, lookup);
        const even = cell(base + 30, lookup);
        groups[i] = { mask, cells: [even, odd], after, escapedPairs: true };
        after = even;
        continue;
      }
      const cells = new Array<T>(mask ? 32 : 0);
      groups[i] = { mask, cells, after };
      while (mask) {
        this.work.step();
        // Removing the lowest set bit visits the rightmost remaining position.
        const last = mask & -mask;
        const offset = Math.clz32(last);
        after = cell(base + offset, lookup);
        cells[offset] = after;
        mask ^= last;
      }
    }
    return lookup;
  }
}

type GrowingGroup<T> = Group<T>;

/**
 * The tables of a text that is written from its end, as the formatter writes a run: a cell is computed when a lookup
 * first reaches its position, from the cells to its right, so a table reads only what is written. The markers are
 * indexed once for all tables, in the masks `MarkerPositions` has, as far as the lookups have reached. `forget`
 * takes back the cells of positions that are written again.
 */
export class GrowingFill {
  private readonly text: InlineText;
  private readonly end: number;
  private readonly work: InlineWork;
  private readonly masks: Uint32Array;
  /** The markers of every position from here on are in the masks. */
  private indexed: number;
  private readonly forgetters: ((position: number) => void)[] = [];

  constructor(text: InlineText, end: number, work: InlineWork) {
    this.text = text;
    this.end = end;
    this.work = work;
    this.masks = new Uint32Array(Math.ceil(end / 32) * MARKERS.length);
    this.indexed = end;
  }

  private index(position: number): void {
    const { text, masks } = this;
    if (position >= this.indexed) return;
    this.work.step(this.indexed - position);
    for (let p = this.indexed - 1; p >= position; p -= 1) {
      const code = text.charCodeAt(p);
      const marker = code < byCode.length ? byCode[code]! : -1;
      if (marker >= 0) masks[(p >>> 5) * MARKERS.length + marker] = masks[(p >>> 5) * MARKERS.length + marker]! | (0x80000000 >>> (p & 31));
    }
    this.indexed = position;
  }

  /** A table with a cell at each of these markers; another position has the cell of the next marker after it. */
  table<T>(markers: readonly Marker[], terminal: T, cell: Cell<T>, undo?: (cell: T) => void): Lookup<T> {
    const { text, end, work, masks } = this;
    const paired = markers.includes('escapePair');
    const columns = markers.map(marker => marker === 'escapePair' ? escapeColumn : markerIndex.get(marker)!);
    const groups: (GrowingGroup<T> | undefined)[] = [];
    /** The cells of every marker from here on are computed; `latest` is the leftmost of them. */
    let filled = end;
    let latest = terminal;
    const own = (group: number): number => {
      let mask = 0;
      for (const column of columns) mask |= masks[group * MARKERS.length + column]!;
      return mask;
    };
    const peek = (position: number): T => {
      const group = groups[position >>> 5];
      if (group === undefined) return latest;
      if (group.escapedPairs) return group.cells[position % 2]!;
      const remaining = group.mask & (0xffffffff >>> (position & 31));
      return remaining ? group.cells[Math.clz32(remaining)]! : group.after;
    };
    const lookup = (position: number): T => {
      if (position >= end) return terminal;
      if (position < filled) {
        this.index(position);
        // A few positions more, as when every character of a label is asked: one look at each, not at its group.
        while (filled - position <= columns.length && position < filled) {
          work.step();
          const p = filled - 1;
          const bit = 0x80000000 >>> (p & 31);
          const group = groups[p >>> 5] ??= { mask: 0, cells: [], after: latest };
          const code = text.charCodeAt(p);
          const marker = code < byCode.length ? byCode[code]! : -1;
          if (marker >= 0 && columns.includes(marker)) {
            latest = cell(p, lookup);
            group.cells[p & 31] = latest;
            group.mask |= bit;
          }
          filled = p;
        }
        for (let g = (filled - 1) >>> 5; position < filled && g >= position >>> 5; g -= 1) {
          work.step(1 + columns.length);
          const group = groups[g] ??= { mask: 0, cells: [], after: latest };
          // The markers of this group between the position asked and those already computed, the last one first.
          let todo = own(g) & ~group.mask;
          if (g === (filled >>> 5)) todo &= 0xffffffff << (32 - (filled & 31));
          if (g === position >>> 5) todo &= 0xffffffff >>> (position & 31);
          if (paired && todo === -1 && masks[g * MARKERS.length + escapeColumn] === 0xffffffff) {
            work.step(2);
            filled = g * 32 + 32;
            const odd = cell(filled - 1, lookup);
            latest = cell(filled - 2, lookup);
            groups[g] = { mask: -1, cells: [latest, odd], after: group.after, escapedPairs: true };
            continue;
          }
          while (todo) {
            work.step();
            const bit = todo & -todo;
            const offset = Math.clz32(bit);
            filled = g * 32 + offset + 1;
            latest = cell(g * 32 + offset, lookup);
            group.cells[offset] = latest;
            group.mask |= bit;
            todo ^= bit;
          }
        }
        filled = position;
      }
      return peek(position);
    };
    this.forgetters.push(position => {
      if (filled >= position) return;
      for (let g = filled >>> 5; g <= (position - 1) >>> 5; g += 1) {
        const group = groups[g];
        if (group === undefined) continue;
        work.step();
        // The cells before the position, in the reverse of the order they were computed in.
        let gone = g === position >>> 5 ? group.mask & ~(0xffffffff >>> (position & 31)) : group.mask;
        group.mask &= ~gone;
        if (group.escapedPairs && group.mask) {
          work.step(32);
          const parity = group.cells;
          group.cells = Array.from({ length: 32 }, (_, i) => parity[i % 2]!);
        }
        delete group.escapedPairs;
        while (gone) {
          const offset = Math.clz32(gone);
          if (undo) undo(group.cells[offset]!);
          gone &= ~(0x80000000 >>> offset);
        }
        if (group.mask === 0 && g !== position >>> 5) groups[g] = undefined;
      }
      filled = position;
      // The leftmost cell that is still computed: that of the next marker from the position on.
      latest = terminal;
      for (let g = position >>> 5; g < groups.length; g += 1) {
        const group = groups[g];
        if (group === undefined) continue;
        const mask = g === position >>> 5 ? group.mask & (0xffffffff >>> (position & 31)) : group.mask;
        latest = mask ? group.cells[group.escapedPairs ? Math.clz32(mask) % 2 : Math.clz32(mask)]! : group.after;
        break;
      }
    });
    return lookup;
  }

  /** A table with a cell of its own at every position. */
  dense<T>(terminal: T, cell: Cell<T>): Lookup<T> {
    const { end, work } = this;
    // The cell of position p is cells[end - 1 - p].
    const cells: T[] = [];
    const lookup = (position: number): T => {
      if (position >= end) return terminal;
      while (end - cells.length > position) {
        work.step();
        cells.push(cell(end - cells.length - 1, lookup));
      }
      return cells[end - 1 - position]!;
    };
    this.forgetters.push(position => {
      if (cells.length > end - position) cells.length = end - position;
    });
    return lookup;
  }

  /** Call before the text in front of `position` is written again: its cells are computed again when asked. */
  forget(position: number): void {
    for (const forget of this.forgetters) forget(position);
    if (this.indexed >= position) return;
    const { masks } = this;
    this.work.step(position - this.indexed);
    for (let g = this.indexed >>> 5; g <= (position - 1) >>> 5; g += 1) {
      const keep = g === position >>> 5 ? 0xffffffff >>> (position & 31) : 0;
      for (let column = 0; column < MARKERS.length; column += 1) masks[g * MARKERS.length + column] = masks[g * MARKERS.length + column]! & keep;
    }
    this.indexed = position;
  }
}
