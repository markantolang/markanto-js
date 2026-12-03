import type {
  Block, Container, Document, DocumentBlock, Grid, GridRow, IdScope, List, QuoteRegion, ResourceBudget,
} from '../ast.ts';
import { diagnostic, type Diagnostic } from '../diagnostics.ts';
import type { ContainerContext as Placement } from '../parser/blocks.ts';
import { blockProblem, joinedLists } from './domain.ts';
import { inlinePlanner } from '../formatter/inline.ts';
import { isIdentifier } from '../parser/block-id.ts';
import { collectFootnoteReferences, canonicalFootnoteOrder } from '../parser/footnotes.ts';
import type { CanonicalFormatResult, ValidationOptions, ValidationResult } from '../parser-contract.ts';
import { InlineWork, inlineWorkLimit } from '../parser/inline/work.ts';
import { checkShape } from './shape.ts';
import { writeDocument } from '../formatter/write.ts';
import { prefixLimit, totalMatrixLimit, matrixSlotLimit, checkMatrixSlots, resourceFailure } from '../shared/resource.ts';
import { prefixUnits } from '../shared/line-prefixes.ts';
import { parse } from '../parser/parse.ts';
import { semanticDocumentEquals } from '../semantic-equality.ts';

export function validate(document: Document, options: ValidationOptions = {}): ValidationResult {
  const { status, diagnostics } = checkSpelling(document, options);
  return { status, diagnostics };
}

/** Bound the tree, write it, and compare the normal reading. A caller that just
 * parsed identical bytes supplies them as the witness, which only spares the
 * second reading. Relations add advisories and profile errors; domain rules
 * explain failed spellings. */
export function checkSpelling(document: Document, options: ValidationOptions, parsedSource?: string): CanonicalFormatResult {
  try {
    const budget = options.resourceBudget;
    const shape = checkShape(document, budget);
    if (shape.status !== 'ok') return shape;
    if (document.type !== 'document') return invalid('not a document');
    checkMatrixSlots(shape.maxGridSlots, shape.totalGridSlots, matrixSlotLimit(budget), totalMatrixLimit(budget));
    const limit = prefixLimit(budget);
    let prefixes = 0;
    for (const block of document.children) prefixes += prefixUnits(block, limit - prefixes);
    const work = new InlineWork(inlineWorkLimit(shape.surfaceUnits + prefixes));
    if (shape.inlineProblem) {
      const diagnostics: Diagnostic[] = [];
      documentRelations(document, options, work, diagnostics, true);
      diagnostics.push(diagnostic('semantic', 'error', { message: shape.inlineProblem }));
      return { status: 'invalid', diagnostics };
    }
    const written = writeDocument(document, work, budget);
    const spelling = written.status === 'ok' && written.source !== parsedSource
      ? readSpelling(document, written, budget) : written;
    if (spelling.status === 'resource') return spelling;

    const diagnostics: Diagnostic[] = [];
    const explained = documentRelations(document, options, work, diagnostics, spelling.status === 'invalid');
    if (spelling.status === 'invalid') {
      const reasons = domainDiagnostics(document, work);
      for (const reason of reasons) diagnostics.push(reason);
      if (!explained && !reasons.length) diagnostics.push(...spelling.diagnostics);
      return { status: 'invalid', diagnostics };
    }
    if (diagnostics.some(entry => entry.severity === 'error')) return { status: 'invalid', diagnostics };
    return { ...spelling, diagnostics };
  } catch (error) {
    return resourceFailure(error);
  }
}

function readSpelling(document: Document, written: Extract<CanonicalFormatResult, { status: 'ok' }>,
  budget?: ResourceBudget): CanonicalFormatResult {
  const read = parse(written.source, budget === undefined ? {} : { resourceBudget: budget });
  if (read.status === 'resource') return { status: 'resource', diagnostics: read.diagnostics };
  if (read.status === 'invalid') {
    const message = read.diagnostics.find(entry => entry.severity === 'error')?.message;
    return invalid(message ? 'the written source fails to parse: ' + message : 'the written source fails to parse');
  }

  // Shape and parse already bounded both trees. Equality's standalone budget
  // counts fields and pending siblings, independently of AST nodes and depth.
  const equal = semanticDocumentEquals(document, read.document, { maxNodes: Infinity, maxFrames: Infinity });
  if (equal.status !== 'ok' || !equal.equal) return invalid('the written source reads back as another tree');
  return written;
}

function invalid(message: string): Extract<CanonicalFormatResult, { status: 'invalid' }> {
  return { status: 'invalid', diagnostics: [diagnostic('semantic', 'error', { message })] };
}

/** Core relations explain only a failed reading. Warnings and identity policy apply to either verdict. */
function documentRelations(document: Document, options: ValidationOptions, work: InlineWork,
  diagnostics: Diagnostic[], explain: boolean): boolean {
  let explained = false;
  function reason(message: string): void {
    diagnostics.push(diagnostic('semantic', 'error', { message }));
    explained = true;
  }
  const ids = new Set<string>();
  walkBlockScopes(document, (block, scope) => {
    const id = (block as { id?: string }).id;
    if (id === undefined) return;
    if (explain) {
      work.step(id.length);
      if (scope.owner !== 'document' && scope.owner !== 'container') {
        reason(`block id {#${id}} not permitted at ${scope.owner} scope`);
        return;
      }
      if (!isIdentifier(id)) { reason(`invalid block id {#${id}}`); return; }
      if (ids.has(id)) reason(`duplicate block id {#${id}}`);
    }
    ids.add(id);
  });

  if (document.footnotes.length || explain) {
    const defined = new Set<string>();
    const duplicates = new Set<string>();
    for (const { identifier } of document.footnotes) {
      if (explain && defined.has(identifier)) duplicates.add(identifier);
      defined.add(identifier);
    }
    for (const identifier of duplicates) reason(`duplicate footnote definition [^${identifier}]`);
    const referenced = new Set(collectFootnoteReferences(document.children, work));
    if (explain) for (const identifier of referenced) {
      if (!defined.has(identifier)) reason(`footnote reference [^${identifier}] has no definition`);
    }
    for (const identifier of defined) {
      if (!referenced.has(identifier)) {
        diagnostics.push(diagnostic('advisory', 'warning', { message: `footnote definition [^${identifier}] is never referenced` }));
      }
    }
    if (explain) {
      const order = canonicalFootnoteOrder(referenced, document.footnotes);
      if (order?.some((id, i) => id !== document.footnotes[i]!.identifier)) reason('noncanonical footnote order');
    }
  }
  if (options.identity === 'required') {
    walkBlockScopes(document, (block, scope) => {
      if (isIdRequired(block, scope) && !('id' in block && block.id !== undefined)) {
        diagnostics.push(diagnostic('semantic', 'error', { message: `block id required at ${scope.owner} scope for ${block.type}` }));
      }
    });
  }
  for (const anchor of collectAnchorReferences(document, work)) {
    if (!ids.has(anchor)) diagnostics.push(diagnostic('advisory', 'warning', { message: `link to unresolved document anchor #${anchor}` }));
  }
  return explained;
}

export function domainDiagnostics(document: Document, work: InlineWork): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const first = document.children[0];
  if (joinedLists(document.children) || first?.type === 'container' && first.form === 'lined' && first.containerType?.startsWith('\ufeff')) {
    diagnostics.push(diagnostic('semantic', 'error', { message: 'unrepresentable document boundary' }));
  }
  const plan = inlinePlanner(work);
  walkPlacedBlocks(document, (block, placement) => {
    const problem = blockProblem(block, placement, plan, work);
    if (problem !== null) diagnostics.push(diagnostic('semantic', 'error', { message: problem }));
  });

  return diagnostics;
}

/**
 * True when an explicit block ID is permitted at this position — document-level
 * and direct container children, every block type except `commentBlock` (no
 * identity slot). Footnote definitions are ID-eligible (spec §5.1). Under
 * `identity: 'required'` every such position must carry an `id`;
 * `adoptDocument` fills exactly these positions.
 */
export function isIdRequired(block: Block, scope: IdScope): boolean {
  if (block.type === 'commentBlock') return false;
  return scope.owner === 'document' || scope.owner === 'container';
}

/**
 * Every block position and the ID scope it sits in (spec §5.3, INVARIANTS),
 * via an explicit stack. Assumes a shape-valid document.
 */
export function walkBlockScopes(document: Document, visit: (block: Block, scope: IdScope) => void): void {
  walkPlacedBlocks(document, (block, placement) => {
    switch (placement) {
      case 'document': return visit(block, { owner: 'document' });
      case 'lined-body': case 'fenced-body': return visit(block, { owner: 'container' });
      case 'quote': return visit(block, { owner: 'quoteRegion', idsAllowed: false });
      case 'list-item': return visit(block, { owner: 'listItem', idsAllowed: false });
      case 'grid-cell': return visit(block, { owner: 'gridCell', idsAllowed: false });
    }
  });
}

function walkPlacedBlocks(document: Document, visit: (block: Block, placement: Placement) => void): void {
  const stack: Array<{ block: Block; placement: Placement }> = [];
  for (const definition of document.footnotes) visit(definition, 'document');
  for (let index = document.children.length - 1; index >= 0; index -= 1) {
    stack.push({ block: document.children[index]!, placement: 'document' });
  }
  while (stack.length > 0) {
    const { block, placement } = stack.pop()!;
    visit(block, placement);
    switch (block.type) {
      case 'container':
        for (const child of (block as Container).children) {
          if (child.type === 'grid') pushGrid(child, stack);
          else stack.push({ block: child, placement: block.form === 'lined' ? 'lined-body' : 'fenced-body' });
        }
        break;
      case 'quoteRegion':
        for (const entry of (block as QuoteRegion).children) {
          stack.push({ block: entry.block, placement: 'quote' });
        }
        break;
      case 'list':
        for (const item of (block as List).items) {
          for (const child of item.children) stack.push({ block: child, placement: 'list-item' });
        }
        break;
      default:
        break;
    }
  }
}

function pushGrid(grid: Grid, stack: Array<{ block: Block; placement: Placement }>): void {
  const rows: readonly GridRow[] = [...(grid.header ?? []), ...grid.rows];
  for (const row of rows) {
    for (const cell of row.cells) {
      for (const child of cell.children) stack.push({ block: child, placement: 'grid-cell' });
    }
  }
}

/** Every `[text](#identifier)` anchor reference, via an explicit stack. */
function collectAnchorReferences(root: unknown, work: InlineWork): string[] {
  const out: string[] = [];
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    work.step();
    const node = stack.pop();
    if (Array.isArray(node)) {
      for (const child of node) stack.push(child);
      continue;
    }
    if (node === null || typeof node !== 'object') continue;
    const record = node as Record<string, unknown>;
    if (record['type'] === 'link' && typeof record['href'] === 'string') {
      const href = record['href'];
      if (href.length > 1 && href.charCodeAt(0) === 0x23) {
        work.step(href.length);
        const identifier = href.slice(1);
        if (isIdentifier(identifier)) out.push(identifier);
      }
    }
    // Attributes hold the author's strings, never nodes: `<m data-type=link data-href=#x>` is no link.
    for (const [key, value] of Object.entries(record)) {
      if (key !== 'attrs' && value !== null && typeof value === 'object') stack.push(value);
    }
  }
  return out;
}
