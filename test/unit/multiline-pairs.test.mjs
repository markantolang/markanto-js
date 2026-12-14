import assert from 'node:assert/strict';
import test from 'node:test';
import { format, parse, validate } from '../../src/index.ts';
import { doc, heading, paragraph, text } from '../helpers/ast-builders.ts';
import { assertParseGrowth, measuredParse } from '../helpers/inline-scaling.ts';
import { multilineReading } from '../helpers/multiline-pairs.mjs';

const soft = { type: 'softBreak' };
const paired = (delimiter, child) => delimiter + child + delimiter;

function check(source, blocks, canonical) {
  const expected = doc(blocks);
  const read = parse(source + '\n');
  assert.equal(read.status, 'ok', source);
  assert.deepEqual(read.document, expected, source);
  assert.equal(validate(expected).status, 'ok', source);
  const written = format(expected);
  assert.equal(written.status, 'ok', source);
  if (canonical !== undefined) assert.equal(written.source, canonical + '\n');
  const strict = parse(source + '\n', { strict: true });
  if (written.source === source + '\n') assert.deepEqual(strict.document, expected, source);
  else {
    assert.equal(strict.status, 'invalid', source);
    assert.deepEqual(strict.diagnostics.map(d => [d.category, d.severity]), [['noncanonical', 'error']], source);
  }
  const again = parse(written.source, { strict: true });
  assert.deepEqual(again.document, expected, source);
  assert.deepEqual(format(again.document), written, source);
}

function checkReference(source) {
  const nodes = multilineReading(source);
  if (nodes) check(source, [paragraph(nodes)]);
  else for (const strict of [false, true]) {
    const read = parse(source + '\n', { strict });
    assert.equal(read.status, 'invalid', source);
    assert.deepEqual(read.diagnostics.map(d => [d.category, d.severity]), [['syntax', 'error']], source);
  }
}

test('multiline pairs agree with an independent pairing of delimiters within each owner', () => {
  const wrappers = [['*', '*'], ['**', '**'], ['~~', '~~'], ['[', '](u)'], ['![', '](u)'],
    ['<i>', '</i>'], ['<b>', '</b>'], ['<m lang=en>', '</m>']];
  for (const delimiter of ['==', '++', '--']) {
    for (const value of ['ab', 'a\nb', 'a\nb\nc']) {
      const code = paired('`', value);
      checkReference(paired(delimiter, code));
      for (const [open, close] of wrappers) {
        const inner = delimiter === '++' ? '==' : '++';
        for (const body of [value, code, paired(inner, code)]) {
          checkReference(paired(delimiter, open + body + close));
        }
        checkReference(open + paired(delimiter, value) + close + ' z');
      }
    }
  }
  for (const source of [
    '*==`a\nb`==*', '*a ==*b\nc*== d*', '==a *x\nb ++c\nz++ d*==',
    '==*a\nb*', '<i>++*b*</i>', '==a== *b==*', '[==a](u)\nb==', '==*a\nb==*', '++a\n++b', 'x ==\ny == z', 'x == y and a -- b',
  ]) checkReference(source);
});

test('superscript and subscript still require a whitespace-free atomic value', () => {
  for (const [marker, type] of [['^', 'sup'], ['~', 'sub']]) {
    check(paired(marker, 'a'), [paragraph([{ type, value: 'a' }])]);
    check(paired(marker, 'a\nb'), [paragraph([text(marker + 'a'), soft, text('b' + marker)])], paired(marker, 'a\nb'));
    for (const child of ['*a\nb*', '`a\nb`']) {
      check(paired(marker, child), [paragraph([text(marker), ...multilineReading(child), text(marker)])]);
    }
  }
});

test('each paired delimiter stops at a hard break, a blank line or a single-line owner', () => {
  for (const [delimiter, type] of [['==', 'mark'], ['++', 'insert'], ['--', 'obsolete']]) {
    const first = delimiter + 'a';
    const last = 'b' + delimiter;
    const next = paragraph([text(last)]);
    check(first + '\\\n' + last, [paragraph([text(first), { type: 'hardBreak' }, text(last)])],
      '\\' + first + '\\\n' + last);
    check(first + '\n\n' + last, [paragraph([text(first)]), next], '\\' + first + '\n\n' + last);
    check('# ' + first + '\n' + last, [heading(1, [text(first)]), next], '# \\' + first + '\n\n' + last);

    const span = { type, children: [text('a'), soft, text('b')] };
    const hard = { ...span, children: [text('a'), { type: 'hardBreak' }, text('b')] };
    const invalid = [heading(1, [span]), paragraph([hard])];
    for (const block of invalid) {
      const tree = doc([block]);
      for (const result of [validate(tree), format(tree)]) {
        assert.equal(result.status, 'invalid');
        assert.deepEqual(result.diagnostics, [{ category: 'semantic', severity: 'error', message: 'invalid inline sequence' }]);
      }
    }
  }
});

test('scope-end recovery reports the opener exposed inside a wrapper of the same kind', () => {
  const nested = '`*` opens an emphasis inside an emphasis that is still open: `\\*` writes it as text';
  for (const source of ['<i>++*b*</i>', '<i>++*b</i>', '<i>++a\n*b*</i>']) {
    for (const strict of [false, true]) {
      const read = parse(source + '\n', { strict });
      assert.equal(read.status, 'invalid');
      assert.deepEqual(read.diagnostics.map(d => [d.category, d.severity, d.message, d.range?.start]),
        [['syntax', 'error', nested, { offset: 0, line: 1, column: 1 }]]);
    }
  }
});

test('a mark around emphasis covers both source lines, including its delimiters', () => {
  const read = parse('==*a\nb*==\n');
  const mark = read.document.children[0].children[0];
  assert.equal(mark.type, 'mark');
  assert.deepEqual(read.annotations.forNode(mark).range, {
    start: { offset: 0, line: 1, column: 1 }, end: { offset: 9, line: 2, column: 5 },
  });
});

test('open paired delimiters across successive line endings take linear reader work', () => {
  const samples = [16, 64, 128, 512].map(n => {
    const source = '==a *b '.repeat(n) + 'a\n' + 'b\n'.repeat(n) + 'c' + ' b* a=='.repeat(n) + '\n';
    const { result, units } = measuredParse(source);
    assert.equal(result.status, 'ok', result.diagnostics[0]?.message);
    return { length: source.length, units };
  });
  assertParseGrowth(samples, 'multiline pairs');
});
