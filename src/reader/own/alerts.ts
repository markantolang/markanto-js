// Alerts (spec §3.8).
//
// A block quote whose first line starts with `[!NOTE]`, or with one of GitHub's other four words, is a container of
// that type, with the rest of the line as its title. The marker is read from the paragraph that the quote opens with,
// once every block has closed, so that everything around it reads as in a block quote.

import { trimSpacesAndTabs } from '../blocks.ts';
import { unescapeString } from '../common.ts';
import type { ParagraphFinalisation } from '../extensions.ts';

/** The `containerType` of an alert, one of GitHub's five words. */
export const alertTypes: readonly string[] = ['note', 'tip', 'important', 'warning', 'caution'];

/** An alert marker at the start of a line. */
export const reAlertMarker = new RegExp(`^\\[!(${alertTypes.join('|')})\\](?:[ \\t]|$)`, 'i');

/** Steps 1 to 5, before the link reference definitions of the paragraph are taken. */
export const alertMarker: ParagraphFinalisation = (parser, paragraph) => {
  const quote = paragraph.parent!;
  // 1. Only the first child of the block quote begins on its line.
  if (quote.type !== 'blockQuote' || paragraph.startLine !== quote.startLine) return [];
  // 2.
  const { content } = paragraph;
  const newline = content.indexOf('\n');
  // The lines that a table leaves before its header row end without one.
  const lineEnd = newline === -1 ? content.length : newline;
  const line = content.slice(0, lineEnd);
  const marker = reAlertMarker.exec(line);
  if (marker === null) return [];
  // 3.
  const title = unescapeString(trimSpacesAndTabs(line.slice(marker[0].length)));
  // 4. The paragraph goes when nothing remains of it.
  paragraph.contentStart = newline === -1 ? content.length : newline + 1;
  paragraph.start = paragraph.map!.sourceAt(paragraph.contentStart);
  // 5.
  quote.type = 'alert';
  quote.header = { containerType: marker[1]!.toLowerCase(), title: title === '' ? null : title, attrs: null, id: null };
  return [];
};
