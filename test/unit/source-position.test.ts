import test from 'node:test';
import assert from 'node:assert/strict';

import { codePointCount, LineMap } from '../../src/source/position.ts';

test('maps offsets to 1-based line/column', () => {
  const map = new LineMap('ab\ncde\n\nf', 0);
  assert.deepEqual(map.positionAt(0), { line: 1, column: 1, offset: 0 });
  assert.deepEqual(map.positionAt(2), { line: 1, column: 3, offset: 2 });
  // first char of line 2
  assert.equal(map.positionAt(3).line, 2);
  assert.equal(map.positionAt(3).column, 1);
  // the blank line 3
  assert.equal(map.positionAt(7).line, 3);
  assert.equal(map.positionAt(7).column, 1);
  // last char, line 4
  assert.equal(map.positionAt(8).line, 4);
  assert.equal(map.positionAt(8).column, 1);
});

test('column counts scalar values, not UTF-16 code units', () => {
  const map = new LineMap('a😀b\n', 0);
  // '😀' is two code units; 'b' is at code-unit offset 3
  assert.equal(map.positionAt(3).column, 3);
  assert.equal(map.positionAt(3).line, 1);
});

test('a tab is one column', () => {
  const map = new LineMap('\ta\tb\n', 0);
  assert.equal(map.positionAt(1).column, 2); // 'a' after the leading tab
  assert.equal(map.positionAt(3).column, 4); // 'b' after the tab inside the line
});

test('clamps out-of-range offsets', () => {
  const map = new LineMap('abc\n', 0);
  assert.deepEqual(map.positionAt(-5), { line: 1, column: 1, offset: 0 });
  assert.deepEqual(map.positionAt(999), { line: 2, column: 1, offset: 4 });
});

test('lineStart and rangeAt', () => {
  const map = new LineMap('one\ntwo\n', 0);
  assert.equal(map.lineCount, 3); // trailing LF opens a third (empty) line start
  assert.equal(map.lineStart(1), 0);
  assert.equal(map.lineStart(2), 4);
  assert.equal(map.lineStart(3), 8);
  assert.equal(map.lineStart(4), -1);
  const span = map.rangeAt(0, 3);
  assert.deepEqual(span.start, { line: 1, column: 1, offset: 0 });
  assert.deepEqual(span.end, { line: 1, column: 4, offset: 3 });
});

test('recognises LF, CRLF and lone CR as physical line terminators', () => {
  // lone CR
  const cr = new LineMap('a\rb\rc', 0);
  assert.equal(cr.lineCount, 3);
  assert.equal(cr.positionAt(2).line, 2);
  assert.equal(cr.positionAt(2).column, 1);

  // CRLF is one terminator
  const crlf = new LineMap('a\r\nbb\r\n', 0);
  assert.equal(crlf.lineCount, 3); // trailing CRLF opens a third line start
  assert.deepEqual(crlf.positionAt(1), { line: 1, column: 2, offset: 1 }); // the CR stands in the column after 'a' (§2.2)
  assert.equal(crlf.positionAt(3).line, 2); // 'b' after the first CRLF
  assert.equal(crlf.positionAt(3).column, 1);
  assert.equal(crlf.lineStart(2), 3);

  // mixed
  const mixed = new LineMap('x\ny\r\nz\r', 0);
  assert.equal(mixed.positionAt(2).line, 2); // 'y'
  assert.equal(mixed.positionAt(5).line, 3); // 'z'
});

test('both units of a CRLF stand where its CR stands', () => {
  // §2.2 counts a CRLF as one terminator. An offset between its two units has no place of its own.
  const map = new LineMap('a\r\n', 0);
  assert.deepEqual(map.positionAt(1), { line: 1, column: 2, offset: 1 });
  assert.deepEqual(map.positionAt(2), { line: 1, column: 2, offset: 1 });
  assert.deepEqual(map.positionAt(3), { line: 2, column: 1, offset: 3 });
  // The LF opens a column checkpoint here, and its CR belongs to the checkpoint before it.
  const wide = new LineMap('x'.repeat(63) + '\r\ny', 0);
  assert.deepEqual(wide.positionAt(63), { line: 1, column: 64, offset: 63 });
  assert.deepEqual(wide.positionAt(64), { line: 1, column: 64, offset: 63 });
  assert.deepEqual(wide.positionAt(65), { line: 2, column: 1, offset: 65 });
});

test('the offset of a position counts from the start of the source, which the text may not begin', () => {
  const map = new LineMap('a\r\nb', 1);
  assert.deepEqual(map.positionAt(0), { line: 1, column: 1, offset: 1 });
  assert.deepEqual(map.positionAt(2), { line: 1, column: 2, offset: 2 });
  assert.deepEqual(map.positionAt(3), { line: 2, column: 1, offset: 4 });
  // The lines keep their offsets in the text.
  assert.equal(map.lineStart(2), 3);
});

test('codePointCount handles surrogate pairs and lone surrogates', () => {
  assert.equal(codePointCount('a😀b', 0, 4), 3);
  assert.equal(codePointCount('😀', 0, 2), 1);
  // lone high surrogate counts as one scalar position
  assert.equal(codePointCount('\uD800x', 0, 2), 2);
});

test('a surrogate pair of each corner of the range is one column, also across a checkpoint of the index', () => {
  for (const character of ['\u{10000}', '\u{103ff}', '\u{10fc00}', '\u{10ffff}']) {
    assert.equal(codePointCount(character, 0, 2), 1);
    // The index holds a position for each 64 code units: here it falls between the two halves of the pair.
    const map = new LineMap(`${'a'.repeat(63)}${character}b\n`, 0);
    assert.equal(map.positionAt(63).column, 64);
    assert.equal(map.positionAt(65).column, 65);
    assert.equal(map.positionAt(66).column, 66);
  }
});

test('a character of one code unit at a checkpoint of the index is one column', () => {
  for (const character of ['b', '\udc00', '\ue000', '\uffff']) {
    const map = new LineMap(`${'a'.repeat(63)}${character}b\n`, 0);
    assert.deepEqual([63, 64, 65].map((offset) => map.positionAt(offset).column), [64, 65, 66], JSON.stringify(character));
    const after = new LineMap(`${'a'.repeat(64)}${character}b\n`, 0);
    assert.deepEqual([64, 65, 66].map((offset) => after.positionAt(offset).column), [65, 66, 67], JSON.stringify(character));
  }
});

test('an unpaired surrogate is one column, whatever stands beside it', () => {
  for (const pair of ['\ud800\ud800', '\udc00\udc00', '\ud800\ue000', '\udbffa', 'a\udc00', 'a\udfff', '\udfff\ud800']) {
    assert.equal(codePointCount(pair, 0, 2), 2, JSON.stringify(pair));
  }
  // The range ends between the halves of a pair.
  assert.equal(codePointCount('\u{1f600}', 0, 1), 1);
});
