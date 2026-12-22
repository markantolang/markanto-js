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
 * - The nodes and fields of Markanto's own constructs (spec chapters 3 to 5) keep their place in the reader's form; the
 *   XML has none, so an input that reads with one differs from the oracles. For an input that differs by §5.1 alone,
 *   `withImageBlocks` makes that difference in the oracle's form.
 *
 * Ranges are not compared with the oracles' sourcepos: test/spec/range-properties.test.ts checks what spec §7.3
 * makes checkable without a second reader.
 */

import type { Block, Document, ImageBlock, Inline, Node, ResourceBlock, TableRow } from '../../src/ast.ts';
import type { Annotations } from '../../src/index.ts';
import { footnoteBinding } from './footnote-binding.ts';
import type { XmlElement } from './oracle-xml.ts';

export interface Comparable {
  readonly type: string;
  readonly [field: string]: unknown;
}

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

/** Sort the trailing footnote definitions by their form, so that their order does not count. */
function sortTrailingFootnotes(children: Comparable[]): void {
  const first = children.findIndex((child) => child.type === 'footnoteDefinition' && child['trailing'] === true);
  if (first < 0) return;
  const tail = children.slice(first).map((node) => ({ node, key: JSON.stringify(node) }));
  tail.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  tail.forEach((entry, index) => { children[first + index] = entry.node; });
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

export function readerForm(document: Document, annotations: Annotations, options: ReaderOptions): Comparable {
  const { binding, used } = footnoteBinding(document, annotations);
  const url = (value: string) => (options.encodeUrls ? commonmarkJsEncode(value) : value);
  const trailing: Comparable[] = [];

  function inlines(nodes: readonly Inline[]): Comparable[] {
    return mergeTexts(nodes.map(inline));
  }

  /** The fields that an image block or a resource block shares, without its `reference`. */
  function targetFields(node: ImageBlock | ResourceBlock): Record<string, unknown> {
    return {
      url: url(node.url),
      ...(node.title ? { title: node.title } : {}),
      ...(node.attrs === undefined ? {} : { attrs: node.attrs }),
      ...(node.caption === undefined ? {} : { caption: inlines(node.caption) }),
    };
  }

  function inline(node: Inline): Comparable {
    switch (node.type) {
      case 'emphasis': case 'strong': case 'strikethrough': case 'mark': case 'insert':
        return { type: node.type, children: inlines(node.children) };
      case 'metadataSpan':
        return { ...node, children: inlines(node.children) };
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

  /** The comparable children of a block list, without definitions and with the trailing footnote definitions. */
  function blockList(nodes: readonly (Block | Node)[]): Comparable[] {
    const children: Comparable[] = [];
    for (const child of nodes) {
      if (child.type === 'definition') continue;
      const form = block(child);
      if (child.type === 'footnoteDefinition' && binding.has(child) && used.has(child)) {
        trailing.push({ ...form, trailing: true });
      } else {
        children.push(form);
      }
    }
    return children;
  }

  function row(node: TableRow): Comparable {
    return { type: 'tableRow', children: node.children.map((cell) => ({ type: 'tableCell', children: inlines(cell.children) })) };
  }

  function block(node: Block | Node): Comparable {
    const fields: Record<string, unknown> = { type: node.type };
    switch (node.type) {
      case 'paragraph': fields['children'] = inlines(node.children); break;
      case 'heading': fields['level'] = node.level; fields['children'] = inlines(node.children); break;
      case 'thematicBreak': break;
      case 'document': case 'blockQuote': case 'listItem': case 'footnoteDefinition': case 'definitionDetails':
        if (node.type === 'listItem' && node.checked !== undefined) fields['checked'] = node.checked;
        if (node.type === 'blockQuote' && node.attribution !== undefined) {
          fields['attribution'] = inlines(node.attribution);
        }
        fields['children'] = blockList(node.children);
        break;
      case 'container':
        fields['form'] = node.form;
        if (node.containerType !== undefined) fields['containerType'] = node.containerType;
        if (node.title !== undefined) fields['title'] = node.title;
        if (node.attrs !== undefined) fields['attrs'] = node.attrs;
        fields['children'] = blockList(node.children);
        break;
      case 'definitionList': fields['children'] = blockList(node.children); break;
      case 'definitionItem':
        fields['tight'] = node.tight;
        fields['term'] = inlines(node.term);
        fields['children'] = blockList(node.children);
        break;
      case 'mathBlock':
        if (node.info !== undefined) fields['info'] = node.info;
        fields['value'] = node.value;
        break;
      case 'imageBlock': Object.assign(fields, targetFields(node), { alt: inlines(node.alt) }); break;
      case 'videoBlock': case 'audioBlock': case 'embedBlock': case 'downloadBlock':
        Object.assign(fields, targetFields(node), { label: inlines(node.label) });
        break;
      case 'list':
        fields['ordered'] = node.ordered;
        if (node.start !== undefined) fields['start'] = node.start;
        fields['tight'] = node.tight;
        fields['children'] = blockList(node.children);
        break;
      case 'codeBlock':
        if (node.info !== undefined) fields['info'] = node.info;
        fields['value'] = node.value;
        break;
      case 'htmlBlock': fields['value'] = node.value; break;
      case 'table':
        fields['align'] = node.align;
        fields['head'] = row(node.head);
        fields['body'] = node.body.map(row);
        break;
      default: throw new Error(`unexpected block ${node.type}`);
    }
    if ('id' in node && node.id !== undefined) fields['id'] = node.id;
    return fields as Comparable;
  }

  const tree = block(document);
  const children = tree['children'] as Comparable[];
  for (const definition of trailing) children.push(definition);
  sortTrailingFootnotes(children);
  return tree;
}

// --- an oracle's XML ---

const alignments: Record<string, string> = { left: 'left', center: 'center', right: 'right' };

export function oracleForm(root: XmlElement): Comparable {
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
    return { type: 'tableRow', children: element.children.map((cell) => {
      if (cell.name !== 'table_cell') throw new Error(`unexpected ${cell.name} in a table row`);
      return { type: 'tableCell', children: inlines(cell.children) };
    }) };
  }

  function block(element: XmlElement): Comparable {
    const fields: Record<string, unknown> = {};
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
    return fields as Comparable;
  }

  const tree = block(root);
  sortTrailingFootnotes(tree['children'] as Comparable[]);
  return tree;
}

/** An oracle's form with each paragraph that holds one image alone as an `imageBlock` (spec §5.1 steps 1 and 4). */
export function withImageBlocks(node: Comparable): Comparable {
  const children = node['children'] as Comparable[] | undefined;
  if (children === undefined) return node;
  if (node.type !== 'paragraph') return { ...node, children: children.map(withImageBlocks) };
  return children.length === 1 && children[0]!.type === 'image' ? { ...children[0], type: 'imageBlock' } : node;
}
