// The strikethrough extension, after cmark-gfm 0.29.0.gfm.14, extensions/strikethrough.c.
//
// Copyright (c) 2014, John MacFarlane. BSD-2-Clause; the full notice stands in THIRD_PARTY_NOTICES.md.
//
// A run of 1 or 2 `~` that is left- or right-flanking is a delimiter run (spec §4.1, `strikethrough.c:30`). Flanking
// takes cmark-gfm's punctuation, ASCII punctuation and general category P (`inlines.c:1715`), not CommonMark 0.31.2's,
// which adds the symbols: spec §1.1 item 2 has strikethrough read as the reference reader reads it. An opener matches
// only a closer of its own length (`strikethrough.c:49`). cmark-gfm's limit of 100 tildes per run is an implementation
// limit and is left out (spec §1.1).

import type { Strikethrough } from '../../ast.ts';
import type { DelimiterProcessor, InlineSpecialCharacter } from '../extensions.ts';
import {
  type Delimiter,
  type InlineParser,
  insertPieceAfter,
  moveSiblingsInto,
  unlinkPiece,
} from '../inlines.ts';
import { isCmarkGfmPunctuation } from '../unicode.ts';

const C_TILDE = 126;

function parseTildes(parser: InlineParser): boolean {
  const run = parser.scanDelims(C_TILDE, isCmarkGfmPunctuation);
  const start = parser.pos;
  parser.pos += run.numdelims;
  const piece = parser.appendText('~'.repeat(run.numdelims), start, parser.pos, true);
  if ((run.canOpen || run.canClose) && (run.numdelims === 1 || run.numdelims === 2)) {
    parser.pushDelimiter(C_TILDE, run.numdelims, piece, run.canOpen, run.canClose);
  }
  return true;
}

function insertStrikethrough(parser: InlineParser, opener: Delimiter, closer: Delimiter): Delimiter | null {
  const next = closer.next;
  if (opener.piece.node.value.length === closer.piece.node.value.length) {
    const node: Strikethrough = { type: 'strikethrough', children: [] };
    const piece = parser.createPiece(node, opener.piece.start, closer.piece.end);
    moveSiblingsInto(opener.piece, closer.piece, piece);
    insertPieceAfter(opener.piece, piece);
    unlinkPiece(opener.piece);
    unlinkPiece(closer.piece);
  }
  // Either way, the delimiters from the closer down to the opener go.
  let delimiter: Delimiter | null = closer;
  while (delimiter !== null && delimiter !== opener) {
    const previous: Delimiter | null = delimiter.previous;
    parser.removeDelimiter(delimiter);
    delimiter = previous;
  }
  parser.removeDelimiter(opener);
  return next;
}

export const strikethroughCharacter: InlineSpecialCharacter = { character: '~', parse: parseTildes };

export const strikethroughDelimiters: DelimiterProcessor = { character: '~', insert: insertStrikethrough };
