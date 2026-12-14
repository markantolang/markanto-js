import type { Document, DocumentBlock, FootnoteDefinition, Inline, InlineWithoutBreak, List, NonEmptyArray, Paragraph, QuoteRegion } from '../../src/ast.ts';
import { doc, listItem, paragraph, quoteBlock, quoteRegion, text, unorderedList } from './ast-builders.ts';
import { allowsSoftBreak } from '../../src/parser/inline/scanner.ts';
import { hostileText } from './generate-ast.ts';

const payloads = [...hostileText, '', ' x', 'x ', '</m>', '<m lang=en>', '<b>', '</i>', '___', ':::', '-->',
  'éhttp://x', '---', '}', ' {#a', '`', '$', ']', '<', '{#x}', 'a {#b {#c}', 'x #', '_b', '[', '](u)', '^', '**', '__', '$`', '\n', '\r', '\\|', 'a " b', '&amp;'];

/** Payloads can occupy every free string field, including attribute names and values. */
export function hostileTree(random: () => number): Document {
  const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)]!;
  const value = (usual: string) => random() < 0.5 ? usual : pick(payloads);
  const optional = () => random() < 0.4;
  const id = () => optional() ? { id: value('i') } : {};
  const title = () => optional() ? { title: value('t') } : {};
  const attrs = () => ({
    ...(optional() && { lang: value('en') }),
    dataAttrs: { [value('key')]: value('v') },
  });
  const imageAttrs = () => ({ ...attrs(), ...(optional() && { group: value('g') }) });
  const mediaAttrs = () => ({ ...imageAttrs(), ...(optional() && { preview: value('p') }) });

  function inline(depth: number): InlineWithoutBreak {
    if (depth === 0) return text(value('x'));
    const kind = pick(['text', 'text', 'em', 'strong', 'mark', 'insert', 'deletion', 'obsolete', 'link',
      'inlineImage', 'autolink', 'inlineCode', 'inlineMath', 'sub', 'sup', 'metadataSpan', 'footnoteReference'] as const);
    const children = (): NonEmptyArray<Inline> => {
      const first = inline(depth - 1);
      return allowsSoftBreak(kind) && optional() ? [first, { type: 'softBreak' }, inline(depth - 1)] : [first];
    };
    switch (kind) {
      case 'em': case 'strong': case 'mark': case 'insert': case 'deletion': case 'obsolete':
        return { type: kind, children: children() };
      case 'link': return { type: kind, children: children(), href: value('u'), ...title(),
        ...(optional() && { download: true, attrs: attrs() }) };
      case 'inlineImage': return { type: kind, alt: children(), src: value('u'), ...title(), ...(optional() && { attrs: imageAttrs() }) };
      case 'autolink': return { type: kind, kind: 'url', value: value('http://x') };
      case 'metadataSpan': return { type: kind, attrs: attrs(), children: children() };
      case 'footnoteReference': return { type: kind, identifier: value('n') };
      default: return { type: kind, value: value('x') };
    }
  }

  const line = (): NonEmptyArray<InlineWithoutBreak> => {
    const first = inline(3);
    if (!optional()) return [first];
    return [first, inline(2)];
  };
  const para = (): Paragraph => {
    const children: Inline[] = line();
    if (optional()) children.push({ type: pick(['softBreak', 'hardBreak'] as const) }, ...line());
    return paragraph(children);
  };
  const list = (): List => unorderedList([listItem([para()])]);
  const quote = (): QuoteRegion => {
    const first = quoteBlock(1, para());
    const nested = quoteBlock(2, list());
    const children = pick([[first, nested], [nested], [first, quoteBlock(3, para())], [first, nested, quoteBlock(2, list())]]);
    return quoteRegion(children, { ...id(), ...(optional() && { attribution: line() }) });
  };
  const notes: FootnoteDefinition[] = optional() ? [{
    type: 'footnoteDefinition', identifier: value('n'), children: line() as FootnoteDefinition['children'], ...id(),
  }] : [];
  const kind = pick(['paragraph', 'heading', 'rule', 'codeBlock', 'mathBlock', 'commentBlock', 'imageBlock',
    'audioBlock', 'videoBlock', 'embedBlock', 'downloadBlock', 'list', 'joinedLists', 'quote', 'table', 'container', 'grid'] as const);
  const caption = () => optional() ? { caption: line() } : {};
  const row = () => ({ type: 'tableRow' as const, cells: [line(), line()].map(children => ({ type: 'tableCell' as const, children })) });
  let block: DocumentBlock;
  switch (kind) {
    case 'paragraph': block = { ...para(), ...id() }; break;
    case 'heading': block = { type: kind, level: 1, children: line(), ...id() }; break;
    case 'rule': block = { type: 'horizontalRule', ...id() }; break;
    case 'codeBlock': block = { type: kind, value: value('code'), ...(optional() && { lang: value('js') }),
      ...(optional() && { meta: value('title="a.js"') }), ...id() }; break;
    case 'mathBlock': block = { type: kind, value: value('x'), ...id() }; break;
    case 'commentBlock': block = { type: kind, value: value('x') }; break;
    case 'imageBlock': block = { type: kind, alt: line(), src: value('u'), ...title(), ...caption(), ...id(),
      ...(optional() && { attrs: imageAttrs() }) }; break;
    case 'audioBlock': case 'videoBlock': block = { type: kind, label: line(), src: value('u'), ...title(), ...caption(), ...id(),
      ...(optional() && { attrs: mediaAttrs() }) }; break;
    case 'embedBlock': block = { type: kind, label: line(), target: value('u'), ...title(), ...caption(), ...id(),
      ...(optional() && { attrs: mediaAttrs() }) }; break;
    case 'downloadBlock': block = { type: kind, label: line(), href: value('u'), ...title(), ...caption(), ...id(),
      ...(optional() && { attrs: attrs() }) }; break;
    case 'list': block = { ...list(), ...id() }; break;
    case 'joinedLists': return doc([list(), list()], [{ type: 'footnoteDefinition', identifier: value('n'), children: [text('d')] }]);
    case 'quote': block = quote(); break;
    case 'table': block = { type: kind, alignments: ['default', 'right'], head: row(), body: [row()], ...id() }; break;
    case 'container': block = { type: kind, form: pick(['lined', 'fenced']), containerType: value('T'),
      title: optional() ? value('t') : null, children: [para()], ...id() }; break;
    case 'grid': block = { type: 'container', form: 'fenced', containerType: null, title: null, children: [
      { type: 'grid', columns: 2, rows: [{ type: 'gridRow', cells: [
        { type: 'gridCell', column: 1, children: [para()] }, { type: 'gridCell', column: 2, children: [quote()] },
      ] }] },
    ], ...id() }; break;
  }
  return doc([block], notes);
}
