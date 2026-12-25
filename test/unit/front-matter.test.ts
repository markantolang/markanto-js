// The front matter that the commands leave as it stands: which lines are its fences, and where it ends.
import assert from 'node:assert/strict';
import test from 'node:test';

import { type FrontMatter, frontMatterOf } from '../../src/front-matter.ts';

const split = (file: string): FrontMatter => frontMatterOf(Buffer.from(file));

/** The front matter of a file is `header`, its first `lines` lines. */
function assertHeader(header: string, rest: string, lines: number): void {
  const expected = { kind: 'closed', end: Buffer.byteLength(header), lines };
  assert.deepEqual(split(header + rest), expected, JSON.stringify(header + rest));
}

test('two fence lines hold the front matter, which ends after the line ending of the second', () => {
  assertHeader('---\ntitle: a\n---\n', '# Title\n', 3);
  assertHeader('---\ntitle: a\n---\n', '', 3);
  assertHeader('---\ntitle: a\n---', '', 3);
  // The next fence line closes it, also right after the opener, and no later one does.
  assertHeader('---\n---\n', 'a\n---\n', 2);
  assertHeader('---\n---', '', 2);
  assertHeader('---\n\n---\n', '\n---\n', 3);
});

test('spaces and tabs may follow the hyphens of a fence line', () => {
  assertHeader('--- \t\na\n---\t \n', 'b', 3);
  assertHeader('---\na\n---  ', '', 3);
});

test('a line ends with a line feed, a carriage return, or both in this order', () => {
  assertHeader('---\r\na\r\n---\r\n', '\r\nb', 3);
  assertHeader('---\ra\r---\r', '\rb', 3);
  assertHeader('---\ra\n\r---\r\n', 'b', 4);
});

test('a byte order mark may stand before the opener, and nowhere else', () => {
  assertHeader('\ufeff---\na\n---\n', 'b', 3);
  assertHeader('---\n\ufeff---\n---\n', '', 3);
  assert.deepEqual(split('\ufeff\ufeff---\n---\n'), { kind: 'none' });
  // Three bytes make it, not one or two of them.
  for (const start of [[0xee, 0xbb, 0xbf], [0xef, 0xbc, 0xbf], [0xef, 0xbb, 0xbe]]) {
    assert.deepEqual(frontMatterOf(Buffer.concat([Buffer.from(start), Buffer.from('---\n---\n')])), { kind: 'none' });
  }
});

test('any other line is no fence', () => {
  for (const line of [
    '', '--', '--a', '----', ' ---', '\t---', '...', '--- a', '---yaml', '***', '- - -', '---\u00a0', '---\f',
  ]) {
    assert.deepEqual(split(`${line}\na\n---\n`), { kind: 'none' }, JSON.stringify(line));
    assertHeader(`---\n${line}\n---\n`, 'a', 3);
  }
  for (const file of ['', '\ufeff', '-', '--', '\n---\n---\n']) {
    assert.deepEqual(split(file), { kind: 'none' }, JSON.stringify(file));
  }
});

test('an opener that no line closes is reported at its first hyphen', () => {
  for (const file of ['---', '---\n', '--- ', '---\r\n', '---\na\n', '---\na\n ---\n...\n----']) {
    assert.deepEqual(split(file), { kind: 'unclosed', column: 1 }, JSON.stringify(file));
    assert.deepEqual(split(`\ufeff${file}`), { kind: 'unclosed', column: 2 }, JSON.stringify(file));
  }
});

test('the file is split before its bytes are decoded', () => {
  const file = Uint8Array.of(0x2d, 0x2d, 0x2d, 10, 0xff, 0xe2, 10, 0x2d, 0x2d, 0x2d, 10, 0xff);
  assert.deepEqual(frontMatterOf(file), { kind: 'closed', end: 11, lines: 3 });
});
