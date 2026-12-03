import type { Document, ResourceBudget } from '../ast.ts';
import { diagnostic, type Diagnostic } from '../diagnostics.ts';
import { checkSpelling } from '../validator/validate.ts';
import type { CanonicalCheckResult } from '../parser-contract.ts';
import { isCanonicalTransport, normalizeTransport, type TransportReport } from '../source/index.ts';

/** Shared canonicality verdict for an already normally parsed document. */
export function checkParsedCanonical(source: string, document: Document, budget?: ResourceBudget,
  transport?: TransportReport): CanonicalCheckResult {
  const formatted = checkSpelling(document, budget === undefined ? {} : { resourceBudget: budget }, source);
  if (formatted.status !== 'ok') return formatted;

  return compareCanonical(source, formatted.source, transport);
}

export function compareCanonical(source: string, canonical: string,
  transport = normalizeTransport(source).report): CanonicalCheckResult {
  if (isCanonicalTransport(transport) && canonical === source) {
    return { status: 'canonical', diagnostics: [] };
  }

  const diagnostics: Diagnostic[] = [];
  if (transport.hadBom) diagnostics.push(noncanonical('input has a UTF-8 BOM'));
  if (transport.crlfCount > 0) diagnostics.push(noncanonical('input uses CRLF line endings'));
  if (transport.trailingLfCount !== 1) {
    diagnostics.push(noncanonical('input does not end with exactly one newline'));
  }
  if (diagnostics.length === 0) diagnostics.push(noncanonical('surface differs from the canonical form'));
  return { status: 'noncanonical', canonical, diagnostics };
}

function noncanonical(message: string): Diagnostic {
  return diagnostic('noncanonical', 'error', { message });
}
