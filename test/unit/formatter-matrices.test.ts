import assert from 'node:assert/strict';
import test from 'node:test';
import type { Document, DocumentBlock, Inline, List, ListItem, Paragraph } from '../../src/ast.ts';
import { format, parse, validate } from '../../src/index.ts';
import { doc, listItem, paragraph, text, unorderedList } from '../helpers/ast-builders.ts';
import { hostileText } from '../helpers/generate-ast.ts';

const note = { type: 'footnoteDefinition', identifier: 'n', children: [text('note')] } as const;

function closure(document: Document): void {
  const f = format(document);
  assert.equal(f.status, 'ok', JSON.stringify(document));
  assert.equal(validate(document).status, 'ok', f.source);
  for (const strict of [false, true]) {
    const parsed = parse(f.source, { strict });
    assert.equal(parsed.status, 'ok', f.source);
    assert.deepEqual(parsed.document, document, f.source);
    assert.deepEqual(format(parsed.document), f);
  }
}

function invalid(document: Document): void {
  for (const result of [validate(document), format(document)]) {
    assert.equal(result.status, 'invalid', JSON.stringify(document));
    assert.ok(result.diagnostics.some(d => d.category === 'semantic' && d.severity === 'error'));
  }
}

const wrappers = ['em', 'strong', 'deletion', 'obsolete', 'mark', 'insert'] as const;
for (const value of hostileText) {
  test(`inline carriers and literal ${JSON.stringify(value)}`, () => {
    const literal = text(value);
    const atoms: Inline[] = [
      ...wrappers.map(type => ({ type, children: [text('a')] as [Inline] })),
      { type: 'em', children: [{ type: 'strong', children: [text('a')] }] },
      { type: 'sup', value: 'a' }, { type: 'sub', value: 'a' }, { type: 'inlineCode', value: 'a' },
      { type: 'inlineMath', value: 'a' }, { type: 'link', href: 'u', children: [text('a')] },
      { type: 'inlineImage', src: 'u', alt: [] }, { type: 'autolink', kind: 'url', value: 'https://example.org' },
      { type: 'metadataSpan', attrs: { lang: 'en' }, children: [text('a')] },
      { type: 'footnoteReference', identifier: 'n' }, { type: 'softBreak' }, { type: 'hardBreak' },
    ];
    for (const type of wrappers) closure(doc([paragraph([{ type, children: [literal] }])]));
    closure(doc([paragraph([{ type: 'em', children: [{ type: 'strong', children: [literal] }] }])]));
    for (const atom of atoms) {
      for (const leading of [false, true]) {
        const nodes = leading ? [literal, atom] : [atom, literal];
        if (atom.type === 'softBreak' || atom.type === 'hardBreak') {
          if (leading) nodes.push(text('b')); else nodes.unshift(text('a'));
        }
        // A paired delimiter beside a word character or a hyphen flanks only through an escape or a character
        // reference: the writer spells its neighbour so.
        closure(doc([paragraph(nodes)], atom.type === 'footnoteReference' ? [{ ...note, children: [text('note')] }] : []));
      }
    }
  });
}

function slots(p: Paragraph): DocumentBlock[][] {
  const sub = unorderedList([listItem([paragraph([text('|')])])]);
  const blocks: DocumentBlock[][] = [[p], [paragraph([text('before')]), p],
    [{ type: 'quoteRegion', children: [{ level: 1, block: p }] }],
    [{ type: 'container', form: 'lined', containerType: null, title: null, children: [p] }],
    [{ type: 'container', form: 'fenced', containerType: null, title: null, children: [p] }],
    [{ type: 'container', form: 'fenced', containerType: null, title: null, children: [
      { type: 'grid', columns: 2, rows: [{ type: 'gridRow', cells: [
        { type: 'gridCell', column: 1, children: [p] }, { type: 'gridCell', column: 2, children: [paragraph([text('b')])] },
      ] }] },
    ] }]];
  for (const kind of ['ordered', 'unordered', 'definition'] as const) {
    for (const task of (kind === 'definition' ? [undefined] : [undefined, 'done', 'open']) as ListItem['task'][]) {
      for (const nested of [false, true]) {
        const item = listItem(nested ? [p, sub] : [p], task ? { task } : {});
        blocks.push([{ type: 'list', kind, items: [item] }]);
      }
    }
  }
  return blocks;
}

for (const value of hostileText) {
  test(`paragraph line slots for ${JSON.stringify(value)}`, () => {
    for (const pos of [0, 1, 2]) {
      const nodes: Inline[] = [];
      for (let i = 0; i < 3; i += 1) {
        if (i) nodes.push({ type: 'softBreak' });
        nodes.push(text(i === pos ? value : 'a'));
      }
      for (const blocks of slots(paragraph(nodes))) closure(doc(blocks));
    }
  });
}

test('unrepresentable carriers report semantic errors in both APIs', () => {
  const p = paragraph([text('a')]);
  const list: List = unorderedList([listItem([p])]);
  invalid(doc([list, list]));
  for (const carrier of [{ type: 'inlineImage', src: 'u', alt: [] },
    { type: 'link', download: true, href: 'u', children: [text('x')] }] satisfies Inline[]) {
    invalid(doc([paragraph([text('a'), { type: 'softBreak' }, carrier])]));
  }
  for (const label of ['x', 'X', ' ']) {
    invalid(doc([unorderedList([listItem([paragraph([{ type: 'link', href: 'u', children: [text(label)] }])])])]));
  }
  invalid(doc([{ type: 'imageBlock', src: 'u', alt: [{ type: 'footnoteReference', identifier: 'n' }] }], [{ ...note, children: [text('note')] }]));
  invalid(doc([paragraph([{ type: 'metadataSpan', attrs: { lang: 'en' }, children: [{ type: 'inlineCode', value: '</m>' }] }])]));
});

test('independently constructed tolerated and canonical surfaces converge', () => {
  const one = paragraph([text('one')]);
  for (const [surfaces, canonical, expected] of [
    [['_a_', '<i>a</i>'], '*a*', doc([paragraph([{ type: 'em', children: [text('a')] }])])],
    [['1) one'], '1. one', doc([{ type: 'list', kind: 'ordered', items: [listItem([one])] }])],
    [['&copy;', '&#xa9;'], '©', doc([paragraph([text('©')])])],
    [['\ufeff\ufeff', ' \ufeff', '&#xfeff;'], '&#65279;', doc([paragraph([text('\ufeff')])])],
    [['- one\n\n- one'], '- one\n- one', doc([unorderedList([listItem([one]), listItem([one])])])],
  ] as const) {
    for (const surface of [...surfaces, canonical]) {
      const parsed = parse(surface + '\n');
      assert.equal(parsed.status, 'ok', surface);
      assert.deepEqual(parsed.document, expected);
      const formatted = format(parsed.document);
      assert.equal(formatted.status === 'ok' && formatted.source, canonical + '\n');
    }
  }
});

test('a tight sublist offers a Text escape when a header pipe belongs to Sup', () => {
  const nested = unorderedList([listItem([paragraph([text('|')])])]);
  for (const nodes of [[{ type: 'sup', value: '|' }], [text('[x] |')]] satisfies Inline[][]) {
    closure(doc([unorderedList([listItem([paragraph(nodes), nested])])]));
  }
});

test('raw token and literal boundaries in labels and metadata', () => {
  for (const value of ['[', ']']) closure(doc([{ type: 'imageBlock', src: 'u', alt: [{ type: 'inlineCode', value }] }]));
  for (const body of [
    [{ type: 'inlineCode', value: '](u)' }],
    [{ type: 'inlineMath', value: '](u)' }],
    [text('a](u) b')],
    [{ type: 'inlineCode', value: 'v' }, text('['), { type: 'sup', value: '](u)' }],
  ] satisfies [Inline, ...Inline[]][]) {
    closure(doc([paragraph([{ type: 'metadataSpan', attrs: { lang: 'en' }, children: body }])]));
  }
});

test('line guards preserve raw emphasis markers and escape adjacent Text', () => {
  const p = paragraph([{ type: 'em', children: [text('-')] }]);
  closure(doc([p]));
  closure(doc([unorderedList([listItem([p])])]));
  invalid(doc([paragraph([{ type: 'deletion', children: [{ type: 'sub', value: 'x' }] }])]));
});

test('balanced raw tags and isolated literal escapes preserve canonical spelling', () => {
  const d = doc([paragraph([{ type: 'metadataSpan', attrs: { lang: 'en' }, children: [
    { type: 'inlineCode', value: '<m lang=en>' }, text('</m>'),
  ] }])]);
  closure(d);
  const formatted = format(d);
  assert.equal(formatted.status === 'ok' && formatted.source, '<m lang=en>`<m lang=en>`</m></m>\n');
  const looseHyphen = doc([paragraph([{ type: 'obsolete', children: [text(': -')] }])]);
  closure(looseHyphen);
  const hyphen = format(looseHyphen);
  assert.equal(hyphen.status === 'ok' && hyphen.source, '--: ---\n');
  // One escape each: the leftmost that makes the reader read the whole as text (§10.8).
  for (const [value, source] of [['$`', '$\\`'], ['<http://>', '<http\\://>'], ['[^_]', '[^\\_]']] as const) {
    const d = doc([paragraph([text(value)])]);
    closure(d);
    const result = format(d);
    assert.equal(result.status === 'ok' && result.source, source + '\n');
  }
});

test('a metadata closer must match on the complete planned surface', () => {
  const source = 'p <m lang=en><~](v "t"))`<m data-x="`\\</m>\\</b>](<w>)`">`</m> q\n';
  const result = parse(source);
  assert.equal(result.status, 'ok');
  // The escape before `</b>` is not needed: no `<b>` is open, and the reader reads the tag as text.
  const written = format(result.document);
  assert.equal(written.status === 'ok' && written.source, 'p <m lang=en><~](v "t"))`<m data-x="`\\</m></b>](<w>)`">`</m> q\n');
  closure(result.document);
});

test('kindless metadata preserves ordinary bracket text and the soft break of a complete image', () => {
  for (const [source, content] of [
    ['x <m lang=en>a](u</m> y', [text('x '), { type: 'metadataSpan', attrs: { lang: 'en' }, children: [text('a](u')] }, text(' y')]],
    ['<m lang=en>a](u)</m>', [{ type: 'metadataSpan', attrs: { lang: 'en' }, children: [text('a](u)')] }]],
    ['x <m lang=en>![a\nb](u)</m> y', [text('x '), { type: 'inlineImage', src: 'u', attrs: { lang: 'en' },
      alt: [text('a'), { type: 'softBreak' }, text('b')] }, text(' y')]],
  ] satisfies [string, Inline[]][]) {
    const document = doc([paragraph(content)]);
    const result = parse(source + '\n', { strict: true });
    assert.equal(result.status, 'ok');
    assert.deepEqual(result.document, document);
    assert.equal(validate(result.document).status, 'ok');
    const f = format(document);
    assert.equal(f.status, 'ok');
    assert.equal(f.source, source + '\n');
  }
});
