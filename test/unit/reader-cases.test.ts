// Readings that no recorded input holds, each checked against cmark-gfm 0.29.0.gfm.14 or CommonMark 0.31.2 as its
// comment says.
import assert from 'node:assert/strict';
import test from 'node:test';

import type { Block } from '../../src/ast.ts';
import { parse } from '../../src/index.ts';

function blocksOf(source: string): readonly Block[] {
  const result = parse(source);
  if (result.status !== 'ok') throw new Error(`the reading gives ${result.status}`);
  return JSON.parse(JSON.stringify(result.document.children)) as Block[];
}

const text = (value: string) => ({ type: 'text', value });
const paragraph = (...children: object[]) => ({ type: 'paragraph', children });
const link = (url: string, value: string) => ({ type: 'link', url, children: [text(value)] });

test('a task item takes `[ ]`, `[x]` and `[X]`, as the scanner cmark-gfm builds does', () => {
  const items = (blocksOf('- [X] a\n- [x] b\n- [ ] c\n- [y] d\n')[0] as { children: object[] }).children;
  assert.deepEqual(items, [
    { type: 'listItem', checked: true, children: [paragraph(text('a'))] },
    { type: 'listItem', checked: true, children: [paragraph(text('b'))] },
    { type: 'listItem', checked: false, children: [paragraph(text('c'))] },
    { type: 'listItem', children: [paragraph(text('[y] d'))] },
  ]);
});

test('a task item is checked by its own marker, not by a later `[x]` (spec §1.1, baseline.task-later-x)', () => {
  const items = (blocksOf('- [ ] a [x]\n')[0] as { children: object[] }).children;
  assert.deepEqual(items, [{ type: 'listItem', checked: false, children: [paragraph(text('a [x]'))] }]);
});

test('an extended autolink needs the scheme http, https or ftp', () => {
  assert.deepEqual(blocksOf('foo://bar.com HTTPS://c.d ftp://a.b'), [
    paragraph(text('foo://bar.com '), link('HTTPS://c.d', 'HTTPS://c.d'), text(' '), link('ftp://a.b', 'ftp://a.b')),
  ]);
});

test('an e-mail autolink starts again after a second `@`', () => {
  assert.deepEqual(blocksOf('a@b@c.de x a.b@c@d.ef@g.hi'), [
    paragraph(text('a@'), link('mailto:b@c.de', 'b@c.de'), text(' x a.b@c@'), link('mailto:d.ef@g.hi', 'd.ef@g.hi')),
  ]);
});

test('strikethrough flanking takes cmark-gfm\'s punctuation, which leaves out the symbols', () => {
  // `😀` is a symbol (So): CommonMark 0.31.2 counts it as punctuation, cmark-gfm does not (`inlines.c:1715`).
  assert.deepEqual(blocksOf('😀~~.a~~'), [paragraph(text('😀~~.a~~'))]);
  assert.deepEqual(blocksOf('.~~a~~😀b'), [
    paragraph(text('.'), { type: 'strikethrough', children: [text('a')] }, text('😀b')),
  ]);
  // Emphasis is shared syntax: there the symbol is punctuation, so `**` both opens and closes, and the rule of 3
  // (CommonMark §6.2, rule 9) keeps it from closing the `*`.
  assert.deepEqual(blocksOf('*a😀**+'), [paragraph(text('*a😀**+'))]);
});

test('definitions that a setext heading takes in a list item leave the list tight', () => {
  assert.deepEqual(blocksOf('- [a]: /u\n  b\n  ---\n- c\n'), [{
    type: 'list',
    ordered: false,
    tight: true,
    children: [
      { type: 'listItem', children: [{ type: 'definition', label: 'a', url: '/u' }, { type: 'heading', level: 2, children: [text('b')] }] },
      { type: 'listItem', children: [paragraph(text('c'))] },
    ],
  }]);
});

test('an extended autolink leaves a final `;` out, and a final entity reference as a whole', () => {
  assert.deepEqual(blocksOf('www.a.com/b; www.e.com/f&x; www.g.com/;;'), [
    paragraph(link('http://www.a.com/b', 'www.a.com/b'), text('; '), link('http://www.e.com/f', 'www.e.com/f'),
      text('&x; '), link('http://www.g.com/', 'www.g.com/'), text(';;')),
  ]);
});

test('spaces or tabs, with up to one line ending, separate the parts of a link and a definition (CommonMark §4.7, §6.3)', () => {
  // commonmark.js takes spaces only; CommonMark 0.31.2 and cmark-gfm take tabs too.
  assert.deepEqual(blocksOf('[a](\tb\t"t"\n\t)'), [
    paragraph({ type: 'link', url: 'b', title: 't', children: [text('a')] }),
  ]);
  assert.deepEqual(blocksOf('[a]:\t/u\t"t"\t\n\n[a]'), [
    { type: 'definition', label: 'a', url: '/u', title: 't' },
    paragraph({ type: 'link', url: '/u', title: 't', reference: { kind: 'shortcut', label: 'a' }, children: [text('a')] }),
  ]);
  // A vertical tab is no space or tab: cmark-gfm takes it, CommonMark does not.
  assert.deepEqual(blocksOf('[a](\vb)'), [paragraph(text('[a](\vb)'))]);
});

test('a link label holds at most 999 characters, counted as code points (CommonMark §4.7)', () => {
  const smiles = '\u{1F600}'.repeat(500);
  assert.deepEqual(blocksOf(`[${smiles}]: /u\n\n[${smiles}]`), [
    { type: 'definition', label: smiles, url: '/u' },
    paragraph({ type: 'link', url: '/u', reference: { kind: 'shortcut', label: smiles }, children: [text(smiles)] }),
  ]);
  // The text of a shortcut or collapsed reference is a link label too: 999 spaces and `a` name no definition.
  const long = ' '.repeat(999) + 'a';
  assert.deepEqual(blocksOf(`[a]: /u\n\n[${long}] [${long}][]`).slice(1), [paragraph(text(`[${long}] [${long}][]`))]);
});

test('an ASCII control character, U+007F among them, stands in no link destination or autolink (CommonMark §2.1)', () => {
  assert.deepEqual(blocksOf('[a](u\x7fv) [a](u\x01v) <xx:u\x7fv>'), [paragraph(text('[a](u\x7fv) [a](u\x01v) <xx:u\x7fv>'))]);
});

test('a footnote reference inside another is no text, and the outer one drops it, as in cmark-gfm', () => {
  // cmark-gfm turns a footnote reference without a definition into text after the inlines are read.
  assert.deepEqual(blocksOf('[^a[^b]]'), [paragraph(text('[^a]'))]);
  assert.deepEqual(blocksOf('[^a[^b]]\n\n[^a]: A').slice(0, 1), [paragraph({ type: 'footnoteReference', label: 'a' })]);
  // The label is the texts as they stand before emphasis forms.
  assert.deepEqual(blocksOf('[^a*b*] c'), [paragraph(text('[^a*b*] c'))]);
});

test('a footnote reference without a definition is the text `[^`, label, `]`, without the `!` of an image opener', () => {
  assert.deepEqual(blocksOf('![&#94;a] ![\\^a]'), [paragraph(text('[^a] [^a]'))]);
});

test('a link inside a footnote reference\'s brackets leaves it a reference once a newer link opener follows', () => {
  // cmark-gfm's `no_link_openers`: the `[` of `[c]` makes the opener of `[^a` usable again.
  assert.deepEqual(blocksOf('[^a[b](u)[c]]\n\n[^a]: A').slice(0, 1), [paragraph({ type: 'footnoteReference', label: 'a' })]);
  // Without a newer link opener, the `]` is literal.
  assert.deepEqual(blocksOf('[^a[b](u)]\n\n[^a]: A').slice(0, 1), [
    paragraph(text('[^a'), { type: 'link', url: 'u', children: [text('b')] }, text(']')),
  ]);
  // Where cmark-gfm forms a link inside the link, no link forms (CommonMark §6.3).
  assert.deepEqual(blocksOf('[^a[b](u)[c]](v)\n\n[^a]: A').slice(0, 1), [
    paragraph(text('[^a'), { type: 'link', url: 'u', children: [text('b')] }, text('[c]](v)')),
  ]);
});

test('a table in a list item starts on its header row\'s line, so no blank line seems to stand before it', () => {
  const tightness = (source: string) => (blocksOf(source)[0] as { tight: boolean }).tight;
  assert.equal(tightness('- x\n  a|b\n  -|-'), true);
  assert.equal(tightness('- x\n  y\n  a|b\n  -|-\n  c|d\n- e'), true);
  assert.equal(tightness('- x\n\n  a|b\n  -|-'), false);
});

test('the extended autolinks and the table take cmark_isspace: no vertical tab or form feed', () => {
  assert.deepEqual(blocksOf('http://a.b\fc a\vwww.x.com'), [
    paragraph(link('http://a.b\fc', 'http://a.b\fc'), text(' a\vwww.x.com')),
  ]);
  const head = (blocksOf('x\f|y\n-|-')[0] as { head: { children: { children: object[] }[] } }).head;
  assert.deepEqual(head.children.map((cell) => cell.children), [[text('x\f')], [text('y')]]);
});

test('an extended autolink\'s domain scan stops after a first character of more than one byte, as cmark-gfm\'s', () => {
  // cmark-gfm stands on the second byte of `é` and stops before it counts the `_`.
  assert.deepEqual(blocksOf('http://é_z'), [paragraph(link('http://é_z', 'http://é_z'))]);
  assert.deepEqual(blocksOf('http://a_é.b_z'), [paragraph(text('http://a_é.b_z'))]);
});
