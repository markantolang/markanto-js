// The boundary cases of Markanto's own inlines and resources (spec chapters 4 and 5) that no example of the
// specification holds and that lie outside the domains of the delimiter and the metadata reference, and the cases where
// two constructs cross. Each expected reading follows from the step of the specification that its test names.
import assert from 'node:assert/strict';
import test from 'node:test';

import { parse } from '../../src/index.ts';

/** The blocks of a reading as plain objects, and its warnings as `code line:column-line:column`. */
function read(source: string): { blocks: unknown[]; warnings: string[] } {
  const result = parse(source);
  assert.ok(result.status === 'ok');
  return {
    blocks: JSON.parse(JSON.stringify(result.document.children)) as unknown[],
    warnings: result.warnings.map(({ code, range: { start, end } }) =>
      `${code} ${start.line}:${start.column}-${end.line}:${end.column}`),
  };
}

const text = (value: string) => ({ type: 'text', value });
const node = (type: string) => (...children: object[]) => ({ type, children });
const paragraph = node('paragraph');
const emphasis = node('emphasis');
const strikethrough = node('strikethrough');
const mark = node('mark');
const insert = node('insert');
const superscript = (value: string) => ({ type: 'superscript', value });
const subscript = (value: string) => ({ type: 'subscript', value });
const math = (value: string) => ({ type: 'inlineMath', value });
const code = (value: string) => ({ type: 'codeSpan', value });
const html = (value: string) => ({ type: 'htmlInline', value });
const link = (url: string, ...children: object[]) => ({ type: 'link', url, children });
const image = (url: string, ...alt: object[]) => ({ type: 'image', url, alt });
const imageBlock = (url: string, ...alt: object[]) => ({ type: 'imageBlock', url, alt });
const span = (attrs: object, ...children: object[]) => ({ type: 'metadataSpan', attrs, children });
const softBreak = { type: 'softBreak' };
const hardBreak = { type: 'hardBreak' };

/** Each source reads as one paragraph of `children`, without a warning. */
function checkParagraphs(cases: readonly (readonly [source: string, ...children: object[]])[]): void {
  for (const [source, ...children] of cases) {
    assert.deepEqual(read(source), { blocks: [paragraph(...children)], warnings: [] }, JSON.stringify(source));
  }
}

test('a run of 1 `~` is a subscript marker and no delimiter, and only a run of 2 is one (§4.1 steps 1 and 2)', () => {
  checkParagraphs([
    // cmark-gfm pairs `~a … g~` and `~b~` as strikethroughs, and bounds the search of a later `~~` by a lone `~`.
    ['~~a *bc~de* f~ g~~', strikethrough(text('a '), emphasis(text('bc~de')), text(' f~ g'))],
    ['~a *bc~~de* f~~ g~', text('~a '), emphasis(text('bc~~de')), text(' f~~ g~')],
    ['~~a~b~ c~ d~~', strikethrough(text('a'), subscript('b'), text(' c~ d'))],
    ['a~~~b~~~ c ~~d~~~~ e', text('a~~~b~~~ c ~~d~~~~ e')],
  ]);
});

test('strikethrough takes the punctuation of emphasis, symbols among it (§4.5)', () => {
  // `😀` is general category So, and no CJK character as an emoji presentation character. cmark-gfm counts it as no
  // punctuation, and reads `.~~a~~😀b` alike.
  checkParagraphs([
    ['😀~~.a~~', text('😀'), strikethrough(text('.a'))],
    ['.~~a~~😀b', text('.'), strikethrough(text('a')), text('😀b')],
  ]);
});

test('U+FE01 makes an ambiguous punctuation sequence of four quotation marks, and not of a `!` (§4.5)', () => {
  // `*` closes after the sequence and before a letter, where punctuation before it would keep it from closing.
  checkParagraphs(['\u2018', '\u2019', '\u201C', '\u201D'].map((quote) =>
    [`*a${quote}\uFE01*x`, emphasis(text(`a${quote}\uFE01`)), text('x')]));
  checkParagraphs([['*a!\uFE01*x', text('*a!\uFE01*x')]]);
});

test('highlight and insertion take runs of 2, over lines and across other constructs (§4.2)', () => {
  checkParagraphs([
    ['a ===b=== =c= +++d+++ +e+', text('a ===b=== =c= +++d+++ +e+')],
    ['==a==\n==b\nc==', mark(text('a')), softBreak, mark(text('b'), softBreak, text('c'))],
    ['a==b==c ++d++e', text('a'), mark(text('b')), text('c '), insert(text('d')), text('e')],
    // A run inside a link, a code span or a tag pairs with none outside it.
    ['==[a==](b)', text('=='), link('b', text('a=='))],
    ['==`a==`', text('=='), code('a==')],
    ['==<b c="==">d==', mark(html('<b c="==">'), text('d'))],
    // The first closer takes the delimiters between its opener and itself off the stack.
    ['*==a*==', emphasis(text('==a')), text('==')],
  ]);
});

test('superscript and subscript scan to the next run of their character (§4.3 steps 1 and 3 to 8)', () => {
  checkParagraphs([
    ['a^b\\^c\\ d^', text('a'), superscript('b^c d')],
    ['a~b\\~\\ \\\\c~ d~e f~', text('a'), subscript('b~ \\c'), text(' d~e f~')],
    ['a^b c^', text('a^b c^')],
    ['a^b\tc^', text('a^b\tc^')],
    ['a^b\nc^', text('a^b'), softBreak, text('c^')],
    ['a^b\\\n c^', text('a^b'), hardBreak, text('c^')],
    ['a^b\\', text('a^b\\')],
    ['a^^b^^ c^d^^ e^', text('a^^b^^ c^d^^ e^')],
  ]);
});

test('a marker that finds no closing marker leaves the later ones as they are (§4.3 steps 4 to 6)', () => {
  const page = link('https://a.de/\\', text('https://a.de/\\'));
  checkParagraphs([
    ['a^b c^2^ d~e f~1~', text('a^b c'), superscript('2'), text(' d~e f'), subscript('1')],
    // The scan from the one character passes the markers of the other.
    ['a^b~1~c', text('a^b'), subscript('1'), text('c')],
    // The link takes the backslash, so that the `~` after it is a marker, which the scan before the link passed.
    ['a~https://a.de/\\~<b> c~1~', text('a~'), page, text('~'), html('<b>'), text(' c'), subscript('1')],
    ['https://a.de/\\~<b>~', page, subscript('<b>')],
  ]);
  // Each paragraph is scanned on its own.
  assert.deepEqual(read('a^b c~d\n\n^2^~1~').blocks,
    [paragraph(text('a^b c~d')), paragraph(superscript('2'), subscript('1'))]);
});

test('an inline formula in dollars and as a code span (§4.4)', () => {
  checkParagraphs([
    ['$a\\$b$ $c\\ d$', math('a\\$b'), text(' '), math('c\\ d')],
    ['$ a$ $a $ $a\t$', text('$ a$ $a $ $a\t$')],
    ['$a\nb$ $c\\\nd$', text('$a'), softBreak, text('b$ $c'), hardBreak, text('d$')],
    ['$a$1 $b$c', text('$a$1 '), math('b'), text('c')],
    ['$a$0', text('$a$0')],
    ['$a$9', text('$a$9')],
    ['$a$/ $a$:', math('a'), text('/ '), math('a'), text(':')],
    ['a $', text('a $')],
    ['$a\\', text('$a\\')],
    ['$`a`$ $``b`c``$ $` d `$', math('a'), text(' '), math('b`c'), text(' '), math('d')],
    // No code span starts at the backtick, or no `$` follows it.
    ['$`a`b$ $`c$', text('$'), code('a'), text('b$ $`c$')],
    // A backtick ends the scan of the dollar form.
    ['$a`b$`c`', text('$a'), code('b$'), text('c`')],
    ['$a^b^==c==$', math('a^b^==c==')],
  ]);
});

test('an inline formula between two runs of two dollars (§4.4 steps 11 to 13)', () => {
  checkParagraphs([
    ['$$a$$ $b$$', math('a'), text(' '), math('b'), text('$')],
    ['a $$ \tb\t $$2', text('a '), math('b'), text('2')],
    ['a $$\\{b\\}$c$\\$$$d', text('a '), math('\\{b\\}$c$\\$'), text('d')],
    // No closing run, one of three, nothing between the runs, a line ending, a backtick.
    ['a $$b', text('a $$b')],
    ['a $$b$$$ c$$', text('a $$b$$$ c$$')],
    ['a $$ $$ b', text('a $$ $$ b')],
    ['a $$b\nc$$', text('a $$b'), softBreak, text('c$$')],
    ['a $$b`c$$`', text('a $$b'), code('c$$')],
    ['a $$b\\', text('a $$b\\')],
  ]);
});

test('a paragraph that is one formula between two runs of two dollars is a math block (§3.7 steps 5 to 9)', () => {
  const block = (value: string, id?: string) => ({ type: 'mathBlock', ...(id === undefined ? {} : { id }), value });
  const cases: [string, unknown[]][] = [
    ['$$a$$', [block('a\n')]],
    ['$$\n  a \\\\\n\\{`b`\n$$  ', [block('a \\\\\n\\{`b`\n')]],
    // One `$` does not end the scan, and a no-break space is no space of step 8 or 9.
    ['$$a$b$$', [block('a$b\n')]],
    ['$$\u00A0$$', [block('\u00A0\n')]],
    ['$$a$$ {#x}', [block('a\n', 'x')]],
    ['$$a$$\n{#x}', [block('a\n', 'x')]],
    ['> $$a$$', [{ type: 'blockQuote', children: [block('a\n')] }]],
    // The paragraph holds more than the formula, no formula, or a run of another length.
    ['$$a$$ b', [paragraph(math('a'), text(' b'))]],
    ['$$a\nb$$ c', [paragraph(text('$$a'), softBreak, text('b$$ c'))]],
    ['$$a$$ $$b$$', [paragraph(math('a'), text(' '), math('b'))]],
    ['$$\n$$', [paragraph(text('$$'), softBreak, text('$$'))]],
    ['$$a\\$$', [paragraph(text('$$a$$'))]],
    ['$$a$$$', [paragraph(text('$$a$$$'))]],
    ['$$$a$$', [paragraph(text('$$$a$$'))]],
    ['$$', [paragraph(text('$$'))]],
    ['# $$a$$', [{ type: 'heading', level: 1, children: [math('a')] }]],
    // The first paragraph of a task item stays one, and a later one does not.
    ['- [x] $$a$$\n\n  $$b$$', [{ type: 'list', ordered: false, tight: false, children: [
      { type: 'listItem', checked: true, children: [paragraph(math('a')), block('b\n')] }] }]],
    ['- $$a$$', [{ type: 'list', ordered: false, tight: true, children: [
      { type: 'listItem', children: [block('a\n')] }] }]],
  ];
  for (const [source, blocks] of cases) assert.deepEqual(read(source), { blocks, warnings: [] }, source);
  // A term keeps its paragraph's inlines (§3.5), also when a blank line follows it.
  assert.deepEqual(read('$$a$$\n\n: b').blocks, [{ type: 'definitionList', children: [
    { type: 'definitionItem', tight: false, term: [math('a')], children: [
      { type: 'definitionDetails', children: [paragraph(text('b'))] }] }] }]);
  const indented = parse('  $$a$$ {#x}\n');
  assert.equal(indented.status, 'ok');
  assert.deepEqual(indented.annotations.forNode(indented.document.children[0]!),
    { start: { line: 1, column: 3, offset: 2 }, end: { line: 1, column: 13, offset: 12 } });
  assert.deepEqual(read('[a]: /u\n$$b$$').blocks, [{ type: 'definition', label: 'a', url: '/u' }, block('b\n')]);
});

test('a code span and a formula form after a backtick run without a closer, as in commonmark.js (§1.1 item 1)', () => {
  // cmark reads the second code span as text (`inlines.c:346`).
  checkParagraphs([
    ['a `` `x` `y`', text('a `` '), code('x'), text(' '), code('y')],
    ['a `` $`x`$ $`y`$', text('a `` '), math('x'), text(' '), math('y')],
    ['a ``` `x` ``y`` `z` ``', text('a ``` '), code('x'), text(' '), code('y'), text(' '), code('z'), text(' ``')],
  ]);
});

test('`[^` starts a footnote reference, and an escaped `[` before `^` blocks no superscript (§4.3 step 2)', () => {
  assert.deepEqual(read('a^2^[^3^]'),
    { blocks: [paragraph(text('a'), superscript('2'), text('[^3^]'))], warnings: ['footnote/undefined 1:5-1:10'] });
  checkParagraphs([
    ['![^a^](b)', text('!'), link('b', text('^a^'))],
    ['a\\[^2^]', text('a['), superscript('2'), text(']')],
  ]);
  assert.deepEqual(read('a[^b^]\n\n[^b^]: c\n'), {
    blocks: [
      paragraph(text('a'), { type: 'footnoteReference', label: 'b^' }),
      { type: 'footnoteDefinition', label: 'b^', children: [paragraph(text('c'))] },
    ],
    warnings: [],
  });
});

test('brackets that hold another inline than text make no footnote reference, and lose nothing (§3.4)', () => {
  const footnote = (label: string) => ({ type: 'footnoteReference', label });
  const inner: [string, object][] = [
    ['`b`', code('b')],
    ['~1~', subscript('1')],
    ['$x$', math('x')],
    ['\n', softBreak],
    ['[b](c)', link('c', text('b'))],
    ['<https:b>', link('https:b', text('https:b'))],
    ['![b](c)', image('c', text('b'))],
  ];
  for (const [source, inline] of inner) {
    const expected = paragraph(text('[^a'), inline, text(']'));
    assert.deepEqual(read(`[^a${source}]`), { blocks: [expected], warnings: [] }, source);
    const defined = read(`[^a${source}]\n\n[^a]: d\n`);
    assert.deepEqual(defined.blocks[0], expected, source);
    assert.deepEqual(defined.warnings.map((warning) => warning.split(' ')[0]), ['footnote/unused'], source);
  }
  // An inner footnote reference, whose own definition alone decides what it reads as.
  assert.deepEqual(read('[^a[^b]]'), { blocks: [paragraph(text('[^a[^b]]'))], warnings: ['footnote/undefined 1:4-1:8'] });
  assert.deepEqual(read('[^a[^b]]\n\n[^a]: d\n').blocks[0], paragraph(text('[^a[^b]]')));
  assert.deepEqual(read('[^a[^b]]\n\n[^b]: d\n').blocks[0], paragraph(text('[^a'), footnote('b'), text(']')));
  // The inlines around the brackets do not count, and those inside form as in any text.
  assert.deepEqual(read('`b`[^a]~1~\n\n[^a]: d\n').blocks[0], paragraph(code('b'), footnote('a'), subscript('1')));
  checkParagraphs([['[^a *b* `c`]', text('[^a '), emphasis(text('b')), text(' '), code('c'), text(']')]]);
  // A delimiter run is a text when the `]` is read.
  assert.deepEqual(read('[^a*b*c]'), { blocks: [paragraph(text('[^a*b*c]'))], warnings: ['footnote/undefined 1:1-1:9'] });
  assert.deepEqual(read('[^a*b*c]\n\n[^a*b*c]: d\n').blocks[0], paragraph(footnote('a*b*c')));
});

test('an extended autolink takes `=`, `+`, `^`, `$` and `~` as the baseline does', () => {
  checkParagraphs(['https://a.de/x=1+2^3$4^5$', 'https://a.de/~b~c==d++e'].map((url) =>
    [`${url} f`, link(url, text(url)), text(' f')]));
  checkParagraphs([
    ['www.a.de/~b~c==d++e^f^$g$h', link('http://www.a.de/~b~c==d++e^f^$g$h', text('www.a.de/~b~c==d++e^f^$g$h'))],
  ]);
});

test('an extended autolink ends before a `==` or `++` at its end when a run of the character is open (§4.2)', () => {
  const page = (url: string) => link(url, text(url));
  checkParagraphs([
    ['==b https://a.de==', mark(text('b '), page('https://a.de'))],
    ['++https://a.de/C++', insert(page('https://a.de/C'))],
    // A run that a closer follows, one that can only close and one that can do neither are not open.
    ['==b== https://a.de/?q=c==', mark(text('b')), text(' '), page('https://a.de/?q=c==')],
    ['b== https://a.de/?q=c==', text('b== '), page('https://a.de/?q=c==')],
    ['== https://a.de/?q=c==', text('== '), page('https://a.de/?q=c==')],
    ['==b == https://a.de==', mark(text('b == '), page('https://a.de'))],
    // Each character has open runs of its own, whatever stands above them on the stack.
    ['==https://a.de/C++', text('=='), page('https://a.de/C++')],
    ['==https://a.de/C++==', mark(page('https://a.de/C++'))],
    ['==++b++ https://a.de==', mark(insert(text('b')), text(' '), page('https://a.de'))],
    // A run of another length stays.
    ['==b https://a.de/?q=', text('==b '), page('https://a.de/?q=')],
    ['==https://a.de/===', text('=='), page('https://a.de/===')],
  ]);
});

test('a run inside a word is open for no extended autolink, and closes the runs before it (§4.2)', () => {
  const page = (url: string) => link(url, text(url));
  checkParagraphs([
    ['C++11, siehe https://a.de/C++', text('C++11, siehe '), page('https://a.de/C++')],
    ['++b C++11 https://a.de/C++', text('++b C++11 '), page('https://a.de/C++')],
    ['C++11 ++b https://a.de/C++', text('C++11 '), insert(text('b '), page('https://a.de/C'))],
    ['++b++c https://a.de/C++', insert(text('b')), text('c '), page('https://a.de/C++')],
    // Beside a CJK character, a run is not inside a word.
    ['本++b https://a.de/C++', text('本'), insert(text('b '), page('https://a.de/C'))],
  ]);
});

test('a run inside a word pairs across word characters alone (§4.2)', () => {
  checkParagraphs([
    ['b==ü𝐛==c', text('b'), mark(text('ü𝐛')), text('c')],
    // Characters outside the BMP: `😀` is punctuation, between the runs too, and `𠀀` is CJK, on either side of a run.
    ['b==c😀d==e', text('b==c😀d==e')],
    ['𠀀==b c==', text('𠀀'), mark(text('b c'))],
    ['==b c==𠀀', mark(text('b c')), text('𠀀')],
    // U+00A0 is whitespace, and an escape and a tag hold punctuation.
    ['b==c\u00a0d==e', text('b==c\u00a0d==e')],
    ['b==c\\*d==e', text('b==c*d==e')],
    ['b==c<i>d==e', text('b==c'), html('<i>'), text('d==e')],
  ]);
});

test('the steps at the end of an extended autolink repeat: a run, the punctuation before it, the next run (§4.2)', () => {
  const page = (url: string) => link(url, text(url));
  checkParagraphs([
    ['==https://a.de/b==.', mark(page('https://a.de/b')), text('.')],
    ['==https://a.de/b.==!', mark(page('https://a.de/b'), text('.')), text('!')],
    ['==++https://a.de/b++==', mark(insert(page('https://a.de/b')))],
    // The parentheses count over the whole link: the last `)` has no `(`, the one before the run has.
    ['==https://a.de/(b)==)', mark(page('https://a.de/(b)')), text(')')],
    ['==https://a.de/b)==)', mark(page('https://a.de/b'), text(')')), text(')')],
    ['==www.a.de/b.==!', mark(link('http://www.a.de/b', text('www.a.de/b')), text('.')), text('!')],
  ]);
});

test('a bracket that takes runs off the delimiter stack leaves the runs before it open as they were (§4.2)', () => {
  const page = (url: string) => link(url, text(url));
  checkParagraphs([
    ['[==b](c) https://a.de/?q=d==', link('c', text('==b')), text(' '), page('https://a.de/?q=d==')],
    ['![==b](c) https://a.de/?q=d==', image('c', text('==b')), text(' '), page('https://a.de/?q=d==')],
    ['==b [c==](d) https://a.de==', mark(text('b '), link('d', text('c==')), text(' '), page('https://a.de'))],
    // Brackets that form nothing leave their runs on the stack.
    ['[==b] https://a.de==', text('['), mark(text('b] '), page('https://a.de'))],
  ]);
  assert.deepEqual(read('[^==b] https://a.de/?q=d==\n\n[^==b]: c\n').blocks[0],
    paragraph({ type: 'footnoteReference', label: '==b' }, text(' '), page('https://a.de/?q=d==')));
});

test('a `www.` autolink may directly follow a run of 2 `=` or `+` that is not inside a word (§4.2)', () => {
  const page = link('http://www.a.de', text('www.a.de'));
  checkParagraphs([
    ['==www.a.de==', mark(page)],
    ['++www.a.de++', insert(page)],
    ['b++www.a.de++', text('b++www.a.de++')],
    ['++a b==www.a.de++', insert(text('a b==www.a.de'))],
    // Beside punctuation or a CJK character, a run is not inside a word.
    ['b.++www.a.de++', text('b.'), insert(page)],
    ['本==www.a.de==', text('本'), mark(page)],
    ['==++www.a.de++==', mark(insert(page))],
    ['==a.www.a.de==', mark(text('a.www.a.de'))],
    ['=www.a.de', text('=www.a.de')],
    ['===www.a.de', text('===www.a.de')],
    ['+www.a.de +++www.a.de', text('+www.a.de +++www.a.de')],
    // The run is the one that the inline reader read: one of 1 after an escaped `=`, one of 2 after an escaped `\`.
    ['\\==www.a.de', text('==www.a.de')],
    ['\\\\==www.a.de', text('\\=='), page],
  ]);
});

test('an e-mail autolink sees a text that the runs of delimiters cut as one text', () => {
  const address = (value: string) => link(`mailto:${value}`, text(value));
  checkParagraphs([
    ['a+b@c.de', address('a+b@c.de')],
    ['a_b@c.de', address('a_b@c.de')],
    ['a++b@c.de', address('a++b@c.de')],
    // It forms inside the own inlines that hold inlines, and not inside literal text.
    ['==a@b.de== <m lang=a>c@d.ef</m>', mark(address('a@b.de')), text(' '), span({ lang: 'a' }, address('c@d.ef'))],
    ['x^a@b.de^ $a@b.de$', text('x'), superscript('a@b.de'), text(' '), math('a@b.de')],
  ]);
});

test('no link holds a link, at any depth: the inner one is its text (§4.6)', () => {
  checkParagraphs([
    ['[a <b@c.de> **<https:d>**](e) <https:f>',
      link('e', text('a b@c.de '), { type: 'strong', children: [text('https:d')] }), text(' '), link('https:f', text('https:f'))],
    ['[a <https:b> ![c <https:d>](e)](f)', link('f', text('a https:b '), image('e', text('c https:d')))],
    // An e-mail address after the autolink.
    ['[<https:a> b@c.de](d)', link('d', text('https:a b@c.de'))],
    // An image is no link.
    ['![a <https:b>](c) d', image('c', text('a '), link('https:b', text('https:b'))), text(' d')],
    ['[a <https:b>]', text('[a '), link('https:b', text('https:b')), text(']')],
  ]);
});

test('an image block and a resource block keep their reference, a use of the definition', () => {
  const reference = { kind: 'full', label: 'r' };
  const definition = (label: string) => ({ type: 'definition', label, url: `/${label}` });
  assert.deepEqual(read('![a][r]\n\n[r]: /r\n'), {
    blocks: [{ ...imageBlock('/r', text('a')), reference }, definition('r')],
    warnings: [],
  });
  // So does a link in a caption; a definition without a use still warns.
  assert.deepEqual(read('<m video>[a][r]\n*[b][s]*</m>\n\n[r]: /r\n[s]: /s\n[t]: /t\n'), {
    blocks: [
      { type: 'videoBlock', url: '/r', reference, label: [text('a')],
        caption: [{ ...link('/s', text('b')), reference: { kind: 'full', label: 's' } }] },
      definition('r'), definition('s'), definition('t'),
    ],
    warnings: ['definition/unused 6:1-6:4'],
  });
});

test('a block-ID line after an image block or a resource block names it, and no other paragraph (§3.1)', () => {
  assert.deepEqual(read('![a](b)\n{#x}\n'), { blocks: [{ ...imageBlock('b', text('a')), id: 'x' }], warnings: [] });
  assert.deepEqual(read('![a](b)\n*c*\n{#x}\n'),
    { blocks: [{ ...imageBlock('b', text('a')), id: 'x', caption: [text('c')] }], warnings: [] });
  assert.deepEqual(read('<m audio>[a](b)</m>\n{#x}\n'),
    { blocks: [{ type: 'audioBlock', url: 'b', id: 'x', label: [text('a')] }], warnings: [] });
  // After a paragraph that a blank line ends, the line is a paragraph of its own.
  assert.deepEqual(read('![a](b) c\n\n{#x}\n'), {
    blocks: [paragraph(image('b', text('a')), text(' c')), paragraph(text('{#x}'))],
    warnings: ['block-id/unattached 3:1-3:5'],
  });
});

test('an image alone in a term, a heading, a table cell or a credit stays an image: only paragraphs are visited', () => {
  const picture = image('b', text('a'));
  assert.deepEqual(read('# ![a](b)\n').blocks, [{ type: 'heading', level: 1, children: [picture] }]);
  assert.deepEqual(read('![a](b)\n: ![a](b)\n').blocks, [{ type: 'definitionList', children: [{
    type: 'definitionItem', tight: true, term: [picture],
    children: [{ type: 'definitionDetails', children: [imageBlock('b', text('a'))] }],
  }] }]);
  const cell = (...children: object[]) => ({ type: 'tableRow', children: [{ type: 'tableCell', children }] });
  assert.deepEqual(read('|![a](b)|\n|-|\n|<m lang=c>![a](b)</m>|\n').blocks, [
    { type: 'table', align: ['none'], head: cell(picture), body: [cell(span({ lang: 'c' }, picture))] },
  ]);
  assert.deepEqual(read('> q\n>\n> -- ![a](b)\n').blocks,
    [{ type: 'blockQuote', children: [paragraph(text('q'))], attribution: [picture] }]);
  // A resource needs a paragraph too, but a download.
  assert.deepEqual(read('# <m video>[a](b)</m>\n').warnings, ['resource/content 1:3-1:12']);
  assert.deepEqual(read('# <m download>[a](b)</m>\n'), {
    blocks: [{ type: 'heading', level: 1, children: [{ type: 'metadataSpan', kind: 'download', children: [link('b', text('a'))] }] }],
    warnings: [],
  });
});

test('a paragraph of one link around an image stays, beside one that becomes a block (§5.1, §5.3)', () => {
  assert.deepEqual(read('![a](u)\n\n[![b](v)](w)\n'), {
    blocks: [imageBlock('u', text('a')), paragraph(link('w', image('v', text('b'))))],
    warnings: [],
  });
});

test('a caption tail follows the spaces that a line break takes from the end of its line (§5.1, §5.3)', () => {
  // The space leaves an empty text, which goes before the spans and the blocks form (§1.5 step 3).
  const caption = [text('c')];
  assert.deepEqual(read('![a](b) \n*c*\n'), { blocks: [{ ...imageBlock('b', text('a')), caption }], warnings: [] });
  assert.deepEqual(read('<m video>[a](b) \n*c*</m>\n'),
    { blocks: [{ type: 'videoBlock', url: 'b', label: [text('a')], caption }], warnings: [] });
});

test('an image block starts after the definitions and the task marker of its paragraph', () => {
  assert.deepEqual(read('[r]: /r\n![a][r]\n').blocks, [
    { type: 'definition', label: 'r', url: '/r' },
    { ...imageBlock('/r', text('a')), reference: { kind: 'full', label: 'r' } },
  ]);
  assert.deepEqual(read('- [x] <m lang=c>![a](b)</m>\n').blocks, [{ type: 'list', ordered: false, tight: true, children: [
    { type: 'listItem', checked: true, children: [{ ...imageBlock('b', text('a')), attrs: { lang: 'c' } }] },
  ] }]);
});

test('a tag that stays keeps its text as written and warns once, also inside a span around it (§5.2)', () => {
  assert.deepEqual(read('<m lang=a>x <m  VIDEO="1" >b</m > y</m>'), {
    blocks: [paragraph(span({ lang: 'a' }, text('x '), html('<m  VIDEO="1" >'), text('b'), html('</m >'), text(' y')))],
    warnings: ['metadata/attributes 1:13-1:28'],
  });
  assert.deepEqual(read('<m lang=a><m video>b</m></m>'), {
    blocks: [paragraph(span({ lang: 'a' }, html('<m video>'), text('b'), html('</m>')))],
    warnings: ['resource/content 1:11-1:20'],
  });
  assert.deepEqual(read('<m lang=a>b<m\n/></m> <m lang=c>'), {
    blocks: [paragraph(span({ lang: 'a' }, text('b'), html('<m\n/>')), text(' '), html('<m lang=c>'))],
    warnings: ['metadata/unpaired 1:12-2:3', 'metadata/unpaired 2:8-2:18'],
  });
  // Tags of other names, one that only starts with `m` among them, are no m tags.
  assert.deepEqual(read('<mm lang=a>b</mm> <M lang=a>c</M>').warnings, []);
});

test('a tab or a `/` ends the name of an m tag, and a data name is one from end to end (§5.2)', () => {
  checkParagraphs([['<m\tlang=en>x</m>', span({ lang: 'en' }, text('x'))]]);
  // Alone on its line, the tag is an HTML block.
  assert.deepEqual(read('a <m/>'),
    { blocks: [paragraph(text('a '), html('<m/>'))], warnings: ['metadata/unpaired 1:3-1:7'] });
  for (const [tag, range] of [['<m xdata-a=b>', '1:1-1:14'], ['<m data-a:b=c>', '1:1-1:15']] as const) {
    assert.deepEqual(read(`${tag}x</m>`),
      { blocks: [paragraph(html(tag), text('x'), html('</m>'))], warnings: [`metadata/attributes ${range}`] });
  }
});

test('`attrs` keeps the order of its attributes, and stands without an attribute only where no kind does (§5.2)', () => {
  const attrsOf = (source: string) => {
    const [only] = (read(source).blocks[0] as { children: { attrs?: object }[] }).children;
    return Object.entries(only!.attrs!);
  };
  assert.deepEqual(attrsOf('<m lang=a data-b="c d">e</m>'), [['lang', 'a'], ['data-b', 'c d']]);
  assert.deepEqual(attrsOf('<m data-b="c d" lang=a>e</m>'), [['data-b', 'c d'], ['lang', 'a']]);
  assert.deepEqual(read('<m embed lang=a>[b](c)</m>').blocks,
    [{ type: 'embedBlock', url: 'c', attrs: { lang: 'a' }, label: [text('b')] }]);
});
