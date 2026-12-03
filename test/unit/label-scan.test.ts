import assert from 'node:assert/strict';
import test from 'node:test';

import { format, parse, validate, type Inline } from '../../src/index.ts';
import { InlineTables } from '../../src/parser/inline/boundaries.ts';
import { workFor } from '../helpers/measure-work.ts';
import { doc, paragraph, text } from '../helpers/ast-builders.ts';

// A search for a label's end that started over at each `[` took twice as long for each one more: forty of them in a
// document never ended. Forward-only scanning (AGENTS.md) is what makes this input cheap.
test('open brackets end at once, however many there are', () => {
  for (const text of ['['.repeat(64), '!['.repeat(64), `${'['.repeat(64)}x`, `${'[['.repeat(64)}a]`]) {
    assert.equal(parse(text).status, 'ok');
  }
});

test('a label still sees the complete links inside it, and only those', () => {
  assert.equal(parse('[a [b](u) c](v)').status, 'invalid');
  assert.deepEqual(parse('[a [b] c](v)').document?.children, [paragraph([link('v', text('a [b] c'))])]);
  assert.match(JSON.stringify(parse('![^a](u)')), /"type":"imageBlock","src":"u"/);
});

test('a destination opener in code leaves the label closer visible inside the wrapper', () => {
  const source = 'p <i>[x `![^n](a`](v)</i>) y](u) q';
  const result = parse(source);
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.document.children[0], { type: 'paragraph', children: [
    { type: 'text', value: 'p ' },
    { type: 'em', children: [
      { type: 'link', href: 'v', children: [{ type: 'text', value: 'x ' }, { type: 'inlineCode', value: '![^n](a' }] },
    ] },
    { type: 'text', value: ') y](u) q' },
  ] });
  assert.equal(parse('x <i>[x `[y](u`</i>) z](w)').status, 'ok');
});

test('a committed destination reports the fault visible inside its wrapper', () => {
  for (const [body, fault] of [
    ['u ', 'not closed with'], ['<u', 'has no `>`'], ['u "t', 'title is not closed'],
    ['a(b', 'unbalanced parenthesis'], ['u "t" ', 'malformed title'],
  ] as const) {
    const parsed = parse('p <i>[x](' + body + '</i>)');
    assert.equal(parsed.status, 'invalid');
    assert.equal(parsed.diagnostics[0]?.category, 'syntax');
    assert.equal(parsed.diagnostics[0]?.severity, 'error');
    assert.ok(parsed.diagnostics[0]?.message?.includes(fault), body);
  }
});

test('code spans and math bind before link and image brackets', () => {
  for (const [source, children] of [
    ['[a `]` b](u)', [{ type: 'text', value: 'a ' }, { type: 'inlineCode', value: ']' }, { type: 'text', value: ' b' }]],
    ['[a `[` b](u)', [{ type: 'text', value: 'a ' }, { type: 'inlineCode', value: '[' }, { type: 'text', value: ' b' }]],
    ['[$`]`$ x](u)', [{ type: 'inlineMath', value: ']' }, { type: 'text', value: ' x' }]],
    ['[`[^n]` syntax](u)', [{ type: 'inlineCode', value: '[^n]' }, { type: 'text', value: ' syntax' }]],
  ] satisfies [string, Inline[]][]) {
    const read = parse(source + '\n', { strict: true });
    assert.equal(read.status, 'ok');
    assert.deepEqual(read.document.children, [{ type: 'paragraph', children: [{ type: 'link', href: 'u', children }] }]);
    assert.deepEqual(format(read.document), { status: 'ok', source: source + '\n', diagnostics: [] });
  }
  const image = parse('![`]`](u)\n', { strict: true });
  assert.equal(image.status, 'ok');
  assert.deepEqual(image.document.children, [{ type: 'imageBlock', src: 'u', alt: [{ type: 'inlineCode', value: ']' }] }]);
  assert.deepEqual(parse('[a `](u)` b\n', { strict: true }).document?.children, [{ type: 'paragraph', children: [
    { type: 'text', value: '[a ' }, { type: 'inlineCode', value: '](u)' }, { type: 'text', value: ' b' },
  ] }]);
});

test('the writer protects a literal link closer after code containing a bracket', () => {
  const tree = doc([paragraph([text('[a '), { type: 'inlineCode', value: ']' }, text(' b](u)')])]);
  const source = '[a `]` b\\](u)\n';
  assert.deepEqual(format(tree), { status: 'ok', source, diagnostics: [] });
  assert.deepEqual(parse(source, { strict: true }).document, tree);
});

test('verbatim payloads preserve the target, following tokens and hard breaks', () => {
  for (const [source, kinds, targets] of [
    ['[^a`^ b](u) ^c`^](v)', ['link', 'text', 'sup', 'text'], ['u']],
    ['[~a`~ b](u) ~c`~](v)', ['link', 'text', 'sub', 'text'], ['u']],
    ['[^$`^ b](u) ^x`$^](v)', ['link', 'text', 'sup', 'text'], ['u']],
    ['[<m data-x=`>a</m> b](u) <m data-x=`>c</m>](v)', ['link', 'text', 'metadataSpan', 'text'], ['u']],
    ['x [^`^ key](u) or `code`', ['text', 'link', 'text', 'inlineCode'], ['u']],
    ['[H~`~O](u) and `code`', ['link', 'text', 'inlineCode'], ['u']],
    ['![x^`^](u) and `code`', ['inlineImage', 'text', 'inlineCode'], ['u']],
    ['[^a`^ b](u) [c](w) ^d`^](v)', ['link', 'text', 'link', 'text', 'sup', 'text'], ['u', 'w']],
    ['[^`^](u)\\\n`code`', ['link', 'hardBreak', 'inlineCode'], ['u']],
    ['p [^a`^ `]` c](u)', ['text', 'link'], ['u']],
  ] as const) {
    const read = parse(source + '\n', { readBack: true });
    assert.equal(read.status, 'ok', source);
    const block = read.document.children[0]!;
    assert.equal(block.type, 'paragraph');
    assert.deepEqual(block.children.map(node => node.type), kinds);
    assert.deepEqual(block.children.flatMap(node => node.type === 'link' ? [node.href] : node.type === 'inlineImage' ? [node.src] : []), targets);
  }
  for (const [source, message] of [
    ['[a <https://x/`> b](u) `c`', 'nested autolink'],
    ['[a [^n](`) b](u) `c`', 'nested link'],
    ['[a <https://x/]> b](u)', 'nested autolink'],
  ] as const) {
    const result = parse(source);
    assert.equal(result.status, 'invalid', source);
    const fault = result.diagnostics[0]!;
    assert.deepEqual([fault.category, fault.severity], ['syntax', 'error']);
    assert.ok(fault.message?.includes(message), source);
  }
});

for (const token of [
  { type: 'inlineCode', value: ']' }, { type: 'inlineMath', value: ']' },
  { type: 'metadataSpan', attrs: { dataAttrs: { x: 'a ] b' } }, children: [text('x')] },
  { type: 'inlineImage', src: 'x]', title: '] title', alt: [text('i')] },
] satisfies Inline[]) {
  test(token.type + ' keeps its brackets inside a label and beside a literal opener', () => {
    for (const contents of [
      [{ type: 'link' as const, href: 'u', children: [text('a '), token, text(' b')] }, text(' and '), { type: 'inlineCode' as const, value: 'c' }],
      [text('[a '), token, text(' b](u)')],
    ] satisfies Inline[][]) {
      const tree = doc([paragraph(contents)]);
      const written = format(tree);
      assert.equal(written.status, 'ok', JSON.stringify(tree));
      assert.deepEqual(parse(written.source, { strict: true }).document, tree);
      assert.deepEqual(format(parse(written.source).document!), written);
    }
  });
}
for (const token of [
  { type: 'autolink', kind: 'url', value: 'https://x/]' },
  { type: 'autolink', kind: 'email', value: 'a@b.co' },
  { type: 'footnoteReference', identifier: 'n' },
  { type: 'link', href: 'u]', children: [text('x')] },
] satisfies Inline[]) {
  const name = token.type === 'autolink' ? token.kind + ' autolink' : token.type;
  test(name + ' beside a literal label candidate reads back', () => {
    const tree = doc([paragraph([text('x [a'), token, text(' b](u)')])], token.type === 'footnoteReference'
      ? [{ type: 'footnoteDefinition', identifier: 'n', children: [text('d')] }] : []);
    const written = format(tree);
    assert.equal(written.status, 'ok');
    assert.deepEqual(parse(written.source, { strict: true }).document, tree);
    assert.deepEqual(format(parse(written.source).document!), written);
  });
}

test('escaped and referenced brackets stay text in label and wrapper bodies', () => {
  for (const label of ['a \\] b', 'a &#93; b', 'a <i>\\]</i> b', 'a <b>\\]</b> b']) {
    const read = parse('[' + label + '](u)', { readBack: true });
    assert.equal(read.status, 'ok');
    const block = read.document.children[0]!;
    assert.equal(block.type, 'paragraph');
    assert.equal(block.children[0]?.type, 'link');
  }
});

for (const source of [
  '[a <m lang=de>~x</m>`~`](u) `y` z](v)',
  '[<i>^</i>^`^](u)\\`](v)',
  '![a<b>^x</b>$`^`$](u) $`y`$ z](v)',
  '[a <m lang=de>~x</m>`~`](u) `y`',
  '[a <i>~x</i>`~`](u) `y` z](v)',
  '[a <i>^x</i>`^ b] c` d](u)',
  '[<i>[</i>](u) b](v)',
  '[<i>![</i>](s) b](v)',
  '![de<i>[</i>ta](u)',
  '[<m lang=en>\\</m>](u)',
  '[<i>![</i>](s) b]',
  '[<i>ok</i> <b>^x</b>^ here]',
]) {
  test('a wrapper bounds its tokens in ' + source, () => {
    const read = parse(source);
    assert.equal(read.status, 'ok');
    const written = format(read.document);
    assert.equal(written.status, 'ok');
    assert.deepEqual(parse(written.source, { strict: true }).document, read.document);
  });
}

for (const [source, reason] of [
  ['[<i>`x</i>]` z](u)', 'unclosed inline code'],
  ['![<i>$`x</i>]`$ z](u)', 'unclosed inline math'],
  ['[<m video>[</m>](s) b](v)', 'typed resource requires exactly one primary link'],
  ['[<i><m data-x="a </i> b">t</m> z](u)', 'unclosed quoted resource attribute'],
  ['[<i><m data-x="a </i> b">t</m> z]', 'unclosed quoted resource attribute'],
] as const) {
  test('a token unfinished inside its wrapper reports its own fault in ' + source, () => {
    for (const strict of [false, true]) {
      const result = parse(source, { strict });
      assert.equal(result.status, 'invalid');
      const fault = result.diagnostics[0]!;
      assert.deepEqual([fault.category, fault.severity], [source.startsWith('[<m video>') ? 'semantic' : 'syntax', 'error']);
      assert.ok(fault.message?.includes(reason));
    }
  });
}

test('a search ends at its exposed bracket or the end of its owning scope', () => {
  for (const source of ['[a] <i>~x</i>`~`', '<i>[a</i> <b>^x</b>^', '[[x  \n](u)']) {
    assert.equal(parse(source).status, 'ok', source);
  }
});

test('the writer protects a literal opener whose search would cross a wrapper end', () => {
  for (const source of ['\\[<m lang=en>\\</m>', 'p \\[<m lang=en>~x</m>`~` d', '\\[<m lang=en>~~x</m>`~`', '[<m lang=en>\\\\</m>](u)']) {
    const read = parse(source);
    assert.equal(read.status, 'ok', source);
    const written = format(read.document);
    assert.equal(written.status, 'ok', source);
    assert.deepEqual(parse(written.source, { strict: true }).document, read.document);
  }
});

test('retrying a tilde spelling in a label discards the previous token boundary', () => {
  for (const value of ['~~~~)', '~~']) {
    const tree = doc([paragraph([{ type: 'link', href: 'u', children: [text(value)] }, text('~')])]);
    const written = format(tree);
    assert.equal(written.status, 'ok');
    assert.deepEqual(parse(written.source, { strict: true }).document, tree);
  }
});

test('the bracketed autolink owns its closing bracket before label-content validation', () => {
  const ordinary = '[foo<https://example.com/?search=](uri)>\n';
  assert.deepEqual(parse(ordinary, { strict: true }).document?.children, [paragraph([
    text('[foo'), { type: 'autolink', kind: 'url', value: 'https://example.com/?search=](uri)' },
  ])]);
  const candidate = '[a <https://x/]> b](u)';
  const tables = new InlineTables(candidate, 0, candidate.length, workFor(candidate));
  assert.equal(tables.carrier(0, { start: 0, end: candidate.length })?.close, candidate.lastIndexOf(']'));
});

test('a direct label commits before bare URL recognition', () => {
  for (const source of ['[https://example.com](https://example.com)', '[see https://x.org](u)']) {
    for (const strict of [false, true]) {
      const read = parse(source + '\n', { strict });
      assert.equal(read.status, 'invalid', source);
      const fault = read.diagnostics[0]!;
      assert.deepEqual([fault.category, fault.severity], ['syntax', 'error']);
      assert.match(fault.message!, /nested autolink/u);
    }
  }
});

test('a bare URL leaves the bracket that ends its candidate to Text', () => {
  for (const middle of [' b ', ' b](u) ']) {
    const source = '[see https://x.org/a]' + middle + '[next](v)\n';
    const tree = doc([paragraph([
      text('[see '), { type: 'autolink', kind: 'url', value: 'https://x.org/a' },
      text(']' + middle), link('v', text('next')),
    ])]);
    assert.deepEqual(parse(source).document, tree);
    const written = format(tree);
    assert.equal(written.status, 'ok');
    assert.equal(written.source, '[see <https://x.org/a>]' + middle + '[next](v)\n');
  }
});

test('a bare URL beside a wrapper stops at an open label boundary', () => {
  const source = '[http://x/] <i>^a</i>](u)^';
  const contents: Inline[] = [
    text('['), { type: 'autolink', kind: 'url', value: 'http://x/' }, text('] '),
    { type: 'em', children: [text('^a')] }, text('](u)^'),
  ];
  assert.deepEqual(parse(source).document?.children, [paragraph(contents)]);
  const table = parse('| ' + source + ' | b |\n| --- | --- |').document?.children[0];
  assert.equal(table?.type, 'table');
  assert.deepEqual(table.head.cells[0]?.children, contents);
});

test('a backtick in a bare URL leaves the nested autolink visible in the alt', () => {
  const result = parse('![a https://x/` b](u) `c`');
  assert.equal(result.status, 'invalid');
  assert.match(result.diagnostics[0]!.message!, /nested autolink/u);
});

const link = (href: string, ...children: Inline[]): Inline => ({ type: 'link', href, children });
const sup = (value: string): Inline => ({ type: 'sup', value });

test('a script delimiter in a label leaves its closing bracket to the link', () => {
  for (const [source, children] of [
    ['[~user](https://example.org/~user)', [link('https://example.org/~user', text('~user'))]],
    ['See [~a](/a),[~b](/b).', [text('See '), link('/a', text('~a')), text(','), link('/b', text('~b')), text('.')]],
    ['Edit [~/.a](a)/[~/.b](b).', [text('Edit '), link('a', text('~/.a')), text('/'), link('b', text('~/.b')), text('.')]],
    ['[x^2](a),[x^3](b)', [link('a', text('x^2')), text(','), link('b', text('x^3'))]],
    ['[first^](a)[^](b)', [link('a', text('first^')), link('b', text('^'))]],
    ['[^C](u)/[^D](v)', [link('u', text('^C')), text('/'), link('v', text('^D'))]],
    ['[^1](u)^', [link('u', text('^1')), text('^')]],
    ['[^C](u)^', [link('u', text('^C')), text('^')]],
    ['<b>[~a](u)</b>~', [{ type: 'strong', children: [link('u', text('~a'))] }, text('~')]],
    ['[<i>^a</i>](u)^', [link('u', { type: 'em', children: [text('^a')] }), text('^')]],
    ['<i>[x^a](u)</i>^', [{ type: 'em', children: [link('u', text('x^a'))] }, text('^')]],
    ['[cited^[1]^](u)', [link('u', text('cited'), sup('[1]'))]],
    ['[x ^a[b^ c](u)', [text('[x ^a'), link('u', text('b^ c'))]],
    ['[a <i>^x</i>]^ b](u)', [text('[a '), { type: 'em', children: [text('^x')] }, text(']^ b](u)')]],
    ['[a x^![^n](u) b](u)', [link('u', text('a x^'), { type: 'inlineImage', src: 'u', alt: [text('^n')] }, text(' b'))]],
    ['a^b[c](u)^', [text('a'), sup('b[c](u)')]],
    ['[a ^x[b](v)y^ c](u)', [link('u', text('a '), sup('x[b](v)y'), text(' c'))]],
  ] satisfies [string, Inline[]][]) {
    const tree = doc([paragraph(children)]);
    assert.deepEqual(parse(source).document, tree, source);
    const written = format(tree);
    assert.equal(written.status, 'ok', source);
    assert.deepEqual(parse(written.source, { strict: true }).document, tree);
  }
  for (const [source, message] of [
    ['[x ^a[^n]b^ c](u)', /nested footnote reference/u],
    ['[x ^[`^ b](u) `c` d](v)', /unclosed inline code/u],
  ] as const) {
    const result = parse(source);
    assert.equal(result.status, 'invalid');
    const fault = result.diagnostics[0]!;
    assert.deepEqual([fault.category, fault.severity], ['syntax', 'error']);
    assert.match(fault.message!, message);
  }
});

test('superscripts and subscripts keep escaped brackets and literal backticks in a label', () => {
  const value = String.raw`\[1\]`;
  for (const [source, tree] of [
    [String.raw`[x^${value}^](u)`, doc([paragraph([link('u', text('x'), sup(value))])])],
    [String.raw`![x~\]~](u)`, doc([{ type: 'imageBlock', src: 'u', alt: [text('x'), { type: 'sub', value: '\\]' }] }])],
    [String.raw`[~a\]b~](v)`, doc([paragraph([link('v', { type: 'sub', value: 'a\\]b' })])])],
    [String.raw`x^${value}^`, doc([paragraph([text('x'), sup(value)])])],
    [String.raw`[x^${value}^] y`, doc([paragraph([text('[x'), sup(value), text('] y')])])],
    [String.raw`[x^a\*b^](u)`, doc([paragraph([link('u', text('x'), sup('a\\*b'))])])],
    [String.raw`[x^a\^](u)`, doc([paragraph([link('u', text('x'), sup('a\\'))])])],
    ['[x ^a`b^ c](u) `d`', doc([paragraph([link('u', text('x '), sup('a`b'), text(' c')), text(' '), { type: 'inlineCode', value: 'd' }])])],
  ] as const) {
    assert.deepEqual(parse(source).document, tree, source);
    assert.equal(validate(tree).status, 'ok', source);
    const written = format(tree);
    assert.equal(written.status, 'ok', source);
    assert.deepEqual(parse(written.source, { strict: true }).document, tree);
  }
});

test('a reference stays separate from a link or image whose label contains a caret', () => {
  for (const [tail, nodes] of [
    ['![^a^](i)', [{ type: 'inlineImage', src: 'i', alt: [sup('a')] }]],
    ['![a^](i)', [{ type: 'inlineImage', src: 'i', alt: [text('a^')] }]],
    ['[^2](u)', [link('u', text('^2'))]],
    ['[y^2^](u)', [link('u', text('y'), sup('2'))]],
    ['![E=mc^2^](i)', [{ type: 'inlineImage', src: 'i', alt: [text('E=mc'), sup('2')] }]],
    [',[^2](u)', [text(','), link('u', text('^2'))]],
  ] satisfies [string, Inline[]][]) {
    const tree = doc([paragraph([text('x'), { type: 'footnoteReference', identifier: '1' }, ...nodes])],
      [{ type: 'footnoteDefinition', identifier: '1', children: [text('d')] }]);
    const source = 'x[^1]' + tail + '\n\n[^1]: d\n';
    assert.deepEqual(parse(source, { strict: true }).document, tree);
    assert.deepEqual(format(tree), { status: 'ok', source, diagnostics: [] });
  }
});

test('validation names a bracketed script in a label, including nested image alts', () => {
  for (const type of ['sup', 'sub'] as const) for (const value of ['][', ']', String.raw`\\]`]) {
    const tree = doc([paragraph([link('u', { type: 'inlineImage', src: 'v', alt: [
      { type: 'deletion', children: [{ type, value }] },
    ] })])]);
    const result = validate(tree, { identity: 'required' });
    assert.equal(result.status, 'invalid');
    assert.match(result.diagnostics[0]!.message!, /block id required/u);
    assert.match(result.diagnostics[1]!.message!, type === 'sup' ? /superscript.*bracket/u : /subscript.*bracket/u);
  }
});

for (const [kind, spelling, children] of [
  ['escape', '~x\\]', [text('~x]')]],
  ['entity', '~x&#93;', [text('~x]')]],
  ['code span', '~x`]`', [text('~x'), { type: 'inlineCode', value: ']' }]],
  ['inline math', '~x$`]`$', [text('~x'), { type: 'inlineMath', value: ']' }]],
  ['wrapper tag', '<m data-x=]>m</m>~x', [
    { type: 'metadataSpan', attrs: { dataAttrs: { x: ']' } }, children: [text('m')] }, text('~x'),
  ]],
] satisfies [string, string, Inline[]][]) {
  test(kind + ' protects its label bracket before a later tilde', () => {
    const source = '[' + spelling + '](u)~';
    const tree = doc([paragraph([link('u', ...children), text('~')])]);
    assert.deepEqual(parse(source).document, tree);
    const written = format(tree);
    assert.equal(written.status, 'ok');
    assert.deepEqual(parse(written.source, { strict: true }).document, tree);
    assert.deepEqual(format(parse(written.source).document!), written);
  });
}

test('a bracket in a bracketed autolink exposes the nested anchor before a later tilde', () => {
  const rejected = parse('[~x<https://x/]>](u)~');
  const error = rejected.diagnostics[0]!;
  assert.deepEqual([error.category, error.severity], ['syntax', 'error']);
  assert.match(error.message!, /nested autolink/u);
});

test('validation names an unpaired bracket in an inline image alt or a block resource label', () => {
  for (const [tree, message] of [
    [doc([paragraph([text('p '), { type: 'inlineImage', src: 's', alt: [{ type: 'sup', value: ']' }] }])]), /superscript containing an unpaired bracket/u],
    [doc([{ type: 'videoBlock', src: 's', label: [{ type: 'sub', value: '[' }] }]), /subscript containing an unpaired bracket/u],
  ] as const) {
    const checked = validate(tree);
    assert.equal(checked.status, 'invalid');
    const error = checked.diagnostics[0]!;
    assert.deepEqual([error.category, error.severity], ['semantic', 'error']);
    assert.match(error.message!, message);
  }
});
