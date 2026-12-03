import assert from 'node:assert/strict';
import test from 'node:test';
import type { Document } from '../../src/ast.ts';
import { checkCanonical, format, parse, validate } from '../../src/index.ts';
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
