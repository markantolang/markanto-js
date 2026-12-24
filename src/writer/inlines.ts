/**
 * The canonical writing of one inline content (spec §6.2 to §6.4): its nodes become a row of tokens, the delimiters and
 * the bare links of the row are chosen, and the escapes are set on the text that they give.
 */

import type { Inline } from '../ast.ts';
import { settleAutolinks } from './bare-links.ts';
import { Delimiters } from './delimiters.ts';
import { escapeDelimiterRows, type Place, setEscapes } from './escapes.ts';
import { type Definitions, rowOf } from './row.ts';
import { WrittenRow } from './written-row.ts';

const BYTE_ORDER_MARK = '\uFEFF';

/** The written text of `nodes` at `place`, without the ID brace that may follow it. */
export function writeInlines(nodes: readonly Inline[], place: Place, definitions: Definitions): string {
  // A link that does not read back bare may change the text around it, which is then written again without it bare.
  const notBare = new Set<number>();
  for (;;) {
    const row = rowOf(nodes, definitions, notBare);
    const first = row.tokens[0];
    if (place.startsText && first?.kind === 'text' && first.value.startsWith(BYTE_ORDER_MARK)) first.refersFirst = true;
    const delimiters = new Delimiters(row);
    const written = new WrittenRow(row, delimiters);
    setEscapes(written, place, definitions);
    const failed = settleAutolinks(written, row, (link) => delimiters.isBare(link));
    if (failed.size > 0) {
      for (const candidate of failed) notBare.add(candidate);
      continue;
    }
    if (place.form === 'lines') escapeDelimiterRows(written, place);
    const source = written.source(0, written.text.length, place.form === 'cell' || place.hasId ? ' ' : '\n');
    // §6.1 rule 9
    return place.form === 'cell' ? source.replaceAll('|', '\\|') : source;
  }
}
