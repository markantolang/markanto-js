import type { Advisory } from './blocks.ts';
import type { InlineText } from './inline/text.ts';
import { footnoteEnd } from './inline/tokens.ts';
import { codePointAt, isUnicodeWhitespace } from './inline/unicode.ts';
import type { InlineWork } from './inline/work.ts';

/** Scan after an initial `[`, before inline tokens (CommonMark 4.7 / 6.3).
 * Asking for another candidate counts the preceding close as backslash-escaped. */
export function* labelCloses(text: InlineText, start: number, end: number, work: InlineWork):
  Generator<{ position: number; definition: boolean }, void> {
  let content = false;
  let escaped = false;
  let p = start;
  for (let length = 0; p < end && length <= 999; length++) {
    work.step();
    const code = codePointAt(text, p, end);
    if (!escaped && code === 0x5b) return;
    if (!escaped && code === 0x5d) {
      yield { position: p, definition: content && p + 1 < end && text.charCodeAt(p + 1) === 0x3a };
      length++;
    }
    if (!isUnicodeWhitespace(code)) content = true;
    escaped = !escaped && code === 0x5c;
    p += code > 0xffff ? 2 : 1;
  }
}

export function definitionLabelClose(text: InlineText, start: number, end: number, work: InlineWork): number {
  if (text.charCodeAt(start) !== 0x5b) return -1;
  const close = labelCloses(text, start + 1, end, work).next().value;
  return close?.definition ? close.position : -1;
}

export function reportDefinitionLike(text: string, start: number, end: number, onAdvisory: Advisory | undefined, work: InlineWork): void {
  if (!onAdvisory) return;
  const close = definitionLabelClose(text, start, end, work);
  if (close < 0 || footnoteEnd(text, start, close + 1, work) === close + 1) return;
  onAdvisory(`a paragraph that begins with \`${text.slice(start, close + 2)}\` is text: Markanto has no link-reference definitions — write the link where it is used, as \`[text](target)\``, start, close + 2);
}
