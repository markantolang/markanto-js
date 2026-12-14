import assert from 'node:assert/strict';
import test from 'node:test';
import type { Document, Inline, Paragraph } from '../../src/ast.ts';
import { paragraphLineProblem } from '../../src/parser/paragraph.ts';
import { domainDiagnostics } from '../../src/validator/validate.ts';
import { writeDocument } from '../../src/formatter/write.ts';
import { InlineWork } from '../../src/parser/inline/work.ts';
import { type Diagnostic, checkCanonical, format, parse, validate } from '../../src/index.ts';
import { writtenClosureFault } from '../helpers/block-closure.ts';

/** Recovery owns the consumed block. Its diagnostic can point to a later line inside that block. */
function locatedFault(body: string, line: number, category: 'syntax' | 'semantic', reason: RegExp): void {
  const source = body + '\n\n# After\n';
  for (const strict of [false, true]) {
    const plain = parse(source, { strict });
    assert.equal(plain.status, 'invalid', source);
    const fault = plain.diagnostics.find(d => d.severity === 'error')!;
    assert.equal(fault.category, category);
    assert.match(fault.message!, reason);
    assert.equal(fault.range?.start.line, line);

    const read = parse(source, { strict, errorRecovery: true });
    assert.equal(read.status, 'invalid');
    const { recovery, annotations } = read;
    assert.ok(recovery && annotations);
    assert.equal(read.diagnostics.filter(d => d.severity === 'error').length, 1);
    const error = recovery.children.find(b => b.type === 'errorBlock' && b.reason === fault.message);
    assert.ok(error?.type === 'errorBlock');
    const range = annotations.forNode(error)!.range;
    assert.equal(source.slice(range.start.offset, range.end.offset), error.rawContent);
    assert.ok(range.start.offset <= fault.range.start.offset && fault.range.end.offset <= range.end.offset);
    assert.equal(recovery.children.at(-1)?.type, 'heading');
  }
  assert.equal(checkCanonical(source).status, 'invalid');
}

function canonical(source: string, expected: string): void {
  const read = parse(source);
  assert.equal(read.status, 'ok', source);
  assert.equal(validate(read.document).status, 'ok');
  const written = format(read.document);
  assert.equal(written.status, 'ok');
  assert.equal(written.source, expected);
  assert.equal(writtenClosureFault(read.document, written), null);
}

test('quote depth rises from content and an empty line cannot open a level', () => {
  for (const padding of [' ', '\t', ' \t ', '']) {
    locatedFault('> c\n> > ' + padding + '\n> > > y', 2, 'syntax', /put content/u);
  }
  locatedFault('>\n> > x', 2, 'syntax', /one quote marker/u);
  canonical('> a\n> > b\n> >  \t\n> > c\n', '> a\n> > b\n> >\n> > c\n');
  canonical('> a\n>> b\n>>> c\n>  \n>>> d\n', '> a\n> > b\n> > > c\n> > >\n> > > d\n');
});

test('a blank outer quote line preserves the previous content level', () => {
  const padded = '> a\n> > b\n>  \n> > > c\n';
  const empty = parse('> a\n> > b\n>\n> > > c\n');
  const normal = parse(padded);
  assert.equal(normal.status, 'ok');
  assert.deepEqual(normal.document, empty.document);
  const strict = parse(padded, { strict: true });
  assert.equal(strict.status, 'invalid');
  assert.ok(strict.diagnostics.some(d => d.category === 'noncanonical' && d.severity === 'error'));
});

test('an outer empty quote line cannot separate lists of the same kind', () => {
  for (const marker of ['-', '1.', ':']) {
    locatedFault('> p\n> > ' + marker + ' a\n>\n> > ' + marker + ' b', 4, 'semantic', /adjacent lists in quote/u);
  }
  locatedFault('- x\n\n  > p\n  > > - a\n  >\n  > > - b', 6, 'semantic', /adjacent lists in quote/u);
  canonical('> p\n> > - a\n> >\n> > - b\n', '> p\n> > - a\n> > - b\n');
});

test('a definition between lists reports the second list and where to move the definition', () => {
  locatedFault('- a\n[^n]: d\n- b', 3, 'semantic', /move the definition/u);
  locatedFault('1. a\n\n[^n]: d\n[^m]: e\n\n2) b\n{#b}', 6, 'semantic', /move the definition/u);
  const twoFaults = parse('- a\n[^n]: d\n- b\n{#}\n\n# After\n', { errorRecovery: true });
  assert.deepEqual(twoFaults.recovery?.children.map(b => b.type === 'errorBlock' ? b.rawContent : b.type),
    ['list', '- b', '{#}', 'heading']);
  canonical('- a\n{#a}\n[^n]: d\n- b\n', '- a\n{#a}\n\n- b\n\n[^n]: d\n');
  canonical('- a\n[^n]: d\n1. b\n', '- a\n\n1. b\n\n[^n]: d\n');
});

test('a reference is forbidden only where the label reader reaches it', () => {
  locatedFault('![^[^n]&](u)', 1, 'syntax', /nested footnote reference/u);
  locatedFault('![^x`^ ^[^n]& ^q`^](u)', 1, 'syntax', /nested footnote reference/u);
  locatedFault('<m download>[^[^n]&](u)</m>', 1, 'syntax', /nested footnote reference/u);
  locatedFault('[a [^n] b](u)', 1, 'syntax', /nested footnote reference/u);
  for (const [type, token] of [['inlineCode', '`[^n]`'], ['inlineMath', '$`[^n]`$']] as const) {
    for (const body of [token + ' ^[^n]&', '^[^n]& ' + token]) {
      locatedFault('![' + body + '](u)', 1, 'syntax', /nested footnote reference/u);
    }
    const literal = { type, value: '[^n]' };
    const document: Document = { type: 'document', footnotes: [], children: [
      { type: 'imageBlock', src: 'u', alt: [literal] },
    ] };
    assert.equal(validate(document).status, 'ok');
    const source = '![' + token + '](u)\n';
    const read = parse(source, { readBack: true });
    assert.deepEqual(read.document, document);
    canonical(source, source);
    const link = 'x [' + token + '](u)\n';
    assert.deepEqual(parse(link, { readBack: true }).document?.children, [{ type: 'paragraph',
      children: [{ type: 'text', value: 'x ' }, { type: 'link', href: 'u', children: [literal] }] }]);
    canonical(link, link);
  }
  canonical('See [`[^1]` syntax](https://example.org)\n', 'See [`[^1]` syntax](https://example.org)\n');
  canonical('[a ![`[^n] [^m]`](v) $`[^p]`$](u)\n', '[a ![`[^n] [^m]`](v) $`[^p]`$](u)\n');
  canonical('[a ![^n](v) b](u)\n', '[a ![^n](v) b](u)\n');
  canonical('[a ![b](v[^n]) c](u)\n', '[a ![b](v[^n]) c](u)\n');
});

/** These faults are decided while reading, before strict mode or read-back compares a spelling. */
function readerRefusal(source: string, category: 'syntax' | 'semantic', message: string, line: number, column: number): void {
  for (const options of [{}, { strict: true }, { readBack: true }]) {
    const read = parse(source, options);
    assert.equal(read.status, 'invalid', source);
    assert.equal(read.document, undefined);
    assert.deepEqual(read.diagnostics.map(d => [d.category, d.severity, d.message, d.range?.start.line, d.range?.start.column]),
      [[category, 'error', message, line, column]], source);
  }
}

function treeRefusal(tree: Document, message: string): void {
  for (const result of [validate(tree), format(tree)]) {
    assert.equal(result.status, 'invalid');
    assert.deepEqual(result.diagnostics.map(d => [d.category, d.severity, d.message]), [['semantic', 'error', message]]);
  }
}

test('the container TYPE alphabet applies to both the source and its NFC value', () => {
  const message = 'the normalized container name contains a forbidden character — choose another name';
  for (const form of ['fenced', 'lined'] as const) {
    const source = (type: string) => 'p\n\n' + (form === 'fenced' ? '::: ' + type + '\nx\n:::\n' : type + '\n___\n\nx\n___\n');
    readerRefusal(source('a\u1FEFb'), 'syntax', message, 3, 1);
    readerRefusal(source('a|b'), 'syntax', 'invalid TYPE character', 3, 1);
    for (const [containerType, reason] of [['a`b', message], ['e\u0301', 'invalid container type']] as const) {
      treeRefusal({ type: 'document', footnotes: [], children: [{ type: 'container', form, containerType, title: null,
        children: [{ type: 'paragraph', children: [{ type: 'text', value: 'x' }] }] }] }, reason);
    }
    canonical(source('e\u0301 Title `'), source('é Title `'));
  }
});

test('the first written block is checked after extracting footnote definitions', () => {
  const message = 'U+FEFF at the start of the lined container name would be read as a byte order mark — put a block before the container';
  const lined = '\uFEFFT\n___\nx\n___\n';
  for (const source of ['\n' + lined, '[^1]: n\n\n' + lined + '\nsee[^1]\n', '\uFEFF' + lined]) {
    readerRefusal(source, 'semantic', message, 1, 1);
    const recovery = parse(source, { errorRecovery: true }).recovery;
    assert.equal(recovery?.children.length, 1);
    assert.equal(recovery?.children[0]?.type, 'errorBlock');
  }
  const tree: Document = { type: 'document', footnotes: [], children: [{ type: 'container', form: 'lined',
    containerType: '\uFEFFT', title: null, children: [{ type: 'paragraph', children: [{ type: 'text', value: 'x' }] }] }] };
  treeRefusal(tree, message);
  assert.equal(writeDocument(tree, new InlineWork(Infinity)).status, 'invalid');
  const faults = new Map<Diagnostic, object>();
  domainDiagnostics(tree, new InlineWork(Infinity), faults);
  assert.deepEqual([...faults.values()], [tree]);
  canonical(lined, 'T\n___\n\nx\n___\n'); // the initial character belongs to transport
  canonical('p\n\n' + lined, 'p\n\n\uFEFFT\n___\n\nx\n___\n');
  canonical('::: \uFEFFT\nx\n:::\n', '::: \uFEFFT\nx\n:::\n');
  canonical('T\uFEFF\n___\nx\n___\n', 'T\uFEFF\n___\n\nx\n___\n');
});

test('a paragraph whose inline tildes would start a fence is refused at its owner', () => {
  const message = 'deletion starting with a subscript would open a tilde fence — put text before it on this line';
  for (const [source, line, column] of [
    ['    ~~~q~~~', 1, 5], ['&#32;~~~q~~~', 1, 1], ['x\n    ~~~q~~~', 1, 1], ['x\\\n    ~~~q~~~', 1, 1],
    ['*a\n    ~~~q~~~ b*', 1, 1], ['[a\n    ~~~q~~~ b](u)', 1, 1],
    ['==a\n    ~~~q~~~ b==', 1, 1], ['> ==a\n>     ~~~q~~~ b==', 1, 1], ['- ==a\n      ~~~q~~~ b==', 1, 1],
    ['> &#32;~~~q~~~', 1, 1], ['> x\n>     ~~~q~~~', 1, 1],
    ['- &#32;~~~q~~~', 1, 1], ['- x\n      ~~~q~~~', 1, 1], ['- x\n\n  &#32;~~~q~~~', 1, 1],
    ['___\n\n&#32;~~~q~~~\n___', 3, 1], [':::\n&#32;~~~q~~~\n:::', 2, 1],
    [':::\nx\n--\n&#32;~~~q~~~\n:::', 4, 1],
  ] as const) readerRefusal(source + '\n', 'semantic', message, line, column);

  const deletion: Inline = { type: 'deletion', children: [{ type: 'sub', value: 'q' }] };
  const continuation: Paragraph['children'] = [{ type: 'text', value: 'x' }, { type: 'softBreak' }, deletion];
  for (const children of [
    [deletion], continuation, [{ type: 'em', children: continuation }], [{ type: 'mark', children: continuation }],
  ] satisfies Paragraph['children'][]) {
    treeRefusal({ type: 'document', footnotes: [], children: [{ type: 'paragraph', children }] }, message);
  }
  for (const source of ['p ~~~q~~~ r', '*~~~q~~~*', '~~\\~x~~', '\\~~~~q~~~', '\\~~~q\\~~~', '# ~~~q~~~']) canonical(source + '\n', source + '\n');
  canonical('    ```a```\n', '`a`\n');
  canonical('`a``b`\n', '```a``b```\n');
});

test('a resource at the start of a line inside a highlight obeys the paragraph rules', () => {
  const children: Paragraph['children'] = [
    { type: 'text', value: 'a' }, { type: 'softBreak' }, { type: 'inlineImage', src: 'u', alt: [] },
    { type: 'softBreak' }, { type: 'text', value: 'b' },
  ];
  for (const type of ['em', 'mark', 'insert'] as const) {
    const spans: Paragraph['children'] = [{ type, children }];
    const imageProblem = type === 'insert' ? null : 'a paragraph line consists of a block image';
    assert.equal(paragraphLineProblem(spans, new InlineWork(Infinity)), imageProblem, type);
    treeRefusal({ type: 'document', footnotes: [], children: [{ type: 'paragraph', children: spans }] },
      imageProblem ?? 'invalid inline sequence');
  }
  readerRefusal('==a\n<m download>[x](u)</m> b==\n', 'semantic', 'a paragraph line starts with a block download', 1, 1);
});
