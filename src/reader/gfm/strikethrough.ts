// The strikethrough extension, after cmark-gfm 0.29.0.gfm.14, extensions/strikethrough.c, and the delimiters that pair
// like it.
//
// Copyright (c) 2014, John MacFarlane. BSD-2-Clause; the full notice stands in THIRD_PARTY_NOTICES.md.
//
// A run of 2 `~` is a delimiter run (spec §4.1), as a run of 2 `=` or `+` is (§4.2, `own/highlight-insertion.ts`).
// cmark-gfm's run of 1 `~` is a subscript marker (`own/superscript-subscript.ts`), and its limit of 100 tildes per run
// is an implementation limit and is left out (spec §1.1). A run pairs whole, so that an opener and a closer of one
// character are of one length, and one processor serves the three characters.

import type { Insert, Mark, Strikethrough } from '../../ast.ts';
import type { DelimiterProcessor, FlankingRule, InlineSpecialCharacter } from '../extensions.ts';
import {
  type Delimiter,
  type InlineParser,
  insertPieceAfter,
  moveSiblingsInto,
  unlinkPiece,
} from '../inlines.ts';
import { parseSubscript } from '../own/superscript-subscript.ts';

const C_TILDE = 126;

/** Read a run of `length` characters `cc`: a run of 2 as a delimiter run of `*` reads, any other as text. */
export function parseDoubleRun(parser: InlineParser, cc: number, length: number, flankingOf: FlankingRule): boolean {
  return length === 2 ? parser.handleDelim(cc, flankingOf) : parser.parseLiteral(length);
}

/** Spec §4.1. */
function parseTildes(parser: InlineParser): boolean {
  const length = parser.runLength(parser.pos);
  // 1.
  if (length === 1) return parseSubscript(parser);
  // 2. and 3.
  return parseDoubleRun(parser, C_TILDE, length, parser.syntax.flanking);
}

export const strikethroughCharacter: InlineSpecialCharacter = { character: '~', parse: parseTildes };

/** The processor of a character whose runs of 2 make a node of `type` around the inlines between them. */
export function wrapperDelimiters(character: string, type: (Strikethrough | Mark | Insert)['type']): DelimiterProcessor {
  const insert = (parser: InlineParser, opener: Delimiter, closer: Delimiter): Delimiter | null => {
    const piece = parser.createPiece({ type, children: [] }, opener.piece.start, closer.piece.end);
    moveSiblingsInto(opener.piece, closer.piece, piece);
    insertPieceAfter(opener.piece, piece);
    unlinkPiece(opener.piece);
    unlinkPiece(closer.piece);
    // The delimiters between the two go, as those inside an emphasis do, and then the two.
    opener.next = closer;
    closer.previous = opener;
    const next = closer.next;
    parser.removeDelimiter(closer);
    parser.removeDelimiter(opener);
    return next;
  };
  return { character, insert };
}
