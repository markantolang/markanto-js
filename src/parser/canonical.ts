import type { Document, ResourceBudget } from '../ast.ts';
import { diagnostic, type Diagnostic } from '../diagnostics.ts';
import { checkSpelling } from '../validator/validate.ts';
import type { CanonicalCheckResult, CanonicalFormatResult, SourceAnnotations } from '../parser-contract.ts';
import { isCanonicalTransport, normalizeTransport, type TransportReport } from '../source/index.ts';

/** Shared canonicality verdict for an already normally parsed document, with the annotations of that reading. */
export function checkParsedCanonical(source: string, document: Document, annotations: SourceAnnotations,
  budget?: ResourceBudget, transport?: TransportReport): CanonicalCheckResult {
  const formatted = checkParsedSpelling(source, document, annotations, budget);
  if (formatted.status !== 'ok') return formatted;

  return compareCanonical(source, formatted.source, transport);
}

/**
 * The spelling check of a document that was parsed from `source`. Each error of a failed spelling starts where the
 * block that holds its fault starts (§7.9). The check names a node for each fault where it finds it, and
 * `annotations` say where the owner of that node stands. The errors come in source order, after any diagnostic
 * without a start.
 */
export function checkParsedSpelling(source: string, document: Document, annotations: SourceAnnotations,
  budget?: ResourceBudget): CanonicalFormatResult {
  const faults = new Map<Diagnostic, object>();
  const checked = checkSpelling(document, budget === undefined ? {} : { resourceBudget: budget }, { source, faults });
  if (checked.status !== 'invalid' || faults.size === 0) return checked;

  const owners = faultOwners(document);
  const located = checked.diagnostics.map((entry): Diagnostic => {
    const node = faults.get(entry);
    const owner = node && owners.get(node);
    const range = owner && annotations.forNode(owner)?.range;
    return range ? { ...entry, range } : entry;
  });
  const start = (entry: Diagnostic): number => entry.range?.start.offset ?? -1;
  return { status: 'invalid', diagnostics: located.sort((a, b) => start(a) - start(b)) };
}

/**
 * The block that holds the faults of each object of the tree (§7.9, “Where an error starts”). A block that stands
 * in the document, in a container or in a Grid cell holds its own, and so does a footnote definition. Every other
 * object belongs to the nearest such block around it: a list holds the faults of its items, a quote region those of
 * its records and its attribution, a table those of its rows and cells, a container those of the rows and cells of
 * its Grid, and each block those of its inline content. The document holds its own.
 */
function faultOwners(document: Document): Map<object, object> {
  const owners = new Map<object, object>([[document, document]]);
  const pending: object[] = [document];
  while (pending.length > 0) {
    const node = pending.pop()!;
    const owner = owners.get(node)!;
    const type = (node as { type?: unknown }).type;
    const holdsBlocks = type === 'document' || type === 'container' || type === 'gridCell';
    for (const [field, value] of Object.entries(node)) {
      const parts: readonly unknown[] = Array.isArray(value) ? value : [value];
      for (const part of parts) {
        if (part === null || typeof part !== 'object') continue;
        const standsThere = holdsBlocks && (field === 'children' || field === 'footnotes') && (part as { type?: unknown }).type !== 'grid';
        owners.set(part, standsThere ? part : owner);
        pending.push(part);
      }
    }
  }
  return owners;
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
