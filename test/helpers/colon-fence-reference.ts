/**
 * A second reading of colon fences (spec §3.2 steps 1 to 5), for decision 6 of build 2a. It shares no code with src/.
 *
 * It reads sources whose lines each hold container prefixes and one content: block quote markers `>` with their
 * optional space, bullet list markers `-` and a space, and indentation of at most 3 spaces in each container; then
 * paragraph text, nothing, or a colon fence. Of CommonMark it reads what such lines open and continue: block quotes
 * (§5.1), list items whose content follows their marker on the same line (§5.2), paragraphs and their lazy
 * continuation lines (§5.1), and blank lines. Other lines are outside its domain.
 *
 * Its reading is the fenced containers, each as the line of its colon fence and the line of the nearest fenced
 * container around it (0 for none), in the order of the source; and the lines of the `container/unclosed` warnings, in
 * the order of the source.
 */

export interface FenceReading {
  /** For each fenced container, `opener line < line of the enclosing fenced container's opener, or 0`. */
  readonly nesting: readonly string[];
  /** The line of each `container/unclosed` warning, the line of the container's colon fence. */
  readonly unclosed: readonly number[];
}

/** What a reading met, so that a test can tell that its sources hold the cases it is meant for. */
export interface FenceCounts {
  /** Lazy continuation lines that keep open a fenced container they do not reach. */
  lazyAroundFenced: number;
  /** Bare colon fences after a block quote or list item that their line opens, with a fenced container reached. */
  bareAfterOpened: number;
}

interface Open {
  readonly kind: 'quote' | 'item' | 'fenced';
  /** For an item, its content column, counted from its container's content; for a fenced container, its length. */
  readonly width: number;
  /** The line of a fenced container's colon fence. */
  readonly line: number;
}

/** The index of the innermost open fenced container, or -1. */
function innermostFenced(open: readonly Open[]): number {
  let index = open.length - 1;
  while (index >= 0 && open[index]!.kind !== 'fenced') index -= 1;
  return index;
}

const spacesAt = (line: string, position: number) => {
  let count = 0;
  while (line[position + count] === ' ') count += 1;
  return count;
};

export function readColonFences(source: string, counts?: FenceCounts): FenceReading {
  const nesting: string[] = [];
  const unclosed: number[] = [];
  // The open containers below the document, outermost first; an open paragraph is the last block of the last.
  const open: Open[] = [];
  let paragraph = false;

  const close = (count: number) => {
    // Step 5: a fenced container that closes with its holder warns.
    while (open.length > count) {
      const container = open.pop()!;
      if (container.kind === 'fenced') unclosed.push(container.line);
      paragraph = false;
    }
  };
  const openFenced = (width: number, line: number) => {
    const around = innermostFenced(open);
    nesting.push(`${line} < ${around < 0 ? 0 : open[around]!.line}`);
    open.push({ kind: 'fenced', width, line });
  };

  const lines = source.split('\n');
  for (const [index, line] of lines.entries()) {
    const number = index + 1;
    // Which open containers the line continues: a fenced container every line.
    let position = 0;
    let matched = 0;
    for (const container of open) {
      const indent = spacesAt(line, position);
      if (container.kind === 'quote') {
        if (indent > 3 || line[position + indent] !== '>') break;
        position += indent + 1;
        if (line[position] === ' ') position += 1;
      } else if (container.kind === 'item') {
        if (position + indent === line.length) position = line.length;
        else if (indent >= container.width) position += container.width;
        else break;
      }
      matched += 1;
    }
    const allMatched = matched === open.length;

    // The containers the line opens, and a colon fence.
    let opened = false;
    let fence: RegExpExecArray | null = null;
    for (;;) {
      const indent = spacesAt(line, position);
      if (indent > 3) throw new Error(`line ${number} is indented code, outside the domain`);
      const rest = line.slice(position + indent);
      if (rest.startsWith('>')) {
        close(matched);
        open.push({ kind: 'quote', width: 0, line: number });
        matched = open.length;
        position += indent + 1;
        if (line[position] === ' ') position += 1;
      } else if (rest.startsWith('- ') && rest.slice(2).trim() !== '') {
        if (rest[2] === ' ') throw new Error(`line ${number} has more than one space after its list marker`);
        close(matched);
        open.push({ kind: 'item', width: indent + 2, line: number });
        matched = open.length;
        position += indent + 2;
      } else {
        fence = /^(:{3,})(.*)$/u.exec(rest);
        break;
      }
      opened = true;
      paragraph = false;
    }

    if (fence !== null) {
      close(matched);
      paragraph = false;
      const width = fence[1]!.length;
      if (/^[ \t]*$/u.test(fence[2]!)) {
        // 2. The innermost open fenced container the line has reached, unless the line opened a block quote or a list
        // item; 3. close it and every block inside it when the fence is at least as long.
        const found = innermostFenced(open);
        if (opened && found >= 0 && counts !== undefined) counts.bareAfterOpened += 1;
        if (!opened && found >= 0 && width >= open[found]!.width) {
          close(found + 1);
          open.pop();
          continue;
        }
      }
      // 1. and 4.
      openFenced(width, number);
      continue;
    }

    const blank = line.slice(position).trim() === '';
    // A lazy continuation line of the paragraph leaves the containers open.
    if (!allMatched && !opened && !blank && paragraph) {
      if (counts !== undefined && open.slice(matched).some((container) => container.kind === 'fenced')) {
        counts.lazyAroundFenced += 1;
      }
      continue;
    }
    close(matched);
    paragraph = !blank;
  }
  close(0);
  return { nesting, unclosed: unclosed.sort((a, b) => a - b) };
}
