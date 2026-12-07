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

test('table recognition and extent agree with the labelled-line reference in each owning sequence', () => {
  for (const [owner, enclose, children] of frames) {
    for (const { source, expected } of extentCases(owner)) {
      const input = enclose(source.join('\n')) + '\n';
      const result = parse(input);
      const actual = result.status === 'ok' ? summary(children(result.document)) : result.diagnostics.find(d => d.severity === 'error')?.category;
      assert.deepEqual(actual, expected, input);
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
    const header = { width, owner: 'first', source: '|h'.repeat(width) + '|' };
    const separator = { owner: 'first', source: '|-'.repeat(width) + '|' };
    for (const confirmed of [false, true]) {
      const next = { ...separator, owner: 'second' };
      const a = confirmed ? header.source + '\n' + separator.source : header.source;
      const input = join(a, next.source) + '\n';
      const result = parse(input);
      assert.equal(result.status, 'ok', input);
      const expected = confirmed ? extent('first', header, separator, [next]) : extent('first', header, next);
      assert.deepEqual(owners(result.document).map(summary), [expected, ['paragraph']], input);
    }
  }
});
