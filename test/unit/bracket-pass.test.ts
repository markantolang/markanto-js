import assert from 'node:assert/strict';
import test from 'node:test';

import { format, parse, validate, type Inline } from '../../src/index.ts';
import { doc, paragraph, text } from '../helpers/ast-builders.ts';

const link = (href: string, ...children: Inline[]): Inline => ({ type: 'link', href, children });
const image = (src: string, ...alt: Inline[]): Inline => ({ type: 'inlineImage', src, alt });
const em = (...children: Inline[]): Inline => ({ type: 'em', children: children as [Inline, ...Inline[]] });
const code = (value: string): Inline => ({ type: 'inlineCode', value });
const sup = (value: string): Inline => ({ type: 'sup', value });

// §10.5.1, "Reading brackets": one row per rule of the procedure.
const readings: [string, Inline[]][] = [
  // A token that binds more tightly hides its brackets.
  ['[a `]` b](u)', [link('u', text('a '), code(']'), text(' b'))]],
  ['[a `](u)` b', [text('[a '), code('](u)'), text(' b')]],
  // A `]` answers only the last opener, with or without a destination.
  ['[a [b] c](u)', [link('u', text('a [b] c'))]],
  ['[a] [b](u)', [text('[a] '), link('u', text('b'))]],
  ['[[a](u)', [text('['), link('u', text('a'))]],
  ['[![alt](src)](href)', [link('href', image('src', text('alt')))]],
  ['[^n](u)', [link('u', text('^n'))]],
  // A superscript, a subscript and a bare URL give way to an open bracket, and to nothing else.
  ['[x^2](a),[x^3](b)', [link('a', text('x^2')), text(','), link('b', text('x^3'))]],
  ['xhttps://a[b](u)', [text('xhttps://a'), link('u', text('b'))]],
  ['a^b[c](u)^', [text('a'), sup('b[c](u)')]],
  ['[x^\\[1\\]^](u)', [link('u', text('x'), sup('\\[1\\]'))]],
  ['[note x^[1]^ y', [text('[note x'), sup('[1]'), text(' y')]],
  ['[a] x^[1]^', [text('[a] x'), sup('[1]')]],
  ['[see https://x.org/a]', [text('[see '), { type: 'autolink', kind: 'url', value: 'https://x.org/a' }, text(']')]],
  ['see https://x.org/a]', [text('see '), { type: 'autolink', kind: 'url', value: 'https://x.org/a]' }]],
  // The content of a wrapper is a sequence of its own.
  ['[<i>a\\</i>', [text('['), em(text('a\\'))]],
  ['[a <i>x~2</i>~ b](u)', [link('u', text('a '), em(text('x~2')), text('~ b'))]],
  ['[a <i>~x</i>`~`](u) `y` z](v)', [link('u', text('a '), em(text('~x')), code('~')), text(' '), code('y'), text(' z](v)')]],
  ['[a <i>^x</i>`^ b] c` d](u)', [link('u', text('a '), em(text('^x')), code('^ b] c'), text(' d'))]],
  ['[<i>[</i>](u) b](v)', [link('u', em(text('['))), text(' b](v)')]],
  ['[a <i>b] c</i> d](u)', [link('u', text('a '), em(text('b] c')), text(' d'))]],
  ['<i>[^[a](p^<b>[^[a](p^)) `]` `]`</b></i>', [
    em(text('['), sup('[a](p'), { type: 'strong', children: [text('['), sup('[a](p'), text(')) '), code(']'), text(' '), code(']')] }),
  ]],
  ['<i>[a</i>](u)', [em(text('[a')), text('](u)')]],
  ['[<i>^[`x]y^</i>`z` ](u)', [link('u', em(sup('[`x]y')), code('z'), text(' '))]],
  // Links bind more tightly than paired delimiters.
  ['*a [b* c](u)', [text('*a '), link('u', text('b* c'))]],
  ['*a [b* c', [em(text('a [b')), text(' c')]],
];

test('each rule of the bracket procedure reads as the language says, and its tree is written and read back', () => {
  for (const [source, children] of readings) {
    const tree = doc([paragraph(children)]);
    const read = parse(source + '\n');
    assert.deepEqual(read.document, tree, source);
    assert.equal(validate(tree).status, 'ok', source);
    const written = format(tree);
    assert.equal(written.status, 'ok', source);
    assert.deepEqual(parse(written.source, { strict: true }).document, tree, written.source);
  }
});

test('a label holds no footnote reference, no autolink and no link, and does not cross a wrapper', () => {
  for (const [source, message] of [
    ['![^[^n]&](u)', /nested footnote reference/u],
    ['[a [^n] b](u)', /nested footnote reference/u],
    ['[https://example.com](https://example.com)', /nested autolink/u],
    ['[a [b](v) c](u)', /nested link/u],
    ['[a <m lang=de><i>b](u)</i> c</m>', /`\]\(` inside a wrapper/u],
    ['[a <i>b](u) c</i>', /`\]\(` inside a wrapper/u],
    ['![a <m lang=de>b](u) c</m> d](v)', /`\]\(` inside a wrapper/u],
    ['[a](u', /invalid link destination/u],
  ] satisfies [string, RegExp][]) {
    const read = parse(source + '\n');
    assert.equal(read.status, 'invalid', source);
    assert.match(read.diagnostics[0]!.message!, message, source);
  }
});

test('a bracket of Text takes its backslash where the reader decides', () => {
  for (const [children, source] of [
    // Outside a label: the `]` that would commit, and no other bracket.
    [[text('x [a] [b](u)')], 'x [a] [b\\](u)'],
    [[text('[[[](')], '[[[\\]('],
    [[text('a](u) [b] c')], 'a](u) [b] c'],
    // Brackets paired within Text leave the enclosing link intact.
    [[link('u', text('a [b] c'))], '[a [b] c](u)'],
    [[link('u', text('a [b](v) c'))], '[a \\[b\\](v) c](u)'],
    [[link('u', text('a [b](v) c]'))], '[a [b\\](v) c]](u)'],
    [[link('u', text('[^n]'))], '[[\\^n]](u)'],
    [[link('u', text('[^_n]'))], '[[^\\_n]](u)'],
    // In a wrapper each bracket is free, except a `](` behind a bracket that is open outside it.
    [[link('u', text('a'), em(text('x] y')))], '[a<i>x] y</i>](u)'],
    [[text('[a'), em(text('x](v) y'))], '[a<i>x\\](v) y</i>'],
    [[text('[a'), { type: 'metadataSpan', attrs: { lang: 'de' }, children: [text('p'), em(text('x](v) y')), text('q')] }],
      '[a<m lang=de>p<i>x\\](v) y</i>q</m>'],
    // A literal footnote reference takes its escape on the caret (§10.8).
    [[text('[^n]^')], '[\\^n]^'],
    [[text('[^n] x')], '[\\^n] x'],
    // Only a script with unpaired brackets needs the earlier opener escaped.
    [[text('[note x'), sup('[1]'), text(' y')], '[note x^[1]^ y'],
    [[text('[a] x'), sup('[1]')], '[a] x^[1]^'],
    [[text('[x](u)'), sup(']')], '\\[x](u)^]^'],
    // Canonical autolinks have angle brackets, so a preceding Text opener cannot cut this URL.
    [[text('[see '), { type: 'autolink', kind: 'url', value: 'https://x.org/a]' }], '[see <https://x.org/a]>'],
  ] satisfies [Inline[], string][]) {
    const tree = doc([paragraph(children)]);
    assert.deepEqual(format(tree), { status: 'ok', source: source + '\n', diagnostics: [] });
    assert.deepEqual(parse(source + '\n', { strict: true }).document, tree, source);
  }
});

test('a superscript with an unpaired bracket in a label needs a wrapper', () => {
  const inEmphasis = doc([paragraph([link('u', text('a '), em(sup('[1')))])]);
  assert.deepEqual(format(inEmphasis), { status: 'ok', source: '[a <i>^[1^</i>](u)\n', diagnostics: [] });
  assert.deepEqual(parse('[a <i>^[1^</i>](u)\n', { strict: true }).document, inEmphasis);
  const direct = doc([paragraph([link('u', text('a '), sup('[1'))])]);
  assert.equal(validate(direct).status, 'invalid');
  assert.match(validate(direct).diagnostics[0]!.message!, /superscript containing an unpaired bracket/u);
});

test('a delimiter cuts the row even between the brackets of a complete link', () => {
  const cells = (source: string): number => {
    const read = parse(source + '\n| --- | --- |\n');
    return read.status === 'ok' && read.document.children[0]?.type === 'table' ? read.document.children[0].head.cells.length : -1;
  };
  assert.equal(cells('| [a | b](u) |'), 2);
  assert.equal(cells('| [a | b] (u) |'), 2);
  assert.equal(cells('| [a | b |'), 2);
});
