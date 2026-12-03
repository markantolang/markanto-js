import type { Document, FootnoteDefinition, Inline, InlineWithoutBreak, NonEmptyArray, TableRow } from '../../src/ast.ts';
import { mulberry32 } from './generate-ast.ts';

/**
 * Halves of inline tokens. Joined at random they make text in which nearly every character can begin something, and
 * in which an escape at one place changes what begins at another: the text a writer has to ask the reader about.
 */
export const inlinePieces = ['a', 'b c', ' ', '[', ']', '](u)', '![', '](', '(u)', '<http://x', 'y>', 'http://x', 'https://y.z', '`', '``',
  '$`', '`$', '<m lang=en>', '</m>', '<m', 'lang=en>', '<i>', '</i>', '<b>', '</b>', '[^n', '[^n]', '&', 'amp;', '&amp;', '&#97;', '*',
  '**', '_', '__', '___', '--', '---', '-', '~', '~~', '^', 'x^', '+', '++', '=', '==', '<', '>', '!', '|', 'a|b', '\\', '\\\\', '#', '{#x}',
  'é', '.', ':', '"', "'"] as const;

type Random = () => number;
const pick = <T>(random: Random, items: readonly T[]): T => items[Math.floor(random() * items.length)]!;

/** One to `most` pieces as one string, without whitespace at its edges. */
export function hostileLine(random: Random, most: number): string {
  for (;;) {
    const value = Array.from({ length: 1 + Math.floor(random() * most) }, () => pick(random, inlinePieces)).join('');
    if (value.length > 0 && value === value.trim()) return value;
  }
}

const spans = ['em', 'strong', 'deletion', 'obsolete', 'insert', 'mark'] as const;
const tokens: readonly InlineWithoutBreak[] = [
  { type: 'inlineCode', value: 'c' }, { type: 'inlineCode', value: '](u)' }, { type: 'inlineCode', value: '`' },
  { type: 'inlineMath', value: 'x' }, { type: 'sup', value: 's' }, { type: 'sub', value: 's' },
  ...(['sup', 'sub', 'inlineCode'] as const).flatMap(type => ['`', '$', '<', ']'].map(value => ({ type, value }))),
  ...['x', 'x/`', 'x/$', 'x/]', 'x/<'].map(path => ({ type: 'autolink' as const, kind: 'url' as const, value: 'http://' + path })), { type: 'footnoteReference', identifier: 'n' },
];

/** One to three inline nodes: hostile Text between tokens, spans, links, images and metadata spans, nested twice at most. */
export function hostileInline(random: Random, depth = 0, inLabel = false): InlineWithoutBreak[] {
  const nodes: InlineWithoutBreak[] = [];
  const kinds = depth >= 2 ? ['text', 'text', 'token'] as const : ['text', 'text', 'text', 'token', 'span', 'span', 'link', 'image', 'metadata'] as const;
  for (let i = 1 + Math.floor(random() * 3); i > 0; i -= 1) {
    const kind = pick(random, kinds);
    const last = nodes.at(-1);
    const children = (label: boolean) => hostileInline(random, depth + 1, label) as NonEmptyArray<InlineWithoutBreak>;
    if (kind === 'token') {
      const token = pick(random, tokens);
      if (inLabel && (token.type === 'autolink' || token.type === 'footnoteReference') || last?.type === 'inlineCode' && token.type === 'inlineCode') continue;
      nodes.push({ ...token });
    } else if (kind === 'span') nodes.push({ type: pick(random, spans), children: children(inLabel) });
    else if (kind === 'link' && !inLabel) nodes.push({ type: 'link', href: 'u', children: children(true) });
    else if (kind === 'image') nodes.push({ type: 'inlineImage', src: 'u', alt: children(true) });
    else if (kind === 'metadata') nodes.push({ type: 'metadataSpan', attrs: { dataAttrs: { x: pick(random, ['en', '`', '$', '<', ']']) } }, children: children(inLabel) });
    else if (last?.type === 'text') last.value += hostileLine(random, 2);
    else nodes.push({ type: 'text', value: hostileLine(random, 3) });
  }
  return nodes.length > 0 ? nodes : [{ type: 'text', value: hostileLine(random, 3) }];
}

function usesNote(nodes: readonly Inline[]): boolean {
  return nodes.some(node => node.type === 'footnoteReference' || 'children' in node && usesNote(node.children) || node.type === 'inlineImage' && usesNote(node.alt));
}

/** A document that owns `content` in one of the places that own inline content. */
export function ownerOf(random: Random, content: InlineWithoutBreak[]): Document {
  const children = content as NonEmptyArray<InlineWithoutBreak>;
  const footnotes: FootnoteDefinition[] = usesNote(content) ? [{ type: 'footnoteDefinition', identifier: 'n', children: [{ type: 'text', value: 'd' }] }] : [];
  const row = (cells: InlineWithoutBreak[][]): TableRow => ({ type: 'tableRow', cells: cells.map(cell => ({ type: 'tableCell', children: cell })) });
  const paragraph = { type: 'paragraph', children } as const;
  switch (pick(random, ['paragraph', 'paragraph', 'lines', 'heading', 'cell', 'item', 'quote'] as const)) {
    case 'paragraph': return { type: 'document', children: [paragraph], footnotes };
    case 'lines': return { type: 'document', footnotes, children: [{ type: 'paragraph',
      children: [{ type: 'text', value: 'p' }, { type: pick(random, ['softBreak', 'hardBreak'] as const) }, ...children] }] };
    case 'heading': return { type: 'document', children: [{ type: 'heading', level: 2, children }], footnotes };
    case 'cell': return { type: 'document', footnotes, children: [{ type: 'table', alignments: ['default', 'default'],
      head: row([[{ type: 'text', value: 'h' }], [{ type: 'text', value: 'k' }]]), body: [row([content, [{ type: 'text', value: 'z' }]])] }] };
    case 'item': return { type: 'document', footnotes, children: [{ type: 'list', kind: 'unordered', items: [{ type: 'listItem', children: [paragraph] }] }] };
    case 'quote': return { type: 'document', footnotes, children: [{ type: 'quoteRegion', children: [{ level: 1, block: paragraph }] }] };
  }
}

/** Trees whose Text is hostile, in every place that owns inline content: one Text alone, or Text between structure. */
export function* hostileRuns(count: number, seed: number, structured: boolean): Generator<Document> {
  const random = mulberry32(seed);
  for (let i = 0; i < count; i += 1) {
    yield ownerOf(random, structured ? hostileInline(random) : [{ type: 'text', value: hostileLine(random, 5) }]);
  }
}

/** Exercise both sides of block boundaries with independently generated contents. */
export function* hostileUnits(count: number, seed: number, structured: boolean): Generator<Document> {
  const random = mulberry32(seed);
  const inline = (label = false): NonEmptyArray<InlineWithoutBreak> => structured
    ? hostileInline(random, 0, label) as NonEmptyArray<InlineWithoutBreak>
    : [{ type: 'text', value: hostileLine(random, 5) }];
  const attrs = () => ({ dataAttrs: { key: pick(random, ['<i>', '</m>', '<m lang=en>', 'a | b']) } });
  for (let i = 0; i < count; i += 1) {
    const children = inline();
    const paragraph = { type: 'paragraph', children } as const;
    const tree: Document = { type: 'document', children: [], footnotes: [] };
    const sequences: Inline[][] = [];
    const kind = i % 15;
    if (kind !== 14) sequences.push(children);
    switch (kind) {
      case 0: {
        const label = inline(true);
        tree.children.push({ type: 'downloadBlock', href: 'u', label, attrs: attrs(), caption: children });
        break;
      }
      case 1: {
        const alt = inline(true);
        tree.children.push({ type: 'imageBlock', src: 'u', alt, attrs: attrs(), caption: children });
        break;
      }
      case 2: {
        const cells = [children, inline(), inline()];
        sequences.push(...cells.slice(1));
        tree.children.push({ type: 'table', alignments: ['default', 'right', 'left'], body: [],
          head: { type: 'tableRow', cells: cells.map(content => ({ type: 'tableCell', children: content })) } });
        break;
      }
      case 3: tree.children.push({ type: 'container', form: 'fenced', containerType: null, title: null,
        children: [{ type: 'grid', columns: 2, rows: [{ type: 'gridRow', cells: [
          { type: 'gridCell', column: 1, children: [paragraph] },
          { type: 'gridCell', column: 2, children: [{ type: 'paragraph', children: [{ type: 'text', value: 'x' }] }] },
        ] }] }] }); break;
      case 4: tree.children.push({ type: 'container', form: 'lined', containerType: 'Note', title: null, children: [paragraph] }); break;
      case 5: tree.children.push({ type: 'paragraph', children: [
        { type: 'text', value: '___' }, { type: 'em', children: [{ type: 'strong', children }] }, { type: 'text', value: '__' },
      ] }); break;
      case 6: tree.children.push({ type: 'paragraph', children: [{ type: 'metadataSpan', attrs: attrs(), children }] }); break;
      case 7: case 8: {
        const label = inline(true);
        const resource: Inline = kind === 7 ? { type: 'link', download: true, attrs: attrs(), href: 'u', children: label }
          : { type: 'inlineImage', attrs: attrs(), src: 'u', alt: label };
        tree.children.push({ type: 'paragraph', children: [{ type: 'text', value: 'p ' }, resource, ...children] });
        break;
      }
      case 9:
        tree.children.push({ type: 'quoteRegion', children: [{ level: 1, block: { type: 'paragraph', children: [{ type: 'text', value: 'q' }] } }],
          attribution: children });
        break;
      case 10:
        tree.footnotes.push({ type: 'footnoteDefinition', identifier: 'd', children: inline(true) as FootnoteDefinition['children'] });
        tree.children.push({ type: 'paragraph', children: [...children, { type: 'footnoteReference', identifier: 'd' }] });
        break;
      case 11: case 12: case 13: {
        const label = inline(true);
        const title = pick(random, ['a "title"', 'a\\b', '&amp;']);
        const target = pick(random, ['a<b', 'a\\z', 'a b>']);
        const common = { title, label, caption: children };
        if (kind === 13) tree.children.push({ type: 'embedBlock', target, ...common });
        else tree.children.push({ type: kind === 11 ? 'videoBlock' : 'audioBlock', src: target, ...common });
        break;
      }
      case 14:
        tree.children.push({ type: 'paragraph', children: [
          { type: 'text', value: '| ' + hostileLine(random, 3) + ' |' }, { type: 'softBreak' }, { type: 'text', value: '| --- |' },
        ] });
        break;
    }
    if (sequences.some(usesNote)) tree.footnotes.unshift({ type: 'footnoteDefinition', identifier: 'n', children: [{ type: 'text', value: 'd' }] });
    yield tree;
  }
}
