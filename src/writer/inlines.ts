/**
 * The canonical writing of one inline content (spec §6.2 to §6.4): its nodes become a row of tokens, the delimiters and
 * the bare links of the row are chosen, and the escapes are set on the text that they give.
 */

import type { Inline } from '../ast.ts';
import { settleAddresses, settleAutolinks } from './bare-links.ts';
import { Delimiters } from './delimiters.ts';
import { type Place, setEscapes, settleLines } from './escapes.ts';
import { rowOf } from './row.ts';
import { WrittenRow } from './written-row.ts';

const BYTE_ORDER_MARK = '\uFEFF';

/** The written text of `nodes` at `place`, without the ID brace that may follow it. */
export function writeInlines(nodes: readonly Inline[], place: Place, definitionKeys: ReadonlySet<string>): string {
  const row = rowOf(nodes);
  const first = row.tokens[0];
  if (place.startsText && first?.kind === 'text' && first.value.startsWith(BYTE_ORDER_MARK)) first.refersFirst = true;
  const delimiters = new Delimiters(row);
  for (;;) {
    const written = new WrittenRow(row, delimiters);
    // The `@` come first: an escape between a `<` and a `>` keeps them from an autolink, and a destination reads with it.
    const conflicts = settleAddresses(written, row, delimiters);
    setEscapes(written, place, definitionKeys);
    // Whether a link reads back bare shows in the text with its escapes: the choices are made again without a conflict.
    if (delimiters.avoid([...conflicts, ...settleAutolinks(written)])) continue;
    if (place.form === 'lines') settleLines(written, place);
    const source = written.source(0, written.text.length, place.form === 'cell' || place.hasId ? ' ' : '\n');
    // §6.1 rule 9
    return place.form === 'cell' ? source.replaceAll('|', '\\|') : source;
  }
}
