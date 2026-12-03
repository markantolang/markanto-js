/**
 * Document-level footnote definitions (spec §11).
 *
 * A `[^id]: <inline>` line is not a `DocumentBlock` — it is hoisted into
 * `Document.footnotes`. `parse()` recognises the line before block dispatch,
 * collects the definitions, and calls `resolveFootnotes` once the document
 * tree exists to validate the reference relation and produce the canonical
 * order (spec §11.7).
 */
import { reportDefinitionLike } from './definition-label.ts';
import { asciiOrder } from '../shared/ascii-order.ts';
import type { DocumentBlock, FootnoteDefinition } from '../ast.ts';
import type { DiagnosticSink } from '../diagnostics.ts';
import type { SourceAnnotationBuilder } from '../parser-contract.ts';
import type { PhysicalLine } from '../source/index.ts';
import type { Span } from '../source/position.ts';
import type { BlockState } from './blocks.ts';
import type { InlineWork } from './inline/work.ts';
import type { InlineTables } from './inline/boundaries.ts';
import { parseInline, readRun } from './inline/scanner.ts';

export interface FootnoteDefinitionResult {
  readonly node: FootnoteDefinition;
  readonly end: number;
  readonly nodeCount: number;
}
export type FootnoteScanResult =
  | FootnoteDefinitionResult
  | { readonly error: string; readonly category: 'syntax' | 'semantic'; readonly start: number; readonly end: number };

/** `[^<id>]: ` at the very start of the line, with non-empty content. */
export function footnoteDefinitionContentStart(text: string, line: PhysicalLine, work?: InlineWork): { identifier: string; contentStart: number } | null {
  if (!text.startsWith('[^', line.start)) return null;
  let cursor = line.start + 2;
  const identifierStart = cursor;
  while (cursor < line.contentEnd && isIdentifierCode(text.charCodeAt(cursor))) cursor += 1;
  work?.step(cursor - identifierStart);
  if (cursor === identifierStart || text.charCodeAt(cursor) !== 0x5d) return null;
  const identifier = text.slice(identifierStart, cursor);
  cursor += 1;
  if (text.charCodeAt(cursor) !== 0x3a || text.charCodeAt(cursor + 1) !== 0x20) return null;
  const contentStart = cursor + 2;
  if (contentStart >= line.contentEnd) return null;
  return { identifier, contentStart };
}

export function readFootnoteDefinition(line: PhysicalLine, state: BlockState, scan: { identifier: string; contentStart: number }, tables?: InlineTables): FootnoteScanResult {
  const { text, annotations, onAdvisory, inlineWork } = state;
  reportDefinitionLike(text, scan.contentStart, line.contentEnd, onAdvisory, inlineWork);
  const parsed = tables ? readRun(tables, scan.contentStart, line.contentEnd, annotations, { onAdvisory })
    : parseInline(text, scan.contentStart, line.contentEnd, annotations, { onAdvisory }, inlineWork);
  if (parsed.status === 'error') {
    return { error: parsed.message, category: parsed.category ?? 'syntax', start: line.start, end: line.contentEnd };
  }
  if (parsed.nodes.length === 0) {
    return { error: 'empty footnote definition', category: 'syntax', start: line.start, end: line.contentEnd };
  }
  if (collectFootnoteReferences(parsed.nodes, inlineWork).length) {
    return { error: 'footnote definition contains a nested footnote reference', category: 'semantic', start: line.start, end: line.contentEnd };
  }
  const node: FootnoteDefinition = {
    type: 'footnoteDefinition',
    identifier: scan.identifier,
    children: parsed.nodes as FootnoteDefinition['children'],
  };
  annotations.set(node, line.start, line.contentEnd);
  return { node, end: line.contentEnd, nodeCount: 1 + parsed.nodeCount };
}

/**
 * Validate the document-level footnote relation and return the canonical
 * `Document.footnotes` order (§11.7): referenced definitions in first-reference
 * order, then unreferenced ones in ascending identifier byte order. Reports
 * semantic errors for a missing reference target or a duplicate definition,
 * and an advisory warning per unused definition.
 */
export function resolveFootnotes(
  children: readonly DocumentBlock[], definitions: readonly FootnoteDefinition[], diagnostics: DiagnosticSink,
  annotations: SourceAnnotationBuilder, work: InlineWork,
): { footnotes: FootnoteDefinition[]; duplicates: FootnoteDefinition[]; ok: boolean } {
  // `exactOptionalPropertyTypes` rejects `range: undefined`; omit the key instead.
  const rangeInit = (node: object): { range?: Span } => {
    const range = annotations.forNode(node)?.range;
    return range === undefined ? {} : { range };
  };
  const byIdentifier = new Map<string, FootnoteDefinition[]>();
  for (const definition of definitions) {
    const existing = byIdentifier.get(definition.identifier);
    if (existing === undefined) byIdentifier.set(definition.identifier, [definition]);
    else existing.push(definition);
  }

  let ok = true;
  // the definitions after the first of an identifier: not footnotes, kept by the recovery as error blocks
  const duplicates: FootnoteDefinition[] = [];
  for (const [identifier, group] of byIdentifier) {
    if (group.length > 1) {
      for (let i = 1; i < group.length; i += 1) duplicates.push(group[i]!);
      diagnostics.semanticError({
        message: `duplicate footnote definition [^${identifier}]`,
        ...rangeInit(group[1]!),
      });
      ok = false;
    }
  }

  const referenceOrder: string[] = [];
  const referenced = new Set<string>();
  const firstReferenceNode = new Map<string, object>();
  for (const entry of collectFootnoteReferenceEntries(children, work)) {
    if (!referenced.has(entry.identifier)) {
      referenced.add(entry.identifier);
      referenceOrder.push(entry.identifier);
      firstReferenceNode.set(entry.identifier, entry.node);
    }
  }

  for (const identifier of referenceOrder) {
    if (!byIdentifier.has(identifier)) {
      diagnostics.semanticError({
        message: `footnote reference [^${identifier}] has no definition`,
        ...rangeInit(firstReferenceNode.get(identifier)!),
      });
      ok = false;
    }
  }

  const unusedIdentifiers = unusedInOrder(byIdentifier.keys(), referenced);
  for (const identifier of unusedIdentifiers) {
    diagnostics.advisory({
      message: `unused footnote definition [^${identifier}]`,
      ...rangeInit(byIdentifier.get(identifier)![0]!),
    });
  }

  const orderedReferenced = referenceOrder
    .filter((identifier) => byIdentifier.has(identifier))
    .map((identifier) => byIdentifier.get(identifier)![0]!);
  const orderedUnused = unusedIdentifiers.map((identifier) => byIdentifier.get(identifier)![0]!);
  return { footnotes: [...orderedReferenced, ...orderedUnused], duplicates, ok };
}

/** Canonical footnote identifier order for a valid document, or null when the relation is broken. */
export function canonicalFootnoteOrder(
  referenced: ReadonlySet<string>, footnotes: readonly FootnoteDefinition[],
): string[] | null {
  const identifiers = new Set<string>();
  for (const definition of footnotes) {
    if (identifiers.has(definition.identifier)) return null;
    identifiers.add(definition.identifier);
  }
  for (const identifier of referenced) if (!identifiers.has(identifier)) return null;
  return [...referenced, ...unusedInOrder(identifiers, referenced)];
}

/**
 * Footnote-reference identifiers in normative document order (spec §11.5,
 * §11.7). The walk is typed and explicitly ordered — it never relies on
 * JavaScript object-property order, so the "first reference" verdict is
 * identical in JS and a Rust port. It uses an explicit work stack, so a deep
 * AST cannot overflow the host call stack.
 */
export function collectFootnoteReferences(root: unknown, work: InlineWork): string[] {
  return collectFootnoteReferenceEntries(root, work).map((entry) => entry.identifier);
}

interface FootnoteReferenceEntry {
  readonly identifier: string;
  readonly node: object;
}

/** Like {@link collectFootnoteReferences}, but keeps each reference's node for range lookups. */
function collectFootnoteReferenceEntries(root: unknown, work: InlineWork): FootnoteReferenceEntry[] {
  const out: FootnoteReferenceEntry[] = [];
  const stack: unknown[] = [];
  pushReversed(stack, Array.isArray(root) ? root : [root]);
  while (stack.length > 0) {
    work.step();
    const node = stack.pop();
    if (node === null || typeof node !== 'object') continue;
    const record = node as Record<string, unknown>;
    if (record['type'] === 'footnoteReference') {
      if (typeof record['identifier'] === 'string') out.push({ identifier: record['identifier'], node: record });
      continue;
    }
    pushReversed(stack, orderedChildren(record));
  }
  return out;
}

function pushReversed(stack: unknown[], items: readonly unknown[]): void {
  for (let index = items.length - 1; index >= 0; index -= 1) stack.push(items[index]);
}

function asArray(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Child nodes that may carry inline content, in source/document order. */
function orderedChildren(node: Record<string, unknown>): readonly unknown[] {
  switch (node['type']) {
    case 'document':
    case 'tableCell': case 'gridCell': case 'listItem':
    case 'paragraph':
    case 'heading':
    case 'em': case 'strong': case 'deletion': case 'obsolete': case 'insert': case 'mark':
    case 'metadataSpan':
    case 'link':
    case 'container':
    case 'footnoteDefinition':
      return asArray(node['children']);
    case 'inlineImage':
      return asArray(node['alt']);
    case 'imageBlock':
      return [...asArray(node['alt']), ...asArray(node['caption'])];
    case 'videoBlock': case 'audioBlock': case 'embedBlock': case 'downloadBlock':
      return [...asArray(node['label']), ...asArray(node['caption'])];
    case 'quoteRegion': {
      const blocks = asArray(node['children']).map((entry) => (entry as Record<string, unknown> | null)?.['block']);
      return [...blocks, ...asArray(node['attribution'])];
    }
    case 'list': return asArray(node['items']);
    case 'table': return [node['head'], ...asArray(node['body'])];
    case 'grid': return [...asArray(node['header']), ...asArray(node['rows'])];
    case 'tableRow': case 'gridRow': return asArray(node['cells']);
    default:
      return [];
  }
}

function isIdentifierCode(code: number): boolean {
  return (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5a) ||
    (code >= 0x61 && code <= 0x7a) || code === 0x5f || code === 0x2d;
}

function unusedInOrder(identifiers: Iterable<string>, referenced: ReadonlySet<string>): string[] {
  return asciiOrder(Array.from(identifiers).filter(id => !referenced.has(id)));
}
