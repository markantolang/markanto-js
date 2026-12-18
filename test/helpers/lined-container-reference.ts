/**
 * A second reading of lined containers (spec §3.3 steps 1 to 9), for build 2a. It shares no code with src/.
 *
 * It reads sources whose lines each stand at the document level, with at most 3 spaces of indentation: blank lines,
 * underscore fences, other thematic breaks (`***`, `____`, `_ _ _`), and paragraph text. A text line may end with a
 * well-formed line-end ID `{#identifier}`, after a space or not; it holds no other brace, and nothing that opens
 * another block (CommonMark §4, §5). Other lines are outside its domain.
 *
 * Its reading is the blocks of the document, in the order of the source, each as its kind and lines, with the blocks
 * of a lined container indented below it:
 * - `lined H-C` for a lined container whose header line is H and whose closing fence is on line C, and `#id` when the
 *   header's brace group gives it one (§3.2);
 * - `paragraph L` for a paragraph whose first line is L, and `#id` when a line-end ID on its last line gives it one
 *   (§3.1 step 5);
 * - `thematicBreak L`;
 * and the lines of the `container/unclosed` warnings, each the header line of its container.
 */

export interface LinedReading {
  readonly blocks: readonly string[];
  readonly unclosed: readonly number[];
}

/** What a reading met, so that a test can tell that its sources hold the cases it is meant for. */
export interface LinedCounts {
  /** Lined containers that an underscore fence closes (step 1). */
  closed: number;
  /** Lined containers still open at the end of the document (steps 6 to 9). */
  unclosed: number;
  /** Underscore fences after an open paragraph of the document that opens nothing: of two lines or more (2.3), or
   * whose line starts with no letter (2.4). */
  fenceAfterOtherParagraph: number;
  /** Underscore fences that close a lined container whose last block is an open paragraph. */
  fenceClosesParagraph: number;
  /** Lined containers that their header's brace group gives an `id`. */
  headerIds: number;
}

/** An underscore fence: up to 3 spaces of indentation, exactly 3 `_`, and optional spaces or tabs. */
const isUnderscoreFence = (line: string) => /^ {0,3}___[ \t]*$/u.test(line);
/** A thematic break of this domain other than an underscore fence (CommonMark §4.1). */
const isOtherThematicBreak = (line: string) => /^ {0,3}(\*\*\*|_{4,}|_ _ _)[ \t]*$/u.test(line);
const isBlank = (line: string) => /^[ \t]*$/u.test(line);
/** A line indented 4 columns, or one that may start a block of CommonMark or of Markanto other than a paragraph. */
const opensOtherBlock = (line: string) => /^( {4}|\t| {0,3}([-+*#>:<[|`~={]|\d+[.)]))/u.test(line);

/** The identifier of a well-formed line-end ID at the end of `line`, after a space or a tab (§3.1). */
function lineEndId(line: string): string | null {
  return /[ \t]\{#([A-Za-z0-9_-]+)\}[ \t]*$/u.exec(line)?.[1] ?? null;
}

/** The identifier of a brace group `{#identifier}` that ends a header line, with or without a space before it. */
function headerId(line: string): string | null {
  return /\{#([A-Za-z0-9_-]+)\}[ \t]*$/u.exec(line)?.[1] ?? null;
}

interface Paragraph {
  readonly kind: 'paragraph';
  readonly lines: string[];
  readonly first: number;
}
interface ThematicBreak {
  readonly kind: 'thematicBreak';
  readonly line: number;
}
interface Lined {
  readonly kind: 'lined';
  readonly header: string;
  readonly headerLine: number;
  readonly fenceLine: number;
  readonly children: (Paragraph | ThematicBreak)[];
  closingLine: number;
}
type Block = Paragraph | ThematicBreak | Lined;

export function readLinedContainers(source: string, counts?: LinedCounts): LinedReading {
  const blocks: Block[] = [];
  const unclosed: number[] = [];
  let lined: Lined | null = null;
  let paragraph: Paragraph | null = null;

  const add = (block: Paragraph | ThematicBreak) => {
    if (lined === null) blocks.push(block);
    else lined.children.push(block);
  };

  for (const [index, line] of source.split('\n').entries()) {
    const number = index + 1;
    if (!isBlank(line) && !isUnderscoreFence(line) && !isOtherThematicBreak(line) && opensOtherBlock(line)) {
      throw new Error(`line ${number} opens a block outside the domain`);
    }
    if (isUnderscoreFence(line)) {
      if (lined !== null) {
        // 1. The line reaches the open lined container: close it, and the paragraph open inside it.
        if (counts !== undefined && paragraph !== null) counts.fenceClosesParagraph += 1;
        lined.closingLine = number;
        if (counts !== undefined) {
          counts.closed += 1;
          if (headerId(lined.header) !== null) counts.headerIds += 1;
        }
        lined = null;
        paragraph = null;
        continue;
      }
      // 2. An open paragraph of the document, of one line, that starts with a letter.
      if (paragraph !== null && paragraph.lines.length === 1 && /^\p{L}/u.test(paragraph.lines[0]!.trimStart())) {
        // 3. The paragraph's line is the header line.
        blocks.pop();
        lined = { kind: 'lined', header: paragraph.lines[0]!, headerLine: paragraph.first, fenceLine: number,
          children: [], closingLine: 0 };
        blocks.push(lined);
        paragraph = null;
        continue;
      }
      if (counts !== undefined && paragraph !== null) counts.fenceAfterOtherParagraph += 1;
      // 4. The line reads as in the baseline: a thematic break, which interrupts a paragraph.
      paragraph = null;
      add({ kind: 'thematicBreak', line: number });
      continue;
    }
    if (isOtherThematicBreak(line)) {
      paragraph = null;
      add({ kind: 'thematicBreak', line: number });
    } else if (isBlank(line)) {
      paragraph = null;
    } else if (paragraph !== null) {
      paragraph.lines.push(line);
    } else {
      paragraph = { kind: 'paragraph', lines: [line], first: number };
      add(paragraph);
    }
  }

  const reading: string[] = [];
  const paragraphEntry = (block: Paragraph) => {
    const id = lineEndId(block.lines[block.lines.length - 1]!);
    return `paragraph ${block.first}${id === null ? '' : ` #${id}`}`;
  };
  for (const block of blocks) {
    if (block.kind === 'paragraph') {
      reading.push(paragraphEntry(block));
    } else if (block.kind === 'thematicBreak') {
      reading.push(`thematicBreak ${block.line}`);
    } else if (block.closingLine === 0) {
      // 6. to 8. A lined container still open: a paragraph of its header line, a thematic break of its fence, and its
      // blocks after them; 9. it warns.
      if (counts !== undefined) counts.unclosed += 1;
      reading.push(paragraphEntry({ kind: 'paragraph', lines: [block.header], first: block.headerLine }));
      reading.push(`thematicBreak ${block.fenceLine}`);
      for (const child of block.children) {
        reading.push(child.kind === 'paragraph' ? paragraphEntry(child) : `thematicBreak ${child.line}`);
      }
      unclosed.push(block.headerLine);
    } else {
      // 5. A closed one reads its header line as a header (§3.2).
      const id = headerId(block.header);
      reading.push(`lined ${block.headerLine}-${block.closingLine}${id === null ? '' : ` #${id}`}`);
      for (const child of block.children) {
        reading.push(`  ${child.kind === 'paragraph' ? paragraphEntry(child) : `thematicBreak ${child.line}`}`);
      }
    }
  }
  return { blocks: reading, unclosed };
}
