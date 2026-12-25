/**
 * The front matter of a Markdown file, which the commands leave as it stands. It is no part of the language, so that
 * `parse` reads its lines as any other.
 *
 * A fence line is three hyphens and optional spaces or tabs. One that is the first line of the file, after an optional
 * byte order mark, opens the front matter, and the next one closes it. Fence lines and line endings are ASCII, so the
 * file is split as bytes, before anything decodes it.
 */

/** What a file starts with. */
export type FrontMatter =
  | { readonly kind: 'none' }
  /** The header ends at the offset `end`, after the line ending of the closing line, and holds `lines` lines. */
  | { readonly kind: 'closed'; readonly end: number; readonly lines: number }
  /** No line closes it. Its opener stands at `column` of line 1; a byte order mark takes a column. */
  | { readonly kind: 'unclosed'; readonly column: number };

const TAB = 0x09;
const LINE_FEED = 0x0a;
const CARRIAGE_RETURN = 0x0d;
const SPACE = 0x20;
const HYPHEN = 0x2d;

export function frontMatterOf(file: Uint8Array): FrontMatter {
  const start = file[0] === 0xef && file[1] === 0xbb && file[2] === 0xbf ? 3 : 0;
  if (!isFenceLine(file, start)) return { kind: 'none' };
  let lines = 1;
  for (let line = nextLine(file, start); line < file.length; line = nextLine(file, line)) {
    lines += 1;
    if (isFenceLine(file, line)) return { kind: 'closed', end: nextLine(file, line), lines };
  }
  return { kind: 'unclosed', column: start === 0 ? 1 : 2 };
}

/** Whether the line at `start` is three hyphens and optional spaces or tabs. */
function isFenceLine(file: Uint8Array, start: number): boolean {
  for (let index = start; index < start + 3; index += 1) if (file[index] !== HYPHEN) return false;
  let end = start + 3;
  while (file[end] === SPACE || file[end] === TAB) end += 1;
  return end === file.length || file[end] === LINE_FEED || file[end] === CARRIAGE_RETURN;
}

/** The start of the line after the one at `start`: after a line feed, a carriage return, or both in this order. */
function nextLine(file: Uint8Array, start: number): number {
  let end = start;
  while (end < file.length && file[end] !== LINE_FEED && file[end] !== CARRIAGE_RETURN) end += 1;
  if (file[end] === CARRIAGE_RETURN && file[end + 1] === LINE_FEED) end += 1;
  return Math.min(end + 1, file.length);
}
