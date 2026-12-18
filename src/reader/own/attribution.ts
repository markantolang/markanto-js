// Attribution (spec §3.6).
//
// A block quote whose last child is a credit paragraph after another child takes the paragraph's inlines, without the
// `--` and the spaces or tabs after it, as its `attribution`. A credit paragraph that stays a paragraph warns nothing.

import type { BlockQuote, Paragraph, Text } from '../../ast.ts';
import type { ParagraphFinalisation, Postprocess } from '../extensions.ts';
import type { Reading } from '../reading.ts';
import { blockLists } from '../walk.ts';

const C_TAB = 9;
const C_SPACE = 32;
const C_HYPHEN = 45;

function isSpaceOrTab(code: number): boolean {
  return code === C_SPACE || code === C_TAB;
}

/**
 * The characters of `--` and the spaces or tabs after it, when the first line of the paragraph that starts at `start`
 * of `text` starts with `--` and a space or a tab (a credit paragraph); otherwise 0. The paragraph starts after its
 * indentation.
 */
function creditMarkerLength(text: string, start: number): number {
  if (text.charCodeAt(start) !== C_HYPHEN || text.charCodeAt(start + 1) !== C_HYPHEN) return 0;
  let end = start + 2;
  while (isSpaceOrTab(text.charCodeAt(end))) end += 1;
  return end === start + 2 ? 0 : end - start;
}

/** Steps 1 to 11 for one block quote. */
function takeAttribution(quote: BlockQuote, reading: Reading): void {
  // 1.
  const credit = quote.children[quote.children.length - 1];
  // 2. and 3.
  if (credit?.type !== 'paragraph' || quote.children.length === 1) return;
  const start = reading.spans.get(credit)!.start;
  const marker = creditMarkerLength(reading.text, start);
  if (marker === 0) return;
  // 4.
  if (credit.id !== undefined && quote.id !== undefined) {
    reading.warnings.push({
      code: 'block-id/duplicate',
      message: 'The block quote has an id of its own, so its credit paragraph keeps this one and stays a paragraph.',
      span: reading.paragraphIdBraces.get(credit)!,
    });
    return;
  }
  // 5.
  if (credit.id !== undefined) quote.id = credit.id;
  // 6. The first inline is a text that starts with the marker, since no inline starts at `-`, a space or a tab. It
  // holds the marker's characters but the spaces or tabs before the end of the first line.
  const first = credit.children[0] as Text;
  let held = 0;
  while (held < marker && first.value.charCodeAt(held) === reading.text.charCodeAt(start + held)) held += 1;
  // 7. and 8.
  removeStart(credit, first, held, reading);
  // 9.
  const next = credit.children[0];
  if (next?.type === 'softBreak' || next?.type === 'hardBreak') {
    reading.spans.delete(next);
    credit.children.shift();
  }
  // 10. and 11.
  quote.attribution = credit.children;
  quote.children.pop();
  reading.spans.delete(credit);
}

/**
 * Remove the first `count` characters of `text`, the paragraph's first inline, whose first stretch copies them from the
 * source; and the text, when nothing remains of it.
 */
function removeStart(paragraph: Paragraph, text: Text, count: number, reading: Reading): void {
  text.value = text.value.slice(count);
  if (text.value === '') {
    reading.spans.delete(text);
    reading.textSegments.delete(text);
    paragraph.children.shift();
    return;
  }
  reading.spans.get(text)!.start += count;
  const segments = reading.textSegments.get(text)!;
  const first = segments[0]!;
  if (first.length === count) segments.shift();
  else segments[0] = { ...first, length: first.length - count, start: first.start + count };
}

/**
 * Note a paragraph in a block quote that starts with `--` once its link reference definitions are taken, so that
 * `attributions` walks the tree only when a credit paragraph may stand in it.
 */
export const noteCreditStart: ParagraphFinalisation = (parser, paragraph) => {
  if (paragraph.parent?.type === 'blockQuote' && paragraph.content.startsWith('--', paragraph.contentStart)) {
    parser.reading.creditStart = true;
  }
  return [];
};

/** Spec §1.5 step 8: take the attribution of each block quote. */
export const attributions: Postprocess = (document, reading) => {
  if (!reading.creditStart) return;
  for (const blocks of blockLists(document)) {
    for (const block of blocks) {
      if (block.type === 'blockQuote') takeAttribution(block, reading);
    }
  }
};
