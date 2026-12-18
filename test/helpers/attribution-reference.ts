/**
 * A second reading of attributions (spec §3.6 steps 1 to 11), for build 2a. It shares no code with src/.
 *
 * It reads sources of lines that end in LF, CR LF or CR. Each line holds block quote markers, `>` after up to 3
 * columns of indentation and with its optional space, a tab up to the next multiple of 4 columns; then indentation
 * and one content:
 * - nothing;
 * - after up to 3 columns, a block-ID line `{#identifier}` with a well-formed identifier, and spaces or tabs or none;
 * - text: `--` and a space or a tab or not, then the shared alphabet (test/helpers/reference-lines.ts), and at the end
 *   a well-formed line-end ID after a space or a tab, or none.
 * Of CommonMark it reads what such lines open and continue: block quotes (§5.1), paragraphs and their lazy
 * continuation lines, setext headings whose underline is `--` and spaces or tabs (§4.3), indented code blocks (§4.4)
 * and blank lines; of §3.1, the IDs of paragraphs and headings (steps 3 to 11) and ID-line blocks (steps 1, 2 and 12
 * to 15). It refuses, naming the line, every other line: so `--` alone, `---`, `-- -` and `\--`.
 *
 * Its reading is the blocks, in the order of the source, each indented two spaces deeper than the block quote that
 * holds it: a block quote as `blockQuote`, its first line, `#id` when it has one, and its attribution when it has one,
 * as `@[]` when it is empty, otherwise as `@`, its first line and its source text, from its first character after the
 * marker to the end of its last line's text (spec §7.3); a paragraph, heading or code block as its type, its first
 * line, and `#id` when it has one. Then the lines of the `block-id/duplicate` warnings, in the order of the source.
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

export interface AttributionReading {
  readonly blocks: readonly string[];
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
  /** Attributions whose first line holds only the credit marker (steps 8 and 9), and empty attributions. */
  markerAlone: number;
  empty: number;
  /** Attributions of more than one line. */
  lines: number;
  /** Block quotes that a block-ID line after them gives an `id` (§3.1 step 14). */
  quoteIdLines: number;
  /** Lines with a tab among their block quote markers, and indented code blocks. */
  tabMarkers: number;
  indentedCode: number;
}

interface Text {
  kind: 'paragraph' | 'heading' | 'idLine' | 'codeBlock';
  /** The content of each line, from its first character after its indentation; the first as it stands in the source. */
  readonly lines: string[];
  /** Where each line's content starts in its source line. */
  readonly starts: number[];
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

/** A block-ID line of this domain: a well-formed ID brace and optional spaces or tabs (§3.1). */
const blockIdLine = (text: string) => /^\{#([A-Za-z0-9_-]+)\}[ \t]*$/u.exec(text)?.[1] ?? null;
/** A line-end ID of this domain: a well-formed ID brace after a space or a tab, and optional spaces or tabs. */
const lineEndId = (text: string) => /[ \t]\{#([A-Za-z0-9_-]+)\}[ \t]*$/u.exec(text);
/** Text of this domain: the shared alphabet after `--` and a space or a tab or not, before a line-end ID or none. */
const isText = (text: string) =>
  isPlainText(text.replace(/[ \t]\{#[A-Za-z0-9_-]+\}[ \t]*$/u, ' ').replace(/^--[ \t]/u, ''));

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
    block.starts.pop();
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

export function readAttributions(source: string, counts?: AttributionCounts): AttributionReading {
  const document: Quote = { kind: 'quote', first: 0, last: 0, children: [], id: null, attribution: null };
  const duplicates: number[] = [];
  // The open block quotes, outermost first, and the open paragraph or indented code block, the last child of the
  // innermost of them.
  const open: Quote[] = [];
  let paragraph: Text | null = null;
  let code: Text | null = null;
  let previousBlank = true;

  const containerOf = (depth: number) => (depth === 0 ? document : open[depth - 1]!);
  const lines = sourceLines(source);
  for (const [index, { text: sourceLine }] of lines.entries()) {
    const number = index + 1;
    // The block quote markers, each `>` with its optional space.
    let line = sourceLine;
    let position = 0;
    let markers = 0;
    for (;;) {
      line = expandTabs(line, position);
      const indent = spacesAt(line, position);
      if (indent > 3 || line[position + indent] !== '>') break;
      markers += 1;
      position += indent + 1;
      if (counts !== undefined && line[position] === '\t') counts.tabMarkers += 1;
      line = expandTabs(line, position);
      if (line[position] === ' ') position += 1;
    }
    const indent = spacesAt(line, position);
    const content = line.slice(position + indent);
    // The content is the end of the source line, as tabs are written as spaces only before it.
    const start = sourceLine.length - content.length;
    const blank = isBlank(content);
    // After 4 columns of indentation, a line of indented code, or of the paragraph open.
    const indented = indent > 3 && !blank;
    const isCode = indented && (paragraph === null || markers > open.length);
    const idLine = indented ? null : blockIdLine(content);
    if (!blank && blockIdLine(content) === null && !isText(content)) {
      throw outsideDomain(number, sourceLine, 'holds text');
    }
    const matched = Math.min(markers, open.length);
    const allMatched = matched === open.length && markers === open.length;

    // A lazy continuation line of the paragraph, which no block start reads: it leaves the block quotes open.
    if (markers < open.length && paragraph !== null && !blank && idLine === null) {
      paragraph.lines.push(content);
      paragraph.starts.push(start);
      paragraph.last = number;
      for (const quote of open) quote.last = number;
      previousBlank = false;
      continue;
    }
    // The line closes the block quotes it does not reach, and opens one for each of its other markers.
    if (open.length > matched || markers > matched) {
      paragraph = null;
      code = null;
    }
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
    } else if (isCode) {
      // Indented code, which cannot interrupt a paragraph.
      if (code === null) {
        code = { kind: 'codeBlock', lines: [], starts: [], firstContent: '', first: number, last: number, id: null,
          idLine: 0, identifier: null };
        container.children.push(code);
        if (counts !== undefined) counts.indentedCode += 1;
      }
      code.last = number;
    } else if (paragraph !== null && allMatched && !indented && /^--[ \t]*$/u.test(content)) {
      // A setext underline: the paragraph becomes a heading.
      paragraph.kind = 'heading';
      paragraph.last = number;
      paragraph = null;
    } else if (paragraph !== null && allMatched) {
      paragraph.lines.push(content);
      paragraph.starts.push(start);
      paragraph.last = number;
    } else if (idLine !== null && !previousBlank) {
      // §3.1 steps 1 and 2: an ID-line block, closed at the end of its line.
      container.children.push({ kind: 'idLine', lines: [content], starts: [start], firstContent: content,
        first: number, last: number, id: null, idLine: 0, identifier: idLine });
      paragraph = null;
      code = null;
    } else {
      paragraph = { kind: 'paragraph', lines: [content], starts: [start], firstContent: content, first: number,
        last: number, id: null, idLine: 0, identifier: null };
      container.children.push(paragraph);
      code = null;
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
      } else if (block.kind === 'paragraph' || block.kind === 'heading') {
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
    // 6. and 7. The first text holds the first line but the spaces or tabs at its end; the marker's characters in it
    // go. 8. and 9. When it holds no others, it goes, and the line break after it: the attribution starts on the next
    // line, or is empty.
    const last = credit.lines.length - 1;
    const onFirstLine = trimEnd(credit.lines[0]!).length > marker.length;
    const from: [number, number] = onFirstLine
      ? [credit.first, credit.starts[0]! + marker.length]
      : [credit.first + 1, credit.starts[1] ?? 0];
    const to: [number, number] = [credit.first + last, credit.starts[last]! + trimEnd(credit.lines[last]!).length];
    const empty = !onFirstLine && last === 0;
    // 10. and 11.
    quote.attribution = empty ? '@[]' : `@${from[0]} ${JSON.stringify(sourceText(source, lines, from, to))}`;
    quote.children.pop();
    if (counts !== undefined) {
      counts.attributions += 1;
      if (!onFirstLine) counts.markerAlone += 1;
      if (empty) counts.empty += 1;
      if (!empty && from[0] < to[0]) counts.lines += 1;
    }
  }

  const blocks: string[] = [];
  const write = (quote: Quote, depth: number) => {
    for (const block of quote.children) {
      const id = block.id === null ? '' : `#${block.id}`;
      if (block.kind === 'quote') {
        blocks.push('  '.repeat(depth) + ['blockQuote', block.first, id, block.attribution].filter(Boolean).join(' '));
        write(block, depth + 1);
      } else {
        blocks.push('  '.repeat(depth) + [block.kind, block.first, id].filter(Boolean).join(' '));
      }
    }
  };
  write(document, 0);
  return { blocks, duplicates: duplicates.sort((a, b) => a - b) };
}
