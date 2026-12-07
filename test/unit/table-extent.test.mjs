import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from '../../src/index.ts';
import { extent, extentCases } from '../helpers/table-extent.mjs';

const indent = (s, prefix) => s.split('\n').map(line => line ? prefix + line : prefix.trimEnd()).join('\n');
const frames = [
  ['document', s => s, d => [...d.children, ...d.footnotes]],
  ['item', s => '- intro\n\n' + indent(s, '  '), d => d.children[0].items[0].children.slice(1)],
  ['item', s => '- first\n- second\n\n' + indent(s, '  '), d => d.children[0].items[1].children.slice(1)],
  ['quote', s => indent(s, '> '), d => quoteBlocks(d, 1)],
  ['quote', s => '> outer\n' + indent(s, '> > '), d => quoteBlocks(d, 2)],
  ['lined', s => '___\n\n' + s + '\n___', d => d.children[0].children],
  ['fenced', s => ':::\n' + s + '\n:::', d => d.children[0].children],
  ['gridCell', s => ':::\nx\n--\n' + s + '\n:::', d => d.children[0].children[0].rows[0].cells[1].children],
];

function quoteBlocks(document, level) {
  return document.children[0].children.filter(child => child.level === level).map(child => child.block);
}

function summary(blocks) {
  return blocks.map(block => {
    if (block.type !== 'table') return block.type;
    const widths = [block.head, ...block.body].map(row => row.cells.length);
    assert.equal(block.alignments.length, widths[0]);
    return 'table(' + widths.join(',') + ')' + (block.id ? '#' + block.id : '');
  });
}

function reading(result, children) {
  if (result.status === 'ok') return summary(children(result.document));
  assert.equal(result.status, 'invalid');
  return { errors: result.diagnostics.filter(d => d.severity === 'error').map(d => d.category) };
}

test('table recognition and extent agree with the reference in each owning sequence', () => {
  for (const [owner, enclose, children] of frames) {
    for (const { lines, strict } of extentCases(owner)) {
      const input = enclose(lines.join('\n')) + '\n';
      const expected = extent(lines.map(source => ({ owner, source })));
      assert.deepEqual(reading(parse(input), children), expected, input);
      if (strict) {
        const canonical = strict === 'canonical';
        const required = Array.isArray(expected) && !canonical ? { errors: ['noncanonical'] } : expected;
        assert.deepEqual(reading(parse(input, { strict: true }), children), required, 'strict: ' + input);
      }
    }
  }
});

test('confirmation and extent stop on a change of owner', () => {
  const splits = [
    [(a, b) => '- first\n\n' + indent(a, '  ') + '\n- second\n\n' + indent(b, '  '),
      d => [d.children[0].items[0].children.slice(1), d.children[0].items[1].children.slice(1)]],
    [(a, b) => '> outer\n' + indent(a, '> > ') + '\n' + indent(b, '> '),
      d => [quoteBlocks(d, 2), quoteBlocks(d, 1).slice(1)]],
    [(a, b) => '- intro\n\n' + indent(a, '  ') + '\n' + b,
      d => [d.children[0].items[0].children.slice(1), d.children.slice(1)]],
    [(a, b) => indent(a, '> ') + '\n' + b,
      d => [quoteBlocks(d, 1), d.children.slice(1)]],
    [(a, b) => ':::\n' + a + '\n--\n' + b + '\n:::',
      d => d.children[0].children[0].rows[0].cells.map(cell => cell.children)],
  ];
  for (const [join, owners] of splits) for (const width of [1, 2, 3]) {
    const header = '|h'.repeat(width) + '|';
    const separator = '|-'.repeat(width) + '|';
    for (const confirmed of [false, true]) {
      const lines = confirmed ? [header, separator] : [header];
      const input = join(lines.join('\n'), separator) + '\n';
      const result = parse(input);
      assert.equal(result.status, 'ok', input);
      const second = [{ owner: 'second', source: separator }];
      const first = lines.map(source => ({ owner: 'first', source }));
      assert.deepEqual(owners(result.document).map(summary), [extent([...first, ...second]), extent(second)], input);
    }
  }
});
