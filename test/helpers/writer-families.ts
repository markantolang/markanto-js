import type { Document, DocumentBlock, GridRow, Inline, InlineWithoutBreak, NonEmptyArray, Paragraph, TableRow } from '../../src/ast.ts';
import { deeplyNestedList, doc, heading, listItem, paragraph, quoteBlock, quoteRegion, text, unorderedList } from './ast-builders.ts';

const wide = [64, 128, 256];
const deep = [32, 64, 128];

// All family sizes are positive, including the number of rows in a Grid.
function repeat<T>(size: number, entry: (index: number) => T): NonEmptyArray<T> {
  if (size < 1) throw new RangeError('a work family needs at least one entry');
  return Array.from({ length: size }, (_, i) => entry(i)) as NonEmptyArray<T>;
}

const plain = (value: string): Paragraph => paragraph([text(value)]);
const code = (value: string): InlineWithoutBreak => ({ type: 'inlineCode', value });

function nestedInline(size: number, wrap: (inner: Inline, level: number) => Inline): Document {
  let inner: Inline = code('x');
  for (let level = size; level > 0; level--) inner = wrap(inner, level);
  return doc([paragraph([text('p '), inner])]);
}

function tableRow(...cells: InlineWithoutBreak[]): TableRow {
  return { type: 'tableRow', cells: cells.map(node => ({ type: 'tableCell', children: [node] })) };
}

function table(size: number, first: string, second: string): Document {
  return doc([{ type: 'table', alignments: ['default', 'left', 'right'], head: tableRow(text('a'), text('b'), text('c')),
    body: repeat(size, () => tableRow(text(first), text(second), code('a|b'))) }]);
}

export function staircase(depth: number): Document {
  return doc([quoteRegion(repeat(depth, i => quoteBlock(i + 1, plain('x'))))]);
}

interface Family { name: string; sizes: readonly number[]; tree: (size: number) => Document }
const starts = ['- x', '# x', '> x', '1. x', '| a |', '---', ':::', '___'];
const spans = ['em', 'deletion', 'strong', 'mark', 'insert'] as const;

const cutSizes = [250, 500, 1000, 2000, 4000];
const cutText = (n: number) => text('[a]('.repeat(n) + 'z');
export const cutFamilies: Family[] = [
  { name: 'cut destination before a hard break', sizes: cutSizes, tree: n =>
    doc([paragraph([cutText(n), { type: 'hardBreak' }, text('z')])]) },
  { name: 'cut destination in a caption', sizes: cutSizes, tree: n =>
    doc([{ type: 'imageBlock', src: 'u', alt: [text('l')], caption: [cutText(n)] }]) },
  { name: 'cut destination in metadata', sizes: cutSizes, tree: n =>
    doc([paragraph([text('p '), { type: 'metadataSpan', attrs: { lang: 'en' }, children: [cutText(n)] }])]) },
  { name: 'cut destination in emphasis on a hard-break line', sizes: cutSizes, tree: n =>
    doc([paragraph([text('p'), { type: 'em', children: [cutText(n)] }, { type: 'hardBreak' }, text('z')])]) },
];

function nestedDelimiters(depth: number, shareOpeners: boolean): Document {
  const delimiters = [['mark', '='], ['deletion', '~'], ['obsolete', '-'], ['strong', '*'], ['em', '*']] as const;
  let inner: Inline = text('x');
  for (let i = 0; i < depth; i++) {
    const [type, character] = delimiters[i % delimiters.length]!;
    const before = shareOpeners ? character + 'a ' : 'a ';
    inner = { type, children: i === 0 ? [inner] : [text(before), inner, text(' b')] };
  }
  return doc([paragraph([text('a '), inner, text(' b')])]);
}

export const families: Family[] = [
  { name: 'literal URL schemes sharing one bracket stop', sizes: wide, tree: n =>
    doc([plain('[ ' + 'https://x/'.repeat(n) + ']')]) },
  { name: 'character references before paired delimiters of Text', sizes: wide, tree: n =>
    doc([paragraph(repeat<Inline[]>(n, () => [{ type: 'mark', children: [text('x')] }, text('y**a**')]).flat())]) },
  { name: 'scripts holding brackets in a candidate', sizes: wide, tree: n => doc([paragraph([
    text('[a '), ...repeat<Inline[]>(n, () => [{ type: 'sup', value: 'a[b' }, text(' '), { type: 'sub', value: 'c[d' }, text(' ')]).flat(),
    { type: 'inlineCode', value: 'z' }, text('](u)'),
  ])]) },
  { name: 'labels beside scripts', sizes: wide, tree: n => doc([paragraph(repeat<Inline[]>(n, () => [
    { type: 'link', href: 'u', children: [text('x^2')] }, { type: 'sup', value: 'a' }, text(' '),
    { type: 'link', href: 'v', children: [text('~b')] }, { type: 'sub', value: 'c' },
  ]).flat())]) },
  ...(['sup', 'sub', 'inlineCode', 'inlineMath', 'metadataSpan', 'inlineImage', 'escape', 'entity', 'tag',
    'autolink', 'email', 'footnoteReference', 'link', 'bare URL', 'cut superscript'] as const).map(kind => ({
    name: kind + ' in a label candidate', sizes: wide, tree(n: number) {
      const nodes: Inline[] = [text(kind === 'footnoteReference' ? '[a' : '[a ')];
      for (let i = 0; i < n; i++) {
        let separator = ' [';
        switch (kind) {
          case 'metadataSpan': nodes.push({ type: kind, attrs: { dataAttrs: { x: 'a ] b' } }, children: [text('m')] }); break;
          case 'inlineImage': nodes.push({ type: kind, alt: [text('x')], src: 'u]', title: ']' }); break;
          case 'email': nodes.push({ type: 'autolink', kind: 'email', value: 'a@b.co' }); break;
          case 'autolink': nodes.push({ type: kind, kind: 'url', value: 'http://x/]' }); break;
          case 'footnoteReference': nodes.push({ type: kind, identifier: 'n' }); break;
          case 'link': nodes.push({ type: kind, href: 'u]', children: [text('x')] }); break;
          case 'tag': nodes.push({ type: 'strong', children: [text(']')] }); break;
          case 'cut superscript':
            nodes.push({ type: 'metadataSpan', attrs: { lang: 'en' }, children: [text('^a')] });
            separator = '^ [';
            break;
          case 'bare URL': separator = ' [ http://x/]'; break;
          case 'escape': separator = ' \\] ['; break;
          case 'entity': separator = ' &rbrack; ['; break;
          default: nodes.push({ type: kind, value: '[]' });
        }
        const last = nodes.at(-1)!;
        if (last.type === 'text') last.value += separator;
        else nodes.push(text(separator));
      }
      return doc([paragraph(nodes)], kind === 'footnoteReference' ? [{ type: 'footnoteDefinition', identifier: 'n', children: [text('d')] }] : []);
    },
  })),
  { name: 'rising backtick runs inside label code', sizes: [16, 32, 64], tree(n) {
    const value = Array.from({ length: n }, (_, i) => '`'.repeat(i + 1) + '[]').join('');
    return doc([paragraph([{ type: 'link', href: 'u', children: [code(value)] }])]);
  } },
  ...cutFamilies,
  { name: 'text beside deeply nested delimiters', sizes: [1000, 4000, 8000], tree: n => nestedDelimiters(n, false) },
  { name: 'text sharing deeply nested openers', sizes: [1000, 4000, 8000], tree: n => nestedDelimiters(n, true) },
  { name: 'bare URLs without blanks', sizes: wide, tree: n => doc([plain('http://a.'.repeat(n))]) },
  { name: 'one delimiter character', sizes: [25_000, 50_000, 100_000], tree: n => doc([plain('x ' + '+'.repeat(n) + 'y')]) },
  { name: 'long autolink before text', sizes: wide, tree: n => doc([paragraph([
    { type: 'autolink', kind: 'url', value: 'http://x/' + 'abc'.repeat(n) }, text('!'),
  ])]) },
  { name: 'label with many brackets', sizes: wide, tree: n => doc([paragraph([
    { type: 'link', href: 'u', children: [text('[x]'.repeat(n))] },
  ])]) },
  { name: 'one run shared with many delimiters', sizes: wide, tree: n => doc([paragraph(repeat(n, () =>
    ({ type: 'insert', children: [text('+')] })))]) },
  { name: 'text that needs escapes', sizes: wide, tree: n => doc([plain('*a [b](c) `d <i> &amp; '.repeat(n).trimEnd())]) },
  { name: 'paragraph lines that start like blocks', sizes: wide, tree(n) {
    const lines = repeat<Inline[]>(n, i => [text(starts[i % starts.length]!), { type: 'softBreak' }]);
    return doc([paragraph([...lines.flat(), text('end')])]);
  } },
  { name: 'sibling emphasis', sizes: wide, tree(n) {
    const siblings = repeat<Inline[]>(n, i => [{ type: i % 2 ? 'em' : 'strong', children: [text('x')] }, text(' *y_ ')]);
    return doc([paragraph([...siblings.flat(), code('z')])]);
  } },
  { name: 'nested spans of five kinds', sizes: deep, tree: n =>
    nestedInline(n, (inner, i) => ({ type: spans[i % spans.length]!, children: [inner, text(' y')] })) },
  { name: 'nested image alts', sizes: deep, tree: n => nestedInline(n, inner => ({ type: 'inlineImage', src: 'u', alt: [inner, text(' y')] })) },
  { name: 'nested metadata spans and emphasis with tags in text', sizes: deep, tree: n => nestedInline(n, (inner, i) => i % 2
    ? { type: 'metadataSpan', attrs: { lang: 'en' }, children: [text('</m> <m lang=en> '), inner] }
    : { type: 'deletion', children: [inner, text(' </i>')] }) },
  { name: 'table rows', sizes: wide, tree: n => table(n, '[x](u)', 'y | z') },
  { name: 'table rows with a link across two cells', sizes: wide, tree: n => table(n, '[x', 'y](u) | z') },
  { name: 'one wide table row with links across cells', sizes: wide, tree: n => doc([{
    type: 'table', alignments: repeat(n, () => 'default'), head: tableRow(...repeat(n, i => text(i % 2 ? '](u)' : '['))), body: [],
  }]) },
  { name: 'flat list', sizes: wide, tree: n => doc([unorderedList(repeat(n, () => listItem([plain('[ ] - a | b')])))]) },
  { name: 'tight nested lists with table-like lines', sizes: wide, tree(n) {
    const items = repeat(n, () => {
      const nested = unorderedList([listItem([plain('| - |')])]);
      return listItem([plain('a | b'), nested]);
    });
    return doc([unorderedList(items)]);
  } },
  { name: 'nested lists', sizes: deep, tree: n => doc([deeplyNestedList(n)]) },
  { name: 'quote blocks on three levels', sizes: wide, tree: n => doc([quoteRegion(repeat(n, i => quoteBlock(i % 3 + 1, plain('> x'))))]) },
  { name: 'quote staircase', sizes: deep, tree: staircase },
  { name: 'footnotes', sizes: wide, tree: n => doc([
    paragraph([text('p'), ...repeat<Inline>(n, i => ({ type: 'footnoteReference', identifier: 'n' + i }))]),
  ], repeat(n, i => ({ type: 'footnoteDefinition', identifier: 'n' + i, children: [text('*d [e]')] }))) },
  { name: 'grid cells', sizes: wide, tree(n) {
    const rows = repeat<GridRow>(n / 4, () => ({ type: 'gridRow', cells: repeat(4,
      i => ({ type: 'gridCell', column: i + 1, children: [plain('^')] })) }));
    return doc([{ type: 'container', form: 'fenced', containerType: null, title: null, children: [{ type: 'grid', columns: 4, rows }] }]);
  } },
  { name: 'code lines in a quote in a list', sizes: wide, tree(n) {
    const value = repeat(n, i => '`'.repeat(i % 5 + 1) + ' x').join('\n');
    return doc([unorderedList([listItem([plain('i'), quoteRegion([quoteBlock(1, { type: 'codeBlock', value })])])])]);
  } },
  { name: 'headings with suffix-like text', sizes: wide, tree: n => doc(repeat(n, () => heading(2, [text('x {#a} #')]))) },
  { name: 'resources with captions', sizes: wide, tree: n => doc(repeat<DocumentBlock>(n, () =>
    ({ type: 'videoBlock', src: 'u', label: [text('a ] b')], caption: [text('*c*')] }))) },
  { name: 'lined container with fenced children', sizes: wide, tree: n => doc([{
    type: 'container', form: 'lined', containerType: 'Note', title: 't', children: repeat(n, i => i % 2 ? plain('___')
      : { type: 'container', form: 'fenced', containerType: null, title: null, children: [plain(':::')] }),
  }]) },
];
