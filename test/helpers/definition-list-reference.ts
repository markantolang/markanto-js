/**
 * A second reading of definition lists (spec §3.5 steps 1 to 16), for build 2a. It shares no code with src/.
 *
 * It reads sources whose lines each hold container prefixes and one content. The prefixes are block quote markers `>`
 * with their optional space, bullet list markers `-` and a space before a content that is not empty, and indentation
 * of up to 3 spaces. The content is one of:
 * - paragraph text of letters and spaces, which may end in a line-end ID `{#identifier}` after a space (§3.1), and
 *   may start with a task list item marker `[ ]` or `[x]` on the first line of a list item;
 * - a link reference definition `[label]: /destination` (CommonMark §4.7);
 * - a definition marker `:` alone, or with 1 to 6 spaces and text;
 * - a table delimiter row `|-|`, as the last line or before an empty line, so that a table has no body (GFM §4.10);
 * - nothing.
 * Of CommonMark it reads what such lines open and continue: block quotes (§5.1), list items and their lists (§5.2,
 * §5.3), paragraphs and their lazy continuation lines (§4.8, §5.1), indented code blocks (§4.4), and blank lines. A
 * list item whose content starts with indented code is outside its domain, as are other lines.
 *
 * A list is loose when a blank line stands between two of its items, or between two blocks that one of its items holds
 * directly (CommonMark §5.3): when the last line that the one holds and the first line that the other holds are not
 * next to each other. A block holds a line that one of its characters stands on (spec §7.3): a block quote its lines
 * with a `>`, a list item and a definition details the line of its marker, and each block the lines of the blocks in
 * it. A link reference definition is a block (CommonMark §4.7, example 317). The tightness is that of the blocks
 * before a task item's paragraph that holds nothing but its marker goes (§1.1 item 3).
 *
 * Its reading is the blocks, in the order of the source, each as its type in the tree and the first line it holds:
 * a list with `tight` or `loose`, a task item with its marker, and a definition item with the lines of its term, its
 * `id`, `tight` or `loose`, and its term's text: its lines without the spaces and tabs that end them, each line break
 * as `\n` (CommonMark §6.8; no line of the domain ends in 2 spaces, a hard line break).
 */

export interface DefinitionReading {
  readonly blocks: readonly string[];
}

/** What a reading met, so that a test can tell that its sources hold the cases it is meant for. */
export interface DefinitionCounts {
  /** Definition markers by the number of spaces after them, 0 for a marker alone. */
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
  /** Items made loose by a blank line between two blocks of a details (step 15). */
  looseDetails: number;
  /** Lazy continuation lines of a paragraph in a definition details; tables in a definition details. */
  lazyInDetails: number;
  tablesInDetails: number;
  /** Lists that are loose and tight, and those that hold a definition list. */
  looseLists: number;
  tightLists: number;
  listsWithDefinitionLists: number;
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
  /** A definition item's `id`; a task item's marker. */
  id?: string | undefined;
  task?: string;
  /** A definition item that step 2 made loose. */
  loose?: boolean;
}

const isBlank = (text: string) => /^[ \t]*$/u.test(text);
const spacesAt = (line: string, position: number) => {
  let count = 0;
  while (line[position + count] === ' ') count += 1;
  return count;
};
const isDefinition = (text: string) => /^\[[a-z]+\]: \/[a-z]*[ \t]*$/u.test(text);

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
    while (count < block.lines.length && isDefinition(block.lines[count]!)) count += 1;
    const definitions = block.lines.slice(0, count)
      .map((_, index) => make('definition', block.parent, block.first + index));
    block.lines.splice(0, count);
    block.first += count;
    siblings.splice(siblings.indexOf(block), block.lines.length === 0 ? 1 : 0, ...definitions);
  };
  /** Close the open containers from `depth` on, and the open paragraph or code block. */
  const close = (depth: number) => {
    if (paragraph !== null) takeDefinitions(paragraph);
    paragraph = null;
    code = null;
    open.length = depth;
  };

  for (const line of source.split('\n')) {
    number += 1;
    // Which open containers the line continues.
    let position = 0;
    let matched = 0;
    for (const container of open) {
      const indent = spacesAt(line, position);
      if (container.kind === 'blockQuote') {
        if (indent > 3 || line[position + indent] !== '>') break;
        extend(container);
        position += indent + 1;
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

    // A line of an open indented code block: a line indented 4 spaces, or a blank line, which it does not hold.
    const remainder = line.slice(position);
    if (code !== null && matched === open.length && (isBlank(remainder) || spacesAt(remainder, 0) > 3)) {
      if (!isBlank(remainder)) extend(code);
      continue;
    }

    // The blocks the line starts: containers, then a leaf block that takes the line.
    let taken = false;
    for (;;) {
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
      const marker = /^:( *)(.*)$/u.exec(rest);
      if (rest.startsWith('>')) {
        close(matched);
        const quote = add('blockQuote');
        extend(quote);
        open.push(quote);
        matched = open.length;
        position += indent + 1;
        if (line[position] === ' ') position += 1;
        continue;
      }
      if (/^- +\S/u.test(rest)) {
        const spaces = spacesAt(rest, 1);
        if (spaces > 4) throw new Error(`line ${number} starts a list item with indented code, outside the domain`);
        close(matched);
        const item = add('listItem', indent + 1 + spaces);
        extend(item);
        open.push(item);
        matched = open.length;
        position += indent + 1 + spaces;
        continue;
      }
      if (marker !== null && (marker[1] !== '' || marker[2] === '')) {
        const spaces = marker[1]!.length;
        if (counts !== undefined) counts.markers[marker[2] === '' ? 0 : spaces]! += 1;
        const container = open[matched - 1] ?? document;
        const last = container.children[container.children.length - 1];
        // The content column: 1 to 4 spaces after the marker; after 5 or more, or at the end of the line, 1.
        const width = indent + 1 + (marker[2] === '' || spaces > 4 ? 1 : spaces);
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
        if (term.lines.every(isDefinition)) {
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
        const id = /[ \t]\{#([A-Za-z0-9_-]+)\}[ \t]*$/u.exec(lastLine);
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
        if (counts !== undefined && header.parent!.kind === 'definitionDetails') counts.tablesInDetails += 1;
        const table = make('table', header.parent, header.first + header.lines.length - 1);
        header.lines.pop();
        header.last = table.first - 1;
        const siblings = header.parent!.children;
        if (header.lines.length === 0) siblings.pop();
        siblings.push(table);
        extend(table);
        taken = true;
      }
      break;
    }
    if (taken) continue;
    const text = line.slice(position).trimStart();
    if (text === '') {
      close(matched);
    } else if (paragraph !== null) {
      // A continuation line of the paragraph, or a lazy one, which keeps open the containers it does not continue.
      if (counts !== undefined && matched < open.length && paragraph.parent!.kind === 'definitionDetails') {
        counts.lazyInDetails += 1;
      }
      paragraph.lines.push(text);
      extend(paragraph);
    } else {
      close(matched);
      paragraph = add('paragraph');
      paragraph.lines.push(text);
      extend(paragraph);
    }
  }
  close(0);

  /** Whether a blank line stands between two of `blocks`. */
  const blankBetween = (blocks: readonly Block[]) =>
    blocks.some((block, index) => index > 0 && blocks[index - 1]!.last + 1 !== block.first);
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
        // A task item: its first block is a paragraph whose source begins with a marker and a space, a tab, a line
        // ending or its end; the marker and the spaces, tabs and line endings after it go (§1.1 item 3).
        const first = block.children[0];
        const task = first?.kind === 'paragraph' ? /^\[([ xX])\](?:[ \t]+|$)/u.exec(first.lines[0]!) : null;
        if (task != null) {
          entry += task[1] === ' ' ? ' [ ]' : ' [x]';
          first!.lines[0] = first!.lines[0]!.slice(task[0].length);
          if (first!.lines[0] === '') {
            first!.lines.shift();
            first!.first += 1;
          }
          if (first!.lines.length === 0) block.children.shift();
        }
      }
      if (block.kind === 'definitionItem') {
        // 14. to 16.
        const loose = block.loose! || block.children.some((details) => blankBetween(details.children));
        if (counts !== undefined && !block.loose && loose) counts.looseDetails += 1;
        entry = `${block.kind} ${block.first}-${block.first + block.lines.length - 1}` +
          `${block.id === undefined ? '' : ` #${block.id}`} ${loose ? 'loose' : 'tight'} ` +
          JSON.stringify(block.lines.map((text) => text.replace(/[ \t]+$/u, '')).join('\n'));
      }
      blocks.push(entry);
      visit(block);
    }
  };
  visit(document);
  return { blocks };
}
