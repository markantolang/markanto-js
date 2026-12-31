// Fenced containers (spec §3.2).
//
// A colon fence is up to 3 spaces of indentation, 3 or more `:` and the rest of the line. One that is not bare opens a
// container with the header its rest states; a bare one closes the innermost open fenced container that the line has
// reached, when it is at least as long and the line opens no block quote or list item before it, or opens one without
// a header. A container continues on every line until it closes, and may interrupt a paragraph. One that its holder
// closes, the document among them, warns `container/unclosed` and ends there (fallback B). A malformed brace group of
// the header stays title text and warns `container/attributes` (fallback B).

import type { BlockNode, BlockParser } from '../blocks.ts';
import { unescapeString } from '../common.ts';
import type { BlockBehaviour, BlockStart } from '../extensions.ts';
import type { Attributes, Reading, Span } from '../reading.ts';
import { isControl, isUnicodeWhitespace } from '../unicode.ts';
import { isIdentifier } from './block-id.ts';

const C_TAB = 9;
const C_SPACE = 32;
const C_DOUBLE_QUOTE = 34;
const C_NUMBER_SIGN = 35;
const C_SINGLE_QUOTE = 39;
const C_COLON = 58;
const C_EQUALS = 61;
const C_BACKSLASH = 92;
const C_OPEN_BRACE = 123;
const C_CLOSE_BRACE = 125;

/** What a container's opener or header line states (§3.2 "Header"): each null when absent. */
export interface ContainerHeader {
  readonly containerType: string | null;
  readonly title: string | null;
  readonly attrs: Attributes | null;
  readonly id: string | null;
}

/** The header of a bare colon fence: none. */
const NO_HEADER: ContainerHeader = { containerType: null, title: null, attrs: null, id: null };

function isSpaceOrTab(code: number): boolean {
  return code === C_SPACE || code === C_TAB;
}

/** A TYPE character: not Unicode whitespace, not of general category Cc, and none of `<>[]{}|\` and `` ` ``. */
export function isTypeCharacter(codePoint: number): boolean {
  switch (codePoint) {
    case 0x3c: // <
    case 0x3e: // >
    case 0x5b: // [
    case 0x5d: // ]
    case C_OPEN_BRACE:
    case C_CLOSE_BRACE:
    case 0x7c: // |
    case C_BACKSLASH:
    case 0x60: // `
      return false;
    default:
      return !isUnicodeWhitespace(codePoint) && !isControl(codePoint);
  }
}

/** 2. A key: a letter `A`–`Z` or `a`–`z`, then zero or more of those, `0`–`9`, `_` and `-`; and not `id`. */
function isKey(text: string): boolean {
  const first = text.charCodeAt(0);
  const letter = (first >= 65 && first <= 90) || (first >= 97 && first <= 122);
  return letter && isIdentifier(text) && text !== 'id';
}

/** The `#` field of a brace group: its identifier, and where the field stands in the source. */
interface IdField extends Span {
  readonly identifier: string;
}

/**
 * The fields of the brace group `{…}` whose inside is `inside`, which stands at `source` in the reading's text, when it
 * is well-formed: its `#` field, and its other fields in their order. Null when it is malformed.
 */
function braceGroupFields(inside: string, source: number): { id: IdField | null; attrs: Attributes } | null {
  let id: IdField | null = null;
  const values: Record<string, string> = {};
  const spans = new Map<string, Span>();
  let fields = 0;
  let i = 0;
  for (;;) {
    while (isSpaceOrTab(inside.charCodeAt(i))) i += 1;
    if (i === inside.length) break;
    // Fields are separated by spaces or tabs.
    if (fields > 0 && !isSpaceOrTab(inside.charCodeAt(i - 1))) return null;
    fields += 1;
    let end = i;
    while (end < inside.length && !isSpaceOrTab(inside.charCodeAt(end)) && inside.charCodeAt(end) !== C_EQUALS &&
      inside.charCodeAt(end) !== C_DOUBLE_QUOTE) {
      end += 1;
    }
    if (inside.charCodeAt(i) === C_NUMBER_SIGN) {
      // 1. `#` and an identifier, which ends the field; 4. at most one.
      const identifier = inside.slice(i + 1, end);
      if (!isIdentifier(identifier) || id !== null || (end < inside.length && !isSpaceOrTab(inside.charCodeAt(end)))) {
        return null;
      }
      id = { identifier, start: source + i, end: source + end };
      i = end;
      continue;
    }
    // 1. a key, `=` and a value; 2. the key; 5. no key twice.
    const key = inside.slice(i, end);
    if (!isKey(key) || spans.has(key) || inside.charCodeAt(end) !== C_EQUALS) return null;
    const value = readValue(inside, end + 1);
    if (value === null) return null;
    values[key] = value.value;
    const quote = inside.charCodeAt(end + 1) === C_DOUBLE_QUOTE ? 1 : 0;
    spans.set(key, { start: source + end + 1 + quote, end: source + value.end - quote });
    i = value.end;
  }
  return fields === 0 ? null : { id, attrs: { values, spans } };
}

/**
 * 3. A value at `start`: one or more characters other than spaces, tabs, `"`, `'` and `=`; or `"`, characters other
 * than `"` and `\` or the escapes `\"` and `\\`, and `"`. Its decoded text and its end, or null.
 */
function readValue(text: string, start: number): { value: string; end: number } | null {
  if (text.charCodeAt(start) === C_DOUBLE_QUOTE) {
    let value = '';
    for (let i = start + 1; i < text.length; i += 1) {
      const code = text.charCodeAt(i);
      if (code === C_DOUBLE_QUOTE) return { value, end: i + 1 };
      if (code === C_BACKSLASH) {
        const next = text.charCodeAt(i + 1);
        if (next !== C_DOUBLE_QUOTE && next !== C_BACKSLASH) return null;
        i += 1;
      }
      value += text[i];
    }
    return null;
  }
  let end = start;
  while (end < text.length) {
    const code = text.charCodeAt(end);
    if (isSpaceOrTab(code) || code === C_DOUBLE_QUOTE || code === C_SINGLE_QUOTE || code === C_EQUALS) break;
    end += 1;
  }
  return end === start ? null : { value: text.slice(start, end), end };
}

/** Whether the character at `index` of `text` is escaped: an odd run of backslashes stands before it. */
function isEscaped(text: string, index: number): boolean {
  let backslashes = 0;
  while (index - backslashes > 0 && text.charCodeAt(index - backslashes - 1) === C_BACKSLASH) backslashes += 1;
  return backslashes % 2 === 1;
}

/**
 * Read a header (§3.2 "Header") from `rest`, the rest of an opener's line or a lined container's header line, which
 * stands at `source` in the reading's text.
 */
export function readHeader(reading: Reading, rest: string, source: number): ContainerHeader {
  // 1. Without spaces and tabs at the start and at the end.
  let start = 0;
  let end = rest.length;
  while (start < end && isSpaceOrTab(rest.charCodeAt(start))) start += 1;
  while (end > start && isSpaceOrTab(rest.charCodeAt(end - 1))) end -= 1;
  let id: string | null = null;
  let attrs: Attributes | null = null;
  // 2. A brace group at the end whose `{` is not escaped.
  if (rest.charCodeAt(end - 1) === C_CLOSE_BRACE) {
    let open = end - 2;
    while (open >= start && rest.charCodeAt(open) !== C_OPEN_BRACE && rest.charCodeAt(open) !== C_CLOSE_BRACE) {
      open -= 1;
    }
    if (open >= start && rest.charCodeAt(open) === C_OPEN_BRACE && !isEscaped(rest, open)) {
      const fields = braceGroupFields(rest.slice(open + 1, end - 1), source + open + 1);
      if (fields !== null) {
        // 3. and 4.
        if (fields.id !== null) {
          id = fields.id.identifier;
          reading.noteId(id, fields.id);
        }
        attrs = fields.attrs.spans.size > 0 ? fields.attrs : null;
        end = open;
        while (end > start && isSpaceOrTab(rest.charCodeAt(end - 1))) end -= 1;
      } else {
        // 5.
        reading.warnings.push({
          code: 'container/attributes',
          message: 'This brace group is no list of `#id` and `key=value` fields, so it stays title text.',
          span: { start: source + open, end: source + end },
        });
      }
    }
  }
  // 6. and 7. The longest run of TYPE characters, and the spaces or tabs after it.
  let typeEnd = start;
  while (typeEnd < end) {
    const codePoint = rest.codePointAt(typeEnd)!;
    if (!isTypeCharacter(codePoint)) break;
    typeEnd += codePoint > 0xffff ? 2 : 1;
  }
  const containerType = typeEnd > start ? rest.slice(start, typeEnd) : null;
  let titleStart = typeEnd;
  while (titleStart < end && isSpaceOrTab(rest.charCodeAt(titleStart))) titleStart += 1;
  // 8. and 9.
  const title = unescapeString(rest.slice(titleStart, end));
  return { containerType, title: title === '' ? null : title, attrs, id };
}

/** The innermost open fenced container at or above `block`, which the line has reached, or null. */
function innermostFencedContainer(block: BlockNode): BlockNode | null {
  for (let current: BlockNode | null = block; current !== null; current = current.parent) {
    if (current.type === 'fencedContainer') return current;
  }
  return null;
}

/** Steps 1 to 4: a colon fence opens a fenced container, or a bare one closes the innermost one it reaches. */
export const colonFenceStart: BlockStart = (parser, container) => {
  if (parser.indented) return 0;
  const line = parser.currentLine;
  const start = parser.nextNonspace;
  let fenceEnd = start;
  while (line.charCodeAt(fenceEnd) === C_COLON) fenceEnd += 1;
  const length = fenceEnd - start;
  if (length < 3) return 0;
  let restStart = fenceEnd;
  while (isSpaceOrTab(line.charCodeAt(restStart))) restStart += 1;
  const bare = restStart === line.length;
  // 2. The innermost open fenced container that the line has reached, unless the line opens a block quote or a list
  // item before the fence.
  if (bare && !parser.openedQuoteOrItem) {
    const found = innermostFencedContainer(container);
    // 3. Close it, and every block open inside it, when the fence is at least as long.
    if (found !== null && length >= found.fenceLength) {
      parser.closeUnmatchedBlocks();
      while (parser.tip !== found) parser.finalize(parser.tip);
      found.closedByItsEnd = true;
      parser.holdLine(found);
      parser.finalize(found);
      parser.advanceOffset(line.length - parser.offset, false);
      return 2;
    }
  }
  // 1. A fence that is not bare opens a container with its header; 4. a bare one that closed nothing, without.
  parser.closeUnmatchedBlocks();
  const block = parser.addChild('fencedContainer', start);
  block.fenceLength = length;
  block.opener = { start: block.start, end: parser.lineContentEnd };
  block.header = bare ? NO_HEADER : readHeader(parser.reading, line.slice(fenceEnd), parser.lineStart + fenceEnd);
  parser.advanceOffset(line.length - parser.offset, false);
  return 2;
};

/** Step 5: a fenced container that its holder closes, the document among them, warns. */
function warnUnclosed(parser: BlockParser, block: BlockNode): void {
  if (block.closedByItsEnd) return;
  parser.reading.warnings.push({
    code: 'container/unclosed',
    message: 'No bare colon fence at least as long as this one closes its container, which ends with its holder.',
    span: block.opener!,
  });
}

/** A fenced container continues on every line until it closes. */
export const fencedContainerBlock: BlockBehaviour = {
  continue: null,
  finalize: warnUnclosed,
  acceptsLines: false,
};
