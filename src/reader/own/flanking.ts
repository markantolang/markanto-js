// CJK-friendly flanking (spec §4.5), which replaces CommonMark's for the delimiter runs of `*`, `_` and `~~`, so that a
// run between punctuation and a CJK character can open or close.

import type { FlankingRule } from '../extensions.ts';
import { characterAt, characterBefore } from '../inlines.ts';
import {
  isCjkCharacter,
  isIdeographicVariationSelector,
  isTextVariationSelector,
  isUnicodePunctuation,
  isUnicodeWhitespace,
} from '../unicode.ts';

/** U+2018, U+2019, U+201C or U+201D, which U+FE01 after it makes a CJK ambiguous punctuation sequence. */
function isAmbiguousQuotationMark(codePoint: number): boolean {
  return codePoint === 0x2018 || codePoint === 0x2019 || codePoint === 0x201c || codePoint === 0x201d;
}

export const cjkFriendlyFlanking: FlankingRule = (subject, start, end) => {
  const before = characterBefore(subject, start);
  const after = characterAt(subject, end);
  const beforeIsWhitespace = isUnicodeWhitespace(before);
  // A sequence before the run is a character, alone or followed by a text variation selector.
  const sequence = isTextVariationSelector(before) ? characterBefore(subject, start - 1) : before;
  const beforeIsPunctuation = isUnicodePunctuation(sequence);
  const beforeIsCjk = isCjkCharacter(sequence);
  const beforeIsAmbiguous = before === 0xfe01 && isAmbiguousQuotationMark(sequence);
  const beforeIsNonCjkPunctuation = beforeIsPunctuation && !beforeIsCjk && !beforeIsAmbiguous;
  const afterIsWhitespace = isUnicodeWhitespace(after);
  const afterIsPunctuation = isUnicodePunctuation(after);
  const afterIsCjk = isCjkCharacter(after);
  const afterIsNonCjkPunctuation = afterIsPunctuation && !afterIsCjk;
  return {
    // 1.
    left: !afterIsWhitespace && (!afterIsNonCjkPunctuation || beforeIsWhitespace || beforeIsNonCjkPunctuation ||
      beforeIsCjk || beforeIsAmbiguous || isIdeographicVariationSelector(before)),
    // 2.
    right: !beforeIsWhitespace && (!beforeIsNonCjkPunctuation || afterIsWhitespace || afterIsNonCjkPunctuation ||
      afterIsCjk),
    // 3. A punctuation sequence before a `_` run.
    beforeIsPunctuation,
    afterIsPunctuation,
    wordBound: false,
  };
};
