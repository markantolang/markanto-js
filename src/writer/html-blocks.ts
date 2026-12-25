/** Where the HTML blocks of CommonMark §4.6 begin and end, as far as the lines around them depend on it (spec §6.1). */

import { reHtmlBlockClose, reHtmlBlockOpen } from '../reader/blocks.ts';

const CONDITIONS = [1, 2, 3, 4, 5, 6, 7];

/** The start condition that `line` meets, after up to 3 spaces, or 0 when no HTML block begins there. */
export function htmlStartCondition(line: string): number {
  const start = /^ {0,3}/.exec(line)![0].length;
  const isMet = (condition: number): boolean => {
    const open = reHtmlBlockOpen[condition]!;
    open.lastIndex = start;
    return open.test(line);
  };
  return CONDITIONS.find(isMet) ?? 0;
}

/**
 * What ends the HTML block of `value`: one of its own lines; the blank line after it (conditions 6 and 7); or nothing
 * but the end of its container, since a blank line belongs to it.
 */
export function endOfHtmlBlock(value: string): 'line' | 'blankLine' | 'container' {
  // The value may begin with a tab, which reaches fewer columns after a marker than at a line start (§6.1 rule 6.1).
  const condition = htmlStartCondition(value.replace(/^[ \t]+/, '').split('\n', 1)[0]!);
  const close = reHtmlBlockClose[condition];
  if (condition === 0 || close === undefined) return 'blankLine';
  return close.test(value) ? 'line' : 'container';
}
