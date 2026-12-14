import assert from 'node:assert/strict';
import test from 'node:test';

import type { Document, Inline } from '../../src/ast.ts';
import { format, parse, semanticDocumentEquals, validate } from '../../src/index.ts';
import { doc, heading, paragraph, text } from '../helpers/ast-builders.ts';

const CASES = [
  ['em', '*foo\nbar*', 'em'],
  ['strong', '**foo\nbar**', 'strong'],
  ['MIB em', '<i>foo\nbar</i>', 'em'],
  ['MIB strong', '<b>foo\nbar</b>', 'strong'],
  ['metadata', '<m lang=de>foo\nbar</m>', 'metadataSpan'],
  ['deletion', '~~foo\nbar~~', 'deletion'],
  ['link label', '[foo\nbar](/target)', 'link'],
  ['image alt', 'before ![foo\nbar](/target) after', 'inlineImage'],
] as const;

for (const [name, source, type] of CASES) {
  test(`${name} preserves a paragraph SoftBreak and round-trips strictly`, () => {
    const parsed = parse(source);
    assert.equal(parsed.status, 'ok');
    if (parsed.status !== 'ok') return;
    const paragraph = parsed.document.children[0];
    assert.equal(paragraph?.type, 'paragraph');
    if (paragraph?.type !== 'paragraph') return;
    const span = paragraph.children.find((node) => node.type === type);
    assert.ok(span);
    const nested = span.type === 'inlineImage' ? span.alt : 'children' in span ? span.children : undefined;
    assert.ok(nested);
    assert.deepEqual(nested.map((node) => node.type), ['text', 'softBreak', 'text']);
    const formatted = format(parsed.document);
    assert.equal(formatted.status, 'ok');
    if (formatted.status !== 'ok') return;
    const strict = parse(formatted.source, { strict: true });
    assert.equal(strict.status, 'ok');
    if (strict.status === 'ok') assert.deepEqual(semanticDocumentEquals(parsed.document, strict.document), { status: 'ok', equal: true });
  });
}

const soft = { type: 'softBreak' } as const;
const splitText = [text('a'), soft, text('b')] satisfies [Inline, ...Inline[]];
for (const [label, children, canonicalLabel = label] of [
  ['a\nb', splitText],
  ['a\u00a0\n b', splitText, 'a\nb'],
  ['*a\nb*', [{ type: 'em', children: splitText }]],
  ['**a\nb**', [{ type: 'strong', children: splitText }]],
  ['~~a\nb~~', [{ type: 'deletion', children: splitText }]],
  ['<i>a\nb</i>', [{ type: 'em', children: splitText }], '*a\nb*'],
  ['<b>a\nb</b>', [{ type: 'strong', children: splitText }], '**a\nb**'],
  ['<m lang=en>a\nb</m>', [{ type: 'metadataSpan', attrs: { lang: 'en' }, children: splitText }]],
  ['![a\nb](v)', [{ type: 'inlineImage', src: 'v', alt: splitText }]],
  ['<m group=g>![a\nb](v)</m>', [{ type: 'inlineImage', src: 'v', alt: splitText, attrs: { group: 'g' } }]],
  ['`a\nb`', [{ type: 'inlineCode', value: 'a b' }], '`a b`'],
  ['--a\nb--', [text('--a'), soft, text('b--')], '\\--a\nb--'],
  ['++a\nb++', [text('++a'), soft, text('b++')], '\\++a\nb++'],
  ['==a\nb==', [{ type: 'mark', children: splitText }]],
] satisfies [string, Inline[], string?][]) {
  test(`inline download reads the line ending in ${JSON.stringify(label)}`, () => {
    const source = `x <m download>[${label}](u)</m>\n`;
    const canonical = `x <m download>[${canonicalLabel}](u)</m>\n`;
    const expected = doc([paragraph([text('x '), { type: 'link', href: 'u', download: true, children }])]);
    for (const strict of [false, true]) for (const errorRecovery of [false, true]) {
      const parsed = parse(source, { strict, errorRecovery });
      if (strict && source !== canonical) {
        assert.equal(parsed.status, 'invalid');
        assert.deepEqual(parsed.diagnostics.map(d => [d.category, d.severity]), [['noncanonical', 'error']]);
        continue;
      }
      assert.equal(parsed.status, 'ok');
      assert.deepEqual(parsed.document, expected);
      assert.equal(validate(parsed.document).status, 'ok');
      const formatted = format(parsed.document);
      assert.equal(formatted.status, 'ok');
      assert.equal(formatted.source, canonical);
      const again = parse(formatted.source, { strict: true, errorRecovery });
      assert.equal(again.status, 'ok');
      assert.deepEqual(again.document, expected);
      assert.deepEqual(format(again.document), formatted);
    }
  });
}

test('the soft break in a download label is annotated at the source line ending', () => {
  const source = 'x <m download>[a\nb](u)</m>\n';
  for (const strict of [false, true]) for (const errorRecovery of [false, true]) {
    const parsed = parse(source, { strict, errorRecovery });
    assert.equal(parsed.status, 'ok');
    const block = parsed.document.children[0];
    assert.equal(block?.type, 'paragraph');
    const link = block.children[1];
    assert.equal(link?.type, 'link');
    const ranges = link.children.map(child => parsed.annotations.forNode(child)!.range);
    const lf = source.indexOf('\n');
    assert.deepEqual(ranges.map(({ start, end }) => [start.offset, end.offset]), [[lf - 1, lf], [lf, lf + 1], [lf + 1, lf + 2]]);
  }
});

for (const kind of ['download', 'video', 'audio', 'embed']) for (const opener of ['[', '![']) {
  test(`inline math in <m ${kind}>${opener} reports the soft break before the wrapper closes`, () => {
    const source = 'x <m ' + kind + '>' + opener + '$`a\nb`$](u)</m>\n';
    for (const strict of [false, true]) for (const errorRecovery of [false, true]) {
      const parsed = parse(source, { strict, errorRecovery });
      assert.equal(parsed.status, 'invalid');
      assert.deepEqual(parsed.diagnostics.map(d => [d.category, d.severity, d.message]),
        [['syntax', 'error', 'inline math cannot contain a soft break']]);
    }
  });
}

// A paragraph hard break ends the run. Soft breaks belong to a completed
// inline scope only when its delimiters enclose content on both sides.
for (const [name, open, close] of [
  ['link label', 'x [', '](u)'],
  ['image alt', 'x ![', '](u)'],
  ['image alt', 'x <m lang=en>![', '](u)</m>'],
  ['link label', 'x <m download>[', '](u)</m>'],
  ['emphasis', 'x <i>', '</i>'],
  ['strong emphasis', 'x <b>', '</b>'],
  ['metadata span', 'x <m lang=en>', '</m>'],
] as const) {
  test(`${name} edges reject soft breaks in ${open}…${close}`, () => {
    for (const [body, edge] of [
      ['\nb', 'begins'], ['a\n', 'ends'], ['\n', 'begins'], ['\nb\n', 'begins'],
      [' \n b', 'begins'], ['a\n \u00a0', 'ends'],
    ] as const) {
      assertEdgeError(open + body + close + ' y\n', name, edge);
    }
  });
}

function assertEdgeError(source: string, construct: string, edge: string): void {
  for (const strict of [false, true]) for (const errorRecovery of [false, true]) {
    const parsed = parse(source, { strict, errorRecovery });
    assert.equal(parsed.status, 'invalid', source);
    const errors = parsed.diagnostics.filter(d => d.severity === 'error');
    assert.deepEqual(errors.map(d => [d.category, d.message]),
      [['syntax', `${construct} ${edge} with a soft break`]], source);
    assert.deepEqual(parsed.recovery?.children.map(n => n.type), errorRecovery ? ['errorBlock'] : undefined);
    if (errorRecovery) assert.equal(parsed.recovery?.children[0]?.type === 'errorBlock' &&
      parsed.recovery.children[0].rawContent, source.slice(0, -1));
  }
}

test('the first completed scope with a break at its edge owns the diagnostic', () => {
  assertEdgeError('[\nb](u)\n', 'link label', 'begins');
  assertEdgeError('[a\n[\nb](u)\n', 'link label', 'begins');
  assertEdgeError('x [![a\n](u)](v)\n', 'image alt', 'ends');
  assertEdgeError('x <b><i>\nb</i></b>\n', 'emphasis', 'begins');
  assertEdgeError('[a\n](v)![\nb](u)\n', 'link label', 'ends');
  assertEdgeError('x ~~<i>\nb</i>~~\n', 'emphasis', 'begins');
  assertEdgeError('> x [a\n> ](u)\n', 'link label', 'ends');
  assertEdgeError('- x <m lang=en>\n  b</m>\n', 'metadata span', 'begins');

  // These carriers never open a nested scope across the break.
  for (const [source, boundary] of [
    ['x ~~\nb~~ z\n', 'softBreak'],
    ['x **\nb** z\n', 'softBreak'],
    ['x [a\\\nb](u) y\n', 'hardBreak'],
  ] as const) {
    for (const strict of [false, true]) for (const errorRecovery of [false, true]) {
      const parsed = parse(source, { strict, errorRecovery });
      assert.equal(parsed.status, 'ok', source);
      const paragraph = parsed.document.children[0];
      assert.equal(paragraph?.type, 'paragraph');
      assert.deepEqual(paragraph.children.map(child => child.type), ['text', boundary, 'text']);
    }
  }
});

test('multiline inline code collapses each SoftBreak to a space and formats on one line', () => {
  const parsed = parse('before `cargo\nfix` after');
  assert.equal(parsed.status, 'ok');
  if (parsed.status !== 'ok') return;
  const paragraph = parsed.document.children[0];
  assert.equal(paragraph?.type, 'paragraph');
  if (paragraph?.type !== 'paragraph') return;
  assert.deepEqual(paragraph.children[1], { type: 'inlineCode', value: 'cargo fix' });
  assert.deepEqual(format(parsed.document), { status: 'ok', source: 'before `cargo fix` after\n', diagnostics: [] });
});

test('directly constructed multiline span ASTs satisfy format/strict-parse equality', () => {
  const nested = () => [{ type: 'text', value: 'foo' }, { type: 'softBreak' }, { type: 'text', value: 'bar' }] as const;
  const spans = [
    { type: 'em', children: nested() },
    { type: 'strong', children: nested() },
    { type: 'deletion', children: nested() },
    { type: 'mark', children: nested() },
    { type: 'metadataSpan', attrs: { lang: 'de' }, children: nested() },
    { type: 'link', href: '/x', children: nested() },
    { type: 'inlineImage', src: '/x', alt: nested() },
  ];
  for (const span of spans) {
    const document = {
      type: 'document', children: [{ type: 'paragraph', children: [{ type: 'text', value: 'before ' }, span, { type: 'text', value: ' after' }] }], footnotes: [],
    } as unknown as Document;
    assert.equal(validate(document).status, 'ok', span.type);
    const formatted = format(document);
    assert.equal(formatted.status, 'ok', span.type);
    if (formatted.status !== 'ok') continue;
    const reparsed = parse(formatted.source, { strict: true });
    assert.equal(reparsed.status, 'ok', span.type);
    if (reparsed.status === 'ok') assert.deepEqual(semanticDocumentEquals(document, reparsed.document), { status: 'ok', equal: true });
  }
});

test('a hard break or block boundary resolves an unmatched delimiter to literal text', () => {
  for (const delimiter of ['**', '==']) for (const boundary of ['  \n', '\\\n', '\n\n']) {
    const first = text(delimiter + 'foo');
    const last = text('bar' + delimiter);
    const source = first.value + boundary + last.value + '\n';
    const expected = doc(boundary === '\n\n' ? [paragraph([first]), paragraph([last])]
      : [paragraph([first, { type: 'hardBreak' }, last])]);
    assert.deepEqual(parse(source).document, expected);
    assert.equal(validate(expected).status, 'ok');
    const written = format(expected);
    assert.equal(written.status, 'ok');
    assert.deepEqual(parse(written.source, { strict: true }).document, expected);
    assert.deepEqual(parse(source, { strict: true }).diagnostics.map(d => d.category), ['noncanonical']);
  }
});

test('a client highlight rejects a hard break or a soft break in a heading', () => {
  for (const block of [
    heading(1, [{ type: 'mark', children: splitText }]),
    paragraph([{ type: 'mark', children: [text('a'), { type: 'hardBreak' }, text('b')] }]),
  ]) {
    const tree = doc([block]);
    for (const result of [validate(tree), format(tree)]) {
      assert.equal(result.status, 'invalid');
      assert.deepEqual(result.diagnostics.map(({ category, severity }) => [category, severity]), [['semantic', 'error']]);
    }
  }
});

test('list and quote paragraph ownership keeps the inline stack across SoftBreak', () => {
  for (const source of ['- **foo\n  bar**', '> **foo\n> bar**']) {
    const parsed = parse(source);
    assert.equal(parsed.status, 'ok', source);
    if (parsed.status !== 'ok') continue;
    const formatted = format(parsed.document);
    assert.equal(formatted.status, 'ok', source);
    if (formatted.status === 'ok') assert.equal(parse(formatted.source, { strict: true }).status, 'ok');
  }
});

test('single-line owning contexts reject nested SoftBreaks', () => {
  const soft = { type: 'softBreak' } as const;
  const text = (value: string) => ({ type: 'text', value }) as const;
  const strong = { type: 'strong', children: [text('a'), soft, text('b')] } as const;
  const documents = [
    { type: 'document', children: [{ type: 'heading', level: 1, children: [strong] }], footnotes: [] },
    { type: 'document', children: [{ type: 'table', alignments: ['default'], head: { type: 'tableRow', cells: [{ type: 'tableCell', children: [strong] }] }, body: [] }], footnotes: [] },
    { type: 'document', children: [{ type: 'quoteRegion', children: [{ level: 1, block: { type: 'paragraph', children: [text('q')] } }], attribution: [strong] }], footnotes: [] },
    { type: 'document', children: [{ type: 'imageBlock', src: '/x', alt: [], caption: [strong] }], footnotes: [] },
  ] as unknown as Document[];
  for (const document of documents) assert.equal(validate(document).status, 'invalid');
});

// Regression — independent review 2026-09-03: a non-ASCII whitespace (tab,
// NBSP, …) at a sequence edge or beside a SoftBreak inside one of the newly
// multiline-capable spans must be normalised away by the parser, not left in a
// `Text` value that `validate`/`format` would then reject (§7.2 law 1, §7.7).
for (const ws of ['\t', ' ', ' ']) {
  const label = ws === '\t' ? 'tab' : `U+${ws.codePointAt(0)!.toString(16).toUpperCase()}`;
  for (const [name, source] of [
    ['strong, before break', `**foo${ws}\nbar**`],
    ['strong, after break', `**foo\n${ws}bar**`],
    ['deletion, before break', `a ~~x${ws}\ny~~ b`],
    ['metadata span, after break', `<m lang=de>x\n${ws}y</m>`],
    ['link label, before break', `[a${ws}\nb](/u)`],
    ['image alt, after break', `before ![a\n${ws}b](/u) after`],
    ['paragraph outer edge', `text${ws}\n`],
  ] as const) {
    test(`${label} at ${name} yields a formattable, strict-stable AST`, () => {
      const parsed = parse(source);
      assert.equal(parsed.status, 'ok', source);
      if (parsed.status !== 'ok') return;
      assert.equal(validate(parsed.document).status, 'ok');
      const formatted = format(parsed.document);
      assert.equal(formatted.status, 'ok');
      if (formatted.status !== 'ok') return;
      const strict = parse(formatted.source, { strict: true });
      assert.equal(strict.status, 'ok');
      if (strict.status === 'ok') {
        assert.deepEqual(semanticDocumentEquals(parsed.document, strict.document), { status: 'ok', equal: true });
      }
    });
  }
}

test('the validator recurses break-adjacency into nested spans but not their outer edges', () => {
  const soft = { type: 'softBreak' } as const;
  const text = (value: string) => ({ type: 'text', value }) as const;
  const bad = (spanType: 'strong' | 'deletion' | 'metadataSpan' | 'link') => ({
    type: 'document',
    children: [{ type: 'paragraph', children: [{
      ...(spanType === 'metadataSpan' ? { type: 'metadataSpan', attrs: { lang: 'de' } }
        : spanType === 'link' ? { type: 'link', href: '/u' } : { type: spanType }),
      children: [text('foo\t'), soft, text('bar')],
    }] }],
    footnotes: [],
  }) as unknown as Document;
  for (const spanType of ['strong', 'deletion', 'metadataSpan', 'link'] as const) {
    assert.equal(validate(bad(spanType)).status, 'invalid', spanType);
  }
  // a nested sequence's own outer edge stays legal — `[ x](y)` is lossless
  const okLabel = { type: 'document', children: [{ type: 'paragraph', children: [
    { type: 'link', href: '/u', children: [text(' x')] }, text(' y'),
  ] }], footnotes: [] } as unknown as Document;
  assert.equal(validate(okLabel).status, 'ok');
});

test('the break cursor follows multiline code and resumes outside its wrapper', () => {
  const source = 'p <i>a\nb `c\nd\ne` f\ng</i>\nz';
  const parsed = parse(source);
  assert.equal(parsed.status, 'ok');
  const block = parsed.document.children[0];
  assert.equal(block?.type, 'paragraph');
  const em = block.children[1];
  assert.equal(em?.type, 'em');
  assert.deepEqual(em.children, [text('a'), soft, text('b '), { type: 'inlineCode', value: 'c d e' }, text(' f'), soft, text('g')]);
  assert.deepEqual(block.children.slice(2), [soft, text('z')]);
  const offsets = [em.children[1]!, em.children[5]!, block.children[2]!]
    .map(node => parsed.annotations.forNode(node)!.range.start.offset);
  assert.deepEqual(offsets, [source.indexOf('\nb'), source.indexOf('\ng'), source.indexOf('\nz')]);
});
