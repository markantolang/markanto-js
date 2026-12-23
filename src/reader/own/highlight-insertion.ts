// Highlight and insertion (spec §4.2).
//
// A run of 2 `=` or `+` is a delimiter run, which pairs in the pass of emphasis (CommonMark §6.3) as a `**` does. It
// takes CommonMark's flanking: `C++，本文 C++` stays text, where the flanking of §4.5 would let its first run open. A
// run inside a word pairs only within that word, so that `C++11 und C++14` stays text. An unmatched run stays text and
// warns nothing.

import type { InlineSpecialCharacter } from '../extensions.ts';
import { parseDoubleRun } from '../gfm/strikethrough.ts';
import { commonMarkFlanking } from '../inlines.ts';

function doubleRunCharacter(character: string): InlineSpecialCharacter {
  const cc = character.charCodeAt(0);
  // 1. and 2.
  return { character, parse: (parser) => parseDoubleRun(parser, cc, parser.runLength(parser.pos), commonMarkFlanking) };
}

export const highlightCharacter: InlineSpecialCharacter = doubleRunCharacter('=');

export const insertionCharacter: InlineSpecialCharacter = doubleRunCharacter('+');
