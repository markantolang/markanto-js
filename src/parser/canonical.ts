import type { Document, ResourceBudget } from '../ast.ts';
import { diagnostic, type Diagnostic } from '../diagnostics.ts';
import { checkSpelling } from '../validator/validate.ts';
import { placesOf } from '../validator/owners.ts';
import { resourceFailure } from '../shared/resource.ts';
import { InlineWork } from './inline/work.ts';
import type { CanonicalCheckResult, CanonicalFormatResult, SourceAnnotations, ValidationOptions } from '../parser-contract.ts';
import { isCanonicalTransport, normalizeTransport, type TransportReport } from '../source/index.ts';

/** Shared canonicality verdict for an already normally parsed document, with the annotations of that reading. */
export function checkParsedCanonical(source: string, document: Document, annotations: SourceAnnotations,
  budget?: ResourceBudget, transport?: TransportReport): CanonicalCheckResult {
  const formatted = checkParsedSpelling(source, document, annotations, budget);
  if (formatted.status !== 'ok') return formatted;

  return compareCanonical(source, formatted.source, transport);
}

/**
 * The spelling check of a document that was parsed from `source`. Each error of a rule starts where the block that
 * holds its fault starts (§7.9), and every other error at the document. The errors come in the source order of
 * their faults, after any diagnostic that is no error.
 */
export function checkParsedSpelling(source: string, document: Document, annotations: SourceAnnotations,
  budget?: ResourceBudget): CanonicalFormatResult {
  return checkAtSource(document, document, annotations, budget === undefined ? {} : { resourceBudget: budget }, source);
}

/**
 * The same check for the copy of a parsed tree to which adoption added IDs. Adoption adds nothing else, so each
 * node of the copy stands where the node at the same place of the parsed tree stands.
 */
export function checkAdoptedSpelling(adopted: Document, parsed: Document, annotations: SourceAnnotations): CanonicalFormatResult {
  return checkAtSource(adopted, parsed, annotations, {}, undefined);
}

/** A refusal of the host anywhere in the check is a resource result, also while the starts of its errors are found. */
function checkAtSource(tree: Document, parsed: Document, annotations: SourceAnnotations, options: ValidationOptions,
  source: string | undefined): CanonicalFormatResult {
  try {
    const faults = new Map<Diagnostic, object>();
    const checked = checkSpelling(tree, options, { faults, source });
    if (checked.status !== 'invalid') return checked;
    return { status: 'invalid', diagnostics: atOwners(checked.diagnostics, faults, tree, parsed, annotations) };
  } catch (error) {
    return resourceFailure(error);
  }
}

/**
 * Each error with the range of the owner of its fault, in the order of the faults: a fault stands where its own
 * node starts, or the nearest node around it that has a range. An error without a node starts at the document.
 */
function atOwners(diagnostics: readonly Diagnostic[], faults: ReadonlyMap<Diagnostic, object>, tree: Document,
  parsed: Document, annotations: SourceAnnotations): Diagnostic[] {
  // The verdict stands before this search. Its steps count on a counter of their own, without a limit: no budget
  // turns the verdict into a resource result here.
  const work = new InlineWork(Infinity);
  const places = placesOf(new Set(faults.values()), tree, parsed, node => annotations.has(node), () => work.step());
  // The first range that is asked for builds the line index of the source in one pass over it, unless a reading
  // has built it. The annotations do not tell which, so the pass is counted in either case.
  const whole = annotations.forNode(parsed)?.range;
  if (whole) work.step(whole.end.offset + 1);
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

/**
 * The verdict on the bytes of `source` against its canonical spelling. A refusal of the host is a resource result
 * here too, also while the transport of `source` is read for a caller that has no report of it.
 */
export function compareCanonical(source: string, canonical: string, transport?: TransportReport): CanonicalCheckResult {
  try {
    const report = transport ?? normalizeTransport(source).report;
    if (isCanonicalTransport(report) && canonical === source) {
      return { status: 'canonical', diagnostics: [] };
    }

    const diagnostics: Diagnostic[] = [];
    if (report.hadBom) diagnostics.push(noncanonical('input has a UTF-8 BOM'));
    if (report.crlfCount > 0) diagnostics.push(noncanonical('input uses CRLF line endings'));
    if (report.trailingLfCount !== 1) {
      diagnostics.push(noncanonical('input does not end with exactly one newline'));
    }
    if (diagnostics.length === 0) diagnostics.push(noncanonical('surface differs from the canonical form'));
    return { status: 'noncanonical', canonical, diagnostics };
  } catch (error) {
    return resourceFailure(error);
  }
}

function noncanonical(message: string): Diagnostic {
  return diagnostic('noncanonical', 'error', { message });
}
