/**
 * A second reading of definition lists (spec §3.5 steps 1 to 16), for build 2a. It shares no code with src/.
 *
 * It reads sources of lines that end in LF, CR LF or CR. Each line holds container prefixes and one content. The
 * prefixes are block quote markers `>` with their optional space; bullet list markers `-` with 1 to 4 columns of
 * spaces or tabs before a content that is not empty; definition markers `:` with spaces or tabs after them, or at the
 * end of the line; and indentation of spaces and tabs, a tab up to the next multiple of 4 columns. The content is one
 * of:
 * - nothing;
 * - a link reference definition: a label of 1 to 999 letters, digits, spaces and `.` of the shared alphabet
 *   (test/helpers/reference-lines.ts), with one that is not a space, in brackets; `:`; spaces or tabs or none; a
 *   destination of `/` and ASCII letters; and spaces or tabs or none. It has no title;
 * - text: a definition marker that steps 4 and 5 leave in the baseline, or none; a task list item marker `[ ]`, `[x]`
 *   or `[X]` before a space, a tab or the end, or none; the shared alphabet; and a line-end ID `{#identifier}` after
 *   some of it and a space or a tab, or none.
 * Of CommonMark it reads what such lines open and continue: block quotes (§5.1), list items and their lists (§5.2,
 * §5.3), paragraphs and their lazy continuation lines (§4.8, §5.1), link reference definitions (§4.7), indented
 * code blocks (§4.4) and blank lines. A line of a code block may hold anything. It refuses, naming the line, every
 * other line, and a list item whose content starts with indented code.
 *
 * A list is loose when a blank line stands between two of its items, or between two blocks that one of its items holds
 * directly (CommonMark §5.3); a definition item when one stands between two blocks of one of its details (step 15).
 * A blank line stands between two such blocks when the line before the second holds nothing after the block quote
 * markers of the block quotes around them. A link reference definition is a block (CommonMark §4.7, example 317).
 * The tightness is that of the blocks before a task item's paragraph that holds nothing but its marker goes (§1.1
 * item 3).
 *
 * Its reading is the blocks, in the order of the source, each as its type in the tree and its first line: a list
 * with `tight` or `loose`, a task item with its marker, and a definition item with the lines of its term, its `id`,
 * `tight` or `loose`, and its term's source text, from its first character to the end of its last line's text before
 * its line-end ID (spec §7.3).
 */

import {
  expandTabs,
  isBlank,
  isPlainText,
  outsideDomain,
  sourceLines,
  sourceText,
  spacesAt,
  trimEnd,
} from './reference-lines.ts';

export interface DefinitionReading {
  readonly blocks: readonly string[];
}

/** What a reading met, so that a test can tell that its sources hold the cases it is meant for. */
export interface DefinitionCounts {
  /** Definition markers by the number of columns after them, 0 for a marker alone. */
  markers: number[];
  /** Markers after an open paragraph (step 1) or a closed one (step 2); markers that add a details to the last item
   * of a definition list (step 3); markers after no paragraph (step 4), or after one of nothing but link reference
   * definitions (step 5). */
  tightTerms: number;
  looseTerms: number;
  laterDetails: number;
  noParagraph: number;
  onlyDefinitions: number;
  /** Terms after link reference definitions that stay in their place (step 6); terms that start with a task list
   * item marker; terms with a line-end ID (step 11); items added to the definition list before them (step 9). */
  definitionsBefore: number;
  taskTerms: number;
  termIds: number;
  joined: number;
  /** Task items whose paragraph starts after link reference definitions (§1.1 item 3). */
  tasksAfterDefinitions: number;
  /** Items made loose by a blank line between two blocks of a details (step 15). */
  looseDetails: number;
  /** Lazy continuation lines of a paragraph in a definition details. */
  lazyInDetails: number;
  /** Lists that are loose and tight, and those that hold a definition list. */
  looseLists: number;
  tightLists: number;
  listsWithDefinitionLists: number;
  /** Blocks after a line of more block quote markers than those around them and nothing else, which is no blank line
   * between them and the block before. */
  afterQuoteMarkers: number;
  /** Lines with a tab in their prefixes. */
  tabPrefixes: number;
}

type Kind =
  | 'document'
  | 'blockQuote'
  | 'list'
  | 'listItem'
  | 'paragraph'
  | 'definition'
  | 'codeBlock'
  | 'definitionList'
  | 'definitionItem'
  | 'definitionDetails';

interface Block {
  readonly kind: Kind;
  readonly parent: Block | null;
  first: number;
  /** The number of block quotes around the block. */
  readonly quotes: number;
  readonly children: Block[];
  /** A paragraph's lines, or a definition item's term lines, each from its first character after its indentation, and
   * where each starts in its source line. */
  lines: string[];
  starts: number[];
  /** A list item's or definition details' content column, counted from its container's content. */
  readonly width: number;
  /** A definition item's `id`. */
  id?: string | undefined;
  /** A definition item that step 2 made loose. */
  loose?: boolean;
  /** A paragraph's number of link reference definitions that it took when it closed. */
  took?: number;
}

/** A link reference definition of the domain; its label has a character other than a space. */
const definitionLine = /^\[([A-Za-zÜéß日0-9 .]{1,999})\]:[ \t]*\/[A-Za-z]*[ \t]*$/u;
const isDefinitionLine = (line: string) => /[^ ]/u.test(definitionLine.exec(line)?.[1] ?? '');
/** A line-end ID (§3.1 step 5) that the domain holds. */
const lineEndId = /[ \t]\{#([A-Za-z0-9_-]+)\}[ \t]*$/u;
/** Text of the domain. */
function isText(content: string): boolean {
  const id = lineEndId.exec(content);
  const text = id === null ? content : content.slice(0, id.index);
  const plain = text.replace(/^:(?:[ \t]+|$)/u, '').replace(/^\[[ xX]\](?:[ \t]+|$)/u, '');
  return isPlainText(plain) && (id === null || trimEnd(plain) !== '');
}

export function readDefinitionLists(source: string, counts?: DefinitionCounts): DefinitionReading {
  const lines = sourceLines(source);
  const make = (kind: Kind, parent: Block | null, first: number, width = 0): Block => {
    const quotes = parent === null ? 0 : parent.quotes + (parent.kind === 'blockQuote' ? 1 : 0);
    return { kind, parent, first, quotes, children: [], lines: [], starts: [], width };
  };
  const document = make('document', null, 0);
  // The open block quotes, list items and definition details, outermost first; the open paragraph or indented code
  // block, the last child of the innermost of them; and the line.
  const open: Block[] = [];
  let paragraph: Block | null = null;
  let code: Block | null = null;
  let number = 0;

  /** A new block on the line, the last child of the innermost open container; a list item, of the list there. */
  const add = (kind: Kind, width = 0): Block => {
    let parent = open[open.length - 1] ?? document;
    if (kind === 'listItem') {
      const list = parent.children[parent.children.length - 1];
      parent = list?.kind === 'list' ? list : add('list');
    }
    const block = make(kind, parent, number, width);
    parent.children.push(block);
    return block;
  };
  /** The link reference definitions that start a paragraph stand before it, and a paragraph of nothing else goes. */
  const takeDefinitions = (block: Block) => {
    const siblings = block.parent!.children;
    let count = 0;
    while (count < block.lines.length && isDefinitionLine(block.lines[count]!)) count += 1;
    const definitions =
      Array.from({ length: count }, (_, index) => make('definition', block.parent, block.first + index));
    block.lines.splice(0, count);
    block.starts.splice(0, count);
    block.first += count;
    block.took = count;
    siblings.splice(siblings.indexOf(block), block.lines.length === 0 ? 1 : 0, ...definitions);
  };
  /** Close the open containers from `depth` on, and the open paragraph or code block. */
  const close = (depth: number) => {
    if (paragraph !== null) takeDefinitions(paragraph);
    paragraph = null;
    code = null;
    open.length = depth;
  };

  for (const { text: sourceLine } of lines) {
    number += 1;
    if (counts !== undefined && /^[ >:-]*\t/u.test(sourceLine)) counts.tabPrefixes += 1;
    let line = sourceLine;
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
        // A blank line continues a list item or definition details that holds a block.
        if (container.children.length === 0) break;
        position = line.length;
      } else {
        if (indent < container.width) break;
        position += container.width;
      }
      matched += 1;
    }

    // A line of an open indented code block: a line indented 4 columns, or a blank line.
    line = expandTabs(line, position);
    const remainder = line.slice(position);
    if (code !== null && matched === open.length && (isBlank(remainder) || spacesAt(remainder, 0) > 3)) continue;

    // The blocks the line starts: containers, then a leaf block that takes the line.
    let taken = false;
    for (;;) {
      line = expandTabs(line, position);
      const indent = spacesAt(line, position);
      const rest = line.slice(position + indent);
      const inParagraph = paragraph !== null && matched === open.length;
      if (indent > 3) {
        // Indented code, which cannot interrupt a paragraph.
        if (paragraph === null && !isBlank(rest)) {
          close(matched);
          code = add('codeBlock');
          taken = true;
        }
        break;
      }
      if (rest.startsWith('>')) {
        close(matched);
        open.push(add('blockQuote'));
        matched = open.length;
        position += indent + 1;
        line = expandTabs(line, position);
        if (line[position] === ' ') position += 1;
        continue;
      }
      // The line with the spaces and tabs after a list or definition marker as spaces, for a marker that opens a block.
      const marked = expandTabs(line, position + indent + 1);
      const after = marked.slice(position + indent + 1);
      if (rest.startsWith('-') && /^ +[^ ]/u.test(after)) {
        const spaces = spacesAt(after, 0);
        if (spaces > 4) throw outsideDomain(number, sourceLine, 'starts a list item with indented code');
        line = marked;
        close(matched);
        open.push(add('listItem', indent + 1 + spaces));
        matched = open.length;
        position += indent + 1 + spaces;
        continue;
      }
      if (rest.startsWith(':') && /^(?: |$)/u.test(after)) {
        const spaces = spacesAt(after, 0);
        const alone = isBlank(after);
        if (counts !== undefined) counts.markers[alone ? 0 : Math.min(spaces, 6)]! += 1;
        const container = open[matched - 1] ?? document;
        const last = container.children[container.children.length - 1];
        // The content column: 1 to 4 columns after the marker; after 5 or more, or at the end of the line, 1.
        const width = indent + 1 + (alone || spaces > 4 ? 1 : spaces);
        let term: Block;
        let loose = false;
        if (inParagraph) {
          // 1.
          term = paragraph!;
          if (counts !== undefined) counts.tightTerms += 1;
        } else if (last?.kind === 'paragraph') {
          // 2.
          term = last;
          loose = true;
          if (counts !== undefined) counts.looseTerms += 1;
        } else if (last?.kind === 'definitionList') {
          // 3.
          if (counts !== undefined) counts.laterDetails += 1;
          close(matched);
          line = marked;
          const item = last.children[last.children.length - 1]!;
          const details = make('definitionDetails', item, number, width);
          item.children.push(details);
          open.push(details);
          matched = open.length;
          position += width;
          continue;
        } else {
          // 4.
          if (counts !== undefined) counts.noParagraph += 1;
          break;
        }
        // 5.
        if (term.lines.every(isDefinitionLine)) {
          if (counts !== undefined) counts.onlyDefinitions += 1;
          break;
        }
        // 6. The definitions of a paragraph still open; one closed by step 2 has stood before it since.
        if (term === paragraph) {
          paragraph = null;
          takeDefinitions(term);
        }
        close(matched);
        if (counts !== undefined) {
          if (container.children[container.children.indexOf(term) - 1]?.kind === 'definition') {
            counts.definitionsBefore += 1;
          }
          if (/^\[[ xX]\]/u.test(term.lines[0]!)) counts.taskTerms += 1;
        }
        const lastLine = term.lines[term.lines.length - 1]!;
        const id = lineEndId.exec(lastLine);
        if (id !== null) term.lines[term.lines.length - 1] = lastLine.slice(0, id.index);
        // 7. and 8.
        const siblings = container.children;
        const previous = siblings[siblings.indexOf(term) - 1];
        siblings.pop();
        // 9. and 10.
        let list: Block;
        if (previous?.kind === 'definitionList') {
          if (counts !== undefined) counts.joined += 1;
          list = previous;
        } else {
          list = make('definitionList', container, term.first);
          siblings.push(list);
        }
        const item = make('definitionItem', list, term.first);
        list.children.push(item);
        // 11. and 12.
        item.id = id?.[1];
        if (counts !== undefined && id !== null) counts.termIds += 1;
        item.lines = term.lines;
        item.starts = term.starts;
        item.loose = loose;
        // 13.
        line = marked;
        const details = make('definitionDetails', item, number, width);
        item.children.push(details);
        open.push(details);
        matched = open.length;
        position += width;
        continue;
      }
      break;
    }
    if (taken) continue;
    const content = line.slice(position).replace(/^[ \t]+/u, '');
    if (content !== '' && !isDefinitionLine(content) && !isText(content)) {
      throw outsideDomain(number, sourceLine, 'holds text');
    }
    if (content === '') {
      close(matched);
      continue;
    }
    if (paragraph === null) {
      close(matched);
      paragraph = add('paragraph');
    } else if (counts !== undefined && matched < open.length && paragraph.parent!.kind === 'definitionDetails') {
      // A lazy continuation line, which keeps open the containers it does not continue.
      counts.lazyInDetails += 1;
    }
    paragraph.lines.push(content);
    // The content is the end of its source line, as tabs are written as spaces only before it.
    paragraph.starts.push(sourceLine.length - content.length);
  }
  close(0);

  /** Whether line `at` holds nothing after the markers of `quotes` block quotes, so that it is a blank line there. */
  const blankAt = (at: number, quotes: number) => {
    let rest = lines[at - 1]!.text;
    for (let count = 0; count < quotes; count += 1) {
      const marker = /^[ \t]*>/u.exec(rest);
      if (marker === null) return false;
      rest = rest.slice(marker[0].length);
    }
    if (counts !== undefined && !isBlank(rest) && /^[ \t>]*$/u.test(rest)) counts.afterQuoteMarkers += 1;
    return isBlank(rest);
  };
  /** Whether a blank line stands between two of `blocks`: on the line before one of them but the first. */
  const blankBetween = (blocks: readonly Block[]) =>
    blocks.some((block, index) => index > 0 && blankAt(block.first - 1, block.quotes));

  const blocks: string[] = [];
  const visit = (parent: Block) => {
    for (const block of parent.children) {
      let entry = `${block.kind} ${block.first}`;
      if (block.kind === 'list') {
        const loose = blankBetween(block.children) || block.children.some((item) => blankBetween(item.children));
        entry += loose ? ' loose' : ' tight';
        if (counts !== undefined) {
          if (loose) counts.looseLists += 1;
          else counts.tightLists += 1;
          if (block.children.some((item) => item.children.some((child) => child.kind === 'definitionList'))) {
            counts.listsWithDefinitionLists += 1;
          }
        }
      }
      if (block.kind === 'listItem') {
        // A task item: its first block is a paragraph whose source, after the link reference definitions it took,
        // begins with a marker and a space, a tab, a line ending or its end. When the marker's line holds nothing
        // else, the paragraph starts on the next line, or goes.
        const index = block.children.findIndex((child) => child.kind !== 'definition');
        const first = block.children[index];
        const firstBlock = first?.kind === 'paragraph' && first.took === index;
        const task = firstBlock ? /^\[([ xX])\](?:[ \t]|$)/u.exec(first.lines[0]!) : null;
        if (task !== null) {
          entry += task[1] === ' ' ? ' [ ]' : ' [x]';
          if (counts !== undefined && index > 0) counts.tasksAfterDefinitions += 1;
          if (isBlank(first!.lines[0]!.slice(3))) {
            if (first!.lines.length === 1) block.children.splice(index, 1);
            else first!.first += 1;
          }
        }
      }
      if (block.kind === 'definitionItem') {
        // 14. to 16.
        const loose = block.loose! || block.children.some((details) => blankBetween(details.children));
        if (counts !== undefined && !block.loose && loose) counts.looseDetails += 1;
        const last = block.lines.length - 1;
        const from = [block.first, block.starts[0]!] as const;
        const to = [block.first + last, block.starts[last]! + trimEnd(block.lines[last]!).length] as const;
        const term = JSON.stringify(sourceText(source, lines, from, to));
        const id = block.id === undefined ? '' : `#${block.id}`;
        entry = [`${block.kind} ${from[0]}-${to[0]}`, id, loose ? 'loose' : 'tight', term].filter(Boolean).join(' ');
      }
      blocks.push(entry);
      visit(block);
    }
  };
  visit(document);
  return { blocks };
}
