// Definition lists (spec §3.5).
//
// A definition marker is a `:` after up to 3 spaces of indentation, followed by a space, a tab or the end of the
// line; its content column is found as after a bullet list marker. Under a paragraph of the innermost container block
// that the line reaches, it makes the paragraph the term of a definition item; under a definition list, it adds a
// definition details to the list's last item. Otherwise the line reads as in the baseline, and warns nothing.
//
// A definition list and its items continue on every line; their details decide, as a list's items do.

import {
  advancePastMarker,
  blankLineBetween,
  type BlockNode,
  type BlockParser,
  continuesAtColumn,
  innermostContainerBlock,
  linkReferenceDefinitions,
} from '../blocks.ts';
import type { BlockBehaviour, BlockStart } from '../extensions.ts';
import { readBlockId } from './block-id.ts';

const C_TAB = 9;
const C_SPACE = 32;
const C_COLON = 58;

/** Whether `line` holds a definition marker at `start`: `:` and a space, a tab or the end of the line. */
function isDefinitionMarker(line: string, start: number): boolean {
  if (line.charCodeAt(start) !== C_COLON) return false;
  const next = line.charCodeAt(start + 1);
  return start + 1 === line.length || next === C_SPACE || next === C_TAB;
}

/** Add a definition details at the marker to the item at the tip, with the marker's content column. */
function addDetails(parser: BlockParser): void {
  const markerStart = parser.nextNonspace;
  const markerOffset = parser.indent;
  parser.advanceNextNonspace();
  const padding = advancePastMarker(parser, 1);
  const details = parser.addChild('definitionDetails', markerStart);
  details.contentColumn = markerOffset + padding;
}

/** Steps 1 to 13, at a block start on a definition marker. */
export const definitionMarkerStart: BlockStart = (parser, container) => {
  if (parser.indented || !isDefinitionMarker(parser.currentLine, parser.nextNonspace)) return 0;
  const innermost = innermostContainerBlock(container);
  const last = innermost.children[innermost.children.length - 1];
  if (last?.type === 'definitionList') {
    // 3. The line reaches the list's last item, which takes another details.
    parser.closeUnmatchedBlocks();
    addDetails(parser);
    return 1;
  }
  // 4. Without a paragraph above, the line reads as in the baseline.
  if (last?.type !== 'paragraph') return 0;
  // 1. An open paragraph makes a tight item, 2. a closed one a loose item.
  const paragraph = last;
  const tight = paragraph.open;
  parser.closeUnmatchedBlocks();
  // 5. Finalise the paragraph: take its link reference definitions, which stay in its place, and read its block ID.
  // The spec finalises a closed paragraph when it closes; this reader finalises paragraphs once the block phase ends
  // (`finalizeParagraphs`), so a closed one finalises here too, before it leaves the tree as a term.
  if (paragraph.open) parser.removeTip();
  else innermost.children.pop();
  for (const definition of linkReferenceDefinitions(parser, paragraph)) innermost.children.push(definition);
  readBlockId(parser, paragraph);
  // 6. When nothing remains of the paragraph, the line starts one, which takes the line as a paragraph's first line.
  if (paragraph.contentStart >= paragraph.content.length) {
    parser.openParagraph();
    return 2;
  }
  // 7. and 8. The paragraph is out of its container; the block before it is its previous sibling.
  const previous = innermost.children[innermost.children.length - 1];
  let list: BlockNode;
  if (previous?.type === 'definitionList') {
    // 9.
    parser.reopen(previous);
    list = previous;
  } else {
    // 10.
    list = parser.addChild('definitionList', parser.nextNonspace);
    list.start = paragraph.start;
    list.startLine = paragraph.startLine;
  }
  const item = parser.addChild('definitionItem', parser.nextNonspace);
  item.start = paragraph.start;
  item.startLine = paragraph.startLine;
  item.tight = tight;
  // 11.
  item.id = paragraph.id;
  // 12. The paragraph's inline content is the term.
  item.content = paragraph.content;
  item.contentStart = paragraph.contentStart;
  item.map = paragraph.map;
  // 13.
  addDetails(parser);
  return 1;
};

/** Steps 14 to 16: a loose item stays loose; otherwise a blank line between two blocks of a details loosens it. */
function decideTight(_parser: BlockParser, item: BlockNode): void {
  if (item.tight) item.tight = !item.children.some((details) => blankLineBetween(details.children));
}

export const definitionListBlock: BlockBehaviour = {
  continue: null,
  finalize: () => {},
  acceptsLines: false,
};

export const definitionItemBlock: BlockBehaviour = {
  continue: null,
  finalize: decideTight,
  acceptsLines: false,
};

/** A details continues on a line indented to its content column, and on a blank line once it holds a block. */
export const definitionDetailsBlock: BlockBehaviour = {
  continue: (parser, details) => continuesAtColumn(parser, details, details.contentColumn),
  finalize: () => {},
  acceptsLines: false,
};
