/**
 * A second reading of attributions (spec §3.6 steps 1 to 11), for build 2a. It shares no code with src/.
 *
 * It reads sources whose lines each hold block quote markers, `>` with its optional space, and one content: nothing,
 * paragraph text, or a block-ID line `{#identifier}`. Paragraph text holds no character that inline reading reads
 * otherwise, but `\` before `-`; it may start with `--`, and end with a well-formed line-end ID or with spaces. Of
 * CommonMark it reads what such lines open and continue: block quotes (§5.1), paragraphs and their lazy continuation
 * lines, setext headings whose underline is `--` (§4.3), and blank lines; of §3.1, the IDs of paragraphs and headings
 * (steps 3 to 11, well-formed IDs only) and ID-line blocks (steps 1, 2 and 12 to 15). Other lines are outside its
 * domain.
 *
 * Its reading is the block quotes, in the order of the source, each as `quote L`, its first line, then ` #id` when it
 * has one, and ` @` and its attribution when it has one: the attribution's texts, a soft break as a line feed and a
 * hard break as `\` and a line feed; and the lines of the `block-id/duplicate` warnings, in the order of the source.
 */

export interface AttributionReading {
  readonly quotes: readonly string[];
  readonly duplicates: readonly number[];
}

/** What a reading met, so that a test can tell that its sources hold the cases it is meant for. */
export interface AttributionCounts {
  /** Attributions taken (steps 5 to 11), and those among them that gave the quote the credit's `id` (step 5). */
  attributions: number;
  creditIds: number;
  /** Credit paragraphs that stay paragraphs: the quote's only child (step 3), or both with an `id` (step 4). */
  onlyChild: number;
  bothIds: number;
  /** Attributions whose first line holds only the credit marker (steps 8 and 9). */
  markerAlone: number;
  /** Block quotes that a block-ID line after them gives an `id` (§3.1 step 14). */
  quoteIdLines: number;
}

interface Text {
  kind: 'paragraph' | 'heading' | 'idLine';
  /** The content of each line, from its first character after its indentation; the first as it stands in the source. */
  readonly lines: string[];
  readonly firstContent: string;
  readonly first: number;
  last: number;
  id: string | null;
  /** The line of the ID brace that gave the paragraph its `id`; the identifier of an ID-line block. */
  idLine: number;
  readonly identifier: string | null;
}
interface Quote {
  readonly kind: 'quote';
  readonly first: number;
  last: number;
  readonly children: Block[];
  id: string | null;
  attribution: string | null;
}
type Block = Text | Quote;

const isBlank = (text: string) => /^[ \t]*$/u.test(text);
/** A block-ID line of this domain: a well-formed ID brace and optional spaces or tabs (§3.1). */
const blockIdLine = (text: string) => /^\{#([A-Za-z0-9_-]+)\}[ \t]*$/u.exec(text)?.[1] ?? null;
/** A line-end ID of this domain: a well-formed ID brace after a space or a tab, and optional spaces or tabs. */
const lineEndId = (text: string) => /[ \t]\{#([A-Za-z0-9_-]+)\}[ \t]*$/u.exec(text);

/** Steps 3 to 11 of §3.1 for a paragraph or heading, with the lines of the duplicate warnings it gives. */
function readBlockId(block: Text, duplicates: number[]): void {
  // 3.
  const last = block.lines.length - 1;
  const line = block.lines[last]!;
  const lastLine = block.first + last;
  const whole = blockIdLine(line);
  if (whole !== null && last > 0) {
    // 4., 9. and 10.
    block.lines.pop();
    block.id = whole;
  } else {
    // 5., 9. and 10.; 6. and 7. otherwise.
    const end = lineEndId(line);
    if (end === null) return;
    block.lines[last] = line.slice(0, end.index);
    block.id = end[1]!;
  }
  block.idLine = lastLine;
  // 11.
  const now = block.lines[block.lines.length - 1]!;
  if (blockIdLine(now) !== null || lineEndId(now) !== null) duplicates.push(block.first + block.lines.length - 1);
}

/**
 * The inlines of a paragraph's lines, as the reading writes an attribution: the text of each line, without the
 * backslash of an escaped `-`, and a hard break after 2 spaces or more at its end, or a soft break.
 */
function inlinesOf(lines: readonly string[]): string[] {
  const inlines: string[] = [];
  for (const [index, line] of lines.entries()) {
    const text = line.replaceAll('\\-', '-');
    if (index === lines.length - 1) {
      inlines.push(text.trimEnd());
      break;
    }
    inlines.push(text.replace(/ +$/u, ''), / {2,}$/u.test(text) ? '\\\n' : '\n');
  }
  return inlines;
}

export function readAttributions(source: string, counts?: AttributionCounts): AttributionReading {
  const document: Quote = { kind: 'quote', first: 0, last: 0, children: [], id: null, attribution: null };
  const duplicates: number[] = [];
  // The open block quotes, outermost first, and the open paragraph, the last child of the innermost of them.
  const open: Quote[] = [];
  let paragraph: Text | null = null;
  let previousBlank = true;

  const containerOf = (depth: number) => (depth === 0 ? document : open[depth - 1]!);
  const lines = source.split('\n');
  for (const [index, line] of lines.entries()) {
    const number = index + 1;
    // The block quote markers, each `>` with its optional space.
    let position = 0;
    let markers = 0;
    while (line[position] === '>') {
      markers += 1;
      position += line[position + 1] === ' ' ? 2 : 1;
    }
    const rest = line.slice(position);
    if (/^ {4}/u.test(rest)) throw new Error(`line ${number} is indented code, outside the domain`);
    const content = rest.trimStart();
    const matched = Math.min(markers, open.length);
    const blank = isBlank(content);
    const allMatched = matched === open.length && markers === open.length;

    // A lazy continuation line of the paragraph, which no block start reads: it leaves the block quotes open.
    const idLine = blockIdLine(content);
    if (markers < open.length && paragraph !== null && !blank && idLine === null) {
      paragraph.lines.push(content);
      paragraph.last = number;
      for (const quote of open) quote.last = number;
      previousBlank = false;
      continue;
    }
    // The line closes the block quotes it does not reach, and opens one for each of its other markers.
    if (open.length > matched || markers > matched) paragraph = null;
    open.length = matched;
    while (open.length < markers) {
      const quote: Quote = { kind: 'quote', first: number, last: number, children: [], id: null, attribution: null };
      containerOf(open.length).children.push(quote);
      open.push(quote);
    }
    for (const quote of open) quote.last = number;
    const container = containerOf(open.length);

    if (blank) {
      paragraph = null;
    } else if (paragraph !== null && allMatched && /^--[ \t]*$/u.test(content)) {
      // A setext underline: the paragraph becomes a heading.
      paragraph.kind = 'heading';
      paragraph.last = number;
      paragraph = null;
    } else if (paragraph !== null && allMatched) {
      paragraph.lines.push(content);
      paragraph.last = number;
    } else if (idLine !== null && !previousBlank) {
      // §3.1 steps 1 and 2: an ID-line block, closed at the end of its line.
      container.children.push({ kind: 'idLine', lines: [content], firstContent: content, first: number, last: number,
        id: null, idLine: 0, identifier: idLine });
      paragraph = null;
    } else {
      paragraph = { kind: 'paragraph', lines: [content], firstContent: content, first: number, last: number, id: null,
        idLine: 0, identifier: null };
      container.children.push(paragraph);
    }
    previousBlank = blank;
  }

  // The paragraphs and headings read their IDs when they are finalised, at the latest when the block phase ends.
  const quotes: Quote[] = [];
  const visit = (quote: Quote) => {
    for (const block of quote.children) {
      if (block.kind === 'quote') {
        quotes.push(block);
        visit(block);
      } else if (block.kind !== 'idLine') {
        readBlockId(block, duplicates);
      }
    }
  };
  visit(document);
  // §3.1 steps 12 to 15, in document order: an ID-line block names the quote or heading before it, when that has no
  // `id` and ends on the line before; otherwise it becomes a paragraph.
  const bind = (quote: Quote) => {
    const kept: Block[] = [];
    for (const block of quote.children) {
      if (block.kind === 'quote') bind(block);
      if (block.kind === 'idLine') {
        const sibling = kept[kept.length - 1];
        if (
          sibling !== undefined && sibling.kind !== 'paragraph' && sibling.id === null &&
          sibling.last === block.first - 1
        ) {
          if (counts !== undefined && sibling.kind === 'quote') counts.quoteIdLines += 1;
          sibling.id = block.identifier;
          continue;
        }
        block.kind = 'paragraph';
      }
      kept.push(block);
    }
    quote.children.splice(0, quote.children.length, ...kept);
  };
  bind(document);

  for (const quote of quotes) {
    // 1.
    const credit = quote.children[quote.children.length - 1];
    // 2. A credit paragraph: its first line starts with `--` and a space or a tab.
    if (credit?.kind !== 'paragraph') continue;
    const marker = /^--[ \t]+/u.exec(credit.firstContent)?.[0];
    if (marker === undefined) continue;
    // 3.
    if (quote.children.length === 1) {
      if (counts !== undefined) counts.onlyChild += 1;
      continue;
    }
    // 4.
    if (credit.id !== null && quote.id !== null) {
      if (counts !== undefined) counts.bothIds += 1;
      duplicates.push(credit.idLine);
      continue;
    }
    // 5.
    if (credit.id !== null) {
      if (counts !== undefined) counts.creditIds += 1;
      quote.id = credit.id;
    }
    // 6. to 8. The first text holds the marker's characters but the spaces or tabs that end its line.
    const inlines = inlinesOf(credit.lines);
    let held = 0;
    while (held < marker.length && inlines[0]![held] === marker[held]) held += 1;
    inlines[0] = inlines[0]!.slice(held);
    if (inlines[0] === '') {
      if (counts !== undefined) counts.markerAlone += 1;
      inlines.shift();
      // 9.
      const next: string | undefined = inlines[0];
      if (next === '\n' || next === '\\\n') inlines.shift();
    }
    // 10. and 11.
    quote.attribution = inlines.join('');
    quote.children.pop();
    if (counts !== undefined) counts.attributions += 1;
  }

  return {
    quotes: quotes.map((quote) =>
      `quote ${quote.first}${quote.id === null ? '' : ` #${quote.id}`}` +
      `${quote.attribution === null ? '' : ` @${JSON.stringify(quote.attribution)}`}`
    ),
    duplicates: duplicates.sort((a, b) => a - b),
  };
}
