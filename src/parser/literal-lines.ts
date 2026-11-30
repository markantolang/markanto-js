import type { InlineWork } from './inline/work.ts';
import type { PhysicalLine } from '../source/index.ts';
import { findInSlice } from '../source/search.ts';
import { leadingSpaces, onlyAsciiBlank, runLength } from './blocks.ts';

export function codeFenceOpener(text: string, line: PhysicalLine, work?: InlineWork): { char: number; length: number } | null {
  const indent = leadingSpaces(text, line);
  if (indent > 3) return null;
  const start = line.start + indent;
  const code = text.charCodeAt(start);
  if (code !== 0x60 && code !== 0x7e) return null;
  const length = runLength(text, start, code, line.contentEnd, work);
  if (length < 3) return null;
  // A backtick fence's info token may not contain a backtick (spec §2.4); with
  // one, the line is a paragraph whose leading run opens an inline code span.
  if (code === 0x60) {
    for (let index = start + length; index < line.contentEnd; index += 1) {
      work?.step();
      if (text.charCodeAt(index) === 0x60) return null;
    }
  }
  return { char: code, length };
}

export function codeFenceCloser(text: string, line: PhysicalLine, char: number, length: number): boolean {
  const indent = leadingSpaces(text, line);
  if (indent > 3) return false;
  const start = line.start + indent;
  const run = runLength(text, start, char, line.contentEnd);
  return run >= length && onlyAsciiBlank(text, start + run, line.contentEnd);
}

export function commentContentStart(text: string, line: PhysicalLine): number {
  const indent = leadingSpaces(text, line);
  if (indent > 3) return -1;
  if (!text.startsWith('<!--', line.start + indent)) return -1;
  return line.start + indent + 4;
}

export function commentCloseOnLine(text: string, line: PhysicalLine, searchStart: number): number {
  return findInSlice(text, '-->', searchStart, line.contentEnd);
}
