import assert from 'node:assert/strict';
import test from 'node:test';
import { format, parse } from '../../src/index.ts';
import { carrierCases, cutRow, edgeCases, textCells } from '../helpers/table-row.mjs';

function check(row, width, expected, checkWriting = false, pipeEscape) {
  const input = row + '\n' + '|-'.repeat(width) + '|\n';
  const read = parse(input);
  if (!expected) {
    assert.equal(read.status, 'invalid', input);
    assert.deepEqual(read.diagnostics.map(d => [d.category, d.severity]), [['syntax', 'error']], input);
    return;
  }
  assert.equal(read.status, 'ok', input);
  const table = read.document.children[0];
  assert.equal(table.type, 'table', input);
  assert.deepEqual(table.head.cells.map(cell => cell.children), expected, input);
  if (checkWriting) {
    const written = format(read.document);
    assert.equal(written.status, 'ok', input);
    const fields = cutRow(written.source.split('\n')[0]);
    assert.equal(fields.length, width, input);
    if (pipeEscape) assert.equal(fields[0].match(/\\*\|/u)?.[0], pipeEscape, written.source);
    assert.deepEqual(parse(written.source, { strict: true }).document, read.document, written.source);
  }
}

test('the backwards parity cut predicts every cell of short framed text rows', () => {
  let words = [''];
  for (let length = 0; length <= 5; length++) {
    for (const word of words) {
      // The unframed spelling exercises optional edges. A leading character
      // pins this as text at block dispatch, and a final pipe supplies evidence.
      for (const row of ['| ' + word + ' |', 'a' + word + ' |', '  |' + word + 'a']) {
        const cells = textCells(cutRow(row));
        check(row, cells.length, cells);
      }
    }
    words = words.flatMap(word => ['a', ' ', '\\', '|'].map(c => word + c));
  }
});

test('each tagged carrier reads the protected pipe once and writes it inside the same cell', () => {
  for (const { row, width, cells, pipeEscape } of carrierCases()) check(row, width, cells, true, pipeEscape);
});

test('all three row positions use the outer-pipe and trailing-blank rules', () => {
  for (const { lines, blocks, head, alignments, body } of edgeCases()) {
    const input = lines.join('\n') + '\n';
    const result = parse(input);
    assert.equal(result.status, 'ok', input);
    assert.deepEqual(result.document.children.map(block => block.type), blocks, input);
    const table = result.document.children[0];
    if (table.type !== 'table') continue;
    const children = row => row.cells.map(cell => cell.children);
    if (head) assert.deepEqual(children(table.head), head, input);
    if (alignments) assert.deepEqual(table.alignments, alignments, input);
    if (body) assert.deepEqual(table.body.map(children), body, input);
  }
});
