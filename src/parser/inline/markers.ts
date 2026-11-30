import type { InlineWork } from './work.ts';

export type Lookup<T> = (position: number) => T;
export type Cell<T> = (position: number, right: Lookup<T>) => T;

export function destinationControl(code: number): boolean {
  return (code >= 0 && code <= 0x1f && code !== 0x09) || (code >= 0x7f && code <= 0x9f);
}

// Each mask covers 32 UTF-16 units. Its high bit represents the first unit.
const MARKERS = ['<', '>', '\\', '`', '"', "'", ')', '[', ']', '!', 'control'] as const;
export type Marker = typeof MARKERS[number];
const markerIndex = new Map(MARKERS.map((name, index) => [name, index]));
const byCode = new Int8Array(160).fill(-1);
for (const [marker, index] of markerIndex) {
  if (marker !== 'control') byCode[marker.charCodeAt(0)] = index;
}
for (let code = 0; code < byCode.length; code += 1) {
  if (destinationControl(code)) byCode[code] = markerIndex.get('control')!;
}

interface Group<T> { mask: number; cells: T[]; after: T }

/** At an ordinary character a closer lookup inherits its right neighbour's answer.
 * Index the possible transitions once. Each requested closer then needs one cell
 * per marked position and one boundary answer per group. */
export class MarkerPositions {
  private readonly masks: Uint32Array;
  private readonly start: number;
  private readonly work: InlineWork;

  constructor(text: string, start: number, end: number, work: InlineWork) {
    this.start = start;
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

  sweep<T>(markers: readonly Marker[], terminal: T, cell: Cell<T>, start: number, end: number): Lookup<T> {
    const columns = markers.map(marker => markerIndex.get(marker)!);
    const first = Math.floor((start - this.start) / 32);
    const limit = Math.ceil((end - this.start) / 32);
    const groups = new Array<Group<T>>(limit - first);
    const lookup = (p: number): T => {
      if (p < start || p >= end) return terminal;
      const index = p - this.start;
      const group = groups[Math.floor(index / 32) - first]!;
      const remaining = group.mask & (0xffffffff >>> (index % 32));
      return remaining ? group.cells[Math.clz32(remaining)]! : group.after;
    };
    let after = terminal;
    for (let i = limit - 1; i >= first; i -= 1) {
      this.work.step(1 + markers.length);
      let mask = 0;
      for (const column of columns) mask |= this.masks[i * MARKERS.length + column]!;
      const base = this.start + i * 32;
      if (base < start) mask &= 0xffffffff >>> (start - base);
      if (base + 32 > end) mask &= 0xffffffff << (base + 32 - end);
      const cells = new Array<T>(mask ? 32 : 0);
      groups[i - first] = { mask, cells, after };
      while (mask) {
        this.work.step();
        // Removing the lowest set bit visits the rightmost remaining position.
        const last = mask & -mask;
        const offset = Math.clz32(last);
        after = cell(this.start + i * 32 + offset, lookup);
        cells[offset] = after;
        mask ^= last;
      }
    }
    return lookup;
  }
}
