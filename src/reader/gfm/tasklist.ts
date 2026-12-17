// Task list items (spec §1.1, item 3; GFM §5.3).
//
// A list item is a task item when its first block is a paragraph whose source begins with `[ ]`, `[x]` or `[X]` and
// then a space, a tab, a line ending or the paragraph's end. The marker is read on the source once the paragraph's
// link reference definitions are taken: so `\[x] a` holds no marker, `- [a]: /u\n  [x] b` is a task item, and in
// `- [x] [a]: /u` the definition is text. comrak 1.2.0 also decides on the item's first paragraph. cmark-gfm instead
// scans each line of the item where no other block starts for a list marker, the marker and a space or tab
// (`tasklist.c:83`), which the baseline does not follow (spec §1.1).

import type { BlockNode } from '../blocks.ts';
import type { ParagraphFinalisation } from '../extensions.ts';

const C_TAB = 9;
const C_NEWLINE = 10;
const C_SPACE = 32;
const C_OPEN_BRACKET = 91;
const C_CLOSE_BRACKET = 93;
const C_UPPER_X = 88;
const C_LOWER_X = 120;

/** A space, a tab, or the line feed that ends each line of a paragraph's content. */
function isSpaceTabOrLineEnding(code: number): boolean {
  return code === C_SPACE || code === C_TAB || code === C_NEWLINE;
}

/** Whether `paragraph` is the first block of a list item. */
function isFirstInItem(paragraph: BlockNode): boolean {
  const item = paragraph.parent!;
  return item.type === 'listItem' && item.children[0] === paragraph;
}

/**
 * The marker of a task item makes its item checked or unchecked; the paragraph then starts after the marker and the
 * spaces, tabs and line endings after it, and goes when nothing else remains of it.
 */
export const taskListItemMarker: ParagraphFinalisation = (_parser, paragraph) => {
  if (!isFirstInItem(paragraph)) return [];
  const content = paragraph.content;
  const marker = paragraph.contentStart;
  const box = content.charCodeAt(marker + 1);
  if (
    content.charCodeAt(marker) !== C_OPEN_BRACKET ||
    (box !== C_SPACE && box !== C_LOWER_X && box !== C_UPPER_X) ||
    content.charCodeAt(marker + 2) !== C_CLOSE_BRACKET
  ) {
    return [];
  }
  let rest = marker + 3;
  if (rest < content.length && !isSpaceTabOrLineEnding(content.charCodeAt(rest))) return [];
  while (rest < content.length && isSpaceTabOrLineEnding(content.charCodeAt(rest))) rest += 1;
  paragraph.parent!.checked = box !== C_SPACE;
  paragraph.contentStart = rest;
  if (rest < content.length) paragraph.start = paragraph.map!.sourceAt(rest);
  return [];
};
