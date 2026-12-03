import { isDeepStrictEqual } from 'node:util';
import type { ParseResult } from '../../src/parser-contract.ts';
import { definitionLabelClose } from '../../src/parser/definition-label.ts';
import { InlineTables } from '../../src/parser/inline/boundaries.ts';
import { recognizeDirectResource } from '../../src/parser/inline/scanner.ts';
import { parseMOpen } from '../../src/parser/resources.ts';
import { rowAlignments } from '../../src/parser/tables.ts';
import type { Document } from '../../src/ast.ts';
import { format, parse } from '../../src/index.ts';
import { scanEntity } from '../../src/parser/inline/entities.ts';
import { parseWithWork } from '../../src/parser/parse.ts';
import { delimiterAt, escapable } from '../../src/parser/inline/tokens.ts';
import { InlineWork } from '../../src/parser/inline/work.ts';
import { checkBracketSpelling } from './bracket-spelling.ts';

/**
 * Why an escape or a character reference stands in a written source, asked of the parser alone (spec 10.8: "only
 * where needed to preserve the semantic AST"). One parse per escape: an oracle for tests, not a writer.
 *
 * - `needed`: without it the source reads as another tree, or does not parse.
 * - `opener`: without it the source reads the same, and a paired delimiter that can open stands there: 10.10 orders
 *   the escape of a literal opener. The observer records the delimiter the reader actually opened in its scope.
 * - `definition-like`: the Text bracket protecting a paragraph or footnote from a reference definition (10.8).
 * - `pipe-led line`: the first pipe of a paragraph line above a line that reads as a table separator (decided form).
 * - `destination`: in a destination or a title, which have canonical escapes of their own (10.5.1).
 * - `run`: without it the source reads the same, in a run of three or more of one delimiter character: an escape
 *   that another escape of the run has made unnecessary. The writer decides a run from its left end and asks such an
 *   escape once more when it writes the run; the reason is kept apart so that a failure names it.
 * - `unneeded`: none of these. A writer that follows 10.8 writes no such escape.
 */
export type EscapeReason = 'needed' | 'opener' | 'definition-like' | 'pipe-led line' | 'destination' | 'run' | 'unneeded';

export interface WrittenEscape { at: number; spelling: string; reason: EscapeReason; without: string }

function reads(source: string, tree: Document): boolean {
  const read = parse(source);
  return read.status === 'ok' && isDeepStrictEqual(read.document, tree);
}

/** Look up a canonical escape with its actual owning node. The same bytes
 * in paragraph Text do not have a cell's or a destination's spelling rules. */
function orderedEscape(source: string, at: number, read: Extract<ParseResult, { status: 'ok' }>, work: InlineWork): EscapeReason | null {
  const ch = source[at]!;
  const stack: object[] = [read.document];
  while (stack.length) {
    const node = stack.pop()!;
    const range = read.annotations.forNode(node)?.range;
    if (range && (at < range.start.offset || at >= range.end.offset)) continue;
    if ('type' in node && range) {
      if ((ch === ']' || ch === '[') && (node.type === 'paragraph' || node.type === 'footnoteDefinition') && 'children' in node) {
        const first = (node.children as object[])[0];
        const start = first && read.annotations.forNode(first)?.range.start.offset;
        if (start !== undefined) {
          const close = definitionLabelClose(source, start, range.end.offset, work);
          if (close >= 0 && (at === close || at === start)) return 'definition-like';
        }
      }
      if (['link', 'inlineImage', 'imageBlock', 'audioBlock', 'videoBlock', 'embedBlock', 'downloadBlock'].includes(String(node.type))) {
        const start = range.start.offset;
        const end = range.end.offset;
        const open = parseMOpen(source, start, end, work);
        const tables = new InlineTables(source, start, end, work);
        const primary = recognizeDirectResource(tables, open?.status === 'ok' ? open.end : start, end);
        if (primary && !('status' in primary) && at > primary.end && at < primary.after) {
          const { parts } = tables.destinations.read(primary.end + 1);
          if (ch === '\\' || parts.angle && at < parts.value.stop && (ch === '<' || ch === '>') ||
              ch === '"' && at > parts.afterSpace) return 'destination';
        }
      }
    }
    for (const child of Object.values(node)) if (child !== null && typeof child === 'object') stack.push(child);
  }
  return null;
}

function lineOf(source: string, at: number): { start: number; end: number } {
  const end = source.indexOf('\n', at);
  return { start: source.lastIndexOf('\n', at - 1) + 1, end: end < 0 ? source.length : end };
}

function reasonWithout(source: string, at: number, without: string, tree: Document): EscapeReason {
  // Deleting any backslash in the same run gives exactly these bytes. In
  // an odd run the final backslash is the escape of the following character.
  let lastSlash = at;
  while (source.charCodeAt(lastSlash + 1) === 0x5c) lastSlash++;
  if ((lastSlash - at) % 2 === 0 && escapable(source.charCodeAt(lastSlash + 1))) at = lastSlash;
  const work = new InlineWork(Infinity);
  let opens = false;
  work.observeReader = origin => (cursor, delimiter) => {
    const position = origin?.[cursor] ?? cursor;
    if (delimiter && position <= at && at < position + delimiter.length) opens = true;
  };
  const read = parseWithWork(without, {}, work);
  if (read.status !== 'ok' || !isDeepStrictEqual(read.document, tree)) return 'needed';
  if (opens) return 'opener';
  const character = source[at + 1]!;
  const line = lineOf(without, at);
  const ordered = orderedEscape(without, at, read, work);
  if (ordered) return ordered;
  if (character === '|' && /^[ >]*$/u.test(without.slice(line.start, at))) {
    // Undo the separator's own leading guard on the next logical line.
    const next = without.slice(line.end + 1, lineOf(without, line.end + 1).end).replace(/^[ >]*/u, '').replace(/^\\\|/u, '|');
    if (rowAlignments(next, 0, next.length, work)) return 'pipe-led line';
  }
  // The characters of the run, without the backslashes between them.
  let from = at + 1, to = at + 2;
  while (source[from - 1] === character || source[from - 1] === '\\' && source[from - 2] === character) from -= 1;
  while (source[to] === character || source[to] === '\\' && source[to + 1] === character) to += 1;
  if (delimiterAt(character + character, 0, 2) !== null && source.slice(from, to).replaceAll('\\', '').length >= 3) return 'run';
  return 'unneeded';
}

/** Every backslash escape and every character reference of `source`, a written spelling of `tree`, with its reason. */
export function* writtenEscapes(source: string, tree: Document): Generator<WrittenEscape> {
  const work = new InlineWork(Infinity);
  for (let at = 0; at < source.length; at += 1) {
    const code = source.charCodeAt(at);
    if (code === 0x5c) {
      const next = source.charCodeAt(at + 1);
      if (!escapable(next)) continue;
      const without = source.slice(0, at) + source.slice(at + 1);
      yield { at, spelling: source.slice(at, at + 2), reason: reasonWithout(source, at, without, tree), without };
      // The escaped character is not an escape itself.
      at += 1;
    } else if (code === 0x26) {
      const entity = scanEntity(source, at, source.length, work);
      if (entity.kind !== 'decoded') continue;
      // A reference is needed when the character neither as itself nor after a backslash gives the tree.
      const plain = source.slice(0, at) + entity.value + source.slice(entity.end);
      const escaped = source.slice(0, at) + '\\' + entity.value + source.slice(entity.end);
      const without = reads(plain, tree) ? plain : entity.value.length === 1 && escapable(entity.value.charCodeAt(0)) && reads(escaped, tree) ? escaped : null;
      yield { at, spelling: source.slice(at, entity.end), reason: without === null ? 'needed' : 'unneeded', without: without ?? plain };
      at = entity.end - 1;
    }
  }
}

/** Check every escape of every accepted tree in a deterministic stream. */
export function checkWrittenEscapes(trees: Iterable<Document>) {
  const blocks = new Map<Document['children'][number]['type'], number>();
  const captionedMedia = new Map<string, number>();
  const reasons = new Map<EscapeReason, number>();
  let written = 0;
  let escapes = 0;
  for (const tree of trees) {
    const result = format(tree);
    if (result.status === 'resource') throw new Error('an escape test exhausted its writer budget');
    if (result.status !== 'ok') continue;
    written++;
    const read = parse(result.source);
    if (read.status !== 'ok') throw new Error('cannot read the generated spelling: ' + result.source);
    checkBracketSpelling(result.source, read);
    for (const block of tree.children) {
      blocks.set(block.type, (blocks.get(block.type) ?? 0) + 1);
      if ('caption' in block && block.caption && block.title !== undefined) {
        captionedMedia.set(block.type, (captionedMedia.get(block.type) ?? 0) + 1);
      }
    }
    for (const escape of writtenEscapes(result.source, tree)) {
      escapes++;
      reasons.set(escape.reason, (reasons.get(escape.reason) ?? 0) + 1);
      if (escape.reason === 'run' || escape.reason === 'unneeded') {
        throw new Error(`${escape.reason} escape at ${escape.at} of ${JSON.stringify(result.source)} reads the same as ${JSON.stringify(escape.without)}`);
      }
    }
  }
  return { written, escapes, blocks, reasons, captionedMedia };
}
