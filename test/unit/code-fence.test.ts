import assert from 'node:assert/strict';
import test from 'node:test';

import { format, parse, validate, type CodeBlock, type Document } from '../../src/index.ts';
import { writtenClosureFault } from '../helpers/block-closure.ts';

test('code fence info round-trips through the public tree and canonical spelling', () => {
  const cases: [string, string, Pick<CodeBlock, 'lang' | 'meta'>][] = [
    ['js title="a.js"', 'js title="a.js"', { lang: 'js', meta: 'title="a.js"' }],
    ['js   x  ', 'js x', { lang: 'js', meta: 'x' }],
    ['\t JS\t\t  x\ty  z\t', 'JS x\ty  z', { lang: 'JS', meta: 'x\ty  z' }],
    ['js x\u00a0y', 'js x\u00a0y', { lang: 'js', meta: 'x\u00a0y' }],
    ['js \u00a0', 'js \u00a0', { lang: 'js', meta: '\u00a0' }],
    ['a\\*&amp; \\* &amp;', 'a\\*&amp; \\* &amp;', { lang: 'a\\*&amp;', meta: '\\* &amp;' }],
    ['Math {#x}', 'Math {#x}', { lang: 'Math', meta: '{#x}' }],
    [' {#x} ', '{#x}', { lang: '{#x}' }],
    [' js\t', 'js', { lang: 'js' }],
    [' \t ', '', {}],
  ];
  for (const [info, canonicalInfo, fields] of cases) {
    const source = '```' + info + '\nx\n```\n';
    const canonical = '```' + canonicalInfo + '\nx\n```\n';
    const block: CodeBlock = { type: 'codeBlock', value: 'x', ...fields };
    const document: Document = { type: 'document', children: [block], footnotes: [] };
    const read = parse(source);
    assert.equal(read.status, 'ok', source);
    assert.deepEqual(read.document, document);
    assert.equal(validate(read.document).status, 'ok');
    const written = format(read.document);
    assert.equal(written.status, 'ok');
    assert.equal(written.source, canonical);
    assert.equal(writtenClosureFault(document, written), null);
    const strict = parse(source, { strict: true });
    if (source !== canonical) {
      assert.equal(strict.status, 'invalid');
      assert.deepEqual(strict.diagnostics.map(d => [d.category, d.severity]), [['noncanonical', 'error']]);
    } else assert.deepEqual(strict.document, document);
  }
});

test('invalid fence info is a syntax error at the opener before a tree is returned', () => {
  for (const [fence, info] of [['~~~', 'a`b'], ['~~~', 'js x`y'], ['```', 'js\u00a0x'], ['```', 'math x']]) {
    for (const strict of [false, true]) {
      const source = `above\n\n  ${fence}${info}\nbody\n${fence}\n`;
      const result = parse(source, { strict });
      assert.equal(result.status, 'invalid', source);
      assert.equal(result.document, undefined);
      assert.deepEqual(result.diagnostics.map(({ category, severity, range }) =>
        [category, severity, range?.start.line, range?.start.column]), [['syntax', 'error', 3, 3]]);
    }
  }
});

test('validation and formatting refuse client fence fields outside the parser domain', () => {
  const invalid: Pick<CodeBlock, 'lang' | 'meta'>[] = [
    { lang: '' }, { lang: 'a`b' }, { lang: 'js\u00a0x' }, { lang: 'math', meta: 'x' }, { meta: 'x' },
    ...['', ' x', 'x ', '\tx', 'x\t', 'x`y', 'x\ry', 'x\ny'].map(meta => ({ lang: 'js', meta })),
  ];
  for (const fields of invalid) {
    const block: CodeBlock = { type: 'codeBlock', value: 'x', ...fields };
    const document: Document = { type: 'document', children: [block], footnotes: [] };
    for (const result of [validate(document), format(document)]) {
      assert.equal(result.status, 'invalid', JSON.stringify(fields));
      assert.deepEqual(result.diagnostics.map(d => [d.category, d.severity]), [['semantic', 'error']]);
    }
  }
});

test('info fields compose with fence length, indentation, transport and a postfix ID (§2.4, §7.4, §7.8)', () => {
  for (const marker of ['`', '~']) for (const eol of ['\n', '\r\n']) {
    const fence = marker.repeat(4);
    const source = (info: string) => ['  ' + fence + info, '```', ' ' + fence + marker, '{#id}', ''].join(eol);
    const read = parse(source('\tJS   x\u00a0y\tz {#literal}\t'));
    assert.equal(read.status, 'ok');
    assert.deepEqual(read.document.children, [
      { type: 'codeBlock', lang: 'JS', meta: 'x\u00a0y\tz {#literal}', value: '```', id: 'id' },
    ]);
    assert.equal(validate(read.document).status, 'ok');
    const written = format(read.document);
    assert.equal(written.status, 'ok');
    assert.equal(written.source, '````JS x\u00a0y\tz {#literal}\n```\n````\n{#id}\n');
    assert.equal(writtenClosureFault(read.document, written), null);
    for (const strict of [false, true]) {
      const invalid = parse(source('math x'), { strict });
      assert.deepEqual(invalid.diagnostics.map(({ category, severity, range }) =>
        [category, severity, range?.start.column]), [['syntax', 'error', 3]]);
    }
  }
});
