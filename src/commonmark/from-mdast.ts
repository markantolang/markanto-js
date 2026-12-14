import type {
  CellAlignment, Document, DocumentBlock, FootnoteDefinition, Inline, InlineWithoutBreak,
  List, ListItem, NonEmptyArray, Paragraph, QuoteBlock, TableCell,
} from '../index.ts';
import { format } from '../index.ts';

import type { DiagnosticCollector, MdastPosition } from './diagnostics.ts';

interface MdNode {
  readonly type: string;
  readonly value?: string;
  readonly depth?: number;
  readonly lang?: string | null;
  readonly meta?: string | null;
  readonly url?: string;
  readonly title?: string | null;
  readonly alt?: string;
  readonly ordered?: boolean;
  readonly start?: number | null;
  readonly checked?: boolean | null;
  readonly identifier?: string;
  readonly label?: string;
  readonly referenceType?: 'shortcut' | 'collapsed' | 'full';
  readonly align?: readonly (string | null)[];
  readonly children?: readonly MdNode[];
  readonly position?: MdastPosition & { readonly end: { readonly offset?: number } };
}

interface Definition { readonly url: string; readonly title?: string; readonly position?: MdastPosition }

export interface MdastImportOptions { readonly rawHtml: 'drop' | 'escape' }

interface Context {
  readonly source: string;
  readonly options: MdastImportOptions;
  readonly diagnostics: DiagnosticCollector;
  readonly definitions: ReadonlyMap<string, Definition>;
  readonly usedDefinitions: Set<string>;
  readonly footnoteDefinitions: ReadonlyMap<string, MdNode>;
  readonly referencedFootnotes: string[];
}

export function documentFromMdast(root: unknown, source: string, options: MdastImportOptions, diagnostics: DiagnosticCollector): Document {
  const node = root as MdNode;
  const definitionNodes = linkDefinitionNodes(node);
  const definitions = new Map<string, Definition>();
  for (const child of definitionNodes) {
    if (child.identifier !== undefined && child.url !== undefined) {
      definitions.set(normalizeReference(child.identifier), optionalTitle(child.url, child.title, child.position));
    }
  }
  const footnoteDefinitions = new Map<string, MdNode>();
  for (const child of node.children ?? []) {
    if (child.type === 'footnoteDefinition' && child.identifier !== undefined) {
      footnoteDefinitions.set(child.identifier, child);
    }
  }
  const context: Context = {
    source, options, diagnostics, definitions, usedDefinitions: new Set(), footnoteDefinitions, referencedFootnotes: [],
  };
  const children = convertBlocks((node.children ?? []).filter((child) => child.type !== 'footnoteDefinition'), context, 'document');
  const footnotes = convertFootnotes(context);
  for (const child of definitionNodes) {
    if (child.identifier === undefined) continue;
    const identifier = normalizeReference(child.identifier);
    if (!context.usedDefinitions.has(identifier)) diagnostics.add('source-structure-loss', `unused link definition [${child.label ?? child.identifier}] was removed`, child.position);
  }
  return { type: 'document', children, footnotes };
}

/** Link definitions have document scope even when their source is inside a quote or list. */
function linkDefinitionNodes(root: MdNode): MdNode[] {
  const definitions: MdNode[] = [];
  const pending = [root];
  while (pending.length > 0) {
    const node = pending.pop()!;
    if (node.type === 'definition') definitions.push(node);
    if (node.children) {
      for (let i = node.children.length - 1; i >= 0; i--) pending.push(node.children[i]!);
    }
  }
  return definitions;
}

function mergeAdjacentLists(blocks: DocumentBlock[]): DocumentBlock[] {
  const output: DocumentBlock[] = [];
  for (const block of blocks) {
    const previous = output.at(-1);
    if (block.type === 'list' && previous?.type === 'list' && block.kind === previous.kind) {
      if (block.kind === 'ordered') {
        const expected = finalVisibleNumber(previous) + 1;
        const actual = block.start ?? 1;
        if (actual !== expected) block.items[0]!.value = actual;
      }
      for (const item of block.items) previous.items.push(item);
    } else output.push(block);
  }
  return output;
}

function optionalTitle(url: string, title: string | null | undefined, position: MdastPosition | undefined): Definition {
  return {
    url,
    ...(title === null || title === undefined ? {} : { title }),
    ...(position === undefined ? {} : { position }),
  };
}

type BlockParent = 'document' | 'list item' | 'quote';

function trimmedFenceMeta(meta: string | null | undefined): string | undefined {
  if (!meta) return undefined;
  const start = meta.search(/[^ \t]/u);
  if (start < 0) return undefined;
  let end = meta.length;
  while (meta[end - 1] === ' ' || meta[end - 1] === '\t') end--;
  return meta.slice(start, end);
}

function convertBlocks(nodes: readonly MdNode[], context: Context, parent: 'list item'): [] | ListItem['children'];
function convertBlocks(nodes: readonly MdNode[], context: Context, parent: 'quote'): QuoteBlock['block'][];
function convertBlocks(nodes: readonly MdNode[], context: Context, parent: 'document'): DocumentBlock[];
function convertBlocks(nodes: readonly MdNode[], context: Context, parent: BlockParent): DocumentBlock[] {
  const blocks: DocumentBlock[] = [];
  for (const node of nodes) {
    const literal = misplacedBlock(node, context, parent, blocks.length === 0);
    if (literal) {
      blocks.push(literal);
      continue;
    }
    const firstAdded = blocks.length;
    switch (node.type) {
      case 'definition': break;
      case 'heading': {
        if (!/^#{1,6} /u.test(sourceSlice(node, context.source))) context.diagnostics.add('normalised', 'Setext heading was normalised to ATX form', node.position);
        const children = inlineChildren(node, context, false);
        if (children.length === 0) unrepresentableBlock(node, context, blocks, 'empty heading');
        else blocks.push({ type: 'heading', level: headingLevel(node.depth), children: asNonEmpty(withoutBreaks(children)) });
        break;
      }
      case 'paragraph': {
        const children = inlineChildren(node, context, true);
        if (children.length === 0) break;
        if (parent === 'document' && children.length === 1 && children[0]!.type === 'inlineImage') {
          const image = children[0];
          blocks.push({ type: 'imageBlock', src: image.src, alt: image.alt, ...(image.title === undefined ? {} : { title: image.title }) });
        } else blocks.push({ type: 'paragraph', children: asNonEmpty(children) });
        break;
      }
      case 'thematicBreak': {
        if (sourceSlice(node, context.source).trim() !== '---') context.diagnostics.add('normalised', 'thematic break was normalised to `---`', node.position);
        blocks.push({ type: 'horizontalRule' });
        break;
      }
      case 'code': {
        const lang = node.lang ?? undefined;
        const meta = trimmedFenceMeta(node.meta);
        const value = node.value ?? '';
        if (lang === 'math' && validMathBlock(value)) {
          if (meta !== undefined) context.diagnostics.add('content-dropped', 'math fence meta was dropped', node.position);
          blocks.push({ type: 'mathBlock', value });
        } else {
          blocks.push({ type: 'codeBlock', value, ...(lang === undefined || lang === 'math' ? {} : { lang }),
            ...(meta === undefined ? {} : { meta }) });
        }
        break;
      }
      case 'blockquote': {
        const quoteChildren: QuoteBlock[] = [];
        appendQuote(node.children ?? [], 1, quoteChildren, context);
        if (quoteChildren.length > 0) blocks.push({ type: 'quoteRegion', children: asNonEmpty(quoteChildren) });
        break;
      }
      case 'list': blocks.push(convertList(node, context)); break;
      case 'table': blocks.push(convertTable(node, context)); break;
      case 'html':
        if (context.options.rawHtml === 'drop') context.diagnostics.add('content-dropped', 'raw HTML content was dropped', node.position);
        else {
          context.diagnostics.add('semantic-degradation', 'raw HTML was emitted as literal text', node.position);
          const escaped = textValueToInlines(node.value ?? '');
          if (escaped.length > 0) blocks.push({ type: 'paragraph', children: asNonEmpty(escaped) });
        }
        break;
      default: unrepresentableBlock(node, context, blocks, `unsupported CommonMark block ${node.type}`);
    }
    for (let index = firstAdded; index < blocks.length; index += 1) {
      const block = blocks[index]!;
      if (blockIsStable(block) || containsFootnoteReference(block)) continue;
      if (block.type === 'codeBlock' && block.meta !== undefined) {
        const { meta, ...withoutMeta } = block;
        if (blockIsStable(withoutMeta)) {
          context.diagnostics.add('content-dropped', 'unrepresentable code fence meta was dropped', node.position);
          blocks[index] = withoutMeta;
          continue;
        }
      }
      const message = `${node.type} has no direct byte-stable Markanto surface`;
      if (parent !== 'document' && block.type === 'paragraph') {
        blocks[index] = literalParagraph(node, context, `${message} and was preserved as a literal paragraph`);
      } else {
        context.diagnostics.add('unrepresentable', `${message} and was preserved as literal code`, node.position);
        blocks[index] = { type: 'codeBlock', value: sourceSlice(node, context.source).replace(/\n+$/u, '') };
      }
    }
  }
  return mergeAdjacentLists(blocks);
}

function finalVisibleNumber(list: List): number {
  let visible = list.start ?? 1;
  for (let index = 1; index < list.items.length; index += 1) visible = list.items[index]!.value ?? visible + 1;
  return visible;
}

function appendQuote(nodes: readonly MdNode[], level: number, output: QuoteBlock[], context: Context): void {
  for (const node of nodes) {
    if (node.type === 'blockquote') appendQuote(node.children ?? [], level + 1, output, context);
    else {
      for (const block of convertBlocks([node], context, 'quote')) output.push({ level, block });
    }
  }
}

function convertList(node: MdNode, context: Context): List {
  const kind = node.ordered === true ? 'ordered' : 'unordered';
  const items: ListItem[] = [];
  let visible = node.start ?? 1;
  for (let index = 0; index < (node.children ?? []).length; index += 1) {
    const itemNode = node.children![index]!;
    const [intro, ...rest] = convertBlocks(itemNode.children ?? [], context, 'list item');
    const first = intro ?? literalParagraph(itemNode, context, 'list item without an introductory paragraph was preserved as literal text');
    const children: ListItem['children'] = [first, ...rest];
    const task = itemNode.checked === true ? 'done' : itemNode.checked === false ? 'open' : undefined;
    const actual = kind === 'ordered' ? orderedMarker(itemNode, context.source) ?? visible : visible;
    const expected = index === 0 ? visible : visible + 1;
    const value = kind === 'ordered' && index > 0 && actual !== expected ? actual : undefined;
    items.push({ type: 'listItem', children, ...(task === undefined ? {} : { task }), ...(value === undefined ? {} : { value }) });
    visible = actual;
  }
  if (items.length === 0) {
    items.push({ type: 'listItem', children: [{ type: 'paragraph', children: [{ type: 'text', value: ' ' }] }] });
    context.diagnostics.add('unrepresentable', 'empty list was replaced with literal content', node.position);
  }
  return { type: 'list', kind, items: asNonEmpty(items), ...(kind === 'ordered' && node.start !== null && node.start !== undefined && node.start !== 1 ? { start: node.start } : {}) };
}

/** Decide placement before converting the block or reporting diagnostics for its contents (§16.3). */
function misplacedBlock(node: MdNode, context: Context, parent: BlockParent, first: boolean): Paragraph | undefined {
  if (parent === 'document') return;
  switch (node.type) {
    case 'definition': case 'html': case 'paragraph': return; // consumed or converted to a paragraph
    case 'heading': case 'thematicBreak':
      if (parent === 'quote') return;
      break;
    case 'blockquote': case 'list': case 'table': case 'code':
      if (parent === 'quote' || !first) return;
      break;
  }
  const kind = node.type === 'thematicBreak' ? 'thematic break' : node.type;
  return literalParagraph(node, context, `${kind} cannot stand here in a ${parent} and was kept as literal text`);
}

function convertTable(node: MdNode, context: Context): DocumentBlock {
  const rows = node.children ?? [];
  const width = node.align?.length ?? rows[0]?.children?.length ?? 0;
  if (width === 0 || rows.length === 0) return literalParagraph(node, context, 'empty GFM table is not representable');
  const alignments = (node.align ?? Array.from({ length: width }, () => null)).map(toAlignment);
  const convertedRows = rows.map((row) => {
    const cells = row.children ?? [];
    for (let index = width; index < cells.length; index += 1) {
      context.diagnostics.add('content-dropped', `GFM table cell in column ${index + 1} exceeds the header width`, cells[index]!.position);
    }
    return {
      type: 'tableRow' as const,
      cells: Array.from({ length: width }, (_, index): TableCell => ({
        type: 'tableCell', children: cells[index] ? inlineChildren(cells[index], context, false) as InlineWithoutBreak[] : [],
      })),
    };
  });
  return { type: 'table', alignments: asNonEmpty(alignments), head: convertedRows[0]!, body: convertedRows.slice(1) };
}

function toAlignment(value: string | null): CellAlignment {
  return value === 'left' || value === 'center' || value === 'right' ? value : 'default';
}

function inlineChildren(node: MdNode, context: Context, allowBreaks: boolean): Inline[] {
  const output: Inline[] = [];
  for (const child of node.children ?? []) appendInline(child, output, context, allowBreaks);
  while (output[0]?.type === 'softBreak' || output[0]?.type === 'hardBreak') output.shift();
  while (output.at(-1)?.type === 'softBreak' || output.at(-1)?.type === 'hardBreak') output.pop();
  return coalesceText(output);
}

function appendInline(node: MdNode, output: Inline[], context: Context, allowBreaks: boolean): void {
  switch (node.type) {
    case 'text': appendTextAndBreaks(node.value ?? '', output, allowBreaks, node, context); break;
    case 'break': output.push({ type: 'hardBreak' }); break;
    case 'inlineCode': output.push({ type: 'inlineCode', value: node.value ?? '' }); break;
    case 'emphasis': appendWrapper('em', node, output, context, allowBreaks); break;
    case 'strong': appendWrapper('strong', node, output, context, allowBreaks); break;
    case 'delete': appendWrapper('deletion', node, output, context, allowBreaks); break;
    case 'link': appendLink(node, output, context); break;
    case 'image': output.push({ type: 'inlineImage', src: node.url ?? '', alt: [{ type: 'text', value: node.alt ?? '' }], ...(node.title === null || node.title === undefined ? {} : { title: node.title }) }); break;
    case 'linkReference': appendReference(node, output, context, false); break;
    case 'imageReference': appendReference(node, output, context, true); break;
    case 'footnoteReference': {
      const identifier = node.identifier ?? '';
      if (validIdentifier(identifier) && context.footnoteDefinitions.has(identifier)) {
        output.push({ type: 'footnoteReference', identifier });
        if (!context.referencedFootnotes.includes(identifier)) context.referencedFootnotes.push(identifier);
      } else literalInline(node, output, context, 'unresolved or invalid footnote reference was kept as literal text', 'semantic-degradation');
      break;
    }
    case 'html':
      context.diagnostics.add('semantic-degradation', context.options.rawHtml === 'drop' ? 'raw inline HTML markup was removed while surrounding text was preserved' : 'raw inline HTML was emitted as literal text', node.position);
      if (context.options.rawHtml === 'escape') output.push({ type: 'text', value: node.value ?? '' });
      break;
    default: literalInline(node, output, context, `unsupported CommonMark inline ${node.type}`, 'unrepresentable');
  }
}

function appendWrapper(type: 'em' | 'strong' | 'deletion', node: MdNode, output: Inline[], context: Context, allowBreaks: boolean): void {
  const children = inlineChildren(node, context, allowBreaks);
  if (children.length === 0) {
    context.diagnostics.add('source-structure-loss', `empty ${type} wrapper was removed`, node.position);
    return;
  }
  if (children.some((child) => child.type === 'softBreak' || child.type === 'hardBreak' || child.type === type)) {
    context.diagnostics.add('semantic-degradation', `multiline or directly nested ${type} wrapper was removed while preserving its content`, node.position);
    for (const child of children) output.push(child);
    return;
  }
  output.push({ type, children: asNonEmpty(children) });
}

function appendLink(node: MdNode, output: Inline[], context: Context): void {
  const children = inlineChildren(node, context, false);
  const url = node.url ?? '';
  const plain = plainText(children);
  if (children.length === 0 || containsAnchor(children)) {
    context.diagnostics.add('semantic-degradation', 'empty or nested-anchor link semantics were removed while preserving literal content', node.position);
    const literal = sourceSlice(node, context.source);
    if (literal.length > 0) output.push({ type: 'text', value: literal });
    return;
  }
  if (plain !== null && ((plain === url && /^https?:\/\//u.test(url)) || (url === `mailto:${plain}` && plain.includes('@')) || (plain.startsWith('www.') && url.endsWith(plain)))) {
    output.push({ type: 'autolink', kind: plain.includes('@') && url.startsWith('mailto:') ? 'email' : 'url', value: url.startsWith('mailto:') ? plain : url });
  } else output.push({ type: 'link', href: url, children, ...(node.title === null || node.title === undefined ? {} : { title: node.title }) });
}

function appendReference(node: MdNode, output: Inline[], context: Context, image: boolean): void {
  const identifier = normalizeReference(node.identifier ?? '');
  const definition = context.definitions.get(identifier);
  if (definition === undefined) {
    literalInline(node, output, context, `unresolved ${image ? 'image' : 'link'} reference was kept as literal text`, 'semantic-degradation');
    return;
  }
  const referenceChildren = image
    ? (node.alt === undefined || node.alt.length === 0 ? [] : [{ type: 'text' as const, value: node.alt }])
    : inlineChildren(node, context, false);
  if (!image && plainText(referenceChildren)?.endsWith('\\') === true) {
    literalInline(node, output, context, 'reference label cannot be represented safely in a canonical direct link', 'unrepresentable');
    return;
  }
  context.usedDefinitions.add(identifier);
  context.diagnostics.add('resolved', `${image ? 'image' : 'link'} reference [${node.label ?? node.identifier ?? ''}] was resolved to direct form`, node.position);
  if (image) {
    output.push({ type: 'inlineImage', src: definition.url, alt: referenceChildren, ...safeTitle(definition, node, context) });
  } else {
    output.push({ type: 'link', href: definition.url, children: referenceChildren, ...safeTitle(definition, node, context) });
  }
}

function safeTitle(definition: Definition, node: MdNode, context: Context): { readonly title?: string } {
  if (definition.title === undefined) return {};
  if (!definition.title.includes('\n') && !definition.title.includes('\r')) return { title: definition.title };
  context.diagnostics.add('content-dropped', 'a multiline reference title was dropped because Markanto links are line-local', node.position);
  return {};
}

function convertFootnotes(context: Context): FootnoteDefinition[] {
  const referenced = context.referencedFootnotes;
  const remaining = [...context.footnoteDefinitions.keys()].filter((identifier) => !referenced.includes(identifier)).sort();
  const output: FootnoteDefinition[] = [];
  for (const identifier of [...referenced, ...remaining]) {
    const node = context.footnoteDefinitions.get(identifier)!;
    if (!validIdentifier(identifier)) {
      context.diagnostics.add('unrepresentable', `footnote identifier ${JSON.stringify(identifier)} is not valid in Markanto`, node.position);
      continue;
    }
    const blockChildren = node.children ?? [];
    const flattened: Inline[] = [];
    for (let index = 0; index < blockChildren.length; index += 1) {
      if (index > 0) flattened.push({ type: 'text', value: ' ' });
      const block = blockChildren[index]!;
      if (block.type === 'paragraph' || block.type === 'heading') for (const child of inlineChildren(block, context, false)) flattened.push(child);
      else flattened.push({ type: 'text', value: sourceSlice(block, context.source).replace(/\s+/gu, ' ').trim() });
    }
    if (blockChildren.length !== 1 || blockChildren[0]?.type !== 'paragraph') context.diagnostics.add('source-structure-loss', `block content in footnote [^${identifier}] was flattened to inline content`, node.position);
    const children = coalesceText(flattened).filter((child): child is Exclude<InlineWithoutBreak, { readonly type: 'footnoteReference' }> => child.type !== 'softBreak' && child.type !== 'hardBreak' && child.type !== 'footnoteReference');
    if (children.length === 0) children.push({ type: 'text', value: ' ' });
    output.push({ type: 'footnoteDefinition', identifier, children: asNonEmpty(children) });
  }
  return output;
}

function appendTextAndBreaks(value: string, output: Inline[], allowBreaks: boolean, node: MdNode, context: Context): void {
  const pieces = value.split('\n');
  for (let index = 0; index < pieces.length; index += 1) {
    if (index > 0) {
      if (allowBreaks) output.push({ type: 'softBreak' });
      else {
        context.diagnostics.add('source-structure-loss', 'line break in a line-local inline context was replaced with a space', node.position);
        output.push({ type: 'text', value: ' ' });
      }
    }
    if (pieces[index]!.length > 0) output.push({ type: 'text', value: pieces[index]! });
  }
}

function literalInline(node: MdNode, output: Inline[], context: Context, message: string, category: 'semantic-degradation' | 'unrepresentable'): void {
  context.diagnostics.add(category, message, node.position);
  const value = sourceSlice(node, context.source);
  if (value.length > 0) output.push({ type: 'text', value });
}

function literalParagraph(node: MdNode, context: Context, message: string): Paragraph {
  context.diagnostics.add('unrepresentable', message, node.position);
  const source = sourceSlice(node, context.source);
  if (source.length > 0 && !source.endsWith('\n')) {
    const paragraph: Paragraph = { type: 'paragraph', children: asNonEmpty(textValueToInlines(source)) };
    if (blockIsStable(paragraph)) return paragraph;
  }
  return { type: 'paragraph', children: [{ type: 'inlineCode', value: source.replace(/\n/gu, ' ') || ' ' }] };
}

function unrepresentableBlock(node: MdNode, context: Context, output: DocumentBlock[], message: string): void {
  const paragraph = literalParagraph(node, context, message);
  const first = paragraph.children[0]!;
  if (first.type !== 'text' || first.value.trim().length > 0) output.push(paragraph);
}

function sourceSlice(node: MdNode, source: string): string {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  return start === undefined || end === undefined ? node.value ?? '' : source.slice(start, end);
}

function orderedMarker(node: MdNode, source: string): number | undefined {
  const start = node.position?.start.offset;
  if (start === undefined) return undefined;
  const end = source.indexOf('\n', start);
  const firstLine = source.slice(start, end < 0 ? source.length : end);
  const match = /^ {0,3}([0-9]{1,9})[.)][ \t]/u.exec(firstLine);
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

function textValueToInlines(value: string): Inline[] {
  const output: Inline[] = [];
  const lines = value.split('\n');
  if (lines.at(-1) === '') lines.pop();
  for (let index = 0; index < lines.length; index += 1) {
    if (index > 0) output.push({ type: 'softBreak' });
    if (lines[index]!.length > 0) output.push({ type: 'text', value: lines[index]! });
  }
  return output;
}

function coalesceText(nodes: Inline[]): Inline[] {
  const output: Inline[] = [];
  for (const node of nodes) {
    const previous = output.at(-1);
    if (node.type === 'text' && previous?.type === 'text') previous.value += node.value;
    else output.push(node);
  }
  return output;
}

function plainText(nodes: readonly Inline[]): string | null {
  let value = '';
  for (const node of nodes) {
    if (node.type !== 'text') return null;
    value += node.value;
  }
  return value;
}

function withoutBreaks(nodes: readonly Inline[]): InlineWithoutBreak[] {
  return nodes.filter((node): node is InlineWithoutBreak => node.type !== 'softBreak' && node.type !== 'hardBreak');
}

function blockIsStable(block: DocumentBlock): boolean {
  const result = format({ type: 'document', children: [block], footnotes: [] });
  return result.status === 'ok';
}

function containsFootnoteReference(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const current = stack.pop();
    if (typeof current !== 'object' || current === null) continue;
    const record = current as Record<string, unknown>;
    if (record['type'] === 'footnoteReference') return true;
    // Attributes hold strings, not nodes; push one entry at a time, as a spread can exceed the argument limit.
    for (const [key, child] of Object.entries(record)) {
      if (key === 'attrs') continue;
      if (Array.isArray(child)) for (const entry of child) stack.push(entry);
      else if (typeof child === 'object' && child !== null) stack.push(child);
    }
  }
  return false;
}

function containsAnchor(children: readonly Inline[]): boolean {
  const stack: Inline[] = [...children];
  while (stack.length > 0) {
    const child = stack.pop()!;
    if (child.type === 'link' || child.type === 'autolink' || child.type === 'footnoteReference') return true;
    if ('children' in child && Array.isArray(child.children)) for (const entry of child.children) stack.push(entry);
  }
  return false;
}

function normalizeReference(value: string): string { return value.trim().replace(/\s+/gu, ' ').toLowerCase(); }
function validIdentifier(value: string): boolean { return /^[A-Za-z0-9_-]+$/u.test(value); }
// A ```` ```math ```` fence is an explicit author signal; Core does not
// validate TeX in a `MathBlock` either, so a non-empty body is enough here.
function validMathBlock(value: string): boolean { return value.length > 0; }
function headingLevel(value: number | undefined): 1 | 2 | 3 | 4 | 5 | 6 { return value !== undefined && value >= 1 && value <= 6 ? value as 1 | 2 | 3 | 4 | 5 | 6 : 1; }
function asNonEmpty<T>(values: T[]): NonEmptyArray<T> { return values as NonEmptyArray<T>; }
