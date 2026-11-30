import type { InlineWork } from './inline/work.ts';
import type { Document } from '../ast.ts';
import { diagnostic, type Diagnostic } from '../diagnostics.ts';
import { formatWithWork } from '../formatter/format.ts';
import type { CanonicalCheckResult } from '../parser-contract.ts';
import { isCanonicalTransport, normalizeTransport } from '../source/index.ts';

/** Shared canonicality verdict for an already normally parsed document. */
export function checkParsedCanonical(source: string, document: Document, work: InlineWork,
  transport = normalizeTransport(source).report): CanonicalCheckResult {
  const formatted = formatWithWork(document, undefined, work);
  if (formatted.status !== 'ok') return formatted;

  if (isCanonicalTransport(transport) && formatted.source === source) {
    return { status: 'canonical', diagnostics: [] };
  }

  const diagnostics: Diagnostic[] = [];
  if (transport.hadBom) diagnostics.push(noncanonical('input has a UTF-8 BOM'));
  if (transport.crlfCount > 0) diagnostics.push(noncanonical('input uses CRLF line endings'));
  if (transport.trailingLfCount !== 1) {
    diagnostics.push(noncanonical('input does not end with exactly one newline'));
  }
  if (diagnostics.length === 0) diagnostics.push(noncanonical('surface differs from the canonical form'));
  return { status: 'noncanonical', canonical: formatted.source, diagnostics };
}

function noncanonical(message: string): Diagnostic {
  return diagnostic('noncanonical', 'error', { message });
}
