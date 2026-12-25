/**
 * Decoding (spec §2.1): a source of bytes, or of UTF-16 code units, to its text, a string of Unicode scalar values.
 *
 * Bytes lose a leading `EF BB BF` and decode as the UTF-8 decoder of the WHATWG Encoding Standard does: each maximal
 * subpart of an ill-formed sequence becomes U+FFFD. UTF-16 code units lose a leading U+FEFF, and each unpaired
 * surrogate becomes U+FFFD. Each run of adjacent U+FFFD that decoding inserted is reported, so that the reader can
 * warn `encoding/ill-formed` for it.
 */

/** A run of U+FFFD that decoding inserted, as [start, end) code-unit offsets into the text. */
export interface InsertedRun {
  readonly start: number;
  readonly end: number;
}

export interface DecodedSource {
  readonly text: string;
  /** Whether the source starts with a byte order mark, which the text leaves out. */
  readonly hasByteOrderMark: boolean;
  readonly insertedRuns: readonly InsertedRun[];
}

const REPLACEMENT = 0xfffd;

/** The code-unit offset of the first unpaired surrogate, or -1. */
export function firstLoneSurrogate(text: string): number {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0xd800 || code > 0xdfff) continue;
    const next = text.charCodeAt(index + 1);
    if (code > 0xdbff || !(next >= 0xdc00 && next <= 0xdfff)) return index;
    index += 1;
  }
  return -1;
}

export function decodeSource(source: string | Uint8Array): DecodedSource {
  return typeof source === 'string' ? decodeCodeUnits(source) : decodeBytes(source);
}

function decodeCodeUnits(source: string): DecodedSource {
  const hasByteOrderMark = source.charCodeAt(0) === 0xfeff;
  const body = hasByteOrderMark ? source.slice(1) : source;
  if (firstLoneSurrogate(body) < 0) return { text: body, hasByteOrderMark, insertedRuns: [] };
  const output = new Output(body.length);
  for (let index = 0; index < body.length; index += 1) {
    const code = body.charCodeAt(index);
    const high = code >= 0xd800 && code <= 0xdbff;
    const next = body.charCodeAt(index + 1);
    if (high && next >= 0xdc00 && next <= 0xdfff) {
      output.push(code, false);
      output.push(next, false);
      index += 1;
    } else if (high || (code >= 0xdc00 && code <= 0xdfff)) output.push(REPLACEMENT, true);
    else output.push(code, false);
  }
  return { ...output.finish(), hasByteOrderMark };
}

/** The UTF-8 decoder of the WHATWG Encoding Standard, which also says where it inserted U+FFFD. */
function decodeBytes(source: Uint8Array): DecodedSource {
  const hasByteOrderMark = source[0] === 0xef && source[1] === 0xbb && source[2] === 0xbf;
  const output = new Output(source.length);
  let needed = 0;
  let seen = 0;
  let lower = 0x80;
  let upper = 0xbf;
  let codePoint = 0;
  let index = hasByteOrderMark ? 3 : 0;
  while (index < source.length) {
    const byte = source[index]!;
    if (needed === 0) {
      index += 1;
      if (byte <= 0x7f) output.push(byte, false);
      else if (byte >= 0xc2 && byte <= 0xdf) {
        needed = 1;
        codePoint = byte & 0x1f;
      } else if (byte >= 0xe0 && byte <= 0xef) {
        if (byte === 0xe0) lower = 0xa0;
        if (byte === 0xed) upper = 0x9f;
        needed = 2;
        codePoint = byte & 0x0f;
      } else if (byte >= 0xf0 && byte <= 0xf4) {
        if (byte === 0xf0) lower = 0x90;
        if (byte === 0xf4) upper = 0x8f;
        needed = 3;
        codePoint = byte & 0x07;
      } else output.push(REPLACEMENT, true);
      continue;
    }
    if (byte < lower || byte > upper) {
      // The byte ends the ill-formed subpart and is read again on its own.
      needed = 0;
      seen = 0;
      codePoint = 0;
      lower = 0x80;
      upper = 0xbf;
      output.push(REPLACEMENT, true);
      continue;
    }
    index += 1;
    lower = 0x80;
    upper = 0xbf;
    codePoint = (codePoint << 6) | (byte & 0x3f);
    seen += 1;
    if (seen === needed) {
      output.pushCodePoint(codePoint);
      needed = 0;
      seen = 0;
      codePoint = 0;
    }
  }
  if (needed !== 0) output.push(REPLACEMENT, true);
  return { ...output.finish(), hasByteOrderMark };
}

/** Decoded code units and the runs of inserted U+FFFD among them. */
class Output {
  private readonly units: Uint16Array;
  private length = 0;
  private readonly runs: InsertedRun[] = [];
  private runStart = -1;

  constructor(capacity: number) {
    this.units = new Uint16Array(capacity);
  }

  /** Write one code unit; `inserted` marks a U+FFFD that decoding put in place of ill-formed input. */
  push(unit: number, inserted: boolean): void {
    if (inserted && this.runStart < 0) this.runStart = this.length;
    if (!inserted) this.closeRun();
    this.units[this.length] = unit;
    this.length += 1;
  }

  pushCodePoint(codePoint: number): void {
    if (codePoint <= 0xffff) {
      this.push(codePoint, false);
      return;
    }
    const offset = codePoint - 0x10000;
    this.push(0xd800 + (offset >> 10), false);
    this.push(0xdc00 + (offset & 0x3ff), false);
  }

  finish(): Omit<DecodedSource, 'hasByteOrderMark'> {
    this.closeRun();
    let text = '';
    const chunk = 0x2000;
    for (let start = 0; start < this.length; start += chunk) {
      text += String.fromCharCode(...this.units.subarray(start, Math.min(start + chunk, this.length)));
    }
    return { text, insertedRuns: this.runs };
  }

  private closeRun(): void {
    if (this.runStart < 0) return;
    this.runs.push({ start: this.runStart, end: this.length });
    this.runStart = -1;
  }
}
