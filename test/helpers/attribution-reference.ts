/**
 * §3.6 over plain paragraphs, blank lines, nested quote prefixes, and the credit marker (including a marker with
 * no space, which is ordinary text). The ID cases admit a valid line-end ID on a credit paragraph and a valid
 * block-ID line immediately after a top-level quote or at the end of an open credit paragraph.
 * The reference promises readings for these generated sources. Rejection elsewhere is a guard.
 */
import {
  type Line, type SourceText, type WarningLine, type Witness, OutsideDomain, contentColumn, identifier, plainText,
  orderedListMarker, sourceLines, sourceText, trailingId, trimEnd, warningLine, warningOrder, wholeId,
} from './block-reference-source.ts';

interface Part {
  readonly line: Line;
  readonly start: number;
  readonly text: string;
}

interface Paragraph {
  readonly kind: 'paragraph';
  readonly lines: Part[];
  idLine?: Part;
}

interface Quote {
  readonly kind: 'quote';
  readonly first: number;
  readonly depth: number;
  readonly children: (Quote | Paragraph)[];
  paragraph?: Paragraph;
  id?: string;
}

export interface AttributionReading {
  readonly quotes: {
    first: number;
    depth: number;
    paragraphs: number[];
    id: string | undefined;
    attribution: SourceText | 'empty' | undefined;
  }[];
  readonly warnings: WarningLine[];
}

const credit = /^--[ \t]+/u;

export function readAttributions(source: string, met: Witness = () => {}): AttributionReading {
  const roots: Quote[] = [];
  const open: Quote[] = [];
  const warnings: WarningLine[] = [];
  let previousBlank = true;
  for (const line of sourceLines(source)) {
    let depth = 0;
    let column = 0;
    for (;;) {
      const first = contentColumn(line, column);
      if (first - column > 3 || line.columns[first] !== '>') break;
      depth += 1;
      column = first + 1;
      if (line.columns[column] === ' ') column += 1;
    }
    const first = contentColumn(line, column);
    const start = line.indices[first]!;
    const text = line.text.slice(start);
    if (orderedListMarker.test(text)) throw new OutsideDomain(line);
    const id = wholeId(text);
    if (id !== undefined) {
      if (first - column > 3 || previousBlank || !identifier.test(id)) throw new OutsideDomain(line);
      if (depth === 0 && open[0] !== undefined) {
        open[0].id = id;
        open.length = 0;
        met('quote ID line');
      } else {
        const owner = open.at(-1)?.paragraph;
        if (depth !== open.length || owner === undefined || owner.idLine !== undefined
          || !credit.test(owner.lines[0]!.text)) throw new OutsideDomain(line);
        owner.idLine = { line, start, text };
        met('credit ID line');
      }
      continue;
    }
    const endId = trailingId(text);
    const body = endId?.before ?? trimEnd(text);
    const plain = /^--(?:[ \t]+)?/u.test(body) ? body.replace(/^--[ \t]*/u, '') : body;
    if (!plainText.test(plain) || (endId !== undefined && !identifier.test(endId.id))) throw new OutsideDomain(line);
    if (first - column >= 4 && text !== '' && open.at(-1)?.paragraph === undefined) throw new OutsideDomain(line);

    if (depth < open.length && text !== '' && open.at(-1)!.paragraph !== undefined) {
      met('lazy paragraph line');
    } else {
      open.length = Math.min(open.length, depth);
      while (open.length < depth) {
        const parent = open.at(-1);
        const quote: Quote = { kind: 'quote', first: line.number, depth: open.length + 1, children: [] };
        if (parent === undefined) roots.push(quote);
        else {
          delete parent.paragraph;
          parent.children.push(quote);
          met('nested quote');
        }
        open.push(quote);
      }
    }

    const quote = open.at(-1);
    if (quote === undefined) {
      if (!plainText.test(text)) throw new OutsideDomain(line);
    } else if (text === '') {
      delete quote.paragraph;
      met('blank in quote');
    } else {
      if (quote.paragraph === undefined) {
        quote.paragraph = { kind: 'paragraph', lines: [] };
        quote.children.push(quote.paragraph);
      } else if (credit.test(text)) {
        met('credit marker in continuation');
      }
      if (quote.paragraph.idLine !== undefined) throw new OutsideDomain(quote.paragraph.idLine.line);
      quote.paragraph.lines.push({ line, start, text });
    }
    previousBlank = text === '';
  }

  const quotes: AttributionReading['quotes'] = [];
  function visit(quote: Quote): void {
    const last = quote.children.at(-1);
    let id = quote.id;
    let attribution: SourceText | 'empty' | undefined;
    for (const child of quote.children) {
      if (child.kind !== 'paragraph') continue;
      for (const [index, part] of child.lines.entries()) {
        if (trailingId(part.text) !== undefined && (!credit.test(child.lines[0]!.text) || index !== child.lines.length - 1)) {
          throw new OutsideDomain(part.line);
        }
      }
      if (child.idLine !== undefined && trailingId(child.lines.at(-1)!.text) !== undefined) {
        throw new OutsideDomain(child.idLine.line);
      }
      if (child !== last && credit.test(child.lines[0]!.text)) met('nonfinal credit');
    }
    if (last?.kind !== 'paragraph' || !credit.test(last.lines[0]!.text)) {
      met(last?.kind === 'paragraph' ? 'final noncredit paragraph' : 'final nonparagraph or empty');
      if (last?.kind === 'paragraph' && last.lines[0]!.text.startsWith('--')) met('marker without separator');
    } else if (quote.children.length === 1) {
      met('only credit');
      if (id !== undefined && (last.idLine !== undefined || trailingId(last.lines.at(-1)!.text) !== undefined)) {
        met('only credit with two IDs');
      }
    } else {
      const lastPart = last.lines.at(-1)!;
      const suffix = trailingId(lastPart.text);
      const creditId = last.idLine === undefined ? suffix?.id : wholeId(last.idLine.text);
      if (creditId !== undefined && id !== undefined) {
        warnings.push(warningLine('block-id/duplicate', last.idLine?.line.number ?? lastPart.line.number));
        met('duplicate IDs keep credit');
      } else {
        const firstPart = last.lines[0]!;
        const marker = credit.exec(firstPart.text)![0];
        const lastText = suffix?.before ?? trimEnd(lastPart.text);
        let startPart = firstPart;
        let start = firstPart.start + marker.length;
        if (firstPart.text.length === marker.length && last.lines.length > 1) {
          startPart = last.lines[1]!;
          start = startPart.start;
          met(marker.endsWith('  ') ? 'marker-only hard break' : 'marker-only soft break');
        }
        const end = lastPart.start + lastText.length;
        if (startPart === lastPart && start >= end) {
          attribution = 'empty';
          met('empty attribution');
        } else {
          attribution = sourceText(source, startPart.line, start, lastPart.line, end);
        }
        quote.children.pop();
        met('take credit');
        if (last.lines.length > 1) met('multiline credit');
        if (marker.includes('\t')) met('tab in credit marker');
        if (creditId !== undefined) {
          id = creditId;
          met('move credit ID');
        }
      }
    }
    quotes.push({
      first: quote.first, depth: quote.depth, id, attribution,
      paragraphs: quote.children.flatMap((child) => child.kind === 'paragraph' ? [child.lines[0]!.line.number] : []),
    });
    for (const child of quote.children) if (child.kind === 'quote') visit(child);
  }
  for (const quote of roots) visit(quote);
  return { quotes, warnings: warnings.sort(warningOrder) };
}
