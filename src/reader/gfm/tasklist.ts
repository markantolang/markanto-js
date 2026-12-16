// Task list items, after cmark-gfm 0.29.0.gfm.14, extensions/tasklist.c and the `tasklist` rule of
// extensions/ext_scanners.re.
//
// Copyright (c) 2014, John MacFarlane. BSD-2-Clause; the full notice stands in THIRD_PARTY_NOTICES.md.
//
// When no other block starts in a list item, a line that begins with a list marker, `[ ]`, `[x]` or `[X]`, and a space
// or a tab makes the item a task item (`tasklist.c:83`). The rule in ext_scanners.re reads `"[x]"`, and takes `[X]` by
// design: cmark-gfm's Makefile runs re2c with `--case-insensitive`, which makes its quoted strings match either case,
// as the generated ext_scanners.c does. The line is scanned from its first character, as cmark-gfm scans it. Whether the item is checked comes from its own marker: cmark-gfm looks for `[x]` or
// `[X]` anywhere in the line (`tasklist.c:92`), which the baseline of spec §1.1 does not follow
// (`baseline.task-later-x`).

import type { BlockStart } from '../extensions.ts';

const C_SPACE = 32;

/** cmark-gfm's `spacechar`: space, tab, vertical tab, form feed. */
function isSpacechar(code: number): boolean {
  return code === 32 || code === 9 || code === 11 || code === 12;
}

/**
 * `spacechar* ("-"|"+"|"*"|[0-9]+ .) spacechar+ ("[ ]"|"[x]"|"[X]") spacechar+` at the start of `line`: the offset of
 * the `[`, or -1.
 */
function scanTasklist(line: string): number {
  let i = 0;
  while (isSpacechar(line.charCodeAt(i))) i += 1;
  const marker = line.charCodeAt(i);
  if (marker === 45 || marker === 43 || marker === 42) return scanBox(line, i + 1);
  if (!isDigit(marker)) return -1;
  const digitsStart = i;
  while (isDigit(line.charCodeAt(i))) i += 1;
  // re2c's `.` takes any one character: the one after the digits, or else the last digit.
  const afterDigits = i < line.length ? scanBox(line, i + 1) : -1;
  return afterDigits === -1 && i - digitsStart >= 2 ? scanBox(line, i) : afterDigits;
}

function isDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

/** `spacechar+ ("[ ]"|"[x]"|"[X]") spacechar+` at `from`: the offset of the `[`, or -1. */
function scanBox(line: string, from: number): number {
  let i = from;
  if (!isSpacechar(line.charCodeAt(i))) return -1;
  while (isSpacechar(line.charCodeAt(i))) i += 1;
  const box = line.slice(i, i + 3);
  if (box !== '[ ]' && box !== '[x]' && box !== '[X]') return -1;
  return isSpacechar(line.charCodeAt(i + 3)) ? i : -1;
}

export const taskListItemStart: BlockStart = (parser, container) => {
  if (container.type !== 'listItem') return 0;
  const box = scanTasklist(parser.currentLine);
  if (box === -1) return 0;
  parser.advanceOffset(3, false);
  container.checked = parser.currentLine.charCodeAt(box + 1) !== C_SPACE;
  // The rest of the line is the item's text; no other block starts on it.
  parser.findNextNonspace();
  return 2;
};
