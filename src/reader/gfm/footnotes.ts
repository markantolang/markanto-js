// Footnotes, after cmark-gfm 0.29.0.gfm.14: the footnote definition of src/blocks.c and src/scanners.re, and the
// footnote reference of src/inlines.c.
//
// Copyright (c) 2014, John MacFarlane. BSD-2-Clause; the full notice stands in THIRD_PARTY_NOTICES.md.
//
// A footnote definition starts at `[^`, a label of characters other than spaces, tabs, line endings and `]`, and `]:`
// (`scanners.re:362`); it continues on a line indented 4 columns or on an empty line (`blocks.c:929`), and, by spec
// §3.4 rule 1, on a line of only spaces or tabs. It stays in its place (§3.4). A footnote reference is a bracket text
// that forms no link, starts with `^` (`inlines.c:1238`) and holds only `text`; cmark-gfm takes brackets that hold
// another inline too, and drops that inline and what follows it (spec §1.3, footnote-text). It is a reference when a
// footnote definition has its key; otherwise it reads as the text `[^`, label, `]` (`blocks.c:512`), and warns (spec
// §3.4). cmark-gfm makes that text in a pass after the inlines are read, and the reader in the step before
// postprocessing: until then the reference is no text, so that the brackets around it make none. cmark-gfm's limit on
// the nesting of footnote definitions is an implementation limit and is left out.

import type { Document, FootnoteReference, Text } from '../../ast.ts';
import type { BlockBehaviour, BlockStart, BracketHooks, Postprocess } from '../extensions.ts';
import { normalizeLabel } from '../common.ts';
import { type Bracket, type InlineParser, type Piece, unlinkPiece } from '../inlines.ts';
import type { Reading, TextSegment } from '../reading.ts';
import { inlineLists } from '../walk.ts';

const C_CARET = 94;
const C_CLOSE_BRACKET = 93;

/**
 * `'[^' ([^\] \r\n\x00\t]+) ']:' [ \t]*` at `start` of `line`: the length of the match and the offset of the `]`, or
 * null.
 */
export function scanFootnoteDefinition(line: string, start: number): { length: number; close: number } | null {
  if (!line.startsWith('[^', start)) return null;
  let i = start + 2;
  while (i < line.length) {
    const c = line.charCodeAt(i);
    if (c === C_CLOSE_BRACKET || c === 32 || c === 9 || c === 0) break;
    i += 1;
  }
  // re2c backs off within the label to find `]:`; a label holds no `]`, so the first `]` decides.
  if (i === start + 2 || !line.startsWith(']:', i)) return null;
  const close = i;
  i += 2;
  while (line.charCodeAt(i) === 32 || line.charCodeAt(i) === 9) i += 1;
  return { length: i - start, close };
}

export const footnoteDefinitionStart: BlockStart = (parser) => {
  if (parser.indented) return 0;
  const match = scanFootnoteDefinition(parser.currentLine, parser.nextNonspace);
  if (match === null) return 0;
  const start = parser.nextNonspace;
  parser.closeUnmatchedBlocks();
  const block = parser.addChild('footnoteDefinition', start);
  block.label = parser.currentLine.slice(start + 2, match.close);
  parser.reading.define({
    kind: 'footnote',
    key: normalizeLabel(block.label),
    start: block.start,
    label: { start: block.start, end: parser.lineStart + match.close + 1 },
  });
  parser.advanceNextNonspace();
  parser.advanceOffset(match.length, false);
  return 1;
};

export const footnoteDefinitionBlock: BlockBehaviour = {
  continue: (parser) => {
    if (parser.indent >= 4) {
      parser.advanceOffset(4, true);
      return 0;
    }
    // An empty line continues it (`blocks.c:929`), and so does a line of only spaces or tabs (spec §3.4).
    return parser.blankLine ? 0 : 1;
  },
  finalize: () => {},
  acceptsLines: false,
};

/**
 * A bracket text that forms no link: a footnote reference when it holds only `text` that starts with `^` and more
 * follows (`inlines.c:1248`, spec §3.4). It stays a `footnoteReference` until the inlines are read, so that each `]`
 * of nested ones reads its label once.
 */
function readFootnoteReference(parser: InlineParser, opener: Bracket, close: number): boolean {
  const first = opener.piece.next;
  if (first?.node.type !== 'text' || !parser.holdsOnlyText(opener)) return false;
  const literal = first.node.value;
  if (!(literal.charCodeAt(0) === C_CARET && (literal.length > 1 || first.next !== null))) return false;

  parser.pos = close + 1;
  // The label is the rest of the text, as it stands before emphasis is processed.
  let label = '';
  for (let piece: Piece | null = first; piece !== null; piece = piece.next) label += (piece.node as Text).value;
  label = label.slice(1);
  const node: FootnoteReference = { type: 'footnoteReference', label };
  if (label.includes('@')) {
    const segments: TextSegment[] = [];
    for (let piece: Piece | null = first; piece !== null; piece = piece.next) {
      for (const segment of parser.segmentsOf(piece)) segments.push(segment);
    }
    parser.reading.labelSegments.set(node, segments);
  }
  parser.processEmphasis(opener.previousDelimiter);
  const start = opener.piece.start;
  while (opener.piece.next !== null) unlinkPiece(opener.piece.next);
  unlinkPiece(opener.piece);
  parser.appendNode(node, start, close + 1);
  return true;
}

/**
 * cmark-gfm's footnote pass, which ends the reading of inlines (`blocks.c:465`): a footnote reference whose label
 * matches the key of no footnote definition becomes a `text` of `[^`, its label and `]` (`blocks.c:512`), without the
 * `!` of a `![` it may start with. The text spans the whole reference (spec §7.3), and so do its warning and each node
 * that postprocessing makes of it. An address in the label has a place of its own as a destination.
 */
export const unresolvedFootnoteReferences: Postprocess = (document: Document, reading: Reading) => {
  for (const nodes of inlineLists(document)) {
    for (let index = 0; index < nodes.length; index += 1) {
      const node = nodes[index]!;
      if (node.type !== 'footnoteReference' || reading.footnotes.has(normalizeLabel(node.label))) continue;
      const text: Text = { type: 'text', value: '[^' + node.label + ']' };
      reading.countNode();
      const { start, end } = reading.spans.get(node)!;
      const reference = { start, end };
      reading.spans.delete(node);
      reading.setSpan(text, start, end);
      const bracket: TextSegment = { length: 1, start, end, verbatim: false, reference };
      const label = reading.labelSegments.get(node);
      reading.textSegments.set(text, label === undefined
        ? [{ ...bracket, length: text.value.length }]
        : [bracket, ...label.map((segment) => ({ ...segment, reference })), bracket]);
      reading.warnings.push({
        code: 'footnote/undefined',
        message: 'No footnote definition has the label of this reference, so it reads as text.',
        span: { start, end },
      });
      nodes[index] = text;
    }
  }
};

export const footnoteBrackets: BracketHooks = {
  // `![^` opens no image (`inlines.c:1492`).
  refusesImage: (subject, bracket) => subject.charCodeAt(bracket + 1) === C_CARET,
  unmatched: readFootnoteReference,
};
