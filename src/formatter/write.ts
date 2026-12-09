import { writeHeading, writeResource, writeRow } from './units.ts';
import { ResourceExceeded, resourceFailure } from '../shared/resource.ts';
import { itemMarker, tightSublist } from '../shared/line-prefixes.ts';
import { utf8ByteLength } from '../source/utf8.ts';
import { InlineWork } from '../parser/inline/work.ts';
import { gridGeometry, type RegionModel } from '../validator/grid.ts';
import type { Container, Document, DocumentBlock, Grid, GridRow, List, QuoteRegion, ResourceBudget, Table } from '../ast.ts';
import { containerHeader } from '../parser/containers.ts';
import { validCodeLanguage } from '../validator/domain.ts';
import { diagnostic } from '../diagnostics.ts';
import type { CanonicalFormatResult } from '../parser-contract.ts';
import { attributionNeedsReference, settleLine, type PlannedLine, type LineContext } from './lines.ts';
import { planParagraph, inlinePlanner, type InlinePlanner } from './inline.ts';
import { longestBacktickRun } from './values.ts';

/** Charge each chunk before retaining it. Only a tight list boundary can edit the last line. */
class WrittenSource {
  readonly chunks: string[] = [];
  private bytes = 0;
  private readonly maxBytes: number | undefined;
  private readonly work: InlineWork;

  constructor(work: InlineWork, maxBytes?: number) {
    this.work = work;
    this.maxBytes = maxBytes;
  }

  append(value: string): void {
    this.work.step(value.length);
    if (this.maxBytes !== undefined) {
      this.bytes += utf8ByteLength(value);
      if (this.bytes > this.maxBytes) throw new ResourceExceeded('source byte budget exceeded');
    }
    this.chunks.push(value);
  }

  replaceLast(value: string): void {
    const previous = this.chunks.pop()!;
    if (this.maxBytes !== undefined) this.bytes -= utf8ByteLength(previous);
    this.append(value);
  }
}

/**
 * Which node wrote which part of a candidate, for a check that asks where a failed spelling comes from. A line
 * belongs to one node, with its prefixes and its line ending: a line of a block to that block, a footnote
 * definition's lines to the definition. A line between two blocks of a sequence and a marker line belong to the node
 * that holds them: a container's fences and the separators of its Grid, the document's blank lines.
 */
export interface WritingRecord {
  /** The chunks of the output, and the node that wrote each of them. */
  chunks: readonly string[];
  readonly writers: object[];
  /** The node at which the writer gave up. */
  refusedAt?: object;
}

/** Every chunk that has no writer yet was written by `node`. A replaced last line keeps the node that wrote it. */
function credit(record: WritingRecord | undefined, node: object): void {
  if (record) while (record.writers.length < record.chunks.length) record.writers.push(node);
}

/** A line ending was written by the node of the line it ends. Before every line, it ends a blank line of the document. */
function creditLineEnd(record: WritingRecord | undefined, document: Document): void {
  if (record) credit(record, record.writers[record.writers.length - 1] ?? document);
}

/** The node that wrote the unit at `offset` of the output, or undefined at its end. */
export function writerAt(record: WritingRecord, offset: number): object | undefined {
  let end = 0;
  for (let index = 0; index < record.chunks.length; index += 1) {
    end += record.chunks[index]!.length;
    if (offset < end) return record.writers[index]!;
  }
  return undefined;
}

/** Write a candidate spelling. The caller has either checked its shape or parsed it. */
export function writeDocument(document: Document, work: InlineWork, budget?: ResourceBudget, record?: WritingRecord): CanonicalFormatResult {
  try {
    const output = new WrittenSource(work, budget?.maxSourceBytes);
    if (record) record.chunks = output.chunks;
    const refuse = (node: object, message: string): CanonicalFormatResult => {
      if (record) record.refusedAt = node;
      return invalid(message);
    };
    const plan = inlinePlanner(work);
    if (!formatBlockLines(plan, document, work, output, record)) return invalid('cannot format document');
    for (const [index, definition] of document.footnotes.entries()) {
      output.append('\n');
      creditLineEnd(record, document);
      if (index === 0) {
        // A blank line of the document stands before the definitions.
        output.append('\n');
        credit(record, document);
      }
      const content = plan(definition.children, { footnote: true });
      if (!content) return refuse(definition, 'footnotes are not in canonical form');
      output.append(`[^${definition.identifier}]: ${content}`);
      if (definition.id !== undefined) output.append(`\n{#${definition.id}}`);
      credit(record, definition);
    }
    if (output.chunks[0]?.charCodeAt(0) === 0xfeff) return refuse(document, 'a document-initial container type starts with a BOM');
    output.append('\n');
    creditLineEnd(record, document);
    return { status: 'ok', source: output.chunks.join(''), diagnostics: [] };
  } catch (error) {
    return resourceFailure(error);
  }
}

interface PrefixSpec { readonly text: string; readonly blank: string }
const NO_PREFIX: PrefixSpec = { text: '', blank: '' };
export type BlockTask = { readonly kind: 'block'; readonly block: DocumentBlock; readonly first: PrefixSpec; readonly rest: PrefixSpec; readonly context: LineContext; readonly tight?: boolean };
type LineTask = { readonly kind: 'line'; readonly value: string; readonly prefix: PrefixSpec; readonly surface?: PlannedLine; readonly nextIndent?: number };
type Task = BlockTask | LineTask;
export type BlockLines = Generator<Task, boolean>;

function* sequence(blocks: readonly DocumentBlock[], first: PrefixSpec, rest: PrefixSpec, context: LineContext): BlockLines {
  for (const [index, block] of blocks.entries()) {
    if (index) yield { kind: 'line', value: '', prefix: rest };
    yield { kind: 'block', block, first: index === 0 ? first : rest, rest, context };
  }
  return true;
}

/** Explicit-stack block writer. Every final line is prefixed and emitted once. */
function formatBlockLines(plan: InlinePlanner, document: Document, work: InlineWork,
  output: WrittenSource, record?: WritingRecord): boolean {
  const frames = [sequence(document.children, NO_PREFIX, NO_PREFIX, { placement: 'document' })];
  // For a record, the node whose lines each frame writes: the block it expands, and the document for its sequence.
  const nodes: object[] = [document];
  let pending: LineTask | undefined;
  while (frames.length) {
    const next = frames[frames.length - 1]!.next();
    if (next.done) {
      if (!next.value) {
        if (record) record.refusedAt = nodes[nodes.length - 1]!;
        return false;
      }
      frames.pop();
      if (record) nodes.pop();
      continue;
    }
    let task = next.value;
    if (task.kind === 'line') {
      const { value, surface } = task;
      pending = task.nextIndent !== undefined && surface ? task : undefined;
      const prefix = value.length === 0 ? task.prefix.blank : task.prefix.text;
      if (output.chunks.length) {
        output.append('\n');
        creditLineEnd(record, document);
      }
      output.append(prefix + value);
      credit(record, nodes[nodes.length - 1]!);
      continue;
    }
    if (task.block.type === 'paragraph' && pending?.surface && pending.nextIndent !== undefined) {
      const header = pending.surface;
      const prefix = pending.prefix.text;
      const itemPrefix = task.first.text.slice(pending.nextIndent);
      const tightBefore = (line: PlannedLine): PlannedLine | null => {
        const pair = settleLine(header, line, { kind: 'item', itemPrefix }, work);
        if (!pair) return null;
        if (pair.line !== header) output.replaceLast(prefix + pair.line.value);
        return pair.next!;
      };
      task = { ...task, context: { ...task.context, tightBefore } };
      pending = undefined;
    }
    frames.push(blockWriter.expand(plan, task, output.chunks.length === 0 && task.first.text.length === 0, work));
    if (record) nodes.push(task.block);
  }
  return true;
}

function constantPrefix(value: string): PrefixSpec { return { text: value, blank: value }; }
/** List-item indentation: a blank line inside the item carries no trailing whitespace. */
const INDENT_PREFIX: PrefixSpec = { text: '  ', blank: '' };
function quotePrefix(level: number): PrefixSpec {
  return { text: '> '.repeat(level), blank: `${'> '.repeat(level - 1)}>` };
}
/** Apply `inner` first, then `outer`. */
function composePrefix(outer: PrefixSpec, inner: PrefixSpec): PrefixSpec {
  return {
    text: outer.text + inner.text,
    blank: inner.blank.length === 0 ? outer.blank : outer.text + inner.blank,
  };
}
export function* leafLines(source: string, first: PrefixSpec, rest: PrefixSpec): BlockLines {
  let start = 0;
  for (;;) {
    const end = source.indexOf('\n', start);
    yield { kind: 'line', value: source.slice(start, end < 0 ? undefined : end), prefix: start === 0 ? first : rest };
    if (end < 0) return true;
    start = end + 1;
  }
}

/**
 * The step that turns one block into its lines. It stands in an object so that a test can put another step in its
 * place for a chosen block, and so reach each way in which a spelling fails without a writer fault that a later
 * version repairs (`test/helpers/writer-seam.ts`). Nothing in `src` assigns to it, and the package does not export it.
 */
export const blockWriter = { expand: expandBlock };

function* expandBlock(plan: InlinePlanner, task: BlockTask, documentStart: boolean, work: InlineWork): BlockLines {
  const { block, first, rest } = task;
  if (block.type === 'list') return yield* expandList(block, first, rest);
  if (block.type === 'quoteRegion') return yield* expandQuote(plan, block, first, rest, task.context);
  if (block.type === 'container') return yield* expandContainer(block, first, rest);
  if (block.type === 'table') return yield* formatTable(block, first, rest, plan);
  if (block.type === 'paragraph') {
    const lines = planParagraph(block.children, work, task.context, documentStart);
    if (lines === null) return false;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]!;
      const tightHeader = task.tight && i === lines.length - 1;
      yield { kind: 'line', value: line.value, prefix: i === 0 ? first : rest,
        surface: line, ...(tightHeader && { nextIndent: rest.text.length }) };
    }
    if (block.id !== undefined) yield { kind: 'line', value: `{#${block.id}}`, prefix: rest };
    return true;
  }
  const source = formatLeafBlock(block, work);
  if (source === null) return false;
  return yield* leafLines(source, first, rest);
}

function formatLeafBlock(block: DocumentBlock, work: InlineWork): string | null {
  switch (block.type) {
    case 'heading': return writeHeading(block, work);
    case 'horizontalRule':
      return `---${block.id === undefined ? '' : ` {#${block.id}}`}`;
    case 'codeBlock': {
      if (block.lang !== undefined && !validCodeLanguage(block.lang, work)) return null;
      return formatFence(block.value, block.lang, block.id, work);
    }
    case 'mathBlock':
      return formatFence(block.value, 'math', block.id, work);
    case 'commentBlock':
      return `<!--${block.value}-->`;
    case 'imageBlock': case 'videoBlock': case 'audioBlock': case 'embedBlock': case 'downloadBlock':
      return writeResource(block, work);
    default:
      return null;
  }
}

function* formatTable(block: Table, first: PrefixSpec, rest: PrefixSpec, plan: InlinePlanner): BlockLines {
  const head = writeRow(block.head, plan);
  if (head === null) return false;
  yield { kind: 'line', value: head, prefix: first };
  const separator = block.alignments.map((alignment) =>
    alignment === 'center' ? ':---:' : alignment === 'left' ? ':---' : alignment === 'right' ? '---:' : '---');
  yield { kind: 'line', value: '| ' + separator.join(' | ') + ' |', prefix: rest };
  for (const bodyRow of block.body) {
    const value = writeRow(bodyRow, plan);
    if (value === null) return false;
    yield { kind: 'line', value, prefix: rest };
  }
  if (block.id !== undefined) yield { kind: 'line', value: `{#${block.id}}`, prefix: rest };
  return true;
}

function* expandList(block: List, first: PrefixSpec, rest: PrefixSpec): BlockLines {
  let visible = block.start ?? 1;
  for (let index = 0; index < block.items.length; index += 1) {
    const item = block.items[index]!;
    if (item.children[0]?.type !== 'paragraph') return false;
    if (index) visible = item.value ?? visible + 1;
    const marker = itemMarker(block, item, visible);
    const itemFirst = index === 0 ? first : rest;
    yield {
      kind: 'block', block: item.children[0],
      context: { placement: 'list-item', bullet: block.kind === 'unordered' && item.task === undefined, untasked: block.kind !== 'definition' && item.task === undefined },
      tight: tightSublist(item),
      first: composePrefix(itemFirst, constantPrefix(marker)),
      rest: composePrefix(rest, INDENT_PREFIX),
    };
    for (let childIndex = 1; childIndex < item.children.length; childIndex += 1) {
      const child = item.children[childIndex]!;
      if (!tightSublist(item)) yield { kind: 'line', value: '', prefix: rest };
      yield {
        kind: 'block', block: child, context: { placement: 'list-item' },
        first: composePrefix(rest, INDENT_PREFIX),
        rest: composePrefix(rest, INDENT_PREFIX),
      };
    }
  }
  if (block.id !== undefined) yield { kind: 'line', value: `{#${block.id}}`, prefix: rest };
  return true;
}

function* expandQuote(plan: InlinePlanner, block: QuoteRegion, first: PrefixSpec, rest: PrefixSpec, context: LineContext): BlockLines {
  let previous = 0;
  for (const entry of block.children) {
    if (!Number.isInteger(entry.level) || entry.level < 1) return false;
    const prefix = quotePrefix(entry.level);
    if (entry.level === previous) {
      yield { kind: 'line', value: '', prefix: composePrefix(rest, prefix) };
    }
    const outerFirst = previous === 0 ? first : rest;
    yield {
      kind: 'block', block: entry.block, context: { placement: 'quote' },
      first: composePrefix(outerFirst, prefix),
      rest: composePrefix(rest, prefix),
    };
    previous = entry.level;
  }
  if (block.attribution !== undefined) {
    const only = block.attribution.length === 1 ? block.attribution[0] : undefined;
    const initialReference = only?.type === 'text' && attributionNeedsReference(only.value, context);
    const attribution = plan(block.attribution, { initialReference });
    if (attribution === null || attribution.length === 0 || attribution.includes('\n')) return false;
    yield { kind: 'line', value: '-- ' + attribution, prefix: rest };
  }
  if (block.id !== undefined) yield { kind: 'line', value: `{#${block.id}}`, prefix: rest };
  return true;
}

function* expandContainer(block: Container, first: PrefixSpec, rest: PrefixSpec): BlockLines {
  const { containerType: type, title, children } = block;
  if (block.form === 'fenced') {
    yield { kind: 'line', value: ':::' + headerOf(type, title), prefix: first };
    const grid = children.find(child => child.type === 'grid');
    if (grid) {
      if (children.length !== 1 || !(yield* expandGrid(grid, rest))) return false;
    } else {
      yield* sequence(children as readonly DocumentBlock[], rest, rest, { placement: 'fenced-body' });
    }
    yield { kind: 'line', value: ':::', prefix: rest };
  } else {
    if (type !== null) yield { kind: 'line', value: containerHeader(type, title), prefix: first };
    yield { kind: 'line', value: '___', prefix: type === null ? first : rest };
    yield { kind: 'line', value: '', prefix: rest };
    yield* sequence(block.children, rest, rest, { placement: 'lined-body' });
    yield { kind: 'line', value: '___', prefix: rest };
  }
  if (block.id !== undefined) yield { kind: 'line', value: `{#${block.id}}`, prefix: rest };
  return true;
}

function headerOf(type: string | null, title: string | null): string {
  if (type === null) return '';
  return ' ' + containerHeader(type, title);
}

function* expandGrid(grid: Grid, prefix: PrefixSpec): BlockLines {
  const geometry = gridGeometry(grid);
  if (geometry === null) return false;
  function* region(model: RegionModel, rows: readonly GridRow[]): BlockLines {
    for (let r = 0; r < rows.length; r++) {
      if (r > 0) yield { kind: 'line', value: '==', prefix };
      for (let c = 0; c < grid.columns; c++) {
        if (c > 0) yield { kind: 'line', value: '--', prefix };
        const owner = model.occupancy[r]![c]!;
        if (model.anchorRow[owner] === r && model.anchorCol[owner] === c) {
          const blocks = model.cells[owner]!.children;
          yield* sequence(blocks, prefix, prefix, { placement: 'grid-cell', soleCellBlock: blocks.length === 1 });
        } else {
          // Geometry established rectangle ownership. Above wins at an interior slot.
          const above = r > 0 && model.occupancy[r - 1]![c] === owner;
          yield { kind: 'line', value: above ? '^' : '<', prefix };
        }
      }
    }
    return true;
  }
  if (geometry.headerModel && grid.header) {
    yield* region(geometry.headerModel, grid.header);
    yield { kind: 'line', value: '::', prefix };
  }
  return yield* region(geometry.bodyModel, grid.rows);
}

function formatFence(value: string, language: string | undefined, id: string | undefined, work: InlineWork): string {
  const fence = '`'.repeat(Math.max(3, longestBacktickRun(value, work) + 1));
  return `${fence}${language ?? ''}\n${value}${value.length === 0 ? '' : '\n'}${fence}${id === undefined ? '' : `\n{#${id}}`}`;
}

function invalid(message: string): CanonicalFormatResult {
  return { status: 'invalid', diagnostics: [diagnostic('semantic', 'error', { message })] };
}
