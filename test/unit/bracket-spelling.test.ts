import assert from 'node:assert/strict';
import test from 'node:test';
import { type Document, type Inline, format, parse } from '../../src/index.ts';
import { doc, listItem, paragraph, text, unorderedList } from '../helpers/ast-builders.ts';
import { checkBracketSpelling } from '../helpers/bracket-spelling.ts';

const link = (...children: Inline[]): Inline => ({ type: 'link', href: 'u', children });
const emphasis = (value: string): Inline => ({ type: 'em', children: [text(value)] });
const line = (...children: Inline[]) => doc([paragraph(children)]);
const row = (first: string, ...rest: string[]) => doc([{
  type: 'table', alignments: ['default', ...rest.map(() => 'default' as const)], body: [],
  head: { type: 'tableRow', cells: [first, ...rest].map(value => ({ type: 'tableCell', children: [text(value)] })) },
}]);

const contexts: [string, (value: string) => Document][] = [
  ['in a paragraph', value => line(text(value))],
  ['in a link label', value => line(link(text(value)))],
  ['after a link', value => line(link(text('x')), text(value))],
  ['before an unpaired script', value => line(text(value), { type: 'sup', value: ']' })],
  ['in emphasis in a label', value => line(link(emphasis(value)))],
  ['in emphasis after an open bracket', value => line(text('[a'), emphasis(value))],
  ['in image alt text', value => line(text('x'), { type: 'inlineImage', src: 'u', alt: [text(value)] })],
  ['after a cell opener', value => row('[', value)],
  ['before a cell destination', value => row(value, '](u)')],
  ['between a cell opener and a destination', value => row('[', value, '](u)')],
];

function* products(prefix: string): Generator<string> {
  if (prefix) yield prefix;
  if (prefix.length < 5) for (const unit of '[]()^a') yield* products(prefix + unit);
}

test('a task-shaped Text prefix takes a block escape only if its close stayed plain', () => {
  for (const [value, source] of [['[x] item', '- \\[x] item\n'], ['[x](u)', '- [x\\](u)\n']] as const) {
    const tree = doc([unorderedList([listItem([paragraph([text(value)])])])]);
    const written = format(tree);
    assert.equal(written.status, 'ok');
    assert.equal(written.source, source);
    const read = parse(source);
    assert.equal(read.status, 'ok');
    assert.deepEqual(read.document, tree);
    checkBracketSpelling(source, read);
  }
});

test('only the nonempty initial paragraph label takes the definition escape', () => {
  for (const tree of [line(text('[a]: b')), line(text('[^n]: b')), line(text('[]: b')),
    line(text('x [a]: b')), line(text('[a [b]: c]: d')), row('[a]: b', '[^n]: b')]) {
    const written = format(tree);
    assert.equal(written.status, 'ok');
    const read = parse(written.source, { strict: true });
    assert.equal(read.status, 'ok', written.source);
    assert.deepEqual(read.diagnostics, [], written.source);
    assert.deepEqual(read.document, tree);
    checkBracketSpelling(written.source, read);
  }
});

for (const [name, tree] of contexts) {
  test('reference bracket spelling for all short Text values ' + name, { timeout: 120_000 }, () => {
    for (const value of products('')) {
      const expected = tree(value);
      const written = format(expected);
      assert.equal(written.status, 'ok', JSON.stringify(expected));
      const read = parse(written.source, { strict: true });
      assert.equal(read.status, 'ok', written.source);
      assert.deepEqual(read.document, expected, written.source);
      checkBracketSpelling(written.source, read);
    }
  });
}

test('the definition escape protects raw label boundaries across inline nodes and breaks', () => {
  for (const [tree, source] of [
    [line(text('['), emphasis('a'), text(']: b')), '[*a*\\]: b\n'],
    [line(text('['), { type: 'inlineCode', value: 'a]: b' }), '\\[`a]: b`\n'],
    [line(text('[a'), { type: 'hardBreak' }, text('b]: c')), '[a\\\nb\\]: c\n'],
    [line(text('[a]: b](u)')), '[a\\]: b\\](u)\n'],
    [line(text('[a]: b'), { type: 'sup', value: ']' }), '\\[a]: b^]^\n'],
    [line(text('[^' + 'a'.repeat(1000) + ']: b')), '[^' + 'a'.repeat(1000) + '\\]: b\n'],
    [line(text('[' + '😀'.repeat(1000) + ']:')), '[' + '😀'.repeat(1000) + ']:\n'],
  ] as const) {
    const written = format(tree);
    assert.equal(written.status, 'ok');
    assert.equal(written.source, source);
    const read = parse(source, { strict: true });
    assert.equal(read.status, 'ok');
    assert.deepEqual(read.document, tree);
    checkBracketSpelling(source, read);
  }
});

test('canonical paragraphs and footnote content protect every definition close in every block owner', () => {
  for (const [prefix, suffix] of [['', ''], ['- ', ''], ['> ', ''], ['::: Warning\n', ':::\n'], ['x[^n]\n\n[^n]: ', '']]) {
    const source = prefix + '[a]: b]: c]: d\n' + suffix;
    const normal = parse(source);
    assert.equal(normal.status, 'ok');
    assert.deepEqual(normal.diagnostics.map(d => d.category), ['advisory']);
    const written = format(normal.document);
    assert.equal(written.status, 'ok');
    assert.equal(written.source, prefix + '[a\\]: b\\]: c\\]: d\n' + suffix);
    const strict = parse(written.source, { strict: true });
    assert.equal(strict.status, 'ok');
    assert.deepEqual(strict.diagnostics, []);
    assert.deepEqual(strict.document, normal.document);
    checkBracketSpelling(written.source, strict);
  }
  for (const lineEnd of ['\n', '\\\n']) {
    const source = '> [a\\]: y' + lineEnd + '> ' + 'x'.repeat(991) + '\\]: c\n';
    const read = parse(source, { strict: true });
    assert.equal(read.status, 'ok');
    assert.deepEqual(read.diagnostics, []);
    checkBracketSpelling(source, read);
  }
});

test('each protected close counts towards the raw label limit and preserves its open bracket', () => {
  for (const [tree, source] of [
    [line(text('[a]: b](u)]: c')), '[a\\]: b\\](u)\\]: c\n'],
    [line(text('[a]: b] x]: c')), '[a\\]: b] x]: c\n'],
    [line(text('[a]: b'), { type: 'hardBreak' }, text('d]: c')), '[a\\]: b\\\nd\\]: c\n'],
    [line(text('[a]: b'), { type: 'inlineCode', value: 'x]:' }), '\\[a]: b`x]:`\n'],
    [line(text('[^n]: ' + 'x'.repeat(991)), { type: 'inlineCode', value: 'a]:' }), '\\[^n]: ' + 'x'.repeat(991) + '`a]:`\n'],
    [line(text('[^n]: ' + 'x'.repeat(993) + ']:')), '[^n\\]: ' + 'x'.repeat(993) + '\\]:\n'],
    [line(text('[' + '😀'.repeat(996) + ']:]:')), '[' + '😀'.repeat(996) + '\\]:\\]:\n'],
    [line(text('[' + '😀'.repeat(997) + ']:]:')), '[' + '😀'.repeat(997) + '\\]:]:\n'],
  ] as const) {
    const written = format(tree);
    assert.equal(written.status, 'ok');
    assert.equal(written.source, source);
    const read = parse(source, { strict: true });
    assert.equal(read.status, 'ok');
    assert.deepEqual(read.diagnostics, []);
    assert.deepEqual(read.document, tree);
    checkBracketSpelling(source, read);
  }
});

test('a structural link opener before a close in code preserves both nodes', () => {
  const code: Inline = { type: 'inlineCode', value: 'a]: b' };
  const wrapper: Inline = { type: 'metadataSpan', attrs: { lang: 'de' }, children: [text('x]: y'), code] };
  for (const [tree, source] of [
    [line(link(code)), '[`a]: b`](u)\n'],
    [line(link(wrapper)), '[<m lang=de>x]: y`a]: b`</m>](u)\n'],
  ] as const) {
    const written = format(tree);
    assert.equal(written.status, 'ok');
    assert.equal(written.source, source);
    const read = parse(source, { strict: true });
    assert.equal(read.status, 'ok');
    assert.deepEqual(read.document, tree);
    assert.deepEqual(read.diagnostics.map(d => d.category), ['advisory']);
    assert.match(read.diagnostics[0]!.message!, /no link-reference definitions/u);
    checkBracketSpelling(source, read);
  }
});
