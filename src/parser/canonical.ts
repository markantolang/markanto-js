import type { Document, DocumentBlock, FootnoteDefinition, Grid, ResourceBudget } from '../ast.ts';
import { diagnostic, type Diagnostic } from '../diagnostics.ts';
import { checkSpelling } from '../validator/validate.ts';
import type { CanonicalCheckResult, SourceAnnotations, ValidationOptions } from '../parser-contract.ts';
import { isCanonicalTransport, normalizeTransport, type TransportReport } from '../source/index.ts';
import { collectFootnoteReferences } from './footnotes.ts';
import { InlineWork, inlineWorkLimit } from './inline/work.ts';

/**
 * Shared canonicality verdict for an already normally parsed document. `annotations` are those of that reading:
 * a tree without a spelling is reported at the block that has none.
 */
export function checkParsedCanonical(source: string, document: Document, annotations: SourceAnnotations,
  budget?: ResourceBudget, transport?: TransportReport): CanonicalCheckResult {
  const options = budget === undefined ? {} : { resourceBudget: budget };
  const formatted = checkSpelling(document, options, source);
  if (formatted.status === 'invalid') return unspelled(source, document, formatted.diagnostics, annotations, options);
  if (formatted.status !== 'ok') return formatted;

  return compareCanonical(source, formatted.source, transport);
}

/**
 * A tree without a canonical spelling is the fault of one block (§7.9, “Any other fault”): the first block of the
 * document, of a container or of a Grid cell that has no spelling when it stands alone, with the footnote
 * definitions it refers to. A definition is tried before the blocks. When every block has a spelling alone, the
 * fault lies between blocks and belongs to the document.
 */
function unspelled(source: string, document: Document, diagnostics: readonly Diagnostic[], annotations: SourceAnnotations,
  options: ValidationOptions): CanonicalCheckResult {
  const definitions = new Map(document.footnotes.map(definition => [definition.identifier, definition]));
  const work = new InlineWork(inlineWorkLimit(source.length));
  let faulty: Document | DocumentBlock | FootnoteDefinition = document;
  for (const candidate of [...document.footnotes, ...faultHolders(document.children)]) {
    const alone: Document = candidate.type === 'footnoteDefinition'
      ? { type: 'document', children: [], footnotes: [candidate] }
      : { type: 'document', children: [candidate],
        footnotes: [...new Set(collectFootnoteReferences(candidate, work))].flatMap(identifier => definitions.get(identifier) ?? []) };
    const spelling = checkSpelling(alone, options);
    if (spelling.status === 'resource') return spelling;
    if (spelling.status === 'invalid') { faulty = candidate; break; }
  }
  const { range } = annotations.forNode(faulty)!;
  return { status: 'invalid', diagnostics: diagnostics.map(entry => (entry.category === 'semantic' ? { ...entry, range } : entry)) };
}

/** The blocks that can hold a fault (§7.9): those of the document, of a container and of a Grid cell, inner blocks first. */
function* faultHolders(blocks: readonly (DocumentBlock | Grid)[]): Generator<DocumentBlock> {
  for (const block of blocks) {
    if (block.type === 'grid') {
      for (const row of [...(block.header ?? []), ...block.rows]) for (const cell of row.cells) yield* faultHolders(cell.children);
    } else {
      if (block.type === 'container') yield* faultHolders(block.children);
      yield block;
    }
  }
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
