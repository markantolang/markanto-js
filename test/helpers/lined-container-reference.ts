/**
 * §3.3 over top-level plain paragraphs, ATX headings, underscore breaks, and colon fences with a plain type or
 * no header. Lined headers admit plain type and title text plus one terminal brace group with identifier and
 * unquoted plain attribute fields (including malformed groups). An underscore run indented four or more columns
 * can continue an open paragraph. The reference promises readings for these generated sources.
 * Rejection elsewhere is a guard.
 */
import {
  type Line, type SourceText, type WarningLine, type Witness, OutsideDomain, contentColumn, identifier,
  orderedListMarker, plainText, sourceLines, sourceText, trailingId, trimEnd, trimStart, warningLine, warningOrder,
} from './block-reference-source.ts';

type Shape =
  | { kind: 'paragraph' | 'heading' | 'thematicBreak'; first: number; last: number; id?: string; fallback?: SourceText }
  | { kind: 'fenced'; first: number; last: number; children: Shape[] }
  | { kind: 'lined'; first: number; last: number; type?: string; title?: string; id?: string; children: Shape[] };

export interface LinedReading {
  readonly blocks: Shape[];
  readonly warnings: WarningLine[];
}

interface Header {
  readonly line: Line;
  readonly start: number;
  readonly type: string;
  readonly title: string;
  readonly group: string | undefined;
}

function readHeader(line: Line, start: number): Header | undefined {
  const match = /^([A-Za-zéÉΩ字][A-Za-z0-9.éÉΩ字]*)(.*)$/u.exec(trimEnd(line.text.slice(start)));
  if (match === null) return undefined;
  const group = /\{([A-Za-z0-9 .éÉΩ字#=\t_-]*)\}$/u.exec(match[2]!);
  const title = trimStart(trimEnd(group === null ? match[2]! : match[2]!.slice(0, group.index)));
  return plainText.test(title) ? { line, start, type: match[1]!, title, group: group?.[0] } : undefined;
}

function attributes(group: string): { id?: string } | undefined {
  const fields = trimStart(trimEnd(group.slice(1, -1))).split(/[ \t]+/u);
  const keys = new Set<string>();
  let id: string | undefined;
  for (const field of fields) {
    if (field.startsWith('#')) {
      if (id !== undefined || !identifier.test(field.slice(1))) return undefined;
      id = field.slice(1);
    } else {
      const match = /^([A-Za-z][A-Za-z0-9_-]*)=([A-Za-z0-9.éÉΩ字#_-]+)$/u.exec(field);
      if (match === null || match[1] === 'id' || keys.has(match[1]!)) return undefined;
      keys.add(match[1]!);
    }
  }
  return id === undefined ? {} : { id };
}

export function readLinedContainers(source: string, met: Witness = () => {}): LinedReading {
  const blocks: Shape[] = [];
  const warnings: WarningLine[] = [];
  const fences: { block: Extract<Shape, { kind: 'fenced' }>; length: number }[] = [];
  const lines = sourceLines(source);
  const linedFence = (line: Line) => contentColumn(line) <= 3 && /^ {0,3}___ *$/u.test(line.columns);
  let lined: { header: Header; fence: number; block: Extract<Shape, { kind: 'lined' }> } | undefined;
  let paragraph: Extract<Shape, { kind: 'paragraph' | 'heading' | 'thematicBreak' }> | undefined;

  for (const [index, line] of lines.entries()) {
    const startColumn = contentColumn(line);
    const start = line.indices[startColumn]!;
    const text = trimEnd(line.text.slice(start));
    if (orderedListMarker.test(text)) throw new OutsideDomain(line);
    const number = line.number;
    const fenced = fences.at(-1);
    const parent = fenced?.block.children ?? lined?.block.children ?? blocks;

    if (lined?.fence === number) continue;
    if (text === '') {
      paragraph = undefined;
      continue;
    }
    if (lined !== undefined) lined.block.last = number;
    for (const fence of fences) fence.block.last = number;
    if (startColumn > 3 && paragraph === undefined) throw new OutsideDomain(line);
    const colon = startColumn <= 3 ? /^(:{3,})(?: *([A-Za-zéÉΩ字][A-Za-z0-9.éÉΩ字]*))?$/u.exec(text) : null;
    if (colon !== null) {
      paragraph = undefined;
      if (colon[2] === undefined && fenced !== undefined && colon[1]!.length >= fenced.length) {
        fences.pop();
      } else {
        const open: Extract<Shape, { kind: 'fenced' }> = { kind: 'fenced', first: number, last: number, children: [] };
        parent.push(open);
        fences.push({ block: open, length: colon[1]!.length });
      }
      continue;
    }

    if (linedFence(line) && lined !== undefined && fenced === undefined) {
      const { header, block } = lined;
      block.type = header.type;
      if (header.type.includes('.')) met('period in type');
      let title = header.title;
      if (header.group !== undefined) {
        const fields = attributes(header.group);
        if (fields === undefined) {
          const raw = trimEnd(header.line.text.slice(header.start + header.type.length));
          title = trimStart(raw);
          warnings.push(warningLine('container/attributes', header.line.number));
          met('malformed group kept');
          if (/=[^ \t=]*=/u.test(header.group)) met('extra equals in attribute field');
        } else {
          Object.assign(block, fields);
          met('valid group removed');
        }
      }
      if (title !== '') {
        block.title = title;
        met('title');
      }
      met(block.children.length === 0 ? 'empty close' : 'close with children');
      if (paragraph !== undefined && paragraph.first === paragraph.last) met('close over one-line paragraph');
      lined = undefined;
      paragraph = undefined;
    } else if (startColumn <= 3 && /^_{3,}$/u.test(text)) {
      met(!linedFence(line) ? 'long break' : fenced !== undefined ? 'fence inside fenced' :
        paragraph === undefined ? 'fence without paragraph' : paragraph.first !== paragraph.last ?
          'multiline before fence' : 'nonletter before fence');
      parent.push({ kind: 'thematicBreak', first: number, last: number });
      paragraph = undefined;
    } else if (startColumn <= 3 && /^#{1,6}(?: +[A-Za-z0-9 .éÉΩ字]+)?$/u.test(text)) {
      parent.push({ kind: 'heading', first: number, last: number });
      paragraph = undefined;
    } else {
      const next = lines[index + 1];
      const header = startColumn <= 3 && fenced === undefined && lined === undefined && paragraph === undefined
        && next !== undefined && linedFence(next) ? readHeader(line, start) : undefined;
      if (header !== undefined) {
        const block: Extract<Shape, { kind: 'lined' }> = { kind: 'lined', first: number, last: number, children: [] };
        parent.push(block);
        lined = { header, block, fence: number + 1 };
        met('open');
        if (/^[éÉΩ字]/u.test(header.type)) met('non-ASCII letter');
        if (start > 0) met('indented header');
        // One line of lookahead pairs the header with its opening fence.
        continue;
      }
      if (startColumn > 3 && /^_{3,}$/u.test(text)) met('underscore run after four columns');
      else if (!plainText.test(text)) throw new OutsideDomain(line);
      if (paragraph === undefined) {
        paragraph = { kind: 'paragraph', first: number, last: number };
        parent.push(paragraph);
      }
      paragraph.last = number;
    }
  }

  for (const fence of fences) warnings.push(warningLine('container/unclosed', fence.block.first));
  if (lined !== undefined) {
    const { header, fence, block } = lined;
    const line = header.line.number;
    const fallback: Shape = {
      kind: 'paragraph', first: line, last: line,
      fallback: sourceText(source, header.line, header.start, header.line, header.line.text.length),
    };
    const id = trailingId(header.line.text);
    if (id !== undefined) {
      if (identifier.test(id.id)) {
        fallback.id = id.id;
        met('fallback ID');
      } else {
        warnings.push(warningLine('block-id/malformed', line));
        met('fallback malformed ID');
        if (/[#=]/u.test(id.id)) met('fallback header fields in ID brace');
      }
    }
    blocks.splice(blocks.indexOf(block), 1, fallback, { kind: 'thematicBreak', first: fence, last: fence }, ...block.children);
    warnings.push(warningLine('container/unclosed', line, fence));
    met('unclosed fallback');
    if (block.children.length > 0) met('fallback promotes children');
  }
  return { blocks, warnings: warnings.sort(warningOrder) };
}
