import assert from 'node:assert/strict';
import test from 'node:test';
import { format, parse, validate } from '../../src/index.ts';
import { assertParseGrowth, measuredParse } from '../helpers/inline-scaling.ts';

// Reference for §10.10 on balanced test inputs. Each pair knows its two ends by
// construction. Compare their physical lines, even for code whose tree hides the LF.
const text = value => ({ type: 'text', value });
function words(value) {
  const nodes = [];
  for (const [i, line] of value.split('\n').entries()) {
    if (i) nodes.push({ type: 'softBreak' });
    if (line) nodes.push(text(line));
  }
  return { source: value, nodes };
}

function join(...parts) {
  const nodes = [];
  for (const part of parts) for (const node of part.nodes) {
    const last = nodes.at(-1);
    if (node.type === 'text' && last?.type === 'text') nodes[nodes.length - 1] = text(last.value + node.value);
    else nodes.push(node);
  }
  return { source: parts.map(part => part.source).join(''), nodes };
}

const locals = { '==': 'mark', '++': 'insert', '--': 'obsolete' };
function pair(delimiter, child) {
  if (child.source.includes('\n')) return join(words(delimiter), child, words(delimiter));
  return { source: delimiter + child.source + delimiter, nodes: [{ type: locals[delimiter], children: child.nodes }] };
}

function wrapper(open, close, build) {
  return child => ({ source: open + child.source + close, nodes: [build(child.nodes)] });
}
const emphasis = wrapper('*', '*', children => ({ type: 'em', children }));
const italicTag = wrapper('<i>', '</i>', children => ({ type: 'em', children }));
const across = [
  emphasis,
  wrapper('**', '**', children => ({ type: 'strong', children })),
  wrapper('~~', '~~', children => ({ type: 'deletion', children })),
  wrapper('[', '](u)', children => ({ type: 'link', href: 'u', children })),
  wrapper('![', '](u)', alt => ({ type: 'inlineImage', src: 'u', alt })),
  italicTag,
  wrapper('<b>', '</b>', children => ({ type: 'strong', children })),
  wrapper('<m lang=en>', '</m>', children => ({ type: 'metadataSpan', attrs: { lang: 'en' }, children })),
];
const code = value => ({ source: '`' + value + '`', nodes: [{ type: 'inlineCode', value: value.replaceAll('\n', ' ') }] });

function check(part) {
  const read = parse(part.source + '\n');
  assert.deepEqual(read.diagnostics, [], part.source);
  assert.deepEqual(read.document?.children, [{ type: 'paragraph', children: part.nodes }], part.source);
  const written = format(read.document);
  assert.equal(written.status, 'ok', part.source);
  assert.deepEqual(parse(written.source, { strict: true }).document, read.document, part.source);
}

test('line-local pairs agree with their physical-line reference across descendants', () => {
  for (const delimiter of Object.keys(locals)) {
    for (const value of ['ab', 'a\nb', 'a\nb\nc']) {
      check(pair(delimiter, code(value)));
      for (const child of across) {
        check(pair(delimiter, child(words(value))));
        check(pair(delimiter, child(code(value))));
        // Two suspended local openers, one inside the multiline child, and a
        // same-line pair immediately after it that must still close normally.
        const inner = delimiter === '++' ? '==' : '++';
        const content = join(words('('), pair(inner, code(value)), words(' ) '), pair(inner, words('z')));
        check(pair(delimiter, child(content)));
      }
    }
  }
});

test('expiry leaves a fresh opener and its descendants in their original scopes', () => {
  check(emphasis(words('a\nb')));
  // A delimiter on the second line can still open a pair of its own.
  check(join(words('=='), italicTag(words('a\nb')), pair('==', words('x'))));
  const marked = pair('==', words('c'));
  check(pair('==', emphasis(join(words('a\nb '), marked, words(' z')))));
  check(pair('==', emphasis(words('a\nb==!c')))); // the expired opener cannot cause an overlap
  // Closing a span before the break discards its pending expiry, even if an enclosing frame closes too.
  check(join(emphasis(pair('==', words('a'))), words(' '), pair('++', code('b\nc'))));
  check(join(emphasis(pair('==', words('a'))), words('\nb')));
  for (const [marker, type] of [['^', 'sup'], ['~', 'sub']]) {
    check({ source: marker + 'a' + marker, nodes: [{ type, value: 'a' }] });
    for (const child of [words('a\nb'), emphasis(words('a\nb')), code('a\nb')]) {
      check(join(words(marker), child, words(marker)));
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
  const multiline = emphasis(words('a\nb'));
  for (const type of Object.values(locals)) {
    const tree = { type: 'document', footnotes: [], children: [
      { type: 'paragraph', children: [{ type, children: multiline.nodes }] },
    ] };
    for (const result of [validate(tree), format(tree)]) assert.equal(result.status, 'invalid');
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
