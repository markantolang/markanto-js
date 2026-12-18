/**
 * A second reading of block IDs (spec §3.1 steps 1 to 17), for build 2a. It shares no code with src/.
 *
 * It reads sources of lines that end in LF, CR LF or CR. Each line holds container prefixes and one content. The
 * prefixes are block quote markers `>` with their optional space, bullet list markers `-` with spaces or tabs after
 * them, and indentation of spaces and tabs, a tab up to the next multiple of 4 columns. The content is one of the
 * blocks that §3.1 names:
 * - nothing;
 * - an ATX heading `#` to `######`, alone or with spaces or tabs and text after it;
 * - a fence of 3 backticks, or 3 or more to close one, with no info string;
 * - a line of `=` or of `-`, a setext underline after a paragraph line;
 * - a thematic break of 3 or more `*` or `-`, with spaces or tabs between them;
 * - a block-ID line;
 * - text: the shared alphabet (test/helpers/reference-lines.ts), and ID braces anywhere whose characters are of it,
 *   `_`, `-`, `{` or `#`; or a line of `=`.
 * Of CommonMark it reads what such lines open and continue: block quotes (§5.1), list items and their lists (§5.2,
 * §5.3), paragraphs and their lazy continuation lines (§4.8, §5.1), ATX and setext headings (§4.2, §4.3), thematic
 * breaks (§4.1), indented and fenced code blocks (§4.4, §4.5), and blank lines. A line of a code block may hold
 * anything. It refuses, naming the line, every other line, so a credit line of §3.6 too, and a list item whose content
 * starts with indented code.
 *
 * Its reading is the blocks, in the order of the source, each as its type in the tree, its first line, `#id` when it
 * has one, and for a paragraph its source text, from its first character to the end of its last line (spec §7.3); and
 * the `block-id/*` warnings, each as its code and line, in the order of the lines.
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

export interface BlockIdReading {
  readonly blocks: readonly string[];
  readonly warnings: readonly string[];
}

/** What a reading met, so that a test can tell that its sources hold the cases it is meant for. */
export interface BlockIdCounts {
  /** Blocks that an ID-line block after them names (step 14), by type. */
  named: Record<string, number>;
  /** Paragraphs and headings that a block-ID line after an earlier line gives an `id` (step 4), and those that a
   * line-end ID gives one (step 5), the later of two ID braces that end at one place among them. */
  fromIdLine: number;
  fromLineEnd: number;
  laterOfTwo: number;
  /** Identifiers with a digit, `_` or `-`. */
  identifiersBeyondLetters: number;
  /** ID-line blocks after a paragraph line, that would have been a lazy continuation line of it. */
  notLazy: number;
  /** Block-ID lines at a block start after a line of block quote markers only, which open no ID-line block; and
   * those after an empty list item, which open one. */
  afterQuoteMarkers: number;
  afterEmptyItem: number;
  /** Lines indented with a tab, and indented code blocks. */
  tabIndented: number;
  indentedCode: number;
}

type Kind =
  | 'document'
  | 'blockQuote'
  | 'list'
  | 'listItem'
  | 'paragraph'
  | 'heading'
  | 'thematicBreak'
  | 'codeBlock'
  | 'idLine';

interface Block {
  kind: Kind;
  readonly parent: Block | null;
  readonly first: number;
  /** The last line that holds some of the block. */
  last: number;
  readonly children: Block[];
  /** A paragraph's or heading's lines of inline content, each without its indentation; an ID-line block's line. */
  readonly lines: string[];
  /** Where a paragraph's or ID-line block's first line of content starts in its source line. */
  start: number;
  id: string | null;
  /** A list item's content column, counted from its container's content. */
  readonly width: number;
}

// An ID brace is `{#`, characters other than `}`, and `}`.
const isBlockIdLine = (text: string) => /^ {0,3}\{#[^}]*\}[ \t]*$/u.test(text);
/** The text before a line-end ID and the ID brace; of two that end at one place, the later, as `.*` takes the most. */
const lineEndId = (text: string) => /^(.*[ \t])(\{#[^}]*\})[ \t]*$/u.exec(text);
/** The identifier of a well-formed ID brace, or null. */
const identifierOf = (brace: string) => /^\{#([A-Za-z0-9_-]+)\}$/u.exec(brace)?.[1] ?? null;
/** Text of the domain: plain text and ID braces of plain text, `_`, `-`, `{` and `#`; or a line of `=`. */
const isText = (text: string) =>
  isPlainText(text.replace(/\{#[A-Za-zÜéß日0-9 \t._{#-]*\}/gu, '')) || /^=+[ \t]*$/u.test(text);

/** Steps 3 to 11, when a paragraph or heading is finalised. */
function readBlockId(block: Block, warn: (code: string, line: number) => void, counts?: BlockIdCounts): void {
  // 3.
  const lines = block.lines;
  const line = lines[lines.length - 1]!;
  const lineNumber = block.first + lines.length - 1;
  let brace: string;
  let before: string | null = null;
  const end = lineEndId(line);
  if (isBlockIdLine(line) && lines.length > 1) {
    // 4.
    brace = line.replace(/[ \t]+$/u, '');
  } else if (end !== null) {
    // 5.
    brace = end[2]!;
    before = end[1]!.replace(/[ \t]+$/u, '');
  } else {
    // 6. and 7.
    if (isBlockIdLine(line)) warn('block-id/unattached', lineNumber);
    return;
  }
  // 8.
  const identifier = identifierOf(brace);
  if (identifier === null) {
    warn('block-id/malformed', lineNumber);
    return;
  }
  if (counts !== undefined) {
    if (before === null) counts.fromIdLine += 1;
    else counts.fromLineEnd += 1;
    if (before !== null && /[ \t]\{#[^}]*$/u.test(before)) counts.laterOfTwo += 1;
    if (/[0-9_-]/u.test(identifier)) counts.identifiersBeyondLetters += 1;
  }
  // 9.
  if (before === null) lines.pop();
  else lines[lines.length - 1] = before;
  // 10.
  block.id = identifier;
  // 11.
  const now = lines[lines.length - 1]!;
  if (isBlockIdLine(now) || lineEndId(now) !== null) warn('block-id/duplicate', block.first + lines.length - 1);
}

export function readBlockIds(source: string, counts?: BlockIdCounts): BlockIdReading {
  const document: Block =
    { kind: 'document', parent: null, first: 0, last: 0, children: [], lines: [], start: 0, id: null, width: 0 };
  const lines = sourceLines(source);
  const warnings: { code: string; line: number }[] = [];
  const warn = (code: string, line: number) => warnings.push({ code, line });
  // The open block quotes and list items, outermost first; the open paragraph or code block, the last child of the
  // innermost of them; and the line.
  const open: Block[] = [];
  let leaf: Block | null = null;
  let fenced = false;
  let number = 0;
  // Whether a line before exists and is not blank after its block quote markers (step 1.3), and that line.
  let afterText = false;
  let previous = '';

  const close = (depth: number) => {
    open.length = depth;
    leaf = null;
  };
  /** A new block on the line, the last child of the innermost open container; a list item, of the list there. */
  const add = (kind: Kind, width = 0): Block => {
    let parent = open[open.length - 1] ?? document;
    if (kind === 'listItem') {
      const list = parent.children[parent.children.length - 1];
      parent = list?.kind === 'list' ? list : add('list');
    }
    const block: Block =
      { kind, parent, first: number, last: number, children: [], lines: [], start: 0, id: null, width };
    parent.children.push(block);
    return block;
  };
  /** The line holds some of `block`, and so of every block around it. */
  const extend = (block: Block) => {
    for (let around: Block | null = block; around !== null; around = around.parent) around.last = number;
  };

  for (const { text: sourceLine } of lines) {
    number += 1;
    let line = sourceLine;
    if (counts !== undefined && /^[ >-]*\t/u.test(line)) counts.tabIndented += 1;
    // Which open containers the line continues.
    let position = 0;
    let matched = 0;
    for (const container of open) {
      line = expandTabs(line, position);
      const indent = spacesAt(line, position);
      if (container.kind === 'blockQuote') {
        if (indent > 3 || line[position + indent] !== '>') break;
        position += indent + 1;
        line = expandTabs(line, position);
        if (line[position] === ' ') position += 1;
      } else if (isBlank(line.slice(position))) {
        // A blank line continues a list item that holds a block.
        if (container.children.length === 0) break;
        position = line.length;
      } else {
        if (indent < container.width) break;
        position += container.width;
      }
      matched += 1;
    }

    // A line of an open code block: of a fenced one, up to its closing fence; of an indented one, a line indented 4
    // columns or a blank line.
    line = expandTabs(line, position);
    const code = line.slice(position);
    if (leaf?.kind === 'codeBlock' && matched === open.length && (fenced || isBlank(code) || spacesAt(code, 0) > 3)) {
      extend(leaf);
      if (fenced && /^ {0,3}`{3,}[ \t]*$/u.test(code)) leaf = null;
      afterText = !isBlank(code);
      previous = line;
      continue;
    }

    // The blocks the line starts: block quotes and list items, then a leaf block that takes the line.
    let openedItem = false;
    let taken: Block | null = null;
    for (;;) {
      line = expandTabs(line, position);
      const indent = spacesAt(line, position);
      const rest = line.slice(position + indent);
      const inParagraph = leaf?.kind === 'paragraph' && matched === open.length;
      if (indent > 3) {
        // Indented code, which cannot interrupt a paragraph, so that the line continues one open.
        if (leaf?.kind !== 'paragraph' && !isBlank(rest)) {
          if (counts !== undefined) counts.indentedCode += 1;
          close(matched);
          taken = add('codeBlock');
          leaf = taken;
          fenced = false;
        }
        break;
      }
      if (rest.startsWith('>')) {
        close(matched);
        const quote = add('blockQuote');
        extend(quote);
        open.push(quote);
        matched = open.length;
        position += indent + 1;
        line = expandTabs(line, position);
        if (line[position] === ' ') position += 1;
        continue;
      }
      if (rest.startsWith('-')) line = expandTabs(line, position + indent + 1);
      const item = /^-( *)(.*)$/u.exec(line.slice(position + indent));
      const heading = /^#{1,6}(?:[ \t]+(.*?))?[ \t]*$/u.exec(rest);
      if (heading !== null) {
        const title = heading[1] ?? '';
        if (title !== '' && !isText(title)) throw outsideDomain(number, sourceLine, 'holds a heading');
        close(matched);
        taken = add('heading');
        taken.lines.push(title);
      } else if (/^```[ \t]*$/u.test(rest)) {
        close(matched);
        taken = add('codeBlock');
        leaf = taken;
        fenced = true;
      } else if (inParagraph && /^(=+|-+)[ \t]*$/u.test(rest)) {
        // The paragraph becomes a setext heading; an empty list item after a paragraph line is such an underline.
        taken = leaf!;
        taken.kind = 'heading';
        leaf = null;
      } else if (/^((\*[ \t]*){3,}|(-[ \t]*){3,})$/u.test(rest)) {
        close(matched);
        taken = add('thematicBreak');
      } else if (item !== null && (item[1] !== '' || item[2] === '')) {
        const spaces = item[1]!.length;
        if (spaces > 4 && item[2] !== '') throw outsideDomain(number, sourceLine, 'starts an item with indented code');
        close(matched);
        const listItem = add('listItem', indent + 1 + (item[2] === '' ? 1 : spaces));
        extend(listItem);
        open.push(listItem);
        matched = open.length;
        position += indent + 1 + Math.min(spaces, 4);
        openedItem = true;
        continue;
      } else if (isBlockIdLine(rest) && !inParagraph) {
        if (!isText(rest)) throw outsideDomain(number, sourceLine, 'holds a block-ID line');
        if (counts !== undefined && /^[ \t>]*>[ \t]*$/u.test(previous)) counts.afterQuoteMarkers += 1;
        if (afterText) {
          // 1. An ID-line block, which 2. closes at the end of its line.
          if (counts !== undefined && leaf?.kind === 'paragraph') counts.notLazy += 1;
          if (counts !== undefined && /-[ \t]*$/u.test(previous)) counts.afterEmptyItem += 1;
          close(matched);
          taken = add('idLine');
          taken.lines.push(rest);
          taken.start = sourceLine.length - rest.length;
        }
      }
      break;
    }
    const text = line.slice(position).replace(/^[ \t]+/u, '');
    afterText = text !== '' || openedItem;
    previous = line;
    if (taken !== null) {
      extend(taken);
      continue;
    }
    if (text !== '' && !isText(text)) throw outsideDomain(number, sourceLine, 'holds text');
    if (text === '') {
      close(matched);
    } else if (leaf?.kind === 'paragraph') {
      // A continuation line of the paragraph, or a lazy one, which keeps open the containers it does not continue.
      leaf.lines.push(text);
      extend(leaf);
    } else {
      close(matched);
      leaf = add('paragraph');
      leaf.lines.push(text);
      leaf.start = sourceLine.length - text.length;
      extend(leaf);
    }
  }

  // Steps 3 to 11 for every paragraph and heading.
  const finalise = (parent: Block) => {
    for (const block of parent.children) {
      if (block.kind === 'paragraph' || block.kind === 'heading') readBlockId(block, warn, counts);
      finalise(block);
    }
  };
  finalise(document);

  // 12. Each ID-line block in document order.
  const named = new Set<Kind>(['heading', 'thematicBreak', 'list', 'codeBlock', 'blockQuote']);
  const bind = (parent: Block) => {
    for (let index = 0; index < parent.children.length; index += 1) {
      const block = parent.children[index]!;
      if (block.kind !== 'idLine') {
        bind(block);
        continue;
      }
      // 13.
      const sibling = parent.children[index - 1];
      const identifier = identifierOf(block.lines[0]!.replace(/[ \t]+$/u, ''));
      // 14.
      if (
        identifier !== null && sibling !== undefined && named.has(sibling.kind) && sibling.id === null &&
        sibling.last === block.first - 1
      ) {
        if (counts !== undefined) counts.named[sibling.kind] = (counts.named[sibling.kind] ?? 0) + 1;
        sibling.id = identifier;
        parent.children.splice(index, 1);
        index -= 1;
        continue;
      }
      // 15. A paragraph whose inline content is the line; 16. and 17.
      block.kind = 'paragraph';
      warn(identifier === null ? 'block-id/malformed' : 'block-id/unattached', block.first);
    }
  };
  bind(document);

  const blocks: string[] = [];
  const visit = (parent: Block) => {
    for (const block of parent.children) {
      const id = block.id === null ? '' : `#${block.id}`;
      // A paragraph's source text: from its first character to the end of its last line.
      const span = [[block.first, block.start], [block.last, lines[block.last - 1]!.text.length]] as const;
      const text = block.kind === 'paragraph' ? JSON.stringify(sourceText(source, lines, ...span)) : '';
      blocks.push([block.kind, block.first, id, text].filter(Boolean).join(' '));
      visit(block);
    }
  };
  visit(document);
  warnings.sort((a, b) => a.line - b.line || (a.code < b.code ? -1 : 1));
  return { blocks, warnings: warnings.map((warning) => `${warning.code} ${warning.line}`) };
}
