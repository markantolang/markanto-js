/**
 * A second reading of lined containers (spec §3.3 steps 1 to 9, and the header of §3.2), for build 2a. It shares no
 * code with src/.
 *
 * It reads sources of lines that end in LF, CR LF or CR, each at the document level. A line holds indentation of
 * spaces and tabs, a tab up to the next multiple of 4 columns, and one content:
 * - nothing;
 * - after up to 3 columns, an underscore fence `___`, or a thematic break of 4 or more `_`, and spaces or tabs or none;
 * - text: the shared alphabet (test/helpers/reference-lines.ts), not empty, and at its end an ID brace
 *   `{#identifier}` with a well-formed identifier, after a space or a tab or not, and spaces or tabs, or none. After
 *   4 columns or more it is indented code, or continues the open paragraph.
 * Of CommonMark it reads what such lines open and continue: paragraphs (§4.8), thematic breaks (§4.1), indented code
 * blocks (§4.4) and blank lines; of §3.1, the line-end ID of a paragraph (step 5). It refuses, naming the line, every
 * other line: so `-x`, `-- -`, `***` and `__`.
 *
 * A header line starts with a letter when the runtime's Unicode property `\p{L}` says so. That is independent of the
 * reader, which reads letters from its own tables of Unicode 18.0.0 (src/reader/unicode.ts); and on the characters
 * that start a text of the domain, the two agree, as the test checks.
 *
 * Its reading is the blocks of the document, in the order of the source, each as its kind and lines, with the blocks
 * of a lined container indented below it:
 * - `lined H-C` for a lined container whose header line is H and whose closing fence is on line C, its container
 *   type, its title as JSON when it has one, and `#id` when the header's brace group gives it one (§3.2);
 * - `paragraph L` for a paragraph whose first line is L, `#id` when a line-end ID on its last line gives it one, and
 *   its source text, from its first character to the end of its last line (spec §7.3);
 * - `thematicBreak L`, and `codeBlock L`;
 * and the lines of the `container/unclosed` warnings, each the header line of its container.
 */

import {
  expandTabs,
  isBlank,
  isPlainText,
  outsideDomain,
  sourceLines,
  sourceText,
  spacesAt,
} from './reference-lines.ts';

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
  /** Closed lined containers that their header's brace group gives an `id`, those with a title, and those whose
   * header starts with a letter beyond ASCII. */
  headerIds: number;
  titles: number;
  lettersBeyondAscii: number;
  /** Lines indented with a tab, and indented code blocks. */
  tabIndented: number;
  indentedCode: number;
}

/** An underscore fence, after its indentation: exactly 3 `_`, and optional spaces or tabs. */
const isUnderscoreFence = (content: string) => /^___[ \t]*$/u.test(content);
/** A line of 4 or more `_`, a thematic break, after its indentation (CommonMark §4.1). */
const isOtherThematicBreak = (content: string) => /^_{4,}[ \t]*$/u.test(content);
/** Text of this domain, after its indentation. */
const isText = (content: string) => {
  const text = content.replace(/\{#[A-Za-z0-9_-]+\}[ \t]*$/u, '');
  return text !== '' && isPlainText(text);
};

/** A line-end ID at the end of a paragraph's last line, after a space or a tab (§3.1 step 5). */
const lineEndId = (line: string) => /[ \t]\{#([A-Za-z0-9_-]+)\}[ \t]*$/u.exec(line);

/**
 * The header line of a lined container read as §3.2 steps 1 to 9 read one of this domain: its brace group at the end
 * gives the `id`; the run of TYPE characters at its start, which here are all characters but spaces, tabs and
 * braces, is the container type; and the rest, after the spaces or tabs that follow the type, is the title.
 */
function readHeader(line: string): { type: string; title: string; id: string | null } {
  // 1.
  let rest = line.replace(/^[ \t]+|[ \t]+$/gu, '');
  // 2. to 4.
  const brace = /[ \t]*\{#([A-Za-z0-9_-]+)\}$/u.exec(rest);
  if (brace !== null) rest = rest.slice(0, brace.index);
  // 5. to 7.
  const type = /^[^ \t{}]*/u.exec(rest)![0];
  rest = rest.slice(type.length).replace(/^[ \t]+/u, '');
  // 8. and 9.
  return { type, title: rest, id: brace?.[1] ?? null };
}

interface Paragraph {
  readonly kind: 'paragraph';
  /** Each line from its first character after its indentation. */
  readonly lines: string[];
  readonly first: number;
  /** Where the first line's content starts in its source line, and the last line. */
  readonly start: number;
  last: number;
}
interface Leaf {
  readonly kind: 'thematicBreak' | 'codeBlock';
  readonly line: number;
}
interface Lined {
  readonly kind: 'lined';
  /** The paragraph of the header line, which stays in its place when the container is unclosed. */
  readonly header: Paragraph;
  readonly fenceLine: number;
  readonly children: (Paragraph | Leaf)[];
  closingLine: number;
}
type Block = Paragraph | Leaf | Lined;

export function readLinedContainers(source: string, counts?: LinedCounts): LinedReading {
  const lines = sourceLines(source);
  const blocks: Block[] = [];
  const unclosed: number[] = [];
  let lined: Lined | null = null;
  // The open paragraph or indented code block, the last block of the document or of the open lined container.
  let paragraph: Paragraph | null = null;
  let code: Leaf | null = null;

  const add = <T extends Paragraph | Leaf>(block: T): T => {
    if (lined === null) blocks.push(block);
    else lined.children.push(block);
    return block;
  };

  for (const [index, { text: sourceLine }] of lines.entries()) {
    const number = index + 1;
    if (counts !== undefined && /^ *\t/u.test(sourceLine)) counts.tabIndented += 1;
    const line = expandTabs(sourceLine, 0);
    const indent = spacesAt(line, 0);
    const content = line.slice(indent);
    if (isBlank(content)) {
      paragraph = null;
      continue;
    }
    const fence = indent <= 3 && isUnderscoreFence(content);
    const thematicBreak = indent <= 3 && isOtherThematicBreak(content);
    if (!fence && !thematicBreak && !isText(content)) throw outsideDomain(number, sourceLine, 'holds text');
    if (paragraph !== null && !fence && !thematicBreak) {
      // A continuation line of the open paragraph.
      paragraph.lines.push(content);
      paragraph.last = number;
      continue;
    }
    if (indent > 3) {
      // A line of the open code block, or the first line of an indented code block.
      if (code === null) {
        if (counts !== undefined) counts.indentedCode += 1;
        code = add({ kind: 'codeBlock', line: number });
      }
      continue;
    }
    code = null;
    if (fence) {
      if (lined !== null) {
        // 1. The line reaches the open lined container: close it, and the paragraph open inside it.
        if (counts !== undefined && paragraph !== null) counts.fenceClosesParagraph += 1;
        lined.closingLine = number;
        if (counts !== undefined) counts.closed += 1;
        lined = null;
        paragraph = null;
        continue;
      }
      // 2. An open paragraph of the document, of one line, that starts with a letter.
      if (paragraph !== null && paragraph.lines.length === 1 && /^\p{L}/u.test(paragraph.lines[0]!)) {
        // 3. The paragraph's line is the header line.
        blocks.pop();
        lined = { kind: 'lined', header: paragraph, fenceLine: number, children: [], closingLine: 0 };
        blocks.push(lined);
        paragraph = null;
        continue;
      }
      if (counts !== undefined && paragraph !== null) counts.fenceAfterOtherParagraph += 1;
    }
    // 4. The line reads as in the baseline: a thematic break, which interrupts a paragraph; or a paragraph opens.
    paragraph = null;
    if (fence || thematicBreak) {
      add({ kind: 'thematicBreak', line: number });
    } else {
      // The content is the end of its source line, as tabs are written as spaces only before it.
      const start = sourceLine.length - content.length;
      paragraph = add({ kind: 'paragraph', lines: [content], first: number, start, last: number });
    }
  }

  const reading: string[] = [];
  const entry = (block: Paragraph | Leaf) => {
    if (block.kind !== 'paragraph') return `${block.kind} ${block.line}`;
    const id = lineEndId(block.lines[block.lines.length - 1]!);
    const end = lines[block.last - 1]!.text.length;
    const text = sourceText(source, lines, [block.first, block.start], [block.last, end]);
    return [`paragraph ${block.first}`, id === null ? '' : `#${id[1]}`, JSON.stringify(text)].filter(Boolean).join(' ');
  };
  for (const block of blocks) {
    if (block.kind !== 'lined') {
      reading.push(entry(block));
    } else if (block.closingLine === 0) {
      // 6. to 8. A lined container still open: a paragraph of its header line, a thematic break of its fence, and its
      // blocks after them; 9. it warns.
      if (counts !== undefined) counts.unclosed += 1;
      reading.push(entry(block.header));
      reading.push(`thematicBreak ${block.fenceLine}`);
      for (const child of block.children) reading.push(entry(child));
      unclosed.push(block.header.first);
    } else {
      // 5. A closed one reads its header line as a header (§3.2).
      const header = readHeader(block.header.lines[0]!);
      if (counts !== undefined) {
        if (header.id !== null) counts.headerIds += 1;
        if (header.title !== '') counts.titles += 1;
        if (/^[^\0-\x7f]/u.test(header.type)) counts.lettersBeyondAscii += 1;
      }
      const title = header.title === '' ? '' : JSON.stringify(header.title);
      const id = header.id === null ? '' : `#${header.id}`;
      const span = `${block.header.first}-${block.closingLine}`;
      reading.push(['lined', span, header.type, title, id].filter(Boolean).join(' '));
      for (const child of block.children) reading.push(`  ${entry(child)}`);
    }
  }
  return { blocks: reading, unclosed };
}
