import type { Document, ResourceBudget } from '../ast.ts';
import { diagnostic, type Diagnostic } from '../diagnostics.ts';
import { checkSpelling } from '../validator/validate.ts';
import { placesOf } from '../validator/owners.ts';
import { attempt } from '../shared/resource.ts';
import { InlineWork } from './inline/work.ts';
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
 * block that holds its fault starts (§7.9), or at the document where the check names no block. The errors come in
 * the source order of their faults, after any diagnostic that is no error.
 */
export function checkParsedSpelling(source: string, document: Document, annotations: SourceAnnotations,
  budget?: ResourceBudget): CanonicalFormatResult {
  const faults = new Map<Diagnostic, object>();
  const checked = checkSpelling(document, budget === undefined ? {} : { resourceBudget: budget }, { source, faults });
  return atSource(checked, faults, document, document, annotations);
}

/**
 * The same check for the copy of a parsed tree to which adoption added IDs. Adoption adds nothing else, so each
 * node of the copy stands where the node at the same place of the parsed tree stands.
 */
export function checkAdoptedSpelling(adopted: Document, parsed: Document, annotations: SourceAnnotations): CanonicalFormatResult {
  const faults = new Map<Diagnostic, object>();
  const checked = checkSpelling(adopted, {}, { faults });
  return atSource(checked, faults, adopted, parsed, annotations);
}

/**
 * The verdict of `checked`, with a start for each error. The verdict stands before this function runs. A host that
 * refuses the search for the owners leaves every error at the document, and one that refuses even that leaves the
 * errors as the check made them: neither changes the verdict.
 */
function atSource(checked: CanonicalFormatResult, faults: ReadonlyMap<Diagnostic, object>, tree: Document,
  parsed: Document, annotations: SourceAnnotations): CanonicalFormatResult {
  if (checked.status !== 'invalid') return checked;
  // With no fault named, every error starts at the document.
  const unnamed = new Map<Diagnostic, object>();
  const diagnostics = attempt(() => atOwners(checked.diagnostics, faults, tree, parsed, annotations))
    ?? attempt(() => atOwners(checked.diagnostics, unnamed, tree, parsed, annotations))
    ?? checked.diagnostics;
  return { status: 'invalid', diagnostics };
}

/**
 * Each error with the range of the owner of its fault, in the order of the faults: a fault stands where its own
 * node starts, or the nearest node around it that has a range. An error without a node starts at the document.
 */
function atOwners(diagnostics: readonly Diagnostic[], faults: ReadonlyMap<Diagnostic, object>, tree: Document,
  parsed: Document, annotations: SourceAnnotations): Diagnostic[] {
  // These steps cannot change the verdict, so they count on a counter of their own, without a limit.
  const work = new InlineWork(Infinity);
  const places = placesOf(new Set(faults.values()), tree, parsed, node => annotations.has(node), () => work.step());
  const whole = annotations.forNode(parsed)?.range;
  const located = diagnostics.map((entry) => {
    if (entry.severity !== 'error') return { entry, start: 0 };
    const node = faults.get(entry);
    const place = node && places.get(node);
    const range = (place && annotations.forNode(place.owner)?.range) ?? whole;
    const start = (place && annotations.forNode(place.ranged)?.range.start.offset) ?? whole?.start.offset ?? 0;
    return { entry: range ? { ...entry, range } : entry, start };
  });
  return inSourceOrder(located, work).map(({ entry }) => entry);
}

/**
 * A stable order by start. A start is an integer below the length of the source, and each pass orders the entries
 * by one byte of it: the work is linear in the entries, with no comparison of two of them.
 */
function inSourceOrder<Entry extends { readonly start: number }>(entries: Entry[], work: InlineWork): Entry[] {
  if (entries.length < 2) return entries;
  let last = 0;
  for (const { start } of entries) last = Math.max(last, start);
  let ordered = entries;
  for (let unit = 1; unit <= last; unit *= 256) {
    const buckets: Entry[][] = Array.from({ length: 256 }, () => []);
    for (const entry of ordered) buckets[Math.floor(entry.start / unit) % 256]!.push(entry);
    work.step(ordered.length + buckets.length);
    ordered = buckets.flat();
  }
  return ordered;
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
