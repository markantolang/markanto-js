/**
 * Reading in normal and in strict mode (spec §1.2 items 6 to 8). Strict mode gives the same tree, ranges and warnings,
 * and one warning more when the source is not the canonical writing of its tree, or when its tree has none.
 */

import type { ResourceBudget } from './ast.ts';
import type { Warning } from './diagnostics.ts';
import { read, type ReadOk, type ReadResult, readSource, type SourceReading } from './reader/read.ts';
import type { Range } from './source/position.ts';
import { writeTree } from './writer/format.ts';

export interface ParseOptions extends ResourceBudget {
  /** Whether a source that is not canonical warns `canonical/differs` or `writing/differs`. */
  strict?: boolean;
}

export function parse(source: string | Uint8Array, options: ParseOptions = {}): ReadResult {
  const strict: unknown = options.strict;
  if (strict !== undefined && typeof strict !== 'boolean') {
    throw new TypeError(`the option strict must be true or false, not ${String(strict)}`);
  }
  return strict === true ? readStrictly(source, options) : read(source, options);
}

/**
 * The reading of `source` in strict mode, with the warning that it adds among the others, and with its canonical text
 * unless its tree has no writing (§7.2). The `budget` holds for the reading and for that of the writing. For a source
 * that is a part of a file, `before` is what stands before the writing of its blocks.
 */
export function readStrictly(source: string | Uint8Array, budget: ResourceBudget, before = ''): ReadResult {
  const result = readSource(source, budget);
  if (result.status !== 'ok') return result;
  const { reading } = result;
  const written = writeTree(reading.document, budget);
  if (written.status === 'resource') return written;
  if (written.status === 'differs') {
    return withWarning(reading, {
      code: 'writing/differs',
      message: 'The canonical writing of this block reads as another tree, so the source has none.',
      range: reading.annotations.forNode(written.block)!,
    });
  }
  // Only a document without blocks is written as the empty text (§2.3 rules 3 and 4).
  const canonical = written.source === '' ? '' : before + written.source;
  const range = firstDifferentLine(result, canonical);
  if (range === null) return { ...reading, canonical };
  return withWarning({ ...reading, canonical }, {
    code: 'canonical/differs',
    message: 'The source is not canonical: this line is the first that differs from its canonical writing.',
    range,
  });
}

/** The reading with one warning more, which comes after those that start where it does. */
function withWarning(reading: ReadOk, warning: Warning): ReadOk {
  const byStart = (a: Warning, b: Warning): number => a.range.start.offset - b.range.start.offset;
  return { ...reading, warnings: [...reading.warnings, warning].sort(byStart) };
}

/**
 * The first line of a source that is not the same line of `canonical` (§7.3), without its line ending; null when the two
 * are equal. The lines are compared as they stand in the source: one that decoding changed, by a byte order mark or by a
 * U+FFFD that it put in, is another one.
 */
function firstDifferentLine({ decoded, lines }: SourceReading, canonical: string): Range | null {
  const { text, hasByteOrderMark, insertedRuns } = decoded;
  if (text === canonical && !hasByteOrderMark && insertedRuns.length === 0) return null;
  const firstChange = hasByteOrderMark ? 0 : insertedRuns[0]?.start ?? text.length;
  let offset = 0;
  while (offset < firstChange && text.charCodeAt(offset) === canonical.charCodeAt(offset)) offset += 1;
  let end = offset;
  while (end < text.length && text[end] !== '\n' && text[end] !== '\r') end += 1;
  return lines.rangeAt(lines.lineStart(lines.positionAt(offset).line), end);
}
