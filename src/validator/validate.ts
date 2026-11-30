/**
 * Pure semantic-AST validator (spec §5, §6, §7.5, §11, `docs/INVARIANTS.md`).
 *
 * `validate()` runs three passes, all with explicit work stacks so a
 * source-controlled AST depth yields `resource`, never a host stack overflow:
 *
 *  1. `checkShape` — a total, closed structural check: known `type`, exact key
 *     set, correct field types, no `null` where a node belongs.
 *  2. the document-wide relations — block-ID grammar / uniqueness / scope, the
 *     footnote reference relation, `identity: 'required'`, the `#anchor`
 *     advisory.
 *  3. block, inline and canonical representability constraints.
 */
import type {
  Block, Container, Document, DocumentBlock, Grid, GridRow, IdScope, List, QuoteRegion,
} from '../ast.ts';
import { diagnostic, type Diagnostic } from '../diagnostics.ts';
import type { ContainerContext as Placement } from '../parser/blocks.ts';
import { blockProblem, joinedLists } from './domain.ts';
import { inlinePlanner, InlineFrameBudgetError } from '../formatter/inline.ts';
import { isIdentifier } from '../parser/block-id.ts';
import { collectFootnoteReferences, canonicalFootnoteOrder } from '../parser/footnotes.ts';
import { exceedsGridMatrixBudget } from '../parser/grid.ts';
import type { ValidationOptions, ValidationResult } from '../parser-contract.ts';
import { InlineWork, inlineWorkLimit, InlineWorkExceeded } from '../parser/inline/work.ts';
import { checkShape, DEFAULT_VALIDATION_BUDGET } from './shape.ts';

export function validate(document: Document, options: ValidationOptions = {}): ValidationResult {
  const shape = checkShape(document, options.resourceBudget);
  if (shape.status !== 'ok') return shape;
  return checkDocument(document, options, false, new InlineWork(inlineWorkLimit(shape.surfaceUnits)));
}

/** The writer checks inline pieces and Grid geometry while emitting them. Its structural
 * frame budget counts open blocks, independently of the number of AST helper records. */
export function checkDocument(document: Document, options: ValidationOptions, writing: boolean, work: InlineWork): ValidationResult {
  try {
    return documentRelationsAndDomain(document, options, writing, work);
  } catch (error) {
    if (error instanceof InlineWorkExceeded) return { status: 'resource', diagnostics: [diagnostic('resource', 'error', { message: error.message })] };
    if (!(error instanceof InlineFrameBudgetError)) throw error;
    return { status: 'resource', diagnostics: [diagnostic('resource', 'error', { message: 'inline frame budget exceeded' })] };
  }
}

function documentRelationsAndDomain(document: Document, options: ValidationOptions, writing: boolean, work: InlineWork): ValidationResult {
  if (document.type !== 'document') return { status: 'invalid', diagnostics: [diagnostic('semantic', 'error', { message: 'not a document' })] };
  if (exceedsGridMatrixBudget(document, options.resourceBudget)) {
    return { status: 'resource', diagnostics: [diagnostic('resource', 'error', { message: 'grid matrix slot budget exceeded' })] };
  }

  const diagnostics: Diagnostic[] = [];

  // --- block-ID grammar + document-wide uniqueness + scope (spec §5, §6) --
  const ids = new Set<string>();
  const register = (id: string): void => {
    work.step(id.length);
    if (!isIdentifier(id)) {
      diagnostics.push(diagnostic('semantic', 'error', { message: `invalid block id {#${id}}` }));
    } else if (ids.has(id)) {
      diagnostics.push(diagnostic('semantic', 'error', { message: `duplicate block id {#${id}}` }));
    } else {
      ids.add(id);
    }
  };
  walkBlockScopes(document, (block, scope) => {
    const id = (block as { id?: string }).id;
    if (id === undefined) return;
    if (scope.owner !== 'document' && scope.owner !== 'container') {
      diagnostics.push(diagnostic('semantic', 'error', { message: `block id {#${id}} not permitted at ${scope.owner} scope` }));
      return;
    }
    register(id);
  });

  // --- footnote reference relation (spec §11) ----------------------------
  const definedCounts = new Map<string, number>();
  for (const definition of document.footnotes) {
    definedCounts.set(definition.identifier, (definedCounts.get(definition.identifier) ?? 0) + 1);
  }
  for (const [identifier, count] of definedCounts) {
    if (count > 1) {
      diagnostics.push(diagnostic('semantic', 'error', { message: `duplicate footnote definition [^${identifier}]` }));
    }
  }
  const referenced = new Set(collectFootnoteReferences(document.children, work));
  for (const identifier of referenced) {
    if (!definedCounts.has(identifier)) {
      diagnostics.push(diagnostic('semantic', 'error', { message: `footnote reference [^${identifier}] has no definition` }));
    }
  }
  for (const identifier of definedCounts.keys()) {
    if (!referenced.has(identifier)) {
      diagnostics.push(diagnostic('advisory', 'warning', { message: `footnote definition [^${identifier}] is never referenced` }));
    }
  }

  // --- `identity: 'required'` profile (spec §6) --------------------------
  if (options.identity === 'required') {
    walkBlockScopes(document, (block, scope) => {
      if (isIdRequired(block, scope) && (block as { id?: string }).id === undefined) {
        diagnostics.push(diagnostic('semantic', 'error', { message: `block id required at ${scope.owner} scope for ${block.type}` }));
      }
    });
  }

  // --- document-anchor advisory (spec §5, §13) --------------------------
  for (const anchor of collectAnchorReferences(document, work)) {
    if (!ids.has(anchor)) {
      diagnostics.push(diagnostic('advisory', 'warning', { message: `link to unresolved document anchor #${anchor}` }));
    }
  }

  const order = canonicalFootnoteOrder(referenced, document.footnotes);
  if (order?.some((id, i) => id !== document.footnotes[i]!.identifier)) {
    diagnostics.push(diagnostic('semantic', 'error', { message: 'noncanonical footnote order' }));
  }
  const first = document.children[0];
  if (joinedLists(document.children) || first?.type === 'container' && first.form === 'lined' && first.containerType?.startsWith('\ufeff')) {
    diagnostics.push(diagnostic('semantic', 'error', { message: 'unrepresentable document boundary' }));
  }
  const plan = writing ? undefined : inlinePlanner(options.resourceBudget?.maxFrames ?? DEFAULT_VALIDATION_BUDGET.maxFrames, work);
  walkPlacedBlocks(document, (block, placement) => {
    const problem = blockProblem(block, placement, plan, work);
    if (problem !== null) diagnostics.push(diagnostic('semantic', 'error', { message: problem }));
  });

  if (diagnostics.some((entry) => entry.severity === 'error')) {
    return { status: 'invalid', diagnostics };
  }
  return { status: 'ok', diagnostics };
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
    for (const value of Object.values(record)) {
      if (value !== null && typeof value === 'object') stack.push(value);
    }
  }
  return out;
}
