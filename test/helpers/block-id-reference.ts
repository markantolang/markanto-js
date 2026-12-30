/**
 * §3.1 over plain paragraphs, ATX and setext headings, thematic breaks, one-level quotes and bullets, and
 * one-line HTML comments and link definitions. Top-level bare backtick fences and one-column piped tables
 * are also read. The generator uses whole ID braces or one or more trailing braces after a space or tab,
 * including malformed and overlapping braces. A brace may stand after four or more columns of indentation,
 * as a paragraph continuation or a line of indented code. A bullet task marker may precede text on its line.
 * The reference promises readings for these generated sources. Rejection elsewhere is a guard.
 */
import {
  type WarningLine, type Witness, OutsideDomain, contentColumn, horizontal, identifier, inlineId, linkDefinition,
  orderedListMarker, plainText, sourceLines, trailingId, trimEnd, trimStart, warningLine, warningOrder, wholeId,
} from './block-reference-source.ts';

type Kind = 'paragraph' | 'heading' | 'thematicBreak' | 'list' | 'blockQuote' | 'htmlBlock' | 'codeBlock' | 'table' | 'idLine';

interface Content {
  readonly line: number;
  readonly text: string;
  readonly indent: number;
  readonly task?: string;
}

interface IdBrace {
  readonly id: string;
  readonly line: number;
}

interface Block {
  kind: Kind;
  first: number;
  last: number;
  namedBy?: IdBrace;
  inline?: Content[];
  scopes?: Block[][];
}

interface Scope {
  readonly blocks: Block[];
  paragraph?: Block;
}

export interface BlockIdReading {
  readonly ids: { kind: string; line: number; id: string }[];
  readonly standalone: { line: number; text: string }[];
  readonly warnings: WarningLine[];
}

function inlineText(text: string): boolean {
  let start = text.indexOf('{#');
  if (start < 0) return plainText.test(text);
  if (start > 0 && (!horizontal.test(text[start - 1]!) || !plainText.test(trimEnd(text.slice(0, start))))) {
    return false;
  }
  for (;;) {
    const end = text.indexOf('}', start);
    if (end < 0 || wholeId(text.slice(start, end + 1)) === undefined) return false;
    const rest = text.slice(end + 1);
    if (horizontal.test(rest)) return true;
    if (!horizontal.test(rest[0]!)) return false;
    start = text.length - trimStart(rest).length;
  }
}

export function readBlockIds(source: string, met: Witness = () => {}): BlockIdReading {
  const root: Scope = { blocks: [] };
  const warnings: WarningLine[] = [];
  const unusedBraces: { block: Block; id: string }[] = [];
  const sourceRows = sourceLines(source);
  const row = /^ *\|[A-Za-z0-9 .éÉΩ字]+\|[ \t]*$/u;
  const ruler = /^ {0,3}\| *-+ *\|[ \t]*$/u;
  let code: { block: Block; width: number } | undefined;
  let table: Block | undefined;
  let nested: { outer: Block; scope: Scope; width: number } | undefined;
  let previousBlank = true;
  const warn = (code: string, line: number) => {
    met(code);
    warnings.push(warningLine(code, line));
  };

  function takeDefinitions(scope: Scope): void {
    const paragraph = scope.paragraph;
    if (paragraph?.kind !== 'paragraph') return;
    const lines = paragraph.inline!;
    let definitions = 0;
    while (definitions < lines.length && linkDefinition.test(lines[definitions]!.text)) definitions += 1;
    if (definitions === 0) return;

    lines.splice(0, definitions);
    // Definitions occupy intervening source lines, so the adjacency check cannot bind across them.
    if (lines.length === 0) {
      scope.blocks.splice(scope.blocks.indexOf(paragraph), 1);
      delete scope.paragraph;
    } else {
      paragraph.first = lines[0]!.line;
      met('finalise after definitions');
    }
  }

  function finish(scope: Scope): void {
    takeDefinitions(scope);
    const paragraph = scope.paragraph;
    if (paragraph === undefined) return;
    delete scope.paragraph;
    const lines = paragraph.inline!;
    const first = lines[0]!;
    if (first.task !== undefined) {
      lines[0] = { ...first, text: first.task };
      met('finalise after task marker');
    }
    const last = lines.at(-1)!;
    const candidate = inlineId(last.text, lines.length > 1);
    if (candidate === undefined) return;
    if (candidate.kind === 'unattached') {
      warn('block-id/unattached', last.line);
      unusedBraces.push({ block: paragraph, id: wholeId(last.text)! });
      return;
    }
    met(candidate.kind === 'whole' ? 'whole candidate' : 'line-end candidate');
    if (candidate.kind === 'whole') {
      if (last.indent > 3) met('deep whole-brace continuation');
    } else {
      const earlier = candidate.before + '}';
      if (wholeId(earlier) !== undefined || trailingId(earlier) !== undefined) met('overlapping candidate');
      const lastOpener = last.text.lastIndexOf('{#');
      if (lastOpener > 0 && !horizontal.test(last.text[lastOpener - 1]!)) met('unseparated inner brace');
    }
    if (!identifier.test(candidate.id)) {
      if (candidate.id.includes('.')) met('period in malformed ID');
      warn('block-id/malformed', last.line);
      return;
    }
    paragraph.namedBy = { id: candidate.id, line: last.line };
    if (candidate.kind === 'whole') lines.pop();
    else lines[lines.length - 1] = { ...last, text: candidate.before };
    const exposed = lines.at(-1);
    if (exposed === undefined) return;
    const extra = inlineId(exposed.text, lines.length > 1);
    if (extra === undefined) return;
    warn('block-id/extra', exposed.line);
    unusedBraces.push({ block: paragraph, id: extra.kind === 'unattached' ? wholeId(exposed.text)! : extra.id });
  }

  for (const [index, line] of sourceRows.entries()) {
    const first = contentColumn(line);
    if (code !== undefined) {
      const closer = /^ {0,3}(`{3,})[ \t]*$/u.exec(line.text);
      code.block.last = line.number;
      if (closer !== null && closer[1]!.length >= code.width) code = undefined;
      else if (wholeId(trimStart(line.text)) !== undefined) met('ID in code');
      else if (!plainText.test(trimStart(line.text))) throw new OutsideDomain(line);
      previousBlank = horizontal.test(line.text);
      continue;
    }
    if (table !== undefined) {
      if (line.number === table.last) continue; // the delimiter
      if (first <= 3 && row.test(line.text)) {
        table.last = line.number;
        continue;
      }
      if (!horizontal.test(line.text) && inlineText(line.text) && wholeId(trimStart(line.text)) === undefined) {
        throw new OutsideDomain(line);
      }
      table = undefined;
    }
    const quote = first <= 3 && line.columns[first] === '>';
    const bullet = first <= 3 && /^- [^ ]/u.test(line.columns.slice(first));
    const blank = first === line.columns.length;
    let scope = root;
    let column = 0;
    let opensBullet = false;
    if (nested !== undefined && nested.outer.kind === 'list' && (blank || first >= nested.width)) {
      ({ scope } = nested);
      column = Math.min(nested.width, first);
    } else if (quote || bullet) {
      const kind = quote ? 'blockQuote' : 'list';
      let start = first + 1;
      if (line.columns[start] === ' ') start += 1;
      if (nested?.outer.kind !== kind) {
        if (nested !== undefined) finish(nested.scope);
        finish(root);
        const scope: Scope = { blocks: [] };
        const outer: Block = { kind, first: line.number, last: line.number, scopes: [scope.blocks] };
        root.blocks.push(outer);
        nested = { outer, scope, width: start };
        met(kind === 'list' ? 'list context' : 'quote context');
      } else if (bullet) {
        finish(nested.scope);
        nested.scope = { blocks: [] };
        nested.outer.scopes!.push(nested.scope.blocks);
        nested.width = start;
      }
      ({ scope } = nested);
      column = start;
      opensBullet = bullet;
    } else if (nested?.scope.paragraph !== undefined && !blank && wholeId(line.text.slice(line.indices[first])) === undefined
      && first === 0 && inlineText(line.text)) {
      ({ scope } = nested);
      met('lazy text');
    } else if (nested !== undefined) {
      finish(nested.scope);
      nested = undefined;
    }

    const start = contentColumn(line, column);
    const indent = start - column;
    const text = line.text.slice(line.indices[start]);
    if (orderedListMarker.test(text)) throw new OutsideDomain(line);
    const task = opensBullet ? /^\[[xX ]\][ \t]+(.+)$/u.exec(text)?.[1] : undefined;
    const entry = { line: line.number, text, indent, ...(task === undefined ? {} : { task }) };
    const brace = wholeId(text);
    const heading = /^(#{1,6})([ \t]+|$)(.*)$/u.exec(text);
    const setext = /^(=+|-+)[ \t]*$/u.test(text);
    const thematic = /^(\*{3,}|-{3,})[ \t]*$/u.test(text);
    const html = /^<!-- [A-Za-z0-9 .éÉΩ字]+ -->[ \t]*$/u.test(text);
    const definition = linkDefinition.test(text);
    const backticks = /^(`{3,})[ \t]*$/u.exec(text);
    const next = sourceRows[index + 1];
    const add = (kind: Kind, inline?: Content[]) => {
      const block: Block = { kind, first: line.number, last: line.number };
      if (inline !== undefined) block.inline = inline;
      scope.blocks.push(block);
      return block;
    };

    // CommonMark §4.3 tests the underline against what remains after link definitions.
    if (indent <= 3 && setext) takeDefinitions(scope);
    if (text === '') {
      finish(scope);
    } else if (indent > 3 && scope.paragraph === undefined) {
      if (brace === undefined) throw new OutsideDomain(line);
      add('codeBlock');
      met('indented code with brace');
    } else if (indent <= 3 && brace !== undefined && scope.paragraph === undefined && !previousBlank) {
      add('idLine', [entry]);
      met('ID-line block');
    } else if (scope === root && indent <= 3 && backticks !== null) {
      finish(scope);
      code = { block: add('codeBlock'), width: backticks[1]!.length };
    } else if (scope === root && indent <= 3 && scope.paragraph === undefined
      && row.test(line.text) && next !== undefined && ruler.test(next.text)) {
      table = add('table');
      table.last = next.number;
    } else if (indent <= 3 && heading !== null) {
      finish(scope);
      const content = trimStart(trimEnd(heading[3]!).replace(/(^|[ \t]+)#+$/u, ''));
      if (!inlineText(content)) throw new OutsideDomain(line);
      scope.paragraph = add('heading', [{ ...entry, text: content }]);
      finish(scope);
    } else if (indent <= 3 && setext && scope.paragraph !== undefined) {
      if (scope.paragraph.inline![0]?.task !== undefined) throw new OutsideDomain(line);
      scope.paragraph.kind = 'heading';
      scope.paragraph.last = line.number;
      finish(scope);
      met('setext');
    } else if (indent <= 3 && (thematic || html)) {
      finish(scope);
      add(thematic ? 'thematicBreak' : 'htmlBlock');
    } else if (inlineText(task ?? text) || (indent <= 3 && definition &&
      (scope.paragraph === undefined || scope.paragraph.inline!.every((part) => linkDefinition.test(part.text))))) {
      if (scope.paragraph === undefined) scope.paragraph = add('paragraph', []);
      scope.paragraph.inline!.push(entry);
      scope.paragraph.last = line.number;
      if (indent <= 3 && brace !== undefined && previousBlank) {
        met('ID after blank or start');
        if (quote) met('ID after quote blank');
      }
    } else {
      throw new OutsideDomain(line);
    }

    if (nested !== undefined && (text !== '' || quote || bullet)) nested.outer.last = line.number;
    previousBlank = text === '';
  }
  if (nested !== undefined) finish(nested.scope);
  finish(root);

  const ids: BlockIdReading['ids'] = [];
  const standalone: BlockIdReading['standalone'] = [];
  const idBraces: { brace: IdBrace; outer: Block | undefined }[] = [];
  function bind(blocks: Block[], outer?: Block): void {
    let sibling: Block | undefined;
    for (const block of blocks) {
      if (block.kind === 'idLine') {
        const content = block.inline![0]!;
        const id = wholeId(content.text)!;
        if (identifier.test(id) && sibling !== undefined && sibling.last === block.first - 1
          && sibling.kind !== 'paragraph' && sibling.kind !== 'htmlBlock'
          && sibling.namedBy === undefined) {
          sibling.namedBy = { id, line: content.line };
          met('attached sibling');
          if (sibling.kind === 'table' || sibling.kind === 'codeBlock') met(`attached ${sibling.kind}`);
          continue;
        }
        if (sibling?.namedBy !== undefined) met('already named sibling');
        if (sibling?.kind === 'htmlBlock') met('ineligible sibling');
        if (!identifier.test(id)) met('malformed ID-line block');
        warn(identifier.test(id) ? 'block-id/unattached' : 'block-id/malformed', block.first);
        unusedBraces.push({ block, id });
        block.kind = 'paragraph';
      }
      for (const children of block.scopes ?? []) bind(children, block);
      if (block.kind === 'paragraph' && block.namedBy === undefined && block.inline?.length === 1 && wholeId(block.inline[0]!.text) !== undefined) {
        standalone.push({ line: block.first, text: block.inline[0]!.text });
      }
      sibling = block;
    }
    for (const block of blocks) {
      if (block.namedBy === undefined) continue;
      ids.push({ kind: block.kind, line: block.first, id: block.namedBy.id });
      idBraces.push({ brace: block.namedBy, outer });
    }
  }
  bind(root.blocks);

  // §3.1 steps 18–19 order the braces. The line that names a quote or list follows the braces inside it.
  idBraces.sort((a, b) => a.brace.line - b.brace.line);
  const occurrences = new Map<string, number>();
  for (const { brace: { id, line }, outer } of idBraces) {
    const earlier = occurrences.get(id) ?? 0;
    if (earlier > 0) warn('block-id/duplicate', line);
    occurrences.set(id, earlier + 1);
    if (earlier === 2) met('third occurrence of an ID');
    if (outer?.namedBy?.id === id) met(`${outer.kind} repeats an inner ID`);
  }
  for (const id of occurrences.keys()) {
    const variant = id.replace(/[A-Za-z]/u, (letter) =>
      letter < 'a' ? letter : String.fromCharCode(letter.charCodeAt(0) - 32));
    if (variant !== id && occurrences.has(variant)) met('IDs differ in the case of their first letter');
  }
  if (unusedBraces.some(({ block, id }) => {
    const ownId = block.namedBy?.id === id ? 1 : 0;
    return (occurrences.get(id) ?? 0) > ownId;
  })) {
    met('unused brace names another block');
  }

  ids.sort((a, b) => a.line - b.line || a.kind.localeCompare(b.kind));
  return { ids, standalone, warnings: warnings.sort(warningOrder) };
}
