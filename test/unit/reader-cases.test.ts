// Readings that no recorded input holds, each checked against cmark-gfm 0.29.0.gfm.14, CommonMark 0.31.2 or the
// spec, as its name or comment says.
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

test('a task item takes `[ ]`, `[x]` and `[X]` (spec §1.1, item 3)', () => {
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

test('a task item is decided on its first paragraph, once the definitions are taken (spec §1.1, item 3)', () => {
  // Where GFM §5.3 leaves a reading open, comrak 1.2.0 decides. cmark-gfm scans each line of the item where no other
  // block starts instead, and differs on most of these.
  const items = (source: string): object[] => {
    let blocks = blocksOf(source);
    while (blocks[0]!.type !== 'list') blocks = (blocks[0] as { children: Block[] }).children;
    return (blocks[0] as { children: object[] }).children;
  };
  const item = (checked: boolean | undefined, ...children: object[]) =>
    checked === undefined ? { type: 'listItem', children } : { type: 'listItem', checked, children };
  const heading = (level: number, value: string) => ({ type: 'heading', level, children: [text(value)] });
  // A marker on the item's first line after another container's, on its second line, or before a line ending.
  assert.deepEqual(items('> - [x] a'), [item(true, paragraph(text('a')))]);
  const inner = { type: 'list', ordered: false, tight: true, children: [item(true, paragraph(text('a')))] };
  assert.deepEqual(items('- - [x] a'), [item(undefined, inner)]);
  assert.deepEqual(items('-\n  [x] a'), [item(true, paragraph(text('a')))]);
  assert.deepEqual(items('- [x]\n'), [item(true)]);
  assert.deepEqual(items('- [x]\n  b'), [item(true, paragraph(text('b')))]);
  // A first block that is no paragraph, and a later paragraph.
  assert.deepEqual(items('- [x] a\n  ---'), [item(undefined, heading(2, '[x] a'))]);
  const cell = (value: string) => ({ type: 'tableCell', children: [text(value)] });
  assert.deepEqual(items('- [x] a|b\n  -|-'), [item(undefined, {
    type: 'table', align: ['none', 'none'], head: { type: 'tableRow', children: [cell('[x] a'), cell('b')] }, body: [],
  })]);
  assert.deepEqual(items('- [ ] \n  # H'), [item(false, heading(1, 'H'))]);
  assert.deepEqual(items('- > ~~~\n  12 [x] b'), [item(undefined,
    { type: 'blockQuote', children: [{ type: 'codeBlock', value: '' }] }, paragraph(text('12 [x] b')))]);
  assert.deepEqual(items('- # H\n  12 [x] b'), [item(undefined, heading(1, 'H'), paragraph(text('12 [x] b')))]);
  // The definitions come first, and the marker is read on the source.
  const definition = { type: 'definition', label: 'a', url: '/u' };
  assert.deepEqual(items('- [x] [a]: /u'), [item(true, paragraph(text('[a]: /u')))]);
  assert.deepEqual(items('- [a]: /u\n  [x] b'), [item(true, definition, paragraph(text('b')))]);
  assert.deepEqual(items('- \\[x] a'), [item(undefined, paragraph(text('[x] a')))]);
});

test('a tab ends a task marker as a space does (spec §1.1, item 3)', () => {
  const items = (blocksOf('- [x]\ta\n- [x]\t\n- [ ]\tb\n')[0] as { children: object[] }).children;
  assert.deepEqual(items, [
    { type: 'listItem', checked: true, children: [paragraph(text('a'))] },
    { type: 'listItem', checked: true, children: [] },
    { type: 'listItem', checked: false, children: [paragraph(text('b'))] },
  ]);
});

test('a list marker with only spaces or tabs after it interrupts no paragraph (CommonMark §5.2)', () => {
  const softBreak = { type: 'softBreak' };
  assert.deepEqual(blocksOf('a\n+ '), [paragraph(text('a'), softBreak, text('+'))]);
  assert.deepEqual(blocksOf('a\n*\t\nb\n'), [paragraph(text('a'), softBreak, text('*\t'), softBreak, text('b'))]);
});

test('a tag alone on its line begins an HTML block where no paragraph is open, also after an empty container', () => {
  const htmlBlock = { type: 'htmlBlock', value: '<b>\n' };
  assert.deepEqual(blocksOf('-\n<b>\n'),
    [{ type: 'list', ordered: false, tight: true, children: [{ type: 'listItem', children: [] }] }, htmlBlock]);
  assert.deepEqual(blocksOf('>\n<b>\n'), [{ type: 'blockQuote', children: [] }, htmlBlock]);
  // The line goes on with the paragraph of the quote, as CommonMark 0.31.2 reads it; cmark-gfm begins an HTML block.
  assert.deepEqual(blocksOf('> a\n<b>\n'), [{ type: 'blockQuote', children: [
    paragraph(text('a'), { type: 'softBreak' }, { type: 'htmlInline', value: '<b>' }),
  ] }]);
});

test('a declaration starts with any ASCII letter, and a second one, comment, instruction or CDATA section may follow (CommonMark §6.6)', () => {
  const html = (value: string) => ({ type: 'htmlInline', value });
  assert.deepEqual(blocksOf('a <!A> <!Z> <!a> <!z>'), [paragraph(text('a '), html('<!A>'), text(' '), html('<!Z>'),
    text(' '), html('<!a>'), text(' '), html('<!z>'))]);
  for (const [first, second] of [['<?b?>', '<?c?>'], ['<!-- b -->', '<!-- c -->'], ['<![CDATA[b]]>', '<![CDATA[c]]>']] as const) {
    assert.deepEqual(blocksOf(`a ${first}d${second}`), [paragraph(text('a '), html(first), text('d'), html(second))]);
  }
});

test('an indented definition marker alone on its line begins an empty details (spec §3.5)', () => {
  assert.deepEqual(blocksOf('a\n :\n'), [{ type: 'definitionList', children: [{ type: 'definitionItem', tight: true,
    term: [text('a')], children: [{ type: 'definitionDetails', children: [] }] }] }]);
});

test('a last paragraph that does not begin with two hyphens is no attribution, where another paragraph does (spec §3.6)', () => {
  for (const line of ['x- b', '-x b']) {
    assert.deepEqual(blocksOf(`> -- a\n>\n> ${line}\n`),
      [{ type: 'blockQuote', children: [paragraph(text('-- a')), paragraph(text(line))] }]);
  }
});

test('a definition list in a list item takes a second term, and another list follows it (spec §3.5)', () => {
  const item = (...children: object[]) => ({ type: 'listItem', children });
  const list = (...children: object[]) => ({ type: 'list', ordered: false, tight: true, children });
  const term = (name: string) => ({ type: 'definitionItem', tight: true, term: [text(name)],
    children: [{ type: 'definitionDetails', children: [] }] });
  assert.deepEqual(blocksOf('- a\n  :\n  b\n  :\n*\n*\n'),
    [list(item({ type: 'definitionList', children: [term('a'), term('b')] })), list(item(), item())]);
});

test('a numeric character reference gives a Unicode scalar, but U+FFFD for 0 and any other number (CommonMark §2.5)', () => {
  assert.deepEqual(blocksOf('&#xD7FF;&#xE000;&#x10FFFF;'), [paragraph(text('\ud7ff\ue000\u{10ffff}'))]);
  assert.deepEqual(blocksOf('&#0;&#xD800;&#xDFFF;&#x110000;'), [paragraph(text('\ufffd'.repeat(4)))]);
});

test('a tab may follow a column of a delimiter row, and a `|` alone is no body row, as cmark-gfm reads it (spec §1.1)', () => {
  const table = (align: string) => ({ type: 'table', align: [align], body: [],
    head: { type: 'tableRow', children: [{ type: 'tableCell', children: [text('a')] }] } });
  assert.deepEqual(blocksOf('a\n-:\t\n'), [table('right')]);
  assert.deepEqual(blocksOf('a\n|-\n|\n'), [table('none'), paragraph(text('|'))]);
});

test('a footnote definition may be empty, and its label holds no space or tab (spec §3.4)', () => {
  assert.deepEqual(blocksOf(' [^n]:\n'), [{ type: 'footnoteDefinition', label: 'n', children: [] }]);
  // cmark-gfm reads a link reference definition here, too.
  assert.deepEqual(blocksOf('[^a b]: /u\n'), [{ type: 'definition', label: '^a b', url: '/u' }]);
  assert.deepEqual(blocksOf('[^a\tb]: /u\n'), [{ type: 'definition', label: '^a\tb', url: '/u' }]);
});

test('a tab may separate `math` from the rest of an info string (spec §3.7)', () => {
  assert.deepEqual(blocksOf('```math\ttex\nx\n```\n'), [{ type: 'mathBlock', info: 'tex', value: 'x\n' }]);
});

test('an extended autolink needs the scheme http, https or ftp', () => {
  assert.deepEqual(blocksOf('foo://bar.com HTTPS://c.d ftp://a.b'), [
    paragraph(text('foo://bar.com '), link('HTTPS://c.d', 'HTTPS://c.d'), text(' '), link('ftp://a.b', 'ftp://a.b')),
  ]);
});

test('the domain of a `www.` autolink ends at the end of its line', () => {
  // That `www` alone is a link, and an address whose domain begins with a `.`, is cmark-gfm's reading (spec §1.1).
  assert.deepEqual(blocksOf('www.\n\\'),
    [paragraph(link('http://www', 'www'), text('.'), { type: 'softBreak' }, text('\\'))]);
});

test('an e-mail autolink takes each ASCII letter, the first and the last of the alphabet too', () => {
  for (const address of ['A@.o', 'x@.Z', 'a@.z', 'Z@.A']) {
    assert.deepEqual(blocksOf(address), [paragraph(link(`mailto:${address}`, address))]);
  }
});

test('a domain of up to ten dots has no `_` in its last two parts, as cmark-gfm reads it (spec §1.1)', () => {
  const ten = `http://${'a.'.repeat(9)}a_a.b`;
  assert.deepEqual(blocksOf(ten), [paragraph(text(ten))]);
  // GFM §6.9 names no such limit; cmark-gfm checks no longer domain (`autolink.c`).
  const eleven = `http://${'a.'.repeat(10)}a_a.b`;
  assert.deepEqual(blocksOf(eleven), [paragraph(link(eleven, eleven))]);
});

test('an e-mail autolink takes each ASCII digit, and ends with a letter', () => {
  for (const address of ['0@.o', '9@.o', 'a@0.b', 'a@9.b']) {
    assert.deepEqual(blocksOf(address), [paragraph(link(`mailto:${address}`, address))]);
  }
  assert.deepEqual(blocksOf('a@.9e'), [paragraph(link('mailto:a@.9e', 'a@.9e'))]);
});

test('the type of a container ends at its first character that no type holds (spec §3.2)', () => {
  for (const last of ['a', '\uffff', '\u{1F600}']) {
    assert.deepEqual(blocksOf(`::: a${last}]b\n:::\n`),
      [{ type: 'container', form: 'fenced', containerType: `a${last}`, title: ']b', children: [] }]);
  }
});

test('a run sees the whole character before it, also a surrogate pair (spec §4.5)', () => {
  // U+10100 is punctuation, so the run after it, before a letter, cannot close.
  assert.deepEqual(blocksOf('a*b\u{10100}*c'), [paragraph(text('a*b\u{10100}*c'))]);
});

test('an e-mail autolink starts again after a second `@`', () => {
  assert.deepEqual(blocksOf('a@b@c.de x a.b@c@d.ef@g.hi'), [
    paragraph(text('a@'), link('mailto:b@c.de', 'b@c.de'), text(' x a.b@c@'), link('mailto:d.ef@g.hi', 'd.ef@g.hi')),
  ]);
  // A `+` ends a domain and begins an address.
  assert.deepEqual(blocksOf('x@bad+name@c.de'), [paragraph(text('x@bad'), link('mailto:+name@c.de', '+name@c.de'))]);
  assert.deepEqual(blocksOf('a@b.c+z@d.e'), [paragraph(link('mailto:a@b.c', 'a@b.c'), link('mailto:+z@d.e', '+z@d.e'))]);
  // The `mailto` that ends the first link is no protocol of the second.
  assert.deepEqual(blocksOf('a@b.mailto:x@y.z'), [
    paragraph(link('mailto:a@b.mailto', 'a@b.mailto'), text(':'), link('mailto:x@y.z', 'x@y.z')),
  ]);
  // The protocol before the first `@` counts for the second one: no `mailto:` is added, and a `/` belongs to the link.
  assert.deepEqual(blocksOf('mailto:x@b.c@d.e'), [paragraph(text('mailto:x@'), link('b.c@d.e', 'b.c@d.e'))]);
  assert.deepEqual(blocksOf('xmpp:x@b.c@d/e.f'), [paragraph(text('xmpp:x@'), link('b.c@d/e.f', 'b.c@d/e.f'))]);
});

test('an escaped `@` is part of no e-mail autolink, and any other `@` is (spec §4.7)', () => {
  const address = (value: string) => link(`mailto:${value}`, value);
  const cases: Readonly<Record<string, readonly object[]>> = {
    'a\\@b.de': [text('a@b.de')],
    'mailto:a\\@b.de xmpp:a\\@b.de/c': [text('mailto:a@b.de xmpp:a@b.de/c')],
    // Directly before an address and directly after one.
    'a\\@b@c.de': [text('a@'), address('b@c.de')],
    'a@b.de\\@c.de': [address('a@b.de'), text('@c.de')],
    '==a\\@b.de== a@b.de': [{ type: 'mark', children: [text('a@b.de')] }, text(' '), address('a@b.de')],
    // The escape of another character, and an `@` after an escaped backslash.
    'a\\.b@c.de': [address('a.b@c.de')],
    'a\\\\@b.de c\\\\d@e.fg': [text('a\\@b.de c\\'), address('d@e.fg')],
    'a@b.de': [address('a@b.de')],
    'a&#64;b.de a&commat;b.de': [address('a@b.de'), text(' '), address('a@b.de')],
    // The text of a footnote reference without a definition holds the decoded label.
    '[^a\\@b.de] c\\@d.ef': [text('[^'), address('a@b.de'), text('] c@d.ef')],
  };
  for (const [source, children] of Object.entries(cases)) assert.deepEqual(blocksOf(source), [paragraph(...children)], source);
  const cell = (blocksOf('| a\\|b\\@c.de d@e.fg |\n| --- |\n')[0] as { head: { children: object[] } }).head.children[0];
  assert.deepEqual(cell, { type: 'tableCell', children: [text('a|b@c.de '), address('d@e.fg')] });
});

test('emphasis keeps the bounds of closers that can open apart from those that cannot, as CommonMark 0.31.2 does', () => {
  // Spec §1.1, shared core: cmark-gfm keeps one bound for both and leaves `**a … e*` as text. The `*` in `c*d` can
  // open and finds no opener; `e*` cannot open, so it still reaches `**`.
  const emphasis = (...children: object[]) => ({ type: 'emphasis', children });
  assert.deepEqual(blocksOf('**a _b c*d_ e*'),
    [paragraph(text('*'), emphasis(text('a '), emphasis(text('b c*d')), text(' e')))]);
});

test('where emphasis and strikethrough cross, emphasis forms as CommonMark 0.31.2 reads it', () => {
  // Spec §1.1, shared core: emphasis is read first, as commonmark.js reads it, and strikethrough forms from the
  // tildes that are left. cmark-gfm forms no emphasis around `**a … e*` or `**b … g*` (see the test above), so its
  // strikethrough takes the place, around `b … f` and `x g* y`.
  const emphasis = (...children: object[]) => ({ type: 'emphasis', children });
  const strikethrough = (...children: object[]) => ({ type: 'strikethrough', children });
  assert.deepEqual(blocksOf('**a ~~b _c*d_ e* f~~'),
    [paragraph(text('*'), emphasis(text('a ~~b '), emphasis(text('c*d')), text(' e')), text(' f~~'))]);
  assert.deepEqual(blocksOf('~~a **b _c*d~e_ f~ ~~x g* y~~'), [paragraph(strikethrough(
    text('a *'), emphasis(text('b '), emphasis(text('c*d~e')), text(' f~ ~~x g')), text(' y')))]);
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
  for (const character of ['a', '\u{1F600}']) {
    const longest = character.repeat(999);
    const reference = (kind: string) => ({ kind, label: longest });
    assert.deepEqual(blocksOf(`[${longest}]: /u\n\n[${longest}] [b][${longest}]`), [
      { type: 'definition', label: longest, url: '/u' },
      paragraph({ type: 'link', url: '/u', reference: reference('shortcut'), children: [text(longest)] }, text(' '),
        { type: 'link', url: '/u', reference: reference('full'), children: [text('b')] }),
    ]);
    const tooLong = `[${longest}${character}]: /u`;
    assert.deepEqual(blocksOf(tooLong), [paragraph(text(tooLong))]);
  }
  // The text of a shortcut or collapsed reference is a link label too: 999 spaces and `a` name no definition.
  const long = ' '.repeat(999) + 'a';
  assert.deepEqual(blocksOf(`[a]: /u\n\n[${long}] [${long}][]`).slice(1), [paragraph(text(`[${long}] [${long}][]`))]);
});

test('a link destination nests at most 32 parentheses, in an inline link and in a definition (spec §1.1)', () => {
  const nested = (count: number, middle: string) => '('.repeat(count) + middle + ')'.repeat(count);
  const blocks = (count: number) => blocksOf(`[a](b${nested(count, 'c')})\n\n[d]: e${nested(count, 'f')}\n\n[d]`);
  assert.deepEqual(blocks(32), [
    paragraph(link(`b${nested(32, 'c')}`, 'a')),
    { type: 'definition', label: 'd', url: `e${nested(32, 'f')}` },
    paragraph({ type: 'link', url: `e${nested(32, 'f')}`, reference: { kind: 'shortcut', label: 'd' }, children: [text('d')] }),
  ]);
  assert.deepEqual(blocks(33), [
    paragraph(text(`[a](b${nested(33, 'c')})`)),
    paragraph(text(`[d]: e${nested(33, 'f')}`)),
    paragraph(text('[d]')),
  ]);
});

test('an ASCII control character, U+007F among them, stands in no bare link destination or URI autolink (CommonMark §6.3, §6.5)', () => {
  assert.deepEqual(blocksOf('[a](u\x7fv) [a](u\x01v) <xx:u\x7fv>'), [paragraph(text('[a](u\x7fv) [a](u\x01v) <xx:u\x7fv>'))]);
  assert.deepEqual(blocksOf('[a](u\x1fv)'), [paragraph(text('[a](u\x1fv)'))]);
});

test('a footnote reference without a definition is the text `[^`, label, `]`, without the `!` of an image opener', () => {
  assert.deepEqual(blocksOf('![&#94;a] ![\\^a]'), [paragraph(text('[^a] [^a]'))]);
  // `^` alone is no label, and the brackets stay as they are (`inlines.c:1248`).
  assert.deepEqual(blocksOf('![&#94;]'), [paragraph(text('![^]'))]);
});

test('a link inside the brackets of a footnote reference wins, also when another `[` follows it (spec §1.1)', () => {
  // The link makes the openers before it inactive, and an inactive opener gives a literal `]` (CommonMark §6.3).
  assert.deepEqual(blocksOf('[^a[b[c](u)[d]](v)]\n\n[^a]: A').slice(0, 1), [
    paragraph(text('[^a[b'), link('u', 'c'), text('[d]](v)]')),
  ]);
  assert.deepEqual(blocksOf('[^a[b](u)]\n\n[^a]: A').slice(0, 1), [paragraph(text('[^a'), link('u', 'b'), text(']'))]);
});

test('a vertical tab or a form feed is no blank: a line that holds one is text (CommonMark §2.1)', () => {
  // commonmark.js reads `- \v` as an empty item and trims U+000B from a paragraph; cmark drops it from one.
  const list = (value: string) => ({
    type: 'list', ordered: false, tight: true, children: [{ type: 'listItem', children: [paragraph(text(value))] }],
  });
  assert.deepEqual(blocksOf('p\n- \v\n'), [paragraph(text('p')), list('\v')]);
  assert.deepEqual(blocksOf('p\n+ \f\n'), [paragraph(text('p')), list('\f')]);
  const definition = { type: 'definition', label: 'a', url: '/u' };
  assert.deepEqual(blocksOf('[a]: /u\n\v\n===\n'), [definition, { type: 'heading', level: 1, children: [text('\v')] }]);
  assert.deepEqual(blocksOf('[a]: /u\n\f\n---\n'), [definition, { type: 'heading', level: 2, children: [text('\f')] }]);
  assert.deepEqual(blocksOf('[a]: /u\n\v\n'), [definition, paragraph(text('\v'))]);
});

test('a blank line after a footnote definition in a list item makes the list loose, as in cmark-gfm', () => {
  // The definition ends with the last line it holds (spec §7.3), so a blank line stands between it and `b`.
  assert.equal((blocksOf('- [^1]: a\n\n  b\n- c\n')[0] as { tight: boolean }).tight, false);
});

test('a footnote definition continues on a line of spaces or tabs, not on a quote\'s blank line (spec §3.4)', () => {
  // cmark-gfm looks at the line itself (`blocks.c:929`): a `>` line, blank after its marker, closes the definition, and
  // the indented line after it is a code block of the quote. A line of spaces continues it, as an empty line does.
  const quote = (...children: object[]) => [{ type: 'blockQuote', children }];
  const footnote = (...children: object[]) => ({ type: 'footnoteDefinition', label: 'f', children });
  assert.deepEqual(blocksOf('> [^f]: a\n>\n>     b\n'),
    quote(footnote(paragraph(text('a'))), { type: 'codeBlock', value: 'b\n' }));
  assert.deepEqual(blocksOf('> [^f]: a\n> \t\n>     b\n'),
    quote(footnote(paragraph(text('a'))), { type: 'codeBlock', value: 'b\n' }));
  assert.deepEqual(blocksOf('[^f]: a\n \t \n    b\n'), [footnote(paragraph(text('a')), paragraph(text('b')))]);
  // A `>` line with the indentation of the definition continues it, in a list item or a details too.
  const both = footnote(paragraph(text('a')), paragraph(text('b')));
  assert.deepEqual(blocksOf('> [^f]: a\n>     \n>     b\n'), quote(both));
  assert.deepEqual(blocksOf('> - [^f]: a\n>       \n>       b\n'), quote(
    { type: 'list', ordered: false, tight: true, children: [{ type: 'listItem', children: [both] }] }));
  assert.deepEqual(blocksOf('> T\n> : [^f]: a\n>       \n>       b\n'), quote({ type: 'definitionList', children: [{
    type: 'definitionItem', tight: true, term: [text('T')], children: [{ type: 'definitionDetails', children: [both] }],
  }] }));
  // One column less, and the definition ends, also when the blank line before it reached further.
  assert.deepEqual(blocksOf('> - [^f]: a\n>       \n>      \n>       b\n'), quote({ type: 'list', ordered: false,
    tight: false, children: [{ type: 'listItem', children: [footnote(paragraph(text('a'))),
      { type: 'codeBlock', value: 'b\n' }] }] }));
});

test('a line of spaces in a code or HTML block of an item keeps those beyond the item\'s content (CommonMark §5.2)', () => {
  // cmark, cmark-gfm and comrak keep them; commonmark.js 0.31.2 takes the whole line.
  const item = (child: object) => [{ type: 'list', ordered: false, tight: true, children: [
    { type: 'listItem', children: [child] },
  ] }];
  assert.deepEqual(blocksOf('- ```\n  a\n      \n \n\n  b\n  ```\n'),
    item({ type: 'codeBlock', value: 'a\n    \n\n\nb\n' }));
  assert.deepEqual(blocksOf('- <!--\n     \n     \n  -->\n'), item({ type: 'htmlBlock', value: '<!--\n   \n   \n-->\n' }));
});

test('a table in a list item starts on its header row\'s line, so no blank line seems to stand before it', () => {
  const tightness = (source: string) => (blocksOf(source)[0] as { tight: boolean }).tight;
  assert.equal(tightness('- x\n  a|b\n  -|-'), true);
  assert.equal(tightness('- x\n  y\n  a|b\n  -|-\n  c|d\n- e'), true);
  assert.equal(tightness('- x\n\n  a|b\n  -|-'), false);
  // Without lines before the header row, the table stands on the line of the definitions that a setext heading start
  // took, as cmark-gfm reads it.
  assert.equal(tightness('- # H\n  [a]: /u\n  ===\n  |-|\n  body\n'), true);
  assert.equal(tightness('- # H\n  [a]: /u\n  ===\n  |-|\n  body\n- next\n'), true);
  assert.equal(tightness('- # H\n\n  [a]: /u\n  ===\n  |-|\n  body\n- next\n'), false);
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

test('a container header takes its type, title, id and attributes in their order, with the escapes of §3.2', () => {
  // A quoted value holds `\"` and `\\` as `"` and `\`, and spaces; a title decodes its escapes as an info string does.
  assert.deepEqual(blocksOf('::: note Title \\{x} {#n k="a\\"b\\\\" w=1 z="two words"}\n:::\n'), [{
    type: 'container', form: 'fenced', containerType: 'note', title: 'Title {x}',
    attrs: { k: 'a"b\\', w: '1', z: 'two words' }, id: 'n', children: [],
  }]);
  // An escaped `{` begins no brace group, and no type.
  assert.deepEqual(blocksOf('::: \\{a}\n:::\n'), [{ type: 'container', form: 'fenced', title: '{a}', children: [] }]);
  // A lined container reads its header line when it closes (§3.3 step 5).
  assert.deepEqual(blocksOf('Note {#a k=v}\n___\n___\n'), [{
    type: 'container', form: 'lined', containerType: 'Note', attrs: { k: 'v' }, id: 'a', children: [],
  }]);
  // `attrs` keeps the order of its fields (header step 4), which an equality of objects does not see.
  const keys = (source: string) => Object.keys((blocksOf(source)[0] as { attrs: object }).attrs);
  assert.deepEqual(keys('::: t {a=1 b=2}\n:::\n'), ['a', 'b']);
  assert.deepEqual(keys('::: t {b=2 a=1}\n:::\n'), ['b', 'a']);
});

test('a bare colon fence after a footnote or definition marker on its line closes the container (§3.2)', () => {
  // Step 2 finds no container only when the line opens a block quote or a list item before the fence: the footnote
  // definition or definition details that the line opens stays empty inside the container that the fence closes.
  const reading = (source: string) => {
    const result = parse(source);
    if (result.status !== 'ok') throw new Error(`the reading gives ${result.status}`);
    return [JSON.parse(JSON.stringify(result.document.children)), result.warnings.map((warning) => warning.code)];
  };
  const container = (...children: object[]) => ({ type: 'container', form: 'fenced', containerType: 'a', children });
  assert.deepEqual(reading('::: a\n[^f]: :::\n'), [
    [container({ type: 'footnoteDefinition', label: 'f', children: [] })],
    ['footnote/unused'],
  ]);
  assert.deepEqual(reading('::: a\nT\n: :::\n'), [
    [container({ type: 'definitionList', children: [{ type: 'definitionItem', tight: true, term: [text('T')],
      children: [{ type: 'definitionDetails', children: [] }] }] })],
    [],
  ]);
});

test('a block-ID line needs a line before it that is not blank after its quote markers (spec §3.1 step 1)', () => {
  // A line `>` counts as blank, so that the line after the quote starts a paragraph.
  assert.deepEqual(blocksOf('> a\n>\n{#b}\n'), [
    { type: 'blockQuote', children: [paragraph(text('a'))] },
    paragraph(text('{#b}')),
  ]);
  // A line with the marker of an empty list item is not blank.
  assert.deepEqual(blocksOf('-\n{#a}\n'), [
    { type: 'list', ordered: false, tight: true, children: [{ type: 'listItem', children: [] }], id: 'a' },
  ]);
});

test('the ID braces of spec §3.1: the later of two that end together, and a rejected block-ID line', () => {
  // Of two ID braces that end at the same place, the later one is the line-end ID, and the earlier one is text.
  const both = parse('a {#b {#c}\n');
  assert.ok(both.status === 'ok');
  assert.deepEqual(JSON.parse(JSON.stringify(both.document.children)), [
    { type: 'paragraph', id: 'c', children: [text('a {#b')] },
  ]);
  assert.deepEqual(both.warnings, []);
  // A `{#` without a `}` after it on its line begins no ID brace, and its line is text.
  assert.deepEqual(blocksOf('# A\n{#a b\n'), [
    { type: 'heading', level: 1, children: [text('A')] },
    paragraph(text('{#a b')),
  ]);
  // 15. A rejected block-ID line reads as a paragraph's inline content, which may hold a link.
  const rejected = parse('# A\n{#[r]}\n\n[r]: /u\n');
  assert.ok(rejected.status === 'ok');
  assert.deepEqual(JSON.parse(JSON.stringify(rejected.document.children[1])), paragraph(
    text('{#'),
    { type: 'link', url: '/u', reference: { kind: 'shortcut', label: 'r' }, children: [text('r')] },
    text('}'),
  ));
  assert.deepEqual(rejected.warnings.map((warning) => warning.code), ['block-id/malformed']);
});

test('the paragraph that an unclosed lined container leaves keeps its line-end ID (spec §3.3 step 6)', () => {
  const result = parse('Note {#n}\n___\n');
  assert.ok(result.status === 'ok');
  assert.deepEqual(JSON.parse(JSON.stringify(result.document.children)), [
    { type: 'paragraph', id: 'n', children: [text('Note')] },
    { type: 'thematicBreak' },
  ]);
  assert.deepEqual(result.warnings.map((warning) => warning.code), ['container/unclosed']);
});

test('a blank line between two blocks of a details, definitions among them, loosens its item (§3.5 step 15)', () => {
  const tightOf = (source: string) => (blocksOf(source)[0] as { children: { tight: boolean }[] }).children[0]!.tight;
  // The definition that step 6 takes is a block before the paragraph that the line starts.
  assert.equal(tightOf('T\n: [r]: /u\n\n  : d\n'), false);
  assert.equal(tightOf('T\n: # H\n  [r]: /u\n  : d\n'), true);
  // A definition of more than one line ends on its last line.
  assert.equal(tightOf('T\n: # H\n  [r]:\n  /u\n  : d\n'), true);
});

test('a task list item marker is taken before the block ID, and stays in a term (spec §1.1, §3.1, §3.5)', () => {
  const item = (source: string) => (blocksOf(source)[0] as { children: object[] }).children[0];
  assert.deepEqual(item('- [ ] a {#b}\n'), { type: 'listItem', checked: false, children: [
    { type: 'paragraph', id: 'b', children: [text('a')] },
  ] });
  // The marker leaves a paragraph of one block-ID line, which keeps it as text (§3.1 step 6).
  assert.deepEqual(item('- [ ] {#a}\n'), { type: 'listItem', checked: false, children: [paragraph(text('{#a}'))] });
  // §3.5 step 6 takes the definitions and reads the block ID; no step reads the marker, which stays in the term, and
  // the item, whose first block is the definition list, is no task item.
  const list = (tight: boolean, ...children: object[]) =>
    [{ type: 'list', ordered: false, tight, children: [{ type: 'listItem', children }] }];
  const details = [{ type: 'definitionDetails', children: [paragraph(text('d'))] }];
  const definitionList = (tight: boolean, term: string) =>
    ({ type: 'definitionList', children: [{ type: 'definitionItem', tight, term: [text(term)], children: details }] });
  assert.deepEqual(blocksOf('- [ ] a\n  : d\n'), list(true, definitionList(true, '[ ] a')));
  assert.deepEqual(blocksOf('- [x]\n\n  : d\n'), list(true, definitionList(false, '[x]')));
  assert.deepEqual(blocksOf('- [x] [a]: /u\n\n  : d\n'), list(true, definitionList(false, '[x] [a]: /u')));
  assert.deepEqual(blocksOf('- [x] [a]: /u {#i}\n\n  : d\n'), list(true, {
    type: 'definitionList',
    children: [{ type: 'definitionItem', tight: false, id: 'i', term: [text('[x] [a]: /u')], children: details }],
  }));
});

test('a paragraph that its definitions make up is no term: the line reads as in the baseline (§3.5 step 5)', () => {
  // Closed, the paragraph leaves a blank line between the item's two blocks, as on 15022ba.
  const definition = { type: 'definition', label: 'a', url: '/u' };
  const list = (tight: boolean, ...children: object[]) =>
    [{ type: 'list', ordered: false, tight, children: [{ type: 'listItem', children }] }];
  assert.deepEqual(blocksOf('- [a]: /u\n\n  : d\n'), list(false, definition, paragraph(text(': d'))));
  // Open, it takes the line, the first line of a paragraph once the definitions are taken, which a later definition
  // marker makes a term. Every definition counts, not only the first.
  assert.deepEqual(blocksOf('- [a]: /u\n  : d\n'), list(true, definition, paragraph(text(': d'))));
  assert.deepEqual(blocksOf('[a]: /u\n[b]: /v\n: d\n'),
    [definition, { type: 'definition', label: 'b', url: '/v' }, paragraph(text(': d'))]);
  assert.deepEqual(blocksOf('[a]: /u\n: d\n: e\n'), [definition, { type: 'definitionList', children: [{
    type: 'definitionItem', tight: true, term: [text(': d')],
    children: [{ type: 'definitionDetails', children: [paragraph(text('e'))] }],
  }] }]);
});

test('blank lines in a row in nested items or details: a code or HTML block takes each (cmark 0.31.2)', () => {
  // The descent of a second blank line stops at the outermost item or details, which takes all of the line, as cmark's
  // stops at the outermost list (`blocks.c:912`).
  const innermost = (source: string): unknown => {
    let block = blocksOf(source)[0] as { children: unknown[] };
    while (block.children !== undefined) block = block.children[block.children.length - 1] as { children: unknown[] };
    return block;
  };
  assert.deepEqual(innermost('- a\n  - b\n\n        code\n\n\n        more\n'), {
    type: 'codeBlock',
    value: 'code\n\n\nmore\n',
  });
  assert.deepEqual(innermost('- a\n  - ```\n    x\n\n\n    y\n    ```\n'), { type: 'codeBlock', value: 'x\n\n\ny\n' });
  assert.deepEqual(innermost('T\n: t\n  : <!--\n\n\n    -->\n'), { type: 'htmlBlock', value: '<!--\n\n\n-->\n' });
  // Only where the line before was blank from the same item on: the `>` line is blank from the inner item on, the
  // empty line from the outer one, whose descent closes the quote inside it, so that `> y` opens another.
  const tightList = (...children: object[]) => ({ type: 'list', ordered: false, tight: true, children });
  assert.deepEqual(blocksOf('- > - x\n  >\n\n  > y\n'), [{ type: 'list', ordered: false, tight: false, children: [{
    type: 'listItem',
    children: [
      { type: 'blockQuote', children: [tightList({ type: 'listItem', children: [paragraph(text('x'))] })] },
      { type: 'blockQuote', children: [paragraph(text('y'))] },
    ],
  }] }]);
});

test('a footnote definition takes 4 columns of each blank line, and the blocks inside it take the rest', () => {
  // The descent passes a footnote definition on every line, as cmark-gfm's does: what it leaves depends on how the
  // line is spelled.
  const footnote = (label: string, ...children: object[]) => ({ type: 'footnoteDefinition', label, children });
  assert.deepEqual(blocksOf('[^f]: x\n\n        code\n\n          \n        more\n'), [
    footnote('f', paragraph(text('x')), { type: 'codeBlock', value: 'code\n\n  \nmore\n' }),
  ]);
  // A quote line of 5 spaces leaves `b` no 4 columns, which the one of 9 before it did: `b` closes, and `y` is a code
  // block of `a`, as on 15022ba.
  assert.deepEqual(blocksOf('> [^a]: [^b]: x\n>         \n>     \n>         y\n'), [{ type: 'blockQuote', children: [
    footnote('a', footnote('b', paragraph(text('x'))), { type: 'codeBlock', value: 'y\n' }),
  ] }]);
});
