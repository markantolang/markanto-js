import type { CanonicalCheckResult } from '../parser-contract.ts';
import { checkParsedCanonical } from './canonical.ts';
import { InlineWork, inlineWorkLimit } from './inline/work.ts';
import { parseWithWork } from './parse.ts';

/** Parse normally, then report whether the original bytes are canonical Markanto. */
export function checkCanonical(source: string): CanonicalCheckResult {
  const work = new InlineWork(inlineWorkLimit(source.length));
  const parsed = parseWithWork(source, {}, work);
  if (parsed.status !== 'ok') {
    return { status: parsed.status, diagnostics: parsed.diagnostics };
  }
  return checkParsedCanonical(source, parsed.document, work);
}
