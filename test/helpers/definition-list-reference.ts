/**
 * A second reading of definition lists (spec §3.5 steps 1 to 16), for build 2a. It shares no code with src/.
 *
 * It reads sources of lines that end in LF, CR LF or CR. Each line holds container prefixes and one content. The
 * prefixes are block quote markers `>` with their optional space; bullet list markers `-` with 1 to 4 columns of
 * spaces or tabs before a content that is not empty; definition markers `:` with spaces or tabs after them, or at the
 * end of the line; and indentation of spaces and tabs, a tab up to the next multiple of 4 columns. The content is one
 * of:
 * - nothing;
 * - a link reference definition: a label of ASCII letters and digits, spaces, and the escapes `\[` and `\]`, with a
 *   character other than a space, in brackets; `:`; spaces or tabs or none; a destination of `/` and ASCII letters;
 *   and spaces or tabs or none. It has no title;
 * - a table delimiter row `|-|`, as the last line or before an empty line, so that a table has no body (GFM §4.10);
 * - text: ASCII letters and digits, spaces, tabs, `:`, and `/` but not in `://`; brackets around a label as above,
 *   or around spaces only, not before `[`; and at the end a line-end ID `{#identifier}` of ASCII letters after a
 *   letter or digit and a space or a tab, or none. It does not start with `::`, nor with a label in brackets and
 *   `:` unless it is a link reference definition. Or the text `|-|`.
 * Of CommonMark it reads what such lines open and continue: block quotes (§5.1), list items and their lists (§5.2,
 * §5.3), paragraphs and their lazy continuation lines (§4.8, §5.1), link reference definitions (§4.7), indented
 * code blocks (§4.4), blank lines, and in text line breaks (§6.7, §6.8), the escapes (§2.4) and shortcut reference
 * links (§6.3), whose labels match without regard to case and to runs of spaces, the first definition of a label in
 * the source winning. A line of a code block may hold anything. It refuses, naming the line, every other line, and a
 * list item whose content starts with indented code.
 *
 * A list is loose when a blank line stands between two of its items, or between two blocks that one of its items holds
 * directly (CommonMark §5.3): when the last line that the one holds and the first line that the other holds are not
 * next to each other. A block holds a line that one of its characters stands on (spec §7.3): a block quote its lines
 * with a `>`, a list item and a definition details the line of its marker, and each block the lines of the blocks in
 * it. A link reference definition is a block (CommonMark §4.7, example 317). The tightness is that of the blocks
 * before a task item's paragraph that holds nothing but its marker goes (§1.1 item 3).
 *
 * Its reading is the blocks, in the order of the source, each as its type in the tree and the first line it holds:
 * a list with `tight` or `loose`, a task item with its marker, a link reference definition with its label and
 * destination, a paragraph with its `id` (§3.1 step 5) and its inlines, and a definition item with the lines of its
 * term, its `id`, `tight` or `loose`, and its term's inlines.
 */

import {
  expandTabs,
  type Inline,
  isBlank,
  lineInlines,
  outsideDomain,
  sourceLines,
  spacesAt,
  writeInlines,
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
  /** Link reference definitions whose label holds a capital letter, a digit, a space or an escape; links in terms. */
  labelsBeyondLowercase: number;
  termLinks: number;
  /** Task items whose paragraph starts after link reference definitions (§1.1 item 3). */
  tasksAfterDefinitions: number;
  /** Items made loose by a blank line between two blocks of a details (step 15). */
  looseDetails: number;
  /** Lazy continuation lines of a paragraph in a definition details; tables in a definition details. */
  lazyInDetails: number;
  tablesInDetails: number;
  /** Lists that are loose and tight, and those that hold a definition list. */
  looseLists: number;
  tightLists: number;
  listsWithDefinitionLists: number;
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
  | 'table'
  | 'definitionList'
  | 'definitionItem'
  | 'definitionDetails';

interface Block {
  readonly kind: Kind;
  readonly parent: Block | null;
  first: number;
  last: number;
  readonly children: Block[];
  /** A paragraph's lines, or a definition item's term lines, each from its first character after its indentation. */
  lines: string[];
  /** A list item's or definition details' content column, counted from its container's content. */
  readonly width: number;
  /** A definition item's `id`. */
  id?: string | undefined;
  /** A definition item that step 2 made loose. */
  loose?: boolean;
  /** A paragraph's number of link reference definitions that it took when it closed. */
  took?: number;
  /** A link reference definition's label, as written between its brackets, and destination. */
  label?: string;
  url?: string;
}

/** A label of the domain, as written between its brackets: it holds a character other than a space. */
const labelPart = String.raw`(?:[A-Za-z0-9 ]|\\[[\]])`;
const label = String.raw`${labelPart}*(?:[A-Za-z0-9]|\\[[\]])${labelPart}*`;
const definitionLine = new RegExp(String.raw`^\[(${label})\]:[ \t]*(/[A-Za-z]*)[ \t]*$`, 'u');
const definitionStart = new RegExp(String.raw`^\[${label}\]:`, 'u');
/** Text of the domain, which inlines read as text, line breaks, escapes and shortcut reference links. */
const text = new RegExp(String.raw`^(?!::)(?:[A-Za-z0-9 \t:/]|\[${labelPart}*\](?!\[))+` +
  String.raw`(?:(?<=[A-Za-z0-9])[ \t]\{#[A-Za-z]+\}[ \t]*)?$`, 'u');
const isText = (line: string) => line === '|-|' || (text.test(line) && !line.includes('://'));
/** A line-end ID (§3.1 step 5) that the domain holds. */
const lineEndId = /[ \t]\{#([A-Za-z]+)\}[ \t]*$/u;
/** A label as definitions and links match it: without regard to case, to runs of spaces, and to those around it. */
const normalized = (written: string) => written.replace(/[ \t]+/gu, ' ').trim().toLowerCase();

/**
 * The inlines of a paragraph's or term's lines: their texts and line breaks, the escapes `\[` and `\]` as the
 * brackets, and a label in brackets that a link reference definition matches as a link to its destination.
 */
function inlinesOf(lines: readonly string[], urls: ReadonlyMap<string, string>, counts?: DefinitionCounts): Inline[] {
  const inlines: Inline[] = [];
  const unescaped = (written: string) => written.replace(/\\([[\]])/gu, '$1');
  const add = (piece: string) => {
    const last = inlines[inlines.length - 1];
    if (typeof last === 'object' && 'text' in last) inlines[inlines.length - 1] = { text: last.text + piece };
    else inlines.push({ text: piece });
  };
  for (const inline of lineInlines(lines)) {
    if (typeof inline === 'string' || !('text' in inline)) {
      inlines.push(inline);
      continue;
    }
    for (const [piece, written] of inline.text.matchAll(/[^[]+|\[((?:[^\]\\]|\\.)*)\]/gu)) {
      const url = written !== undefined && /[^ ]/u.test(written) ? urls.get(normalized(written)) : undefined;
      if (url === undefined) {
        add(unescaped(piece));
        continue;
      }
      inlines.push({ url, children: [{ text: unescaped(written!) }] });
      if (counts !== undefined) counts.termLinks += 1;
    }
  }
  return inlines;
}

export function readDefinitionLists(source: string, counts?: DefinitionCounts): DefinitionReading {
  const make = (kind: Kind, parent: Block | null, first: number, width = 0): Block =>
    ({ kind, parent, first, last: first, children: [], lines: [], width });
  const document = make('document', null, 0);
  // The open block quotes, list items and definition details, outermost first; the open paragraph or indented code
  // block, the last child of the innermost of them; and the line.
  const open: Block[] = [];
  let paragraph: Block | null = null;
  let code: Block | null = null;
  let number = 0;
  // Whether a table took the line before, which ends it.
  let table = false;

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
  /** The line holds some of `block`, and so of every block around it. */
  const extend = (block: Block) => {
    for (let around: Block | null = block; around !== null; around = around.parent) around.last = number;
  };
  /** The link reference definitions that start a paragraph stand before it, and a paragraph of nothing else goes. */
  const takeDefinitions = (block: Block) => {
    const siblings = block.parent!.children;
    let count = 0;
    while (count < block.lines.length && definitionLine.test(block.lines[count]!)) count += 1;
    const definitions = block.lines.slice(0, count).map((line, index) => {
      const [, written, url] = definitionLine.exec(line)!;
      if (counts !== undefined && /[A-Z0-9 \\]/u.test(written!)) counts.labelsBeyondLowercase += 1;
      return { ...make('definition', block.parent, block.first + index), label: written!, url: url! };
    });
    block.lines.splice(0, count);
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

  for (const { text: sourceLine } of sourceLines(source)) {
    number += 1;
    if (table && !isBlank(sourceLine)) throw outsideDomain(number, sourceLine, 'continues a table');
    table = false;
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
        extend(container);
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

    // A line of an open indented code block: a line indented 4 columns, or a blank line, which it does not hold.
    line = expandTabs(line, position);
    const remainder = line.slice(position);
    if (code !== null && matched === open.length && (isBlank(remainder) || spacesAt(remainder, 0) > 3)) {
      if (!isBlank(remainder)) extend(code);
      continue;
    }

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
          extend(code);
          taken = true;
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
      // The line with the spaces and tabs after a list or definition marker as spaces, for a marker that opens a block.
      const marked = expandTabs(line, position + indent + 1);
      const after = marked.slice(position + indent + 1);
      if (rest.startsWith('-') && /^ +[^ ]/u.test(after)) {
        const spaces = spacesAt(after, 0);
        if (spaces > 4) throw outsideDomain(number, sourceLine, 'starts a list item with indented code');
        line = marked;
        close(matched);
        const item = add('listItem', indent + 1 + spaces);
        extend(item);
        open.push(item);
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
          extend(details);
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
        if (term.lines.every((termLine) => definitionLine.test(termLine))) {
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
        item.loose = loose;
        // 13.
        line = marked;
        const details = make('definitionDetails', item, number, width);
        item.children.push(details);
        extend(details);
        open.push(details);
        matched = open.length;
        position += width;
        continue;
      }
      if (/^\|-\|[ \t]*$/u.test(rest) && inParagraph) {
        // A table whose header row is the paragraph's last line; the lines before it stay a paragraph.
        // Its link reference definitions stay text, as the paragraph is closed without taking them.
        const header = paragraph!;
        paragraph = null;
        header.took = 0;
        if (counts !== undefined && header.parent!.kind === 'definitionDetails') counts.tablesInDetails += 1;
        const block = make('table', header.parent, header.first + header.lines.length - 1);
        header.lines.pop();
        header.last = block.first - 1;
        const siblings = header.parent!.children;
        if (header.lines.length === 0) siblings.pop();
        siblings.push(block);
        extend(block);
        table = true;
        taken = true;
      }
      break;
    }
    if (taken) continue;
    const content = line.slice(position).replace(/^[ \t]+/u, '');
    if (content !== '' && (!isText(content) || (definitionStart.test(content) && !definitionLine.test(content)))) {
      throw outsideDomain(number, sourceLine, 'holds text');
    }
    if (content === '') {
      close(matched);
    } else if (paragraph !== null) {
      // A continuation line of the paragraph, or a lazy one, which keeps open the containers it does not continue.
      if (counts !== undefined && matched < open.length && paragraph.parent!.kind === 'definitionDetails') {
        counts.lazyInDetails += 1;
      }
      paragraph.lines.push(content);
      extend(paragraph);
    } else {
      close(matched);
      paragraph = add('paragraph');
      paragraph.lines.push(content);
      extend(paragraph);
    }
  }
  close(0);

  /** Whether a blank line stands between two of `blocks`. */
  const blankBetween = (blocks: readonly Block[]) =>
    blocks.some((block, index) => index > 0 && blocks[index - 1]!.last + 1 !== block.first);
  // The task items, whose paragraph loses its marker before its inlines are read (§1.1 item 3); then the
  // destinations of the labels, the first definition of each in the order of the source.
  const entries = new Map<Block, string>();
  const urls = new Map<string, string>();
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
        // begins with a marker and a space, a tab, a line ending or its end; the marker and the spaces, tabs and
        // line endings after it go.
        const index = block.children.findIndex((child) => child.kind !== 'definition');
        const first = block.children[index];
        const firstBlock = first?.kind === 'paragraph' && first.took === index;
        const task = firstBlock ? /^\[([ xX])\](?:[ \t]+|$)/u.exec(first.lines[0]!) : null;
        if (task !== null) {
          entry += task[1] === ' ' ? ' [ ]' : ' [x]';
          if (counts !== undefined && index > 0) counts.tasksAfterDefinitions += 1;
          first!.lines[0] = first!.lines[0]!.slice(task[0].length);
          if (first!.lines[0] === '') {
            first!.lines.shift();
            first!.first += 1;
          }
          if (first!.lines.length === 0) block.children.splice(index, 1);
        }
      }
      if (block.kind === 'definition') {
        const key = normalized(block.label!);
        if (!urls.has(key)) urls.set(key, block.url!);
        entry += ` ${JSON.stringify(block.label)} ${block.url}`;
      }
      entries.set(block, entry);
      visit(block);
    }
  };
  visit(document);

  const blocks: string[] = [];
  for (const [block, entry] of entries) {
    if (block.kind === 'paragraph') {
      // §3.1 step 5.
      const lines = [...block.lines];
      const id = lineEndId.exec(lines[lines.length - 1]!);
      if (id !== null) lines[lines.length - 1] = lines[lines.length - 1]!.slice(0, id.index);
      const inlines = writeInlines(inlinesOf(lines, urls));
      blocks.push([entry, id === null ? '' : `#${id[1]}`, inlines].filter(Boolean).join(' '));
    } else if (block.kind === 'definitionItem') {
      // 14. to 16.
      const loose = block.loose! || block.children.some((details) => blankBetween(details.children));
      if (counts !== undefined && !block.loose && loose) counts.looseDetails += 1;
      const id = block.id === undefined ? '' : `#${block.id}`;
      const term = writeInlines(inlinesOf(block.lines, urls, counts));
      const lines = `${block.first}-${block.first + block.lines.length - 1}`;
      blocks.push([block.kind, lines, id, loose ? 'loose' : 'tight', term].filter(Boolean).join(' '));
    } else {
      blocks.push(entry);
    }
  }
  return { blocks };
}
