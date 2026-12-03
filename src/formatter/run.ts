import { InternalRangeError } from '../shared/internal-range-error.ts';
import type { InlineText } from '../parser/inline/text.ts';

/**
 * Whose a written unit is: the structure's, a character of Text written as itself, or a character of Text spelled
 * with a backslash or as a reference. Only a character written as itself can still take a backslash.
 */
export const OWNER = { structure: 0, text: 1, spelled: 2 } as const;
export type Owner = typeof OWNER[keyof typeof OWNER];

/**
 * An inline run while it is written, from its last unit to its first. The reader's recognisers read it as they read a
 * source (`InlineText`): what stands after a position is final when that position is decided, and a unit that is
 * written keeps its index, so the tables of the run stay valid while it grows to the left.
 */
export class WrittenRun implements InlineText {
  private readonly units: Uint16Array;
  private readonly owners: Uint8Array;
  /** Piece offsets of plain Text closes in a possible definition label. */
  private closeUnits?: Int32Array;
  /** 1 where a bracket is open in the reader's sequence before the unit, as the bracket plan gives it. */
  private opens?: Uint8Array;
  /** One past the last unit; the indices the reader sees do not move. */
  readonly length: number;
  /** The first unit that is written. */
  start: number;

  constructor(capacity: number) {
    this.units = new Uint16Array(capacity);
    this.owners = new Uint8Array(capacity);
    this.length = capacity;
    this.start = capacity;
  }

  charCodeAt(index: number): number {
    return index >= 0 && index < this.length ? this.units[index]! : NaN;
  }

  codePointAt(index: number): number | undefined {
    if (index < 0 || index >= this.length) return undefined;
    const high = this.units[index]!;
    if (high >= 0xd800 && high <= 0xdbff && index + 1 < this.length) {
      const low = this.units[index + 1]!;
      if (low >= 0xdc00 && low <= 0xdfff) return (high - 0xd800) * 0x400 + low - 0xdc00 + 0x10000;
    }
    return high;
  }

  startsWith(value: string, position = 0): boolean {
    if (position < 0 || position + value.length > this.length) return false;
    for (let i = 0; i < value.length; i += 1) {
      if (this.units[position + i] !== value.charCodeAt(i)) return false;
    }
    return true;
  }

  slice(start = 0, end = this.length): string {
    const { units } = this;
    if (end - start <= 2) {
      return end <= start ? '' : end - start === 1 ? String.fromCharCode(units[start]!) : String.fromCharCode(units[start]!, units[start + 1]!);
    }
    // An argument list has a limit of its own.
    let value = '';
    for (let from = start; from < end; from += 8192) {
      value += String.fromCharCode.apply(null, units.subarray(from, Math.min(end, from + 8192)) as unknown as number[]);
    }
    return value;
  }

  spelling(): string { return this.slice(this.start); }

  owner(index: number): Owner { return this.owners[index] as Owner; }

  own(index: number, owner: Owner): void { this.owners[index] = owner; }

  markTextClose(position: number, unit: number): void {
    this.closeUnits ??= new Int32Array(this.length);
    this.closeUnits[position] = unit;
  }

  closeUnit(position: number): number | undefined {
    return this.owner(position) === OWNER.text ? this.closeUnits?.[position] : undefined;
  }

  /** Whether a bracket is open before the unit at `index`. */
  openBefore(index: number): boolean { return this.opens?.[index] === 1; }

  /** Write `value` before everything written so far, each unit with the open brackets the reader has before it. */
  prepend(value: string, owner: Owner, open: boolean): void {
    this.start -= value.length;
    if (this.start < 0) throw new InternalRangeError('the run was sized too small for what is written');
    if (open) this.opens ??= new Uint8Array(this.length);
    this.opens?.fill(open ? 1 : 0, this.start, this.start + value.length);
    for (let i = 0; i < value.length; i += 1) {
      this.units[this.start + i] = value.charCodeAt(i);
      this.owners[this.start + i] = owner;
    }
  }

  /**
   * What the reader sees before the first written unit, when it looks back from there: the character that will be
   * written next. It is the same character whether it is then written as itself or after a backslash.
   */
  preview(value: string): void {
    for (let i = 0; i < value.length; i += 1) this.units[this.start - value.length + i] = value.charCodeAt(i);
  }

  /** Take back what was written before `position`. */
  rewind(position: number): void { this.start = position; }

  /** Replace the units from `from` to `to` by `value`: what is written before them moves. */
  replace(from: number, to: number, value: string, owner: Owner): void {
    const shift = value.length - (to - from);
    if (this.start - shift < 0) throw new InternalRangeError('the run was sized too small for what is written');
    this.units.copyWithin(this.start - shift, this.start, from);
    this.owners.copyWithin(this.start - shift, this.start, from);
    this.closeUnits?.copyWithin(this.start - shift, this.start, from);
    this.opens?.copyWithin(this.start - shift, this.start, from);
    this.start -= shift;
    // What is put in stands where the unit after it stood for the reader.
    this.opens?.fill(this.opens[to] ?? 0, to - value.length, to);
    for (let i = 0; i < value.length; i += 1) {
      this.units[to - value.length + i] = value.charCodeAt(i);
      this.owners[to - value.length + i] = owner;
    }
  }

  /** 1 at each unit of Text that is written as itself. */
  textMask(start: number, end: number): Uint8Array {
    const mask = new Uint8Array(end - start);
    for (let i = start; i < end; i += 1) mask[i - start] = this.owners[i] === OWNER.text ? 1 : 0;
    return mask;
  }
}
