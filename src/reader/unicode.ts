/**
 * The character data of the reader (spec §2.4), from the Unicode 18.0.0 tables that scripts/gen-unicode-tables.mjs
 * generates. No property comes from the runtime: no `\p{…}`, no `\s`, no `toLowerCase`.
 */

import tables from '../../data/unicode-18.0.0-tables.json' with { type: 'json' };

type Ranges = readonly (readonly [number, number])[];

const whitespace = tables.whitespace as unknown as Ranges;
const punctuation = tables.punctuation as unknown as Ranges;
const cmarkGfmPunctuation = tables.cmarkGfmPunctuation as unknown as Ranges;
const control = tables.control as unknown as Ranges;
const letter = tables.letter as unknown as Ranges;
const cjk = tables.cjk as unknown as Ranges;
const caseFolding: Readonly<Record<string, string>> = tables.caseFolding;

function inRanges(ranges: Ranges, codePoint: number): boolean {
  let low = 0;
  let high = ranges.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const [first, last] = ranges[middle]!;
    if (codePoint < first) high = middle - 1;
    else if (codePoint > last) low = middle + 1;
    else return true;
  }
  return false;
}

/** Whether each ASCII character lies in `ranges`, so that the flanking of a run beside ASCII searches no ranges. */
function asciiMembers(ranges: Ranges): readonly boolean[] {
  return Array.from({ length: 0x80 }, (_, codePoint) => inRanges(ranges, codePoint));
}

const asciiWhitespace = asciiMembers(whitespace);
const asciiPunctuation = asciiMembers(punctuation);

/** CommonMark §2.1: general category Zs, or tab, line feed, form feed, carriage return. */
export function isUnicodeWhitespace(codePoint: number): boolean {
  return codePoint < 0x80 ? asciiWhitespace[codePoint]! : inRanges(whitespace, codePoint);
}

/** CommonMark §2.1: general category P or S. */
export function isUnicodePunctuation(codePoint: number): boolean {
  return codePoint < 0x80 ? asciiPunctuation[codePoint]! : inRanges(punctuation, codePoint);
}

/**
 * Spec §4.5: a CJK character, of East Asian Width W, F or H and no emoji presentation character, or of Script Hangul.
 * No ASCII character is one.
 */
export function isCjkCharacter(codePoint: number): boolean {
  return codePoint >= 0x80 && inRanges(cjk, codePoint);
}

/** Spec §4.5: a text variation selector, U+FE00 to U+FE0E. */
export function isTextVariationSelector(codePoint: number): boolean {
  return codePoint >= 0xfe00 && codePoint <= 0xfe0e;
}

/** Spec §4.5: an ideographic variation selector, U+E0100 to U+E01EF. */
export function isIdeographicVariationSelector(codePoint: number): boolean {
  return codePoint >= 0xe0100 && codePoint <= 0xe01ef;
}

/**
 * The punctuation that cmark-gfm's extensions test (`cmark_utf8proc_is_punctuation`), which is CommonMark 0.29's: ASCII
 * punctuation, and general category P. The flanking of strikethrough runs and the hosts of extended autolinks use it,
 * since spec §1.1 item 2 has the extensions read as the reference reader reads them; the categories come from Unicode
 * 18.0.0 (§2.4).
 */
export function isCmarkGfmPunctuation(codePoint: number): boolean {
  return inRanges(cmarkGfmPunctuation, codePoint);
}

/** General category Cc, which no TYPE character of a container header is (spec §3.2). */
export function isControl(codePoint: number): boolean {
  return inRanges(control, codePoint);
}

/** General category L, which the header line of a lined container starts with (spec §3.3). */
export function isLetter(codePoint: number): boolean {
  return inRanges(letter, codePoint);
}

/** Full case folding (CaseFolding.txt statuses C and F), as link labels need (CommonMark §4.7). */
export function foldCase(text: string): string {
  let folded = '';
  for (const character of text) folded += Object.hasOwn(caseFolding, character) ? caseFolding[character] : character;
  return folded;
}
