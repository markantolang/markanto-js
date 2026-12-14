import assert from 'node:assert/strict';
import test from 'node:test';
import { format, parse, validate } from '../../src/index.ts';
import { assertParseGrowth, measuredParse } from '../helpers/inline-scaling.ts';
import { lineLocalReading } from '../helpers/line-local.mjs';
import { sweepPieces } from '../../src/formatter/sweep.ts';
import { InlineWork } from '../../src/parser/inline/work.ts';

const locals = { '==': 'mark', '++': 'insert', '--': 'obsolete' };
const text = value => ({ type: 'text', value });
const soft = { type: 'softBreak' };
const paired = (delimiter, child) => delimiter + child + delimiter;

function check(source, nodes = lineLocalReading(source)) {
  const read = parse(source + '\n');
  if (nodes === null) {
    assert.equal(read.status, 'invalid', source);
    assert.deepEqual(read.diagnostics.map(d => [d.category, d.severity]), [['syntax', 'error']], source);
    return;
  }
  assert.deepEqual(read.diagnostics, [], source);
  assert.deepEqual(read.document?.children, [{ type: 'paragraph', children: nodes }], source);
  const written = format(read.document);
  assert.equal(written.status, 'ok', source);
  assert.deepEqual(parse(written.source, { strict: true }).document, read.document, source);
}

const overlaps = ['*==`a\nb`==*', '~~++`a\nb`++~~', '*==[a\nb](u)==*', '**==*a\nb*==**', '*==a\n!==*'];
const exposedNesting = '*a ==*b\nc*== d*';

test('line-local pairs agree with their physical-line reference across descendants', () => {
  for (const source of ['x\n==*a\nb*==', '*==a\nb==*', '==a *x\nb ++c\nz++ d*==']) check(source);
  const wrappers = [['*', '*'], ['**', '**'], ['~~', '~~'], ['[', '](u)'], ['![', '](u)'],
    ['<i>', '</i>'], ['<b>', '</b>'], ['<m lang=en>', '</m>']];
  for (const prefix of ['', 'x\n', 'x\ny\n']) {
    for (const delimiter of Object.keys(locals)) {
      for (const value of ['ab', 'a\nb', 'a\nb\nc']) {
        const code = paired('`', value);
        check(prefix + paired(delimiter, code));
        for (const [open, close] of wrappers) {
          const inner = delimiter === '++' ? '==' : '++';
          const nested = '(' + paired(inner, code) + ' ) ' + paired(inner, 'z');
          for (const body of [value, code, nested]) check(prefix + paired(delimiter, open + body + close));
          // The local opener itself can stand below a multiline frame or inside a label or tag.
          check(prefix + open + paired(delimiter, value) + close + ' z');
        }
      }
    }
    for (const source of [...overlaps, exposedNesting]) check(prefix + source);
  }
});

test('a later delimiter run can overlap an outer closer or expose direct nesting', () => {
  const nested = '`*` opens an emphasis inside an emphasis that is still open: `\\*` writes it as text';
  const expiry = '. The enclosing line-local span cannot cross a line end — put the span on one line';
  for (const [source, reason] of [
    ...overlaps.map(source => [source, 'overlapping inline tokens']),
    [exposedNesting, nested + expiry], ['<i>==*a\nb*==</i>', nested + expiry],
    ['<i>++*b*</i>', nested], // recovery at the end of the wrapper, all on one line
  ]) {
    for (const strict of [false, true]) {
      const read = parse(source + '\n', { strict });
      assert.equal(read.status, 'invalid', source);
      assert.deepEqual(read.diagnostics.map(d => [d.category, d.severity, d.message, d.range?.start]),
        [['syntax', 'error', reason, { offset: 0, line: 1, column: 1 }]], source);
    }
  }
});

test('an expired opener retains its source range', () => {
  const read = parse('==*a\nb*==\n');
  const opener = read.document.children[0].children[0];
  assert.deepEqual(opener, text('=='));
  assert.deepEqual(read.annotations.forNode(opener)?.range, {
    start: { offset: 0, line: 1, column: 1 }, end: { offset: 2, line: 1, column: 3 },
  });
});

test('the writer sweep refuses a line end inside a line-local pair', () => {
  for (const [delimiter, type] of Object.entries({ ...locals, '*': 'em' })) {
    const node = { type, children: [text('a'), soft, text('b')] };
    const pieces = [{ kind: 'open', value: delimiter, node }, { kind: 'text', value: 'a' },
      { kind: 'raw', value: '\n' }, { kind: 'text', value: 'b' }, { kind: 'close', value: delimiter, node }];
    assert.equal(sweepPieces(pieces, false, new InlineWork(Infinity)), type === 'em' ? '*a\nb*' : null);
  }
});

test('expiry leaves a fresh opener and its descendants in their original scopes', () => {
  for (const source of [
    '*a\nb*', '==<i>a\nb</i>==x==', '==*a\nb ==c== z*==', '==*a\nb==!c*==',
    '*==a==* ++`b\nc`++', '*==a==*\nb',
  ]) check(source);
  for (const [marker, type] of [['^', 'sup'], ['~', 'sub']]) {
    check(paired(marker, 'a'), [{ type, value: 'a' }]);
    check(paired(marker, 'a\nb'), [text(marker + 'a'), soft, text('b' + marker)]);
    for (const child of ['*a\nb*', '`a\nb`']) {
      check(paired(marker, child), [text(marker), ...lineLocalReading(child), text(marker)]);
    }
  }
  // Expiry can also expose forbidden direct nesting at the root of a wrapper.
  for (const [source, opener, kind] of [
    ['<i>==*a\nb*==</i>', '*', 'an emphasis'], ['<b>++**a\nb**++</b>', '**', 'a strong emphasis'],
  ]) {
    for (const options of [{}, { strict: true }]) {
      const read = parse(source + '\n', options);
      assert.equal(read.status, 'invalid');
      assert.deepEqual(read.diagnostics.map(d => [d.category, d.severity, d.range?.start.line, d.range?.start.column]),
        [['syntax', 'error', 1, 1]]);
      assert.ok(read.diagnostics[0].message.startsWith('`' + opener + '` opens ' + kind + ' inside ' + kind));
    }
  }
});

test('strict and canonical line-local surfaces preserve the child and escape the literal opener', () => {
  for (const [source, canonical] of [
    ['==*a\nb*==', '\\==*a\nb*=='], ['++[a\nb](u)++', '\\++[a\nb](u)++'],
    ['--<i>a\nb</i>--', '\\--*a\nb*--'], ['==`a\nb`==', '\\==`a b`=='],
    ['\\==*a\nb*==', '\\==*a\nb*=='], ['==*a*==', '==*a*=='], ['==`a b`==', '==`a b`=='], ['*a\nb*', '*a\nb*'],
    ['^a\nb^', '^a\nb^'], ['~a\nb~', '~a\nb~'],
  ]) {
    const read = parse(source + '\n');
    assert.equal(read.status, 'ok', source);
    assert.deepEqual(read.diagnostics, []);
    assert.equal(validate(read.document).status, 'ok');
    assert.equal(format(read.document).source, canonical + '\n');
    const strict = parse(source + '\n', { strict: true });
    if (source !== canonical) {
      assert.equal(strict.status, 'invalid');
      assert.deepEqual(strict.diagnostics.map(d => [d.category, d.severity]), [['noncanonical', 'error']]);
    }
    const again = parse(canonical + '\n', { strict: true });
    assert.deepEqual(again.document, read.document);
    assert.equal(format(again.document).source, canonical + '\n');
  }
  const multiline = { type: 'em', children: [text('a'), soft, text('b')] };
  for (const type of Object.values(locals)) {
    const tree = { type: 'document', footnotes: [], children: [
      { type: 'paragraph', children: [{ type, children: [multiline] }] },
    ] };
    for (const result of [validate(tree), format(tree)]) {
      assert.equal(result.status, 'invalid');
      assert.deepEqual(result.diagnostics, [{ category: 'semantic', severity: 'error', message: 'invalid inline sequence' }]);
    }
  }
});

test('successive line ends expire local openers once below live multiline frames', () => {
  const samples = [16, 64, 128, 512].map(n => {
    const source = '==*a **b '.repeat(n) + 'c\n' + 'x ==`a\nb`== y\n'.repeat(n) + 'z' + ' b** a*'.repeat(n) + '\n';
    const { result, units } = measuredParse(source);
    assert.equal(result.status, 'ok', result.diagnostics[0]?.message);
    return { length: source.length, units };
  });
  assertParseGrowth(samples, 'line-local openers');
});
