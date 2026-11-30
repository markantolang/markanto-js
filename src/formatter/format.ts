import { InlineWork, InlineWorkExceeded, inlineWorkLimit } from '../parser/inline/work.ts';
import { gridGeometry, type RegionModel } from '../validator/grid.ts';
import type { AudioBlock, Container, Document, DocumentBlock, DownloadBlock, EmbedBlock, Grid, GridRow, ImageBlock, List, QuoteRegion, ResourceBudget, Table, TableRow, VideoBlock } from '../ast.ts';
import { containerHeader } from '../parser/containers.ts';
import { joinedLists, validCodeLanguage } from '../validator/domain.ts';
import { checkDocument } from '../validator/validate.ts';
import { diagnostic, type Diagnostic } from '../diagnostics.ts';
import type { CanonicalFormatResult } from '../parser-contract.ts';
import { equalsOnly } from '../parser/paragraph.ts';
import { attributionLine, paragraphLines, guardHeading, settleLine, type PlannedLine, type LineContext } from './lines.ts';
import { inlinePlanner, InlineFrameBudgetError, type InlinePlanner } from './inline.ts';
import { formatMOpen, formatDestination, formatTitle, validOptionalTitle, longestBacktickRun } from './values.ts';
import { hasAttrs, type AttributeContext, type MKind } from '../parser/resources.ts';
import { checkShape, DEFAULT_VALIDATION_BUDGET } from '../validator/shape.ts';

export function format(document: Document, budget?: ResourceBudget): CanonicalFormatResult {
  const shape = checkShape(document, budget);
  if (shape.status !== 'ok') return shape;
  const work = new InlineWork(inlineWorkLimit(shape.surfaceUnits));
  const checked = checkDocument(document, budget === undefined ? {} : { resourceBudget: budget }, true, work);
  return checked.status === 'ok' ? formatWithWork(document, budget, work) : checked;
}

/** An already parsed document needs only its input size and the writer. */
export function formatParsed(document: Document, budget?: ResourceBudget): CanonicalFormatResult {
  const shape = checkShape(document, budget);
  return shape.status === 'ok' ? formatWithWork(document, budget, new InlineWork(inlineWorkLimit(shape.surfaceUnits))) : shape;
}

export function formatWithWork(document: Document, budget: ResourceBudget | undefined, work: InlineWork): CanonicalFormatResult {
  const maxFrames = budget?.maxFrames ?? DEFAULT_VALIDATION_BUDGET.maxFrames;
  const plan = inlinePlanner(maxFrames, work);
  try {
    const body = formatBlockLines(plan, document.children, maxFrames, work);
    if (body.status === 'resource') return body;
    if (body.status === 'invalid') return invalid('cannot format document');
    const footnotes = formatFootnotes(plan, document);
    if (footnotes === null) return invalid('footnotes are not in canonical form');
    const bodySource = body.lines.join('\n');
    let source = bodySource + footnotes;
    if (source.charCodeAt(0) === 0xfeff) return invalid('a document-initial container type starts with a BOM');
    if (!source.endsWith('\n')) source += '\n';
    return { status: 'ok', source, diagnostics: [] };
  } catch (error) {
    if (error instanceof InlineWorkExceeded) return { status: 'resource', diagnostics: [diagnostic('resource', 'error', { message: error.message })] };
    if (error instanceof InlineFrameBudgetError) {
      return { status: 'resource', diagnostics: [diagnostic('resource', 'error', { message: 'formatter inline frame budget exceeded' })] };
    }
    throw error;
  }
}

function formatFootnotes(plan: InlinePlanner, document: Document): string | null {
  if (document.footnotes.length === 0) return '';
  const lines: string[] = [];
  for (const definition of document.footnotes) {
    const content = plan(definition.children)?.value ?? null;
    if (content === null || content.length === 0) return null;
    lines.push(`[^${definition.identifier}]: ${content}${definition.id === undefined ? '' : `\n{#${definition.id}}`}`);
  }
  return `\n\n${lines.join('\n')}`;
}

interface PrefixSpec { readonly text: string; readonly blank: string }
const NO_PREFIX: PrefixSpec = { text: '', blank: '' };
type FormatLinesResult =
  | { readonly status: 'ok'; readonly lines: string[] }
  | { readonly status: 'invalid' }
  | { readonly status: 'resource'; readonly diagnostics: readonly Diagnostic[] };
type BlockTask = { readonly kind: 'block'; readonly block: DocumentBlock; readonly first: PrefixSpec; readonly rest: PrefixSpec; readonly depth: number; readonly context: LineContext; readonly tight?: boolean };
type SequenceTask = { readonly kind: 'sequence'; readonly blocks: readonly DocumentBlock[]; readonly first: PrefixSpec; readonly rest: PrefixSpec; readonly depth: number; readonly context: LineContext; readonly tight?: boolean };
type LineTask = { readonly kind: 'line'; readonly value: string; readonly prefix: PrefixSpec; readonly surface?: PlannedLine; readonly nextIndent?: number };
type Task = BlockTask | SequenceTask | LineTask;

/** Explicit-stack block writer. Every final line is prefixed and emitted once. */
function formatBlockLines(plan: InlinePlanner, blocks: readonly DocumentBlock[], maxFrames: number, work: InlineWork): FormatLinesResult {
  const lines: string[] = [];
  const tasks: Task[] = [{ kind: 'sequence', blocks, first: NO_PREFIX, rest: NO_PREFIX, depth: 1, context: { placement: 'document' } }];
  const pushForward = (forward: readonly Task[]): void => {
    for (let index = forward.length - 1; index >= 0; index -= 1) tasks.push(forward[index]!);
  };
  let pending: LineTask | undefined;
  while (tasks.length > 0) {
    const task = tasks.pop()!;
    if (task.kind === 'line') {
      let value = task.value;
      let surface = task.surface;
      if (pending?.surface && pending.nextIndent !== undefined) {
        const pair = settleLine(pending.surface, surface,
          { kind: 'item', itemPrefix: task.prefix.text.slice(pending.nextIndent), itemValue: value }, work);
        if (pair === null) return { status: 'invalid' };
        if (pair.line !== pending.surface) lines[lines.length - 1] = pending.prefix.text + pair.line.value;
        surface = pair.next;
        value = surface?.value ?? value;
      }
      pending = task.nextIndent !== undefined && surface ? { ...task, value, surface } : undefined;
      lines.push(value.length === 0 ? task.prefix.blank : task.prefix.text + value);
      continue;
    }
    const structural = task.kind === 'block' && (task.block.type === 'list' || task.block.type === 'quoteRegion' || task.block.type === 'container');
    if (structural && task.depth > maxFrames) {
      return { status: 'resource', diagnostics: [diagnostic('resource', 'error', { message: 'formatter frame budget exceeded' })] };
    }
    if (task.kind === 'sequence') {
      if (joinedLists(task.blocks)) return { status: 'invalid' };
      const forward: Task[] = [];
      for (let index = 0; index < task.blocks.length; index += 1) {
        if (index > 0) forward.push({ kind: 'line', value: '', prefix: task.rest });
        forward.push({
          kind: 'block', block: task.blocks[index]!,
          first: index === 0 ? task.first : task.rest, rest: task.rest, depth: task.depth,
          context: task.context,
        });
      }
      pushForward(forward);
      continue;
    }
    const expanded = expandBlock(plan, task, lines.length === 0 && task.first.text.length === 0, work);
    if (expanded === null) return { status: 'invalid' };
    pushForward(expanded);
  }
  return { status: 'ok', lines };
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
function lineTasks(source: string, first: PrefixSpec, rest: PrefixSpec): Task[] {
  const values = source.split('\n');
  return values.map((value, index) => ({ kind: 'line', value, prefix: index === 0 ? first : rest }));
}

function expandBlock(plan: InlinePlanner, task: BlockTask, documentStart: boolean, work: InlineWork): Task[] | null {
  const { block, first, rest, depth } = task;
  if (block.type === 'list') return expandList(block, first, rest, depth);
  if (block.type === 'quoteRegion') return expandQuote(plan, block, first, rest, depth, task.context);
  if (block.type === 'container') return expandContainer(block, first, rest, depth);
  if (block.type === 'paragraph') {
    const only = block.children.length === 1 ? block.children[0] : undefined;
    const surface = only?.type === 'text' && equalsOnly(only.value, 0, only.value.length, work)
      ? { value: only.value, text: new Uint8Array(only.value.length).fill(1) }
      : plan(block.children, { breaks: true, edges: true });
    if (surface === null) return null;
    const lines = paragraphLines(surface, task.context, work);
    if (lines === null) return null;
    const tasks: LineTask[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]!;
      let value = line.value;
      if (documentStart && i === 0 && value.charCodeAt(0) === 0xfeff) {
        if (!line.text[0]) return null;
        value = '&#xfeff;' + value.slice(1);
      }
      const tightHeader = task.tight && i === lines.length - 1;
      tasks.push({ kind: 'line', value, prefix: i === 0 ? first : rest,
        surface: line, ...(tightHeader && { nextIndent: rest.text.length }) });
    }
    if (block.id !== undefined) tasks.push({ kind: 'line', value: `{#${block.id}}`, prefix: rest });
    return tasks;
  }
  const source = formatLeafBlock(plan, block, work);
  return source === null ? null : lineTasks(source, first, rest);
}

function formatLeafBlock(plan: InlinePlanner, block: DocumentBlock, work: InlineWork): string | null {
  switch (block.type) {
    case 'heading': {
      const rendered = plan(block.children, { edges: true });
      if (rendered === null) return null;
      const text = guardHeading(rendered, work)?.value;
      if (!text) return null;
      return `${'#'.repeat(block.level)} ${text}${block.id === undefined ? '' : ` {#${block.id}}`}`;
    }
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
    case 'imageBlock': return formatResourceBlock(plan, 'image', block, work);
    case 'videoBlock': return formatResourceBlock(plan, 'video', block, work);
    case 'audioBlock': return formatResourceBlock(plan, 'audio', block, work);
    case 'embedBlock': return formatResourceBlock(plan, 'embed', block, work);
    case 'downloadBlock': return formatResourceBlock(plan, 'download', block, work);
    case 'quoteRegion':
    case 'list': return null;
    case 'table': return formatTable(plan, block);
    case 'container': return null;
    default:
      return null;
  }
}

function formatTable(plan: InlinePlanner, block: Table): string | null {
  const cells = (row: TableRow): string[] | null => {
    const out: string[] = [];
    for (const cell of row.cells) {
      const content = cell.children.length === 0 ? '' : plan(cell.children, { table: true, edges: true })?.value ?? null;
      if (content === null || content.includes('\n')) return null;
      out.push(content);
    }
    return out;
  };
  const renderRow = (values: readonly string[]): string => `| ${values.join(' | ')} |`;
  const head = cells(block.head);
  if (head === null) return null;
  const separator = block.alignments.map((alignment) =>
    alignment === 'center' ? ':---:' : alignment === 'left' ? ':---' : alignment === 'right' ? '---:' : '---');
  const rows = [renderRow(head), renderRow(separator)];
  for (const bodyRow of block.body) {
    const values = cells(bodyRow);
    if (values === null) return null;
    rows.push(renderRow(values));
  }
  return `${rows.join('\n')}${block.id === undefined ? '' : `\n{#${block.id}}`}`;
}

function expandList(block: List, first: PrefixSpec, rest: PrefixSpec, depth: number): Task[] | null {
  let visible = block.start ?? 1;
  const tasks: Task[] = [];
  for (let index = 0; index < block.items.length; index += 1) {
    const item = block.items[index]!;
    if (index) visible = item.value ?? visible + 1;
    const marker = block.kind === 'unordered' ? '- ' : block.kind === 'definition' ? ': ' : `${visible}. `;
    const task = item.task === undefined ? '' : item.task === 'open' ? '[ ] ' : '[x] ';
    const itemFirst = index === 0 ? first : rest;
    tasks.push({
      kind: 'block', block: item.children[0],
      context: { placement: 'list-item', bullet: block.kind === 'unordered' && item.task === undefined, untasked: block.kind !== 'definition' && item.task === undefined },
      tight: item.children.length === 2 && item.children[1]?.type === 'list',
      first: composePrefix(itemFirst, constantPrefix(`${marker}${task}`)),
      rest: composePrefix(rest, INDENT_PREFIX), depth: depth + 1,
    });
    for (let childIndex = 1; childIndex < item.children.length; childIndex += 1) {
      const child = item.children[childIndex]!;
      const simpleSubList = item.children.length === 2 && childIndex === 1 && child.type === 'list';
      if (!simpleSubList) tasks.push({ kind: 'line', value: '', prefix: rest });
      tasks.push({
        kind: 'block', block: child, context: { placement: 'list-item' },
        first: composePrefix(rest, INDENT_PREFIX),
        rest: composePrefix(rest, INDENT_PREFIX), depth: depth + 1,
      });
    }
  }
  if (block.id !== undefined) tasks.push({ kind: 'line', value: `{#${block.id}}`, prefix: rest });
  return tasks;
}

function expandQuote(plan: InlinePlanner, block: QuoteRegion, first: PrefixSpec, rest: PrefixSpec, depth: number, context: LineContext): Task[] | null {
  const tasks: Task[] = [];
  let previous = 1;
  for (const entry of block.children) {
    if (tasks.length > 0 && entry.level === previous) {
      tasks.push({ kind: 'line', value: '', prefix: composePrefix(rest, quotePrefix(entry.level)) });
    }
    const outerFirst = tasks.length === 0 ? first : rest;
    tasks.push({
      kind: 'block', block: entry.block, context: { placement: 'quote' },
      first: composePrefix(outerFirst, quotePrefix(entry.level)),
      rest: composePrefix(rest, quotePrefix(entry.level)), depth: depth + 1,
    });
    previous = entry.level;
  }
  if (block.attribution !== undefined) {
    const attribution = plan(block.attribution)?.value ?? null;
    if (attribution === null || attribution.length === 0 || attribution.includes('\n')) return null;
    tasks.push({ kind: 'line', value: attributionLine(attribution, context), prefix: rest });
  }
  if (block.id !== undefined) tasks.push({ kind: 'line', value: `{#${block.id}}`, prefix: rest });
  return tasks;
}

type ResourceBlock = ImageBlock | VideoBlock | AudioBlock | EmbedBlock | DownloadBlock;

function formatResourceBlock(plan: InlinePlanner, context: AttributeContext, block: ResourceBlock, work: InlineWork): string | null {
  if (block.attrs !== undefined && !hasAttrs(block.attrs)) return null;
  const isImage = block.type === 'imageBlock';
  const labelNodes = isImage ? block.alt : block.label;
  const label = labelNodes.length === 0 ? '' : plan(labelNodes, { label: true })?.value ?? null;
  if (label === null || !validOptionalTitle(block.title, work)) return null;
  const target = block.type === 'embedBlock' ? block.target : block.type === 'downloadBlock' ? block.href : block.src;
  const destination = formatDestination(target, false, work);
  if (destination === null) return null;
  const primary = `${isImage ? '!' : ''}[${label}](${destination}${formatTitle(block.title, false, work)})`;
  const attrs = block.attrs ?? {};
  const kind: MKind | null = isImage ? null : block.type === 'videoBlock' ? 'video' : block.type === 'audioBlock' ? 'audio' : block.type === 'embedBlock' ? 'embed' : 'download';
  const caption = block.caption === undefined ? null : plan(block.caption)?.value ?? null;
  if (block.caption !== undefined && (caption === null || caption.length === 0)) return null;
  let source: string;
  if (isImage && !hasAttrs(attrs)) {
    source = caption === null ? primary : `${primary}\\\n*${caption}*`;
  } else {
    const opener = formatMOpen(kind, attrs, context, work);
    if (opener === null) return null;
    source = caption === null ? `${opener}${primary}</m>` : `${opener}${primary}\\\n*${caption}*</m>`;
  }
  return `${source}${block.id === undefined ? '' : `\n{#${block.id}}`}`;
}

function expandContainer(block: Container, first: PrefixSpec, rest: PrefixSpec, depth: number): Task[] | null {
  const type = block.containerType;
  const title = block.title;
  const idTask = block.id === undefined ? [] : [{ kind: 'line', value: `{#${block.id}}`, prefix: rest } as const];

  if (block.form === 'fenced') {
    if (block.children.some((child) => child.type === 'grid')) {
      if (block.children.length !== 1) return null; // Grid must be the sole child
      const grid = expandGrid(block.children[0] as Grid, type, title, first, rest, depth);
      return grid === null ? null : [...grid, ...idTask];
    }
    return [
      { kind: 'line', value: `:::${headerOf(type, title)}`, prefix: first },
      { kind: 'sequence', blocks: block.children as readonly DocumentBlock[], first: rest, rest, depth: depth + 1, context: { placement: 'fenced-body' } },
      { kind: 'line', value: ':::', prefix: rest },
      ...idTask,
    ];
  }
  const tasks: Task[] = [];
  if (type !== null) tasks.push({ kind: 'line', value: containerHeader(type, title), prefix: first });
  tasks.push({ kind: 'line', value: '___', prefix: type === null ? first : rest });
  tasks.push({ kind: 'line', value: '', prefix: rest });
  tasks.push({ kind: 'sequence', blocks: block.children as readonly DocumentBlock[], first: rest, rest, depth: depth + 1, context: { placement: 'lined-body' } });
  tasks.push({ kind: 'line', value: '___', prefix: rest });
  tasks.push(...idTask);
  return tasks;
}

function headerOf(type: string | null, title: string | null): string {
  if (type === null) return '';
  return ' ' + containerHeader(type, title);
}

function expandGrid(grid: Grid, type: string | null, title: string | null, first: PrefixSpec, rest: PrefixSpec, depth: number): Task[] | null {
  const geometry = gridGeometry(grid);
  if (geometry === null) return null;
  const { headerModel, bodyModel } = geometry;
  const { columns, rows: bodyRows, header: headerRows = [] } = grid;
  const hasHeader = grid.header !== undefined;

  const emitRegion = (model: RegionModel, rows: readonly GridRow[]): Task[] | null => {
    const tasks: Task[] = [];
    for (let r = 0; r < rows.length; r += 1) {
      if (r > 0) tasks.push({ kind: 'line', value: '==', prefix: rest });
      for (let c = 0; c < columns; c += 1) {
        if (c > 0) tasks.push({ kind: 'line', value: '--', prefix: rest });
        const owner = model.occupancy[r]![c]!;
        const cell = model.cells[owner]!;
        if (model.anchorRow[owner] === r && model.anchorCol[owner] === c) {
          // Cell placement guards separators and literal continuation markers (§2.7.7).
          tasks.push({ kind: 'sequence', blocks: cell.children as readonly DocumentBlock[], first: rest, rest, depth: depth + 1, context: { placement: 'grid-cell' } });
        } else {
          const above = r > 0 ? model.occupancy[r - 1]![c] : -1;
          const left = c > 0 ? model.occupancy[r]![c - 1] : -1;
          if (above === owner) tasks.push({ kind: 'line', value: '^', prefix: rest });
          else if (left === owner) tasks.push({ kind: 'line', value: '<', prefix: rest });
          else return null;
        }
      }
    }
    return tasks;
  };

  const headerTasks = hasHeader && headerModel !== null ? emitRegion(headerModel, headerRows) : [];
  if (headerTasks === null) return null;
  const bodyTasks = emitRegion(bodyModel, bodyRows);
  if (bodyTasks === null) return null;
  return [
    { kind: 'line', value: `:::${headerOf(type, title)}`, prefix: first },
    ...headerTasks,
    ...(hasHeader ? [{ kind: 'line', value: '::', prefix: rest } as const] : []),
    ...bodyTasks,
    { kind: 'line', value: ':::', prefix: rest },
  ];
}

function formatFence(value: string, language: string | undefined, id: string | undefined, work: InlineWork): string {
  const fence = '`'.repeat(Math.max(3, longestBacktickRun(value, work) + 1));
  return `${fence}${language ?? ''}\n${value}${value.length === 0 ? '' : '\n'}${fence}${id === undefined ? '' : `\n{#${id}}`}`;
}

function invalid(message: string): CanonicalFormatResult {
  return { status: 'invalid', diagnostics: [diagnostic('semantic', 'error', { message })] };
}
