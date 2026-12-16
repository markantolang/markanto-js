// The five warning codes of this build, each with the range of spec §7.3.
import assert from 'node:assert/strict';
import test from 'node:test';

import { parse } from '../../src/index.ts';
import { showRange } from '../helpers/outline.ts';

function warningsOf(source: string | Uint8Array): string[] {
  const result = parse(source);
  if (result.status !== 'ok') throw new Error(`the reading gives ${result.status}`);
  for (const warning of result.warnings) assert.notEqual(warning.message, '');
  return result.warnings.map((warning) => `${warning.code} ${showRange(warning.range)}`);
}

test('encoding/ill-formed covers each run of U+FFFD that decoding inserts', () => {
  assert.deepEqual(warningsOf(new Uint8Array([0x61, 0xff, 0x62, 0x0a])), ['encoding/ill-formed 1:2-1:3']);
  // ED A0 80 is three maximal subparts, one run of three U+FFFD.
  assert.deepEqual(warningsOf(new Uint8Array([0x61, 0xed, 0xa0, 0x80, 0x62])), ['encoding/ill-formed 1:2-1:5']);
  assert.deepEqual(warningsOf(new Uint8Array([0xff, 0x61, 0x0a, 0xe2, 0x82])), [
    'encoding/ill-formed 1:1-1:2',
    'encoding/ill-formed 2:1-2:2',
  ]);
  // A U+FFFD of the source is no warning.
  assert.deepEqual(warningsOf(new Uint8Array([0xef, 0xbf, 0xbd])), []);
  assert.deepEqual(warningsOf('�'), []);
});

test('encoding/ill-formed covers the unpaired surrogates of a UTF-16 source', () => {
  assert.deepEqual(warningsOf('a\uD800b\uDC00\uD800\n😀\uDFFF'), [
    'encoding/ill-formed 1:2-1:3',
    'encoding/ill-formed 1:4-1:6',
    'encoding/ill-formed 2:2-2:3',
  ]);
});

test('definition/duplicate and definition/unused cover the label from `[` to `]`', () => {
  assert.deepEqual(warningsOf('[a]: /1\n[A]: /2\n  [b]: /3\n\n[a]\n'), [
    'definition/duplicate 2:1-2:4',
    'definition/unused 3:3-3:6',
  ]);
  assert.deepEqual(warningsOf('> [x\n> y]:\n> /u\n'), ['definition/unused 1:3-2:5']);
  // A definition in a later container that starts first binds.
  assert.deepEqual(warningsOf('- [k]: /1\n\n[k]: /2\n\n[k]\n'), ['definition/duplicate 3:1-3:4']);
});

test('footnote/duplicate and footnote/unused cover the label from `[` to `]`', () => {
  assert.deepEqual(warningsOf('[^a]: x\n[^A]: y\n> [^b]: z\n\nz[^a]\n'), [
    'footnote/duplicate 2:1-2:5',
    'footnote/unused 3:3-3:7',
  ]);
  // The label's characters count as scalars.
  assert.deepEqual(warningsOf('[^😀é]: x\n'), ['footnote/unused 1:1-1:6']);
});

test('a definition is used only by a reference that stays in the tree (§3.4)', () => {
  // The outer footnote reference drops the inner one and the image after its label.
  assert.deepEqual(warningsOf('[^outer[^inner]]\n\n[^inner]: x\n'), ['footnote/unused 3:1-3:9']);
  assert.deepEqual(warningsOf('[^x![y][z]]\n\n[z]: /u\n'), ['definition/unused 3:1-3:4']);
});

test('the warnings are in source order', () => {
  assert.deepEqual(warningsOf(new Uint8Array([...new TextEncoder().encode('[^n]: x\n\n[a]: /u\n'), 0xff])), [
    'footnote/unused 1:1-1:5',
    'definition/unused 3:1-3:4',
    'encoding/ill-formed 4:1-4:2',
  ]);
});
