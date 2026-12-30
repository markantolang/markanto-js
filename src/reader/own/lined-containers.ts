// Lined containers (spec §3.3).
//
// An underscore fence is up to 3 spaces of indentation, exactly 3 `_` and optional spaces or tabs. Under a paragraph
// of one line that starts with a letter and stands in the document, it opens a lined container, whose header that
// line is; the next underscore fence whose innermost container block is the container closes it. It is tried before
// the thematic break, which reads the line otherwise. A container that the document's end leaves open warns
// `container/unclosed` and gives its header line, its fence and its children back to the document as they read in
// the baseline (fallback A).

import { type BlockNode, type BlockParser, innermostContainerBlock, newBlock } from '../blocks.ts';
import type { BlockBehaviour, BlockStart } from '../extensions.ts';
import { isLetter } from '../unicode.ts';
import { readHeader } from './fenced-containers.ts';

const C_TAB = 9;
const C_SPACE = 32;

/** Whether `line` is an underscore fence from `start`, after its indentation: `___` and optional spaces or tabs. */
function isUnderscoreFence(line: string, start: number): boolean {
  if (!line.startsWith('___', start)) return false;
  for (let i = start + 3; i < line.length; i += 1) {
    const code = line.charCodeAt(i);
    if (code !== C_SPACE && code !== C_TAB) return false;
  }
  return true;
}

/** Steps 1 to 4, at a block start on an underscore fence. */
export const underscoreFenceStart: BlockStart = (parser, container) => {
  if (parser.indented || !isUnderscoreFence(parser.currentLine, parser.nextNonspace)) return 0;
  const innermost = innermostContainerBlock(container);
  if (innermost.type === 'linedContainer') {
    // 1. Close the lined container that the line reaches, and every block open inside it.
    parser.closeUnmatchedBlocks();
    while (parser.tip !== innermost) parser.finalize(parser.tip);
    innermost.closedByItsEnd = true;
    parser.holdLine(innermost);
    parser.finalize(innermost);
    parser.advanceOffset(parser.currentLine.length - parser.offset, false);
    return 2;
  }
  // 2. A paragraph of one line, a child of the document that the line reaches, starting with a letter, is open above.
  if (
    innermost.type !== 'document' || container.type !== 'paragraph' || container.startLine !== container.endLine ||
    !isLetter(container.content.codePointAt(0)!)
  ) {
    // 4. Otherwise the line reads as in the baseline.
    return 0;
  }
  // 3. Remove the paragraph, and keep its line as the header line.
  const headerLine = parser.removeTip();
  const block = parser.addChild('linedContainer', parser.nextNonspace);
  block.fence = newBlock('thematicBreak', block.start, parser.lineNumber, block.depth);
  block.fence.open = false;
  block.fence.end = parser.lineContentEnd;
  block.headerLine = headerLine;
  block.start = headerLine.start;
  block.startLine = headerLine.startLine;
  block.opener = { start: headerLine.start, end: parser.lineContentEnd };
  parser.advanceOffset(parser.currentLine.length - parser.offset, false);
  return 2;
};

/** Steps 5 to 9, when a lined container closes: at its fence, or at the end of the document. */
function closeLinedContainer(parser: BlockParser, block: BlockNode): void {
  const headerLine = block.headerLine!;
  if (block.closedByItsEnd) {
    // 5. Read the header line as a header (§3.2), without its line ending.
    block.header = readHeader(parser.reading, headerLine.content.slice(0, -1), headerLine.start);
    return;
  }
  // 6. to 8. The header line's paragraph, the fence as a thematic break, and the children take the container's place.
  const document = block.parent!;
  document.children.pop();
  document.children.push(headerLine);
  parser.appendBlock(document, block.fence!);
  for (const child of block.children) {
    child.parent = document;
    document.children.push(child);
  }
  block.children.length = 0;
  // 9.
  parser.reading.warnings.push({
    code: 'container/unclosed',
    message: 'No underscore fence closes this lined container, so its header line and fence read as in the baseline.',
    span: block.opener!,
  });
}

/** A lined container continues on every line until it closes. */
export const linedContainerBlock: BlockBehaviour = {
  continue: null,
  finalize: closeLinedContainer,
  acceptsLines: false,
};
