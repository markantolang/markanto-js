// The character classes of CJK-friendly flanking (spec §4.5), from the Unicode 18.0.0 tables: one character of each
// kind that the definitions tell apart, and the ends of the ranges they name. No ASCII character needs a table.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { after } from 'node:test';

import { startWorkCounting } from '../helpers/measure-work.ts';

// The code loads after work counting starts, so that its blocks are counted.
const workCounter = await startWorkCounting(new URL('../../src/', import.meta.url));
after(() => workCounter.stop());
const {
  isCjkCharacter, isIdeographicVariationSelector, isTextVariationSelector, isUnicodePunctuation, isUnicodeWhitespace,
} = await import('../../src/reader/unicode.ts');
const { cjkFriendlyFlanking } = await import('../../src/reader/own/flanking.ts');

test('a CJK character is of East Asian Width W, F or H and no emoji presentation character, or Hangul', () => {
  const cjk = {
    'W, an ideograph': 0x672c, 'W, an unassigned code point of plane 2': 0x2fffd, 'W, category S': 0x3012,
    'W, category P': 0x3002, F: 0xff01, H: 0xff76, 'Hangul, W': 0xd55c, 'Hangul, H': 0xffa1,
    'Hangul, N: a medial vowel': 0x1160, 'Hangul, N: a final consonant': 0xd7cb,
  };
  for (const [kind, codePoint] of Object.entries(cjk)) assert.equal(isCjkCharacter(codePoint), true, kind);
  const others = {
    'W, emoji presentation': 0x1f600, 'W, emoji presentation outside plane 1': 0x231a, 'N, emoji presentation': 0x1f1e6,
    'A, a quotation mark': 0x2018, 'Na, a letter': 0x61, 'N, a letter': 0x3b1, 'A, a variation selector': 0xfe00,
  };
  for (const [kind, codePoint] of Object.entries(others)) assert.equal(isCjkCharacter(codePoint), false, kind);
});

test('the variation selectors of §4.5 are U+FE00 to U+FE0E and U+E0100 to U+E01EF', () => {
  assert.deepEqual([0xfdff, 0xfe00, 0xfe0e, 0xfe0f].map(isTextVariationSelector), [false, true, true, false]);
  assert.deepEqual([0xe00ff, 0xe0100, 0xe01ef, 0xe01f0].map(isIdeographicVariationSelector), [false, true, true, false]);
});

test('no ASCII character is a CJK character, a selector, or read other than CommonMark §2.1 names it', () => {
  for (let codePoint = 0; codePoint < 0x80; codePoint += 1) {
    const character = String.fromCodePoint(codePoint);
    assert.equal(isCjkCharacter(codePoint), false, character);
    assert.equal(isUnicodeWhitespace(codePoint), ' \t\n\f\r'.includes(character), character);
    assert.equal(isUnicodePunctuation(codePoint), '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~'.includes(character), character);
  }
});

test('the CJK ranges hold a character exactly when the files of the Unicode Character Database say so', () => {
  // A second reading of the files, of every character: the class that its line gives; every default of W has a line.
  const directory = new URL('../../data/unicode-18.0.0/', import.meta.url);
  const members = (file: string, values: string[]) => {
    const found = new Set<number>();
    for (const line of readFileSync(new URL(file, directory), 'utf8').split('\n')) {
      const [range, value] = line.split('#')[0]!.split(';').map((field) => field.trim());
      if (value === undefined || !values.includes(value)) continue;
      const [first, last = first] = range!.split('..').map((hex) => Number.parseInt(hex, 16));
      for (let codePoint = first!; codePoint <= last!; codePoint += 1) found.add(codePoint);
    }
    return found;
  };
  const wide = members('EastAsianWidth.txt', ['W', 'F', 'H']);
  const emoji = members('emoji-data.txt', ['Emoji_Presentation']);
  const hangul = members('Scripts.txt', ['Hangul']);
  assert.ok(wide.size > 100_000 && emoji.size > 1000 && hangul.size > 11_000);
  const different: string[] = [];
  for (let codePoint = 0; codePoint <= 0x10ffff; codePoint += 1) {
    const expected = (wide.has(codePoint) && !emoji.has(codePoint)) || hangul.has(codePoint);
    if (isCjkCharacter(codePoint) !== expected) different.push(codePoint.toString(16));
  }
  assert.deepEqual(different, []);
});

test('the flanking of a run beside ASCII characters searches no table', async () => {
  const workOf = async (subject: string) =>
    (await workCounter.measure(() => cjkFriendlyFlanking(subject, 1, 2))).units;
  // One search of the ranges alone costs more than the whole of the flanking beside ASCII.
  const beyond = await workOf('a*é');
  for (const subject of ['a*b', ' *b', 'a*\n', '.*(', '$*a', '~*_']) {
    const work = await workOf(subject);
    assert.ok(work * 3 < beyond, `${JSON.stringify(subject)}: ${work} against ${beyond}`);
  }
});
