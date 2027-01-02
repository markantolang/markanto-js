// Decoding (spec §2.1): bytes decode as the WHATWG UTF-8 decoder does, here TextDecoder, and the runs of U+FFFD that
// decoding inserts are found; UTF-16 code units replace each unpaired surrogate.
import assert from 'node:assert/strict';
import test from 'node:test';

import { decodeSource, firstLoneSurrogate } from '../../src/source/decode.ts';
import { utf8ByteLength } from '../../src/source/utf8.ts';
import { generator } from '../helpers/generator.ts';

// Bytes around every boundary of the UTF-8 decoder's table: ASCII, continuation bytes, the lead bytes with their
// narrowed second-byte ranges (E0, ED, F0, F4) and the bytes that never start a sequence.
const interesting = [0x00, 0x61, 0x7f, 0x80, 0x8f, 0x90, 0x9f, 0xa0, 0xbf, 0xc0, 0xc1, 0xc2, 0xdf, 0xe0, 0xe1, 0xec,
  0xed, 0xee, 0xef, 0xf0, 0xf1, 0xf3, 0xf4, 0xf5, 0xff];

test('bytes decode as TextDecoder decodes them, and the inserted U+FFFD are found', () => {
  const next = generator(7);
  const fatal = new TextDecoder('utf-8', { fatal: true });
  for (let round = 0; round < 20000; round += 1) {
    const length = next() % 7;
    const bytes = new Uint8Array(Array.from({ length }, () => interesting[next() % interesting.length]!));
    const decoded = decodeSource(bytes);
    assert.equal(decoded.text, new TextDecoder().decode(bytes), `bytes ${Array.from(bytes)}`);
    // Each part between two runs decodes on its own without error, and each run holds only U+FFFD.
    let wellFormed = '';
    let from = 0;
    for (const run of decoded.insertedRuns) {
      assert.ok(run.start >= from && run.end > run.start);
      assert.match(decoded.text.slice(run.start, run.end), /^�+$/u);
      wellFormed += decoded.text.slice(from, run.start);
      from = run.end;
    }
    wellFormed += decoded.text.slice(from);
    assert.equal(wellFormed.includes('�'), false);
    assert.equal(decoded.insertedRuns.length === 0, (() => {
      try { fatal.decode(bytes); return true; } catch { return false; }
    })(), `bytes ${Array.from(bytes)}`);
  }
});

test('a leading EF BB BF is removed once', () => {
  assert.deepEqual(decodeSource(new Uint8Array([0xef, 0xbb, 0xbf, 0xef, 0xbb, 0xbf, 0x61])),
    { text: '﻿a', hasByteOrderMark: true, insertedRuns: [] });
  assert.deepEqual(decodeSource(new Uint8Array([0xef, 0xbb])), { text: '�', hasByteOrderMark: false, insertedRuns: [{ start: 0, end: 1 }] });
});

test('UTF-16 code units lose a leading U+FEFF and replace each unpaired surrogate', () => {
  assert.deepEqual(decodeSource('﻿﻿a'), { text: '﻿a', hasByteOrderMark: true, insertedRuns: [] });
  assert.deepEqual(decodeSource('\uDC00a\uD800𐀀\uDBFF'), {
    text: '�a�𐀀�',
    hasByteOrderMark: false,
    insertedRuns: [{ start: 0, end: 1 }, { start: 2, end: 3 }, { start: 5, end: 6 }],
  });
  assert.deepEqual(decodeSource('😀'), { text: '😀', hasByteOrderMark: false, insertedRuns: [] });
  assert.equal(decodeSource('﻿\uD800').hasByteOrderMark, true);
});

test('a surrogate pair of each corner of the range is well formed, and each half alone is not', () => {
  for (const character of ['\u{10000}', '\u{103ff}', '\u{10fc00}', '\u{10ffff}']) {
    assert.deepEqual(decodeSource(character), { text: character, hasByteOrderMark: false, insertedRuns: [] });
    assert.equal(firstLoneSurrogate(character), -1);
    assert.equal(utf8ByteLength(character), 4);
  }
  for (const half of ['\ud800', '\udbff', '\udc00', '\udfff']) {
    assert.deepEqual(decodeSource(half), { text: '\ufffd', hasByteOrderMark: false, insertedRuns: [{ start: 0, end: 1 }] });
    assert.equal(firstLoneSurrogate(`a${half}`), 1);
    assert.equal(firstLoneSurrogate(`${half}\ue000`), 0);
    assert.equal(utf8ByteLength(`${half}\ue000`), 6);
  }
});

test('utf8ByteLength counts the bytes of the UTF-8 encoding', () => {
  for (const text of ['', 'a', '\u007f', '\u0080', 'é', '€', '😀', 'a😀é€\u0000߿ࠀ￿']) {
    assert.equal(utf8ByteLength(text), new TextEncoder().encode(text).length, JSON.stringify(text));
  }
  // An unpaired surrogate counts as the U+FFFD that replaces it, which TextEncoder writes too.
  for (const text of ['\uD800', '\uDC00', 'a\uD800', '\uD800a']) {
    assert.equal(utf8ByteLength(text), new TextEncoder().encode(text).length, JSON.stringify(text));
  }
});
