/**
 * Total, closed shape check for a semantic AST (spec §7.5, `docs/INVARIANTS.md`).
 *
 * The explicit stack checks nodes and quote records. Arrays and attributes
 * are checked with their owning fields. One visited set covers all of them,
 * so a shared subtree is rejected before its contents are walked again.
 * Malformed plain data returns an invalid result. The walk reports resource
 * exhaustion at its node or frame bound without recursing on the host stack.
 */
import { firstLoneSurrogate } from '../source/transport.ts';
import { diagnostic, type Diagnostic } from '../diagnostics.ts';
import { DEFAULT_MAX_FRAMES, hasDocumentBlockType, hasInlineType, type Grid, type ResourceBudget } from '../ast.ts';
import { cellLiteralProblem } from '../parser/inline/cell.ts';
import { hasUnpairedBracket } from '../parser/inline/lexemes.ts';
import { gridSlotCount } from '../parser/grid.ts';
import type { PartProblem } from './domain.ts';

export type ShapeResult =
  | { readonly status: 'ok'; readonly nodes: number; readonly surfaceUnits: number;
      readonly maxGridSlots: number; readonly totalGridSlots: number;
      /** For each block that has one, an inline value without a spelling where it stands. */
      readonly inlineProblems: ReadonlyMap<object, PartProblem> }
  | { readonly status: 'invalid'; readonly diagnostics: readonly Diagnostic[] }
  | { readonly status: 'resource'; readonly diagnostics: readonly Diagnostic[] };

type FieldKind =
  | 'string' | 'number' | 'boolean' | 'stringOrNull' | 'true' | 'attrs'
  | { readonly enum: readonly string[] }
  | { readonly items: readonly string[] } // array whose entries are all in the set
  | 'nodeArray' | 'node' | 'quoteBlockArray';

interface Field { readonly kind: FieldKind; readonly optional?: true }

function req(kind: FieldKind): Field { return { kind }; }
function opt(kind: FieldKind): Field { return { kind, optional: true }; }

const ALIGN = ['default', 'left', 'center', 'right'] as const;

/** `type` -> its exact field set. `id` is the optional block-ID slot. */
const SCHEMA: Record<string, Record<string, Field>> = {
  document: { children: req('nodeArray'), footnotes: req('nodeArray') },

  heading: { level: req('number'), children: req('nodeArray'), id: opt('string') },
  paragraph: { children: req('nodeArray'), id: opt('string') },
  horizontalRule: { id: opt('string') },
  codeBlock: { value: req('string'), lang: opt('string'), meta: opt('string'), id: opt('string') },
  mathBlock: { value: req('string'), id: opt('string') },
  commentBlock: { value: req('string') },

  imageBlock: { src: req('string'), alt: req('nodeArray'), title: opt('string'), caption: opt('nodeArray'), attrs: opt('attrs'), id: opt('string') },
  videoBlock: { src: req('string'), label: req('nodeArray'), title: opt('string'), caption: opt('nodeArray'), attrs: opt('attrs'), id: opt('string') },
  audioBlock: { src: req('string'), label: req('nodeArray'), title: opt('string'), caption: opt('nodeArray'), attrs: opt('attrs'), id: opt('string') },
  embedBlock: { target: req('string'), label: req('nodeArray'), title: opt('string'), caption: opt('nodeArray'), attrs: opt('attrs'), id: opt('string') },
  downloadBlock: { href: req('string'), label: req('nodeArray'), title: opt('string'), caption: opt('nodeArray'), attrs: opt('attrs'), id: opt('string') },

  quoteRegion: { children: req('quoteBlockArray'), attribution: opt('nodeArray'), id: opt('string') },

  list: { kind: req({ enum: ['unordered', 'ordered', 'definition'] }), items: req('nodeArray'), start: opt('number'), id: opt('string') },
  listItem: { children: req('nodeArray'), value: opt('number'), task: opt({ enum: ['open', 'done'] }) },

  table: { alignments: req({ items: ALIGN }), head: req('node'), body: req('nodeArray'), id: opt('string') },
  tableRow: { cells: req('nodeArray') },
  tableCell: { children: req('nodeArray') },

  container: { form: req({ enum: ['lined', 'fenced'] }), containerType: req('stringOrNull'), title: req('stringOrNull'), children: req('nodeArray'), id: opt('string') },
  grid: { columns: req('number'), header: opt('nodeArray'), rows: req('nodeArray') },
  gridRow: { cells: req('nodeArray') },
  gridCell: { column: req('number'), rowSpan: opt('number'), colSpan: opt('number'), children: req('nodeArray') },

  footnoteDefinition: { identifier: req('string'), children: req('nodeArray'), id: opt('string') },

  text: { value: req('string') },
  softBreak: {},
  hardBreak: {},
  inlineCode: { value: req('string') },
  inlineMath: { value: req('string') },
  em: { children: req('nodeArray') },
  strong: { children: req('nodeArray') },
  deletion: { children: req('nodeArray') },
  obsolete: { children: req('nodeArray') },
  insert: { children: req('nodeArray') },
  mark: { children: req('nodeArray') },
  sup: { value: req('string') },
  sub: { value: req('string') },
  link: { href: req('string'), children: req('nodeArray'), title: opt('string'), download: opt('true'), attrs: opt('attrs') },
  inlineImage: { src: req('string'), alt: req('nodeArray'), title: opt('string'), attrs: opt('attrs') },
  autolink: { kind: req({ enum: ['url', 'email'] }), value: req('string') },
  footnoteReference: { identifier: req('string') },
  metadataSpan: { attrs: req('attrs'), children: req('nodeArray') },
};

function childFits(parent: string, field: string, child: unknown): boolean {
  if (child === null || typeof child !== 'object' || !('type' in child) || typeof child.type !== 'string') return false;
  const type = child.type;
  const block = hasDocumentBlockType(child);
  switch (parent) {
    case 'document': return field === 'footnotes' ? type === 'footnoteDefinition' : block;
    case 'container': return block || type === 'grid';
    case 'gridCell': return block && type !== 'container';
    case 'listItem': return block && type !== 'container' && type !== 'heading' && type !== 'horizontalRule';
    case 'list': return type === 'listItem';
    case 'quoteBlock': return block && type !== 'container' && type !== 'quoteRegion';
    case 'table': return type === 'tableRow';
    case 'tableRow': return type === 'tableCell';
    case 'grid': return type === 'gridRow';
    case 'gridRow': return type === 'gridCell';
    default: return hasInlineType(child);
  }
}

type Expect = 'node' | 'quoteBlock';
interface Work {
  readonly value: unknown; readonly expect: Expect; readonly depth: number; readonly inLabel?: boolean; readonly inCell?: boolean;
  /** The nearest block around the value. It holds the problems of its inline content. */
  readonly block?: object | undefined;
}

interface ShapeWalk {
  readonly stack: Work[];
  readonly visited: Set<object>;
  stringUnits: number;
}

const REPEATED_NODE = 'a node appears twice in the document';

/** A tree is data. A record or array with a prototype of its own could answer a walk with fields this check never
 * saw (an inherited `type`, an overridden iterator), so every walk after it reads only what it checked. */
function inherits(value: object): boolean {
  const prototype = Object.getPrototypeOf(value);
  return Array.isArray(value) ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null;
}

function seenBefore(value: object, visited: Set<object>): boolean {
  if (visited.has(value)) return true;
  visited.add(value);
  return false;
}

export function checkShape(root: unknown, budget?: ResourceBudget): ShapeResult {
  const maxNodes = budget?.maxNodes ?? Infinity;
  const maxFrames = budget?.maxFrames ?? DEFAULT_MAX_FRAMES;

  const stack: Work[] = [{ value: root, expect: 'node', depth: 0 }];
  const walk: ShapeWalk = { stack, visited: new Set(), stringUnits: 0 };
  let nodes = 0;
  const inlineProblems = new Map<object, PartProblem>();
  let totalGridSlots = 0;
  let maxGridSlots = 0;
  const resource = (what: string): ShapeResult => ({ status: 'resource', diagnostics: [diagnostic('resource', 'error', { message: `validation ${what} budget exceeded` })] });
  const fail = (message: string): ShapeResult => ({ status: 'invalid', diagnostics: [diagnostic('semantic', 'error', { message })] });

  while (stack.length > 0) {
    const { value, expect, depth, inLabel, inCell, block } = stack.pop()!;
    nodes += 1;
    // The parser counts the document's contents, including helper records.
    if (nodes - 1 > maxNodes) return resource('node');
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      return fail(`${expect === 'quoteBlock' ? 'quote block' : 'AST node'} must be an object`);
    }
    if (inherits(value)) return fail(`${expect === 'quoteBlock' ? 'quote block' : 'AST node'} must be a plain object`);
    if (seenBefore(value, walk.visited)) return fail(REPEATED_NODE);
    const record = value as Record<string, unknown>;

    if (expect === 'quoteBlock') {
      const keys = Object.keys(record);
      if (keys.length !== 2 || !('level' in record) || !('block' in record)) return fail('quote block must have exactly {level, block}');
      if (typeof record['level'] !== 'number' || !Number.isFinite(record['level'])) return fail('quote block level must be a number');
      const block = record['block'];
      if (block !== null && typeof block === 'object' && inherits(block)) return fail('quote block entries must be plain');
      if (!childFits('quoteBlock', 'block', block)) return fail('invalid block in quote region');
      const quoteDepth = depth + record['level'];
      if (quoteDepth > maxFrames) return resource('frame');
      stack.push({ value: record['block'], expect: 'node', depth: quoteDepth });
      continue;
    }

    const type = record['type'];
    if (typeof type !== 'string' || !Object.prototype.hasOwnProperty.call(SCHEMA, type)) {
      return fail(`unknown AST node type ${JSON.stringify(type)}`);
    }
    const schema = SCHEMA[type]!;
    // Stop oversized structures before spelling them. The reader also bounds its own frames.
    const blockDepth = type === 'list' || type === 'container' ? depth + 1 : depth;
    if (blockDepth > maxFrames) return resource('frame');

    for (const key of Object.keys(record)) {
      if (key === 'type') continue;
      if (!Object.prototype.hasOwnProperty.call(schema, key)) return fail(`${type} has an unexpected property ${JSON.stringify(key)}`);
    }
    const around = hasDocumentBlockType(value) || type === 'footnoteDefinition' ? value : block;
    for (const [name, field] of Object.entries(schema)) {
      const present = Object.prototype.hasOwnProperty.call(record, name);
      if (!present) {
        if (field.optional) continue;
        return fail(`${type} is missing required property ${JSON.stringify(name)}`);
      }
      const error = checkField(type, name, field.kind, record[name], blockDepth, walk, inLabel === true, inCell === true, around);
      if (error !== null) return fail(error);
    }
    let problem: string | undefined;
    if (inLabel && (type === 'sup' || type === 'sub') && hasUnpairedBracket(record['value'] as string)) {
      const kind = type === 'sup' ? 'superscript' : 'subscript';
      problem = `a ${kind} containing an unpaired bracket has no spelling in a link label or image alt`;
    }
    if (inCell && typeof record['value'] === 'string') {
      problem ??= cellLiteralProblem(type, record['value']) ?? undefined;
    }
    // A label or a cell of a document stands in a block. The stack gives back the later nodes of a block first, so
    // today the problem that is kept is the first of its block in the source. No contract promises which one.
    if (problem !== undefined && block !== undefined) inlineProblems.set(block, { message: problem, part: value });
    // A continuation slot has a spelling even though it has no AST node.
    if (type === 'grid') {
      const slots = Math.max(0, gridSlotCount(value as Grid));
      maxGridSlots = Math.max(maxGridSlots, slots);
      totalGridSlots += slots;
    }
  }

  // Budget the inline surfaces that the writer scans. A resource can add both
  // metadata tags, a carrier, a destination and title punctuation even with no
  // payload. Escaped text and protective code fences expand the string fields.
  const surfaceUnits = 64 * nodes + 8 * walk.stringUnits + totalGridSlots;
  return { status: 'ok', nodes, surfaceUnits, maxGridSlots, totalGridSlots, inlineProblems };
}

function checkField(type: string, name: string, kind: FieldKind, value: unknown, depth: number, walk: ShapeWalk,
  inLabel: boolean, inCell: boolean, block: object | undefined): string | null {
  if (typeof value === 'string') walk.stringUnits += value.length;
  const where = `${type}.${name}`;
  if (Array.isArray(value) && seenBefore(value, walk.visited)) return `${where} repeats an array`;
  if (typeof kind === 'object') {
    if ('enum' in kind) {
      return typeof value === 'string' && kind.enum.includes(value) ? null : `${where} must be one of ${kind.enum.join(' | ')}`;
    }
    if (!Array.isArray(value)) return `${where} must be an array`;
    if (inherits(value)) return `${where} must be a plain array`;
    for (const entry of value) if (typeof entry !== 'string' || !kind.items.includes(entry)) return `${where} entries must be one of ${kind.items.join(' | ')}`;
    return null;
  }
  if (typeof value === 'string' && firstLoneSurrogate(value) >= 0) return `${where} must contain Unicode scalar values`;
  switch (kind) {
    case 'string': return typeof value === 'string' ? null : `${where} must be a string`;
    case 'stringOrNull': return value === null || typeof value === 'string' ? null : `${where} must be a string or null`;
    case 'number': return typeof value === 'number' && Number.isFinite(value) ? null : `${where} must be a number`;
    case 'boolean': return typeof value === 'boolean' ? null : `${where} must be a boolean`;
    case 'true': return value === true ? null : `${where} must be true when present`;
    case 'attrs':
      // Closed resource / metadata attribute record. Attribute contexts and values are checked separately (§4.6/§4.7).
      return checkAttrs(where, value, walk);
    case 'node':
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return `${where} must be an object`;
      if (inherits(value)) return `${where} must be a plain object`;
      if (!childFits(type, name, value)) return `invalid node in ${where}`;
      walk.stack.push({ value, expect: 'node', depth, block });
      return null;
    case 'nodeArray': {
      // The content of a wrapper is a sequence of its own (§10.5.1): no bracket of a label around it is open there. A
      // metadata span is always written as one, and an emphasis that holds such a superscript or subscript takes its tags.
      const label = type !== 'metadataSpan' && type !== 'em' && type !== 'strong' &&
        (inLabel || name === 'alt' || name === 'label' || type === 'link' && name === 'children');
      if (!Array.isArray(value)) return `${where} must be an array`;
      if (inherits(value)) return `${where} must be a plain array`;
      for (const entry of value) {
        // childFits reads the entry's type, so the entry must be plain data first.
        if (entry !== null && typeof entry === 'object' && inherits(entry)) return `${where} entries must be plain`;
        if (!childFits(type, name, entry)) return `invalid node in ${where}`;
        walk.stack.push({ value: entry, expect: 'node', depth, inLabel: label, inCell: inCell || type === 'tableCell', block });
      }
      return null;
    }
    case 'quoteBlockArray':
      if (!Array.isArray(value)) return `${where} must be an array`;
      if (inherits(value)) return `${where} must be a plain array`;
      for (const entry of value) walk.stack.push({ value: entry, expect: 'quoteBlock', depth });
      return null;
    default:
      return `${where}: unhandled field kind`;
  }
}

const ATTR_KEYS = new Set(['group', 'lang', 'preview', 'dataAttrs']);

/**
 * The union of the resource / metadata attribute record shapes
 * (`ImageResourceAttributes`, `MediaResourceAttributes`,
 * `DownloadResourceAttributes`, `MetadataSpanAttributes`): only `group` /
 * `lang` / `preview` (strings) and `dataAttrs` (a non-null record of strings).
 * The attribute context determines which keys this node may carry.
 */
function checkAttrs(where: string, value: unknown, walk: ShapeWalk): string | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return `${where} must be an object`;
  if (inherits(value)) return `${where} must be a plain object`;
  if (seenBefore(value, walk.visited)) return `${where} repeats an attribute record`;
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!ATTR_KEYS.has(key)) return `${where} has an unexpected attribute ${JSON.stringify(key)}`;
    if (key === 'dataAttrs') {
      const data = record[key];
      if (data === null || typeof data !== 'object' || Array.isArray(data)) return `${where}.dataAttrs must be an object`;
      if (inherits(data)) return `${where}.dataAttrs must be a plain object`;
      if (seenBefore(data, walk.visited)) return `${where}.dataAttrs repeats an attribute record`;
      for (const [dataKey, dataValue] of Object.entries(data as Record<string, unknown>)) {
        if (typeof dataValue !== 'string' || firstLoneSurrogate(dataValue) >= 0) return `${where}.dataAttrs[${JSON.stringify(dataKey)}] must be a string`;
        walk.stringUnits += 1 + dataKey.length + dataValue.length;
      }
    } else if (typeof record[key] !== 'string' || firstLoneSurrogate(record[key]) >= 0) {
      return `${where}.${key} must be a string`;
    } else walk.stringUnits += key.length + record[key].length;
  }
  return null;
}
