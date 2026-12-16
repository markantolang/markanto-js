/**
 * The comparable form of decision 1: the reader's tree and an oracle's XML tree mapped to one form, under the
 * differences §7.1 names between the tree and the reference reader's XML.
 *
 * - Texts are merged and empty ones removed (§1.5 step 3); the oracles split texts where their delimiters stood.
 * - A link or image has no `reference`, and a footnote reference or definition no `label`: the XML has neither.
 * - Link reference definitions are left out; the XML has none.
 * - A footnote definition that binds and that a reference uses stands at the end of the document, as cmark-gfm moves
 *   it there; the definitions at the end are compared in no particular order. Every other footnote definition stays
 *   in its place, where cmark-gfm has none: §3.4 keeps it.
 * - A list has no delimiter, an empty title is no title, and a URL stands as written. commonmark.js percent-encodes
 *   its URLs, so for its recordings the reader's URLs are encoded as commonmark.js encodes them.
 *
 * Each form keeps, beside the tree, the blocks in the order of the tree with their ranges, so that equal trees pair
 * their blocks one by one (decision 2).
 */

import type { Block, Document, Inline, Node, TableRow } from '../../src/ast.ts';
import type { Annotations } from '../../src/index.ts';
import type { Position, Range } from '../../src/source/position.ts';
import { footnoteBinding } from './footnote-binding.ts';
import type { XmlElement } from './oracle-xml.ts';

export interface Comparable {
  readonly type: string;
  readonly [field: string]: unknown;
}

/** A block of a comparable tree with its range, or with the oracle's sourcepos as written. */
export interface PlacedBlock<Place> {
  readonly node: Comparable;
  readonly place: Place;
  /** In the reader's form, the ranges of the definitions that stand directly before the block, which it leaves out. */
  readonly definitionsBefore?: readonly Range[];
}

export interface ComparableForm<Place> {
  readonly tree: Comparable;
  readonly blocks: PlacedBlock<Place>[];
}

const blockTypes = new Set(['document', 'paragraph', 'heading', 'thematicBreak', 'blockQuote', 'list', 'listItem',
  'codeBlock', 'htmlBlock', 'table', 'tableRow', 'tableCell', 'footnoteDefinition']);

function mergeTexts(inlines: Comparable[]): Comparable[] {
  const merged: Comparable[] = [];
  for (const inline of inlines) {
    if (inline.type !== 'text') { merged.push(inline); continue; }
    if (inline['value'] === '') continue;
    const last = merged.at(-1);
    if (last?.type === 'text') merged[merged.length - 1] = { type: 'text', value: `${last['value']}${inline['value']}` };
    else merged.push(inline);
  }
  return merged;
}

/** Sort the trailing footnote definitions by their form, ties in block order, so that their order does not count. */
function sortTrailingFootnotes<Place>(children: Comparable[], blocks: PlacedBlock<Place>[][]): void {
  const first = children.findIndex((child) => child.type === 'footnoteDefinition' && child['trailing'] === true);
  if (first < 0) return;
  const tail = children.slice(first).map((node, index) => ({ node, blocks: blocks[first + index]!, key: JSON.stringify(node) }));
  tail.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  tail.forEach((entry, index) => {
    children[first + index] = entry.node;
    blocks[first + index] = entry.blocks;
  });
}

// --- the reader's tree ---

/** mdurl's `encode` with its defaults, which commonmark.js applies to every URL (`normalizeURI`). */
export function commonmarkJsEncode(url: string): string {
  const kept = /[0-9A-Za-z;/?:@&=+$,\-_.!~*'()#]/u;
  let result = '';
  for (let index = 0; index < url.length; index += 1) {
    const code = url.charCodeAt(index);
    if (code === 0x25 && /^[0-9a-fA-F]{2}$/u.test(url.slice(index + 1, index + 3))) {
      result += url.slice(index, index + 3);
      index += 2;
    } else if (code < 0x80) {
      result += kept.test(url[index]!) ? url[index] : `%${code.toString(16).toUpperCase().padStart(2, '0')}`;
    } else if (code >= 0xd800 && code <= 0xdbff && index + 1 < url.length &&
      url.charCodeAt(index + 1) >= 0xdc00 && url.charCodeAt(index + 1) <= 0xdfff) {
      result += encodeURIComponent(url.slice(index, index + 2));
      index += 1;
    } else if (code >= 0xd800 && code <= 0xdfff) result += '%EF%BF%BD';
    else result += encodeURIComponent(url[index]!);
  }
  return result;
}

export interface ReaderOptions {
  /** Encode URLs as commonmark.js does, for a comparison with its recording. */
  readonly encodeUrls: boolean;
}

export function readerForm(document: Document, annotations: Annotations, options: ReaderOptions):
  ComparableForm<Range> {
  const { binding, used } = footnoteBinding(document, annotations);
  const url = (value: string) => (options.encodeUrls ? commonmarkJsEncode(value) : value);
  const trailing: { node: Comparable; blocks: PlacedBlock<Range>[] }[] = [];

  const rangeOf = (node: Node): Range => {
    const range = annotations.forNode(node);
    if (range === undefined) throw new Error(`a ${node.type} without a range`);
    return range;
  };

  function inlines(nodes: readonly Inline[]): Comparable[] {
    return mergeTexts(nodes.map(inline));
  }

  function inline(node: Inline): Comparable {
    switch (node.type) {
      case 'emphasis': case 'strong': case 'strikethrough':
        return { type: node.type, children: inlines(node.children) };
      case 'link':
        return { type: 'link', url: url(node.url), ...(node.title ? { title: node.title } : {}), children: inlines(node.children) };
      case 'image':
        return { type: 'image', url: url(node.url), ...(node.title ? { title: node.title } : {}), alt: inlines(node.alt) };
      case 'footnoteReference':
        return { type: 'footnoteReference' };
      default:
        return { ...node };
    }
  }

  /** The comparable children of a block list, each with the placed blocks of its subtree. */
  function blockList(nodes: readonly (Block | Node)[], placed: PlacedBlock<Range>[]): Comparable[] {
    const children: Comparable[] = [];
    let definitions: Range[] = [];
    for (const child of nodes) {
      if (child.type === 'definition') {
        definitions.push(rangeOf(child));
        continue;
      }
      const own: PlacedBlock<Range>[] = [];
      const form = block(child, own);
      if (definitions.length > 0) own[0] = { ...own[0]!, definitionsBefore: definitions };
      definitions = [];
      if (child.type === 'footnoteDefinition' && binding.has(child) && used.has(child)) {
        trailing.push({ node: { ...form, trailing: true }, blocks: own });
      } else {
        children.push(form);
        placed.push(...own);
      }
    }
    return children;
  }

  function row(node: TableRow, placed: PlacedBlock<Range>[]): Comparable {
    const form: Comparable = { type: 'tableRow', children: [] };
    placed.push({ node: form, place: rangeOf(node) });
    for (const cell of node.children) {
      const cellForm: Comparable = { type: 'tableCell', children: inlines(cell.children) };
      placed.push({ node: cellForm, place: rangeOf(cell) });
      (form['children'] as Comparable[]).push(cellForm);
    }
    return form;
  }

  function block(node: Block | Node, placed: PlacedBlock<Range>[]): Comparable {
    const fields: Record<string, unknown> = { type: node.type };
    const form = fields as Comparable;
    placed.push({ node: form, place: rangeOf(node) });
    switch (node.type) {
      case 'paragraph': fields['children'] = inlines(node.children); break;
      case 'heading': fields['level'] = node.level; fields['children'] = inlines(node.children); break;
      case 'thematicBreak': break;
      case 'document': case 'blockQuote': case 'listItem': case 'footnoteDefinition':
        if (node.type === 'listItem' && node.checked !== undefined) fields['checked'] = node.checked;
        fields['children'] = blockList(node.children, placed);
        break;
      case 'list':
        fields['ordered'] = node.ordered;
        if (node.start !== undefined) fields['start'] = node.start;
        fields['tight'] = node.tight;
        fields['children'] = blockList(node.children, placed);
        break;
      case 'codeBlock':
        if (node.info !== undefined) fields['info'] = node.info;
        fields['value'] = node.value;
        break;
      case 'htmlBlock': fields['value'] = node.value; break;
      case 'table':
        fields['align'] = node.align;
        fields['head'] = row(node.head, placed);
        fields['body'] = node.body.map((body) => row(body, placed));
        break;
      default: throw new Error(`unexpected block ${node.type}`);
    }
    return form;
  }

  const placed: PlacedBlock<Range>[] = [];
  const tree = block(document, placed);
  const children = tree['children'] as Comparable[];
  const groups = [...children.map(() => [] as PlacedBlock<Range>[]), ...trailing.map((entry) => entry.blocks)];
  // The blocks of the document's children, grouped by child, so that sorting the trailing ones keeps them paired.
  regroup(placed.slice(1), children, groups);
  children.push(...trailing.map((entry) => entry.node));
  sortTrailingFootnotes(children, groups);
  return { tree, blocks: [placed[0]!, ...groups.flat()] };
}

/** Split the blocks of the document's subtree, in tree order, into one group per child of the document. */
function regroup<Place>(blocks: PlacedBlock<Place>[], children: readonly Comparable[], groups: PlacedBlock<Place>[][]) {
  let child = -1;
  for (const entry of blocks) {
    if (children[child + 1] === entry.node) child += 1;
    groups[child]!.push(entry);
  }
}

// --- an oracle's XML ---

export type Oracle = 'cmark-gfm' | 'commonmark.js';

const alignments: Record<string, string> = { left: 'left', center: 'center', right: 'right' };

export function oracleForm(root: XmlElement): ComparableForm<string | undefined> {
  const placed: PlacedBlock<string | undefined>[] = [];

  function inlines(elements: readonly XmlElement[]): Comparable[] {
    return mergeTexts(elements.map(inline));
  }

  function inline(element: XmlElement): Comparable {
    const attribute = (name: string) => element.attributes.get(name) ?? '';
    switch (element.name) {
      case 'text': return { type: 'text', value: element.text };
      case 'softbreak': return { type: 'softBreak' };
      case 'linebreak': return { type: 'hardBreak' };
      case 'code': return { type: 'codeSpan', value: element.text };
      case 'html_inline': return { type: 'htmlInline', value: element.text };
      case 'emph': return { type: 'emphasis', children: inlines(element.children) };
      case 'strong': return { type: 'strong', children: inlines(element.children) };
      case 'strikethrough': return { type: 'strikethrough', children: inlines(element.children) };
      case 'link':
        return { type: 'link', url: attribute('destination'), ...(attribute('title') ? { title: attribute('title') } : {}),
          children: inlines(element.children) };
      case 'image':
        return { type: 'image', url: attribute('destination'), ...(attribute('title') ? { title: attribute('title') } : {}),
          alt: inlines(element.children) };
      case '<unknown>': return { type: 'footnoteReference' };
      default: throw new Error(`unexpected inline element ${element.name}`);
    }
  }

  function blockList(elements: readonly XmlElement[]): Comparable[] {
    return elements.map(block);
  }

  function row(element: XmlElement): Comparable {
    const form: Comparable = { type: 'tableRow', children: [] };
    placed.push({ node: form, place: element.attributes.get('sourcepos') });
    for (const cell of element.children) {
      if (cell.name !== 'table_cell') throw new Error(`unexpected ${cell.name} in a table row`);
      const cellForm: Comparable = { type: 'tableCell', children: inlines(cell.children) };
      placed.push({ node: cellForm, place: cell.attributes.get('sourcepos') });
      (form['children'] as Comparable[]).push(cellForm);
    }
    return form;
  }

  function block(element: XmlElement): Comparable {
    const fields: Record<string, unknown> = {};
    const form = fields as Comparable;
    placed.push({ node: form, place: element.attributes.get('sourcepos') });
    const attribute = (name: string) => element.attributes.get(name);
    switch (element.name) {
      case 'document': fields['type'] = 'document'; fields['children'] = blockList(element.children); break;
      case 'paragraph': fields['type'] = 'paragraph'; fields['children'] = inlines(element.children); break;
      case 'heading':
        fields['type'] = 'heading';
        fields['level'] = Number(attribute('level'));
        fields['children'] = inlines(element.children);
        break;
      case 'thematic_break': fields['type'] = 'thematicBreak'; break;
      case 'block_quote': fields['type'] = 'blockQuote'; fields['children'] = blockList(element.children); break;
      case 'item': fields['type'] = 'listItem'; fields['children'] = blockList(element.children); break;
      case 'tasklist':
        fields['type'] = 'listItem';
        fields['checked'] = attribute('completed') === 'true';
        fields['children'] = blockList(element.children);
        break;
      case '<unknown>':
        fields['type'] = 'footnoteDefinition';
        fields['children'] = blockList(element.children);
        // cmark-gfm moves every footnote definition it keeps to the end of the document.
        fields['trailing'] = true;
        break;
      case 'list':
        fields['type'] = 'list';
        fields['ordered'] = attribute('type') === 'ordered';
        if (attribute('type') === 'ordered') fields['start'] = Number(attribute('start'));
        fields['tight'] = attribute('tight') === 'true';
        fields['children'] = blockList(element.children);
        break;
      case 'code_block':
        fields['type'] = 'codeBlock';
        if (attribute('info')) fields['info'] = attribute('info');
        fields['value'] = element.text;
        break;
      case 'html_block': fields['type'] = 'htmlBlock'; fields['value'] = element.text; break;
      case 'table': {
        fields['type'] = 'table';
        const [head, ...body] = element.children;
        if (head?.name !== 'table_header' || body.some((child) => child.name !== 'table_row')) {
          throw new Error('a table without its header row first');
        }
        fields['align'] = head.children.map((cell) => alignments[cell.attributes.get('align') ?? ''] ?? 'none');
        fields['head'] = row(head);
        fields['body'] = body.map(row);
        break;
      }
      default: throw new Error(`unexpected block element ${element.name}`);
    }
    return form;
  }

  const tree = block(root);
  const children = tree['children'] as Comparable[];
  const groups = children.map(() => [] as PlacedBlock<string | undefined>[]);
  regroup(placed.slice(1), children, groups);
  sortTrailingFootnotes(children, groups);
  return { tree, blocks: [placed[0]!, ...groups.flat()] };
}

export function isBlock(node: Comparable): boolean {
  return blockTypes.has(node.type);
}

/** The lines of a source as cmark-gfm counts them, at LF, CR LF or CR, without their line endings. */
export function sourceLines(source: Uint8Array): Uint8Array[] {
  const lines: Uint8Array[] = [];
  let start = 0;
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] !== 0x0a && source[index] !== 0x0d) continue;
    lines.push(source.subarray(start, index));
    if (source[index] === 0x0d && source[index + 1] === 0x0a) index += 1;
    start = index + 1;
  }
  lines.push(source.subarray(start));
  return lines;
}

/**
 * The column (§2.2) after the first `bytes` bytes of a source line: the number of characters they decode to (§2.1),
 * plus 1. A byte order mark at the start of the first line is not part of the text.
 */
function scalarColumn(line: Uint8Array, bytes: number, first: boolean): number {
  const decoded = new TextDecoder('utf-8', { ignoreBOM: !first }).decode(line.subarray(0, bytes));
  return [...decoded].length + 1;
}

/** An oracle's sourcepos as written: lines and byte columns, with an inclusive end. */
export interface Sourcepos {
  readonly startLine: number;
  readonly startColumn: number;
  readonly endLine: number;
  readonly endColumn: number;
}

export function readSourcepos(sourcepos: string): Sourcepos {
  const match = /^(\d+):(\d+)-(\d+):(\d+)$/u.exec(sourcepos);
  if (match === null) throw new Error(`unreadable sourcepos ${sourcepos}`);
  const [startLine, startColumn, endLine, endColumn] = match.slice(1).map(Number) as [number, number, number, number];
  return { startLine, startColumn, endLine, endColumn };
}

/**
 * The start and the end of a sourcepos as positions (§2.2), each undefined where it names no place of the source:
 * columns of the text, and an end after the last character. cmark-gfm writes column 0 for the end of an empty line.
 */
export function sourceposPositions({ startLine, startColumn, endLine, endColumn }: Sourcepos,
  lines: readonly Uint8Array[]): { start: Position | undefined; end: Position | undefined } {
  const position = (line: number, bytes: number): Position | undefined => {
    const source = lines[line - 1];
    if (source === undefined || bytes < 0 || bytes > source.length) return undefined;
    return { line, column: scalarColumn(source, bytes, line === 1) };
  };
  return { start: position(startLine, startColumn - 1), end: position(endLine, endColumn) };
}

/**
 * commonmark.js's sourcepos as positions (§2.2), each undefined where it names no place of the source: its columns
 * count UTF-16 code units of the text's `lines`, and its end is inclusive.
 */
export function codeUnitSourceposPositions({ startLine, startColumn, endLine, endColumn }: Sourcepos,
  lines: readonly string[]): { start: Position | undefined; end: Position | undefined } {
  const position = (line: number, units: number): Position | undefined => {
    const text = lines[line - 1];
    if (text === undefined || units < 0 || units > text.length) return undefined;
    return { line, column: [...text.slice(0, units)].length + 1 };
  };
  return { start: position(startLine, startColumn - 1), end: position(endLine, endColumn) };
}
