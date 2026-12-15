/**
 * Seeded generator of hand-built semantic ASTs for `validate()`, including
 * line-local spans with breaks, `Text` payloads, emphasis nestings,
 * destinations and sibling arrangements the parser never emits. Shared by
 * `test/unit/property-ast-roundtrip.test.ts` and the `bun run soak` gate.
 *
 * `mulberry32` is re-exported so callers pin one seed.
 */
import type { Document, DocumentBlock, FootnoteDefinition, Inline, List, ListItem, NonEmptyArray, Paragraph, Text } from '../../src/ast.ts';
import { walkBlockScopes } from '../../src/index.ts';

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const hostileText = [
  'plain', 'two words', 'C:\\notepad', 'a & b', 'less < than', 'snake_case', '*', '_', '~', '^',
  '* i', 'm*', '* *', 'a*!b', 'é*a*', 'a*_x_', '-a', '[ ] t', '[x]', '|', 'a |', ': .',
  '](1)', '[k](<(>)', '[k](bad', '\\', '--- {#v}', '--- {#}', '--', '==', '::', '\ufeff',
];

export function generateAst(random: () => number): Document {
  const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)]!;
  const word = () => ({ type: 'text' as const, value: pick(hostileText) });
  type Content = FootnoteDefinition['children'];
  const inlines = (multiline = false): Content => {
    const payload = word();
    const span = pick(['em', 'strong', 'mark', 'insert', 'obsolete', 'deletion'] as const);
    const body = (first: Text): NonEmptyArray<Inline> =>
      multiline && random() < 0.5 ? [first, { type: 'softBreak' }, word()] : [first];
    const atom = pick<Content[number]>([
      { type: 'inlineCode', value: payload.value }, { type: 'inlineMath', value: payload.value },
      { type: 'sup', value: 'up' }, { type: 'sub', value: 'down' },
      { type: 'autolink', kind: 'url', value: 'https://example.org' },
      { type: 'link', href: pick(['', 'a b', 'x(y)', 'a)b']), children: body(word()) },
      { type: 'inlineImage', src: 'image', alt: body(word()) },
      { type: 'metadataSpan', attrs: { lang: 'en' }, children: body(word()) },
      { type: 'em', children: [{ type: 'strong', children: [word()] }] },
    ]);
    return pick<Content>([[payload], [{ type: span, children: body(payload) }],
      [{ type: span, children: [{ type: 'text', value: 'x' }] }, payload],
      [{ type: 'em', children: [word()] }, { type: 'text', value: ' ' }, atom],
      [atom, { type: 'text', value: ' ' }, { type: span, children: body(payload) }]]);
  };
  const para = (): Paragraph => ({ type: 'paragraph', children: inlines(true) });
  const simple = (): List => ({ type: 'list', kind: 'unordered', items: [{ type: 'listItem', children: [para()] }] });
  const p = para();
  const block: DocumentBlock = pick<DocumentBlock>([
    p, { type: 'paragraph', children: [...p.children, { type: pick(['hardBreak', 'softBreak'] as const) }, word()] },
    { type: 'heading', level: pick([1, 2, 3, 4, 5, 6] as const), children: inlines() },
    { type: 'codeBlock', value: word().value }, { type: 'mathBlock', value: word().value },
    { type: 'commentBlock', value: word().value }, { type: 'horizontalRule' },
    { type: 'container', form: 'lined', containerType: 'Note', title: null, children: [p] },
    { type: 'container', form: 'fenced', containerType: null, title: null, children: [p] },
    { type: 'container', form: 'fenced', containerType: null, title: null, children: [
      { type: 'grid', columns: 2, rows: [{ type: 'gridRow', cells: [
        { type: 'gridCell', column: 1, children: [p] }, { type: 'gridCell', column: 2, children: [para()] },
      ] }] },
    ] },
    { type: 'table', alignments: ['default'], head: { type: 'tableRow', cells: [{ type: 'tableCell', children: inlines() }] }, body: [] },
    { type: 'list', kind: pick(['ordered','unordered'] as const), items: [{ type: 'listItem',
      task: pick(['open', 'done'] as const), children: pick<ListItem['children']>([[p, simple()], [p, para(), simple()]]) }] },
    { type: 'list', kind: 'definition', items: [{ type: 'listItem', children: [p] }] },
    { type: 'quoteRegion', children: [{ level: 1, block: p }], attribution: inlines() },
    { type: 'imageBlock', src: 'img', alt: [word()], caption: inlines() },
    { type: 'videoBlock', src: 'video', label: [word()], caption: inlines() },
    { type: 'audioBlock', src: 'audio', label: [word()], caption: inlines() },
    { type: 'embedBlock', target: 'embed', label: [word()], caption: inlines() },
    { type: 'downloadBlock', href: 'file', label: [word()], caption: inlines() },
  ]);
  return { type: 'document', children: [block, { type: 'paragraph', children: [
    { type: 'text', value: 'note' }, { type: 'footnoteReference', identifier: 'n' },
  ] }], footnotes: [{ type: 'footnoteDefinition', identifier: 'n', children: inlines() }] };
}

/** Inline containers with a soft break among their immediate children, at any paragraph depth. */
export function paragraphSpanBreaks(tree: Document): Set<Inline['type']> {
  const kinds = new Set<Inline['type']>();
  function visit(nodes: readonly Inline[]): void {
    for (const node of nodes) {
      const content = node.type === 'inlineImage' ? node.alt : 'children' in node ? node.children : undefined;
      if (content) {
        if (content.some(child => child.type === 'softBreak')) kinds.add(node.type);
        visit(content);
      }
    }
  }
  walkBlockScopes(tree, block => {
    if (block.type === 'paragraph') visit(block.children);
  });
  return kinds;
}

/** A multiline insert or obsolete is the only deliberate refusal in generateAst. */
export function generatedAstStatus(kinds: ReadonlySet<Inline['type']>): 'invalid' | 'ok' {
  return kinds.has('insert') || kinds.has('obsolete') ? 'invalid' : 'ok';
}
