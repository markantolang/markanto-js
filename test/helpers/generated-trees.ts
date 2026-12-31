/**
 * Trees that a program could build: every node type and field of spec §7.1, with strings that are syntax in every string
 * field, from a seeded generator. Many meet the conditions of §7.2 and many do not; some of either have no writing.
 */

import type { Block, DefinitionItem, Document, Inline, ListItem, TableRow } from '../../src/ast.ts';
import { generator } from './generator.ts';

/** Strings that would read as something else where they stand, or as nothing at all. */
const hostileStrings = ['`', '``', '</m>', '<m lang=a>', ':::', '::: a', '{#a}', ' {#a}', '|', '\\', '\\|', '\n', 'a\n', '\r', 'a\r\nb',
  '\ud800', 'a\udc00b', '', ' ', '\t', ' a ', '*', '**', '_', '~~', '==', '++', '^', '$', '$$', '[', ']', '[a]', '](u)', '![', '[^1]:', '#',
  '# a', '-', '- a', '1. a', '>', '---', '===', '___', '-- a', '<div>', '<!--', '-->', '&amp;', '&', '"', "'", '" \'', 'https://a.de', 'www.a.de',
  'a@b.de', '(', ')', '\u0000', '\ufeff', '\u00a0', '字', '[!NOTE]', '[x] a', 'math', '=', 'a}', '\u2028', 'note', '__proto__'];

/** Texts in which the reader finds an e-mail address, alone or together with what stands beside them (spec §4.7). */
const addressTexts = ['c@d.de', '@d.de', 'c@', 'c@d.mailto:', 'xmpp:c@d.de/'];

/** What no field holds, and what some fields do. */
const strayValues: readonly unknown[] = [null, 7, -1, 1.5, Number.NaN, true, 'a', '', [], {}, [null], [[]], { type: 'text' },
  { type: 'text', value: 'a' }, { type: 'paragraph', children: [] }, { type: 'nothing' }, () => 'a', Symbol('a'), 1n, undefined];

/** The next tree of a seeded generator, for as long as it is asked. */
export function* generatedTrees(seed: number): Generator<Document> {
  // The high bits, as the low bits of the generator repeat after a few numbers.
  const random = generator(seed);
  const below = (count: number): number => (random() >>> 12) % count;
  const pick = <T>(choices: readonly T[]): T => choices[below(choices.length)]!;
  /** True once in `count` times. */
  const once = (count: number): boolean => below(count) === 0;
  const several = <T>(least: number, most: number, make: () => T): T[] =>
    Array.from({ length: least + below(most - least + 1) }, make);

  /** One in this many strings is hostile; the trees take turns at it. */
  let calm = 1;
  const string = (...usual: readonly string[]): string => (once(calm) ? pick(hostileStrings) : pick(usual));
  const maybe = <T extends object>(make: () => T): T | object => (once(3) ? make() : {});

  const id = () => maybe(() => ({ id: once(calm * 4) ? pick(hostileStrings) : pick(['a', 'b-1', '_']) }));
  const title = () => maybe(() => ({ title: string('t', 'A title') }));
  const spanAttrs = () => ({ [string('lang', 'group', 'data-a')]: string('fr', 'a b'), ...maybe(() => ({ 'data-b': string('1') })) });
  /** A target, or a reference that mostly has the target of the definition it names. */
  const target = () => (once(3)
    ? {
      url: once(20) ? string('v') : 'u',
      ...(once(20) ? title() : { title: 't' }),
      reference: { kind: pick(['full', 'collapsed', 'shortcut'] as const), label: string('r', 'R') },
    }
    : { url: string('u', '/a b', 'https://a.de'), ...title() });

  const inlineMakers: Readonly<Record<Inline['type'], (depth: number) => Inline>> = {
    text: () => ({ type: 'text', value: string('a', 'word', 'two words', '1.', ...addressTexts) }),
    softBreak: () => ({ type: 'softBreak' }),
    hardBreak: () => ({ type: 'hardBreak' }),
    codeSpan: () => ({ type: 'codeSpan', value: string('x', 'a b') }),
    emphasis: (depth) => ({ type: 'emphasis', children: inlines(depth) }),
    strong: (depth) => ({ type: 'strong', children: inlines(depth) }),
    strikethrough: (depth) => ({ type: 'strikethrough', children: inlines(depth) }),
    mark: (depth) => ({ type: 'mark', children: inlines(depth) }),
    insert: (depth) => ({ type: 'insert', children: inlines(depth) }),
    superscript: () => ({ type: 'superscript', value: string('2') }),
    subscript: () => ({ type: 'subscript', value: string('i') }),
    inlineMath: () => ({ type: 'inlineMath', value: string('x^2') }),
    link: (depth) => (once(4) ? { type: 'link', url: 'mailto:a@b.de', children: [{ type: 'text', value: 'a@b.de' }] }
      : { type: 'link', ...target(), children: inlines(depth) }),
    image: (depth) => ({ type: 'image', ...target(), alt: inlines(depth) }),
    htmlInline: () => ({ type: 'htmlInline', value: string('<b>', '</b>', '<!-- a -->', '<?a?>', '<!A>', '<![CDATA[a]]>') }),
    footnoteReference: () => ({ type: 'footnoteReference', label: string('1', '2') }),
    metadataSpan: (depth) => pick([
      () => ({ type: 'metadataSpan' as const, attrs: spanAttrs(), children: inlines(depth) }),
      () => ({ type: 'metadataSpan' as const, kind: 'download' as const, children: [inlineMakers.link(depth)] }),
      // A caller's tree can hold a kind that its type does not have.
      () => ({ type: 'metadataSpan' as const, ...maybe(() => ({ kind: pick(['video', 'download']) as 'download' })), children: inlines(depth) }),
    ])(),
  };
  const inlineTypes = Object.keys(inlineMakers) as Inline['type'][];
  const inline = (depth: number): Inline => (once(2) ? inlineMakers.text(depth) : inlineMakers[pick(inlineTypes)](depth - 1));
  /** Inlines in which two texts seldom touch. */
  function inlines(depth: number): Inline[] {
    if (depth <= 0) return [inlineMakers.text(depth)];
    return several(once(12) ? 0 : 1, 3, () => inline(depth))
      .filter((node, index, all) => node.type !== 'text' || all[index - 1]?.type !== 'text' || once(12));
  }

  const row = (columns: number): TableRow =>
    ({ type: 'tableRow', children: several(columns, columns, () => ({ type: 'tableCell', children: inlines(1) })) });
  const listItem = (depth: number): ListItem =>
    ({ type: 'listItem', ...maybe(() => ({ checked: once(2) })), children: blocks(depth) });
  const definitionItem = (depth: number): DefinitionItem => ({
    type: 'definitionItem', tight: once(2), ...id(), term: inlines(1),
    children: several(1, 2, () => ({ type: 'definitionDetails', children: blocks(depth) })),
  });
  const resource = <Type extends 'videoBlock' | 'audioBlock' | 'embedBlock' | 'downloadBlock'>(type: Type) => (): Block =>
    ({ type, ...target(), ...maybe(() => ({ attrs: spanAttrs() })), ...id(), label: inlines(1), ...maybe(() => ({ caption: inlines(1) })) });
  const code = () => ({ ...maybe(() => ({ info: string('js') })), ...id(), value: string('x\n', '', 'a\n\n  b\n') });

  const blockMakers: Readonly<Record<Block['type'], (depth: number) => Block>> = {
    paragraph: () => ({ type: 'paragraph', ...id(), children: inlines(3) }),
    heading: () => ({ type: 'heading', level: pick([1, 2, 3, 4, 5, 6] as const), ...id(), children: inlines(2) }),
    thematicBreak: () => ({ type: 'thematicBreak', ...id() }),
    blockQuote: (depth) => ({ type: 'blockQuote', ...id(), ...maybe(() => ({ attribution: inlines(1) })), children: blocks(depth) }),
    list: (depth) => ({
      type: 'list',
      ...(once(2) ? { ordered: true, ...(once(12) ? {} : { start: once(20) ? 1_000_000_000 : pick([0, 1, 7, 999_999_999]) }) } : { ordered: false }),
      tight: once(2), ...id(), children: several(once(12) ? 0 : 1, 2, () => listItem(depth)),
    }),
    codeBlock: () => ({ type: 'codeBlock', ...code() }),
    htmlBlock: () => ({ type: 'htmlBlock', value: string('<div>\n', ' <p>\na\n', '<!-- a -->\n', '<!--\n', '\t<pre>\n\n') }),
    definition: () => (once(2) ? { type: 'definition', label: 'r', url: 'u', title: 't' }
      : { type: 'definition', label: string('s', 's 2'), url: string('u', '/a b'), ...title() }),
    table: () => {
      const align = several(1, 3, () => pick(['none', 'left', 'center', 'right'] as const));
      const columns = once(12) ? 2 : align.length;
      return { type: 'table', align, ...id(), head: row(columns), body: several(0, 2, () => row(align.length)) };
    },
    footnoteDefinition: (depth) => ({ type: 'footnoteDefinition', label: string('1', '2'), ...id(), children: blocks(depth) }),
    container: (depth) => ({
      type: 'container', form: pick(['fenced', 'fenced', 'lined', 'alert'] as const),
      ...(once(6) ? {} : { containerType: string('note', 'tip') }), ...title(),
      ...(once(5) ? { attrs: { [string('a', 'b')]: string('1', 'x y') } } : {}), ...id(), children: blocks(depth),
    }),
    definitionList: (depth) => ({ type: 'definitionList', ...id(), children: several(1, 2, () => definitionItem(depth)) }),
    mathBlock: () => ({ type: 'mathBlock', ...code() }),
    imageBlock: () => ({ type: 'imageBlock', ...target(), ...maybe(() => ({ attrs: spanAttrs() })), ...id(), alt: inlines(1),
      ...maybe(() => ({ caption: inlines(1) })) }),
    videoBlock: resource('videoBlock'),
    audioBlock: resource('audioBlock'),
    embedBlock: resource('embedBlock'),
    downloadBlock: resource('downloadBlock'),
  };
  const blockTypes = Object.keys(blockMakers) as Block['type'][];
  function blocks(depth: number): Block[] {
    if (depth <= 0) return [blockMakers.paragraph(depth)];
    return several(once(8) ? 0 : 1, 3, () => blockMakers[pick(blockTypes)](depth - 1));
  }

  /** Put a stray value at some field, index or new name below `tree`. */
  function disturb(tree: object): void {
    let holder = tree as Record<string, unknown>;
    for (;;) {
      const names = [...Object.keys(holder), ...(Array.isArray(holder) ? [] : ['other'])];
      const name = pick(names.length === 0 ? ['0'] : names);
      const value = holder[name];
      if (typeof value !== 'object' || value === null || once(4)) {
        holder[name] = pick(strayValues);
        return;
      }
      holder = value as Record<string, unknown>;
    }
  }

  for (;;) {
    calm = pick([3, 20, 1000]);
    const document: Document = { type: 'document', children: blocks(1 + below(3)) };
    // A definition for each label that the references take.
    if (!once(4)) {
      document.children.push({ type: 'definition', label: 'r', url: 'u', title: 't' });
      for (const label of ['1', '2']) document.children.push({ type: 'footnoteDefinition', label, children: [blockMakers.paragraph(0)] });
    }
    if (once(8)) disturb(document);
    yield document;
  }
}
