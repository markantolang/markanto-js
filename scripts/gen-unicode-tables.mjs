// Generates data/unicode-18.0.0-tables.json, the character data the reader needs (spec §2.4), from the pinned
// Unicode 18.0.0 files in data/unicode-18.0.0/:
//
//   whitespace    CommonMark §2.1 Unicode whitespace: general category Zs, and tab, line feed, form feed, carriage
//                 return
//   punctuation   CommonMark §2.1 Unicode punctuation: general category P or S
//   cmarkGfmPunctuation
//                 the punctuation that cmark-gfm's extended autolinks test in a host (`cmark_utf8proc_is_punctuation`,
//                 the definition of CommonMark 0.29): ASCII punctuation, and general category P
//   cjk           the CJK characters of spec §4.5: East Asian Width W, F or H (EastAsianWidth.txt) without the emoji
//                 presentation characters (`Emoji_Presentation`, emoji-data.txt), and Script Hangul (Scripts.txt)
//   control       general category Cc, which a TYPE character of a container header is not (spec §3.2)
//   letter        general category L, which the header line of a lined container starts with (spec §3.3)
//   caseFolding   full case folding (CaseFolding.txt statuses C and F) for link labels, CommonMark §4.7
//
// Ranges are inclusive [first, last] code points, sorted and merged. Case folding maps a character to its folding.
//
//   node scripts/gen-unicode-tables.mjs           write the table
//   node scripts/gen-unicode-tables.mjs --check   exit 1 if the committed table differs from the generated one
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const sourceRoot = new URL('data/unicode-18.0.0/', root);
const output = new URL('data/unicode-18.0.0-tables.json', root);
const metadata = JSON.parse(await readFile(new URL('.meta.json', sourceRoot), 'utf8'));
assert.equal(metadata.unicodeVersion, '18.0.0');

const sources = new Map();
for (const source of metadata.sources) {
  const text = await readFile(new URL(source.file, sourceRoot), 'utf8');
  const actual = createHash('sha256').update(text).digest('hex');
  assert.equal(actual, source.sha256, `${source.file}: SHA-256 mismatch`);
  sources.set(source.file, text);
}

const whitespace = [[0x09, 0x0a], [0x0c, 0x0d]];
const punctuation = [];
// CommonMark §2.1 ASCII punctuation: ! to /, : to @, [ to `, { to ~.
const cmarkGfmPunctuation = [[0x21, 0x2f], [0x3a, 0x40], [0x5b, 0x60], [0x7b, 0x7e]];
const control = [];
const letter = [];
let pendingFirst;
for (const line of sources.get('UnicodeData.txt').split('\n')) {
  if (line.length === 0) continue;
  const fields = line.split(';');
  const code = Number.parseInt(fields[0], 16);
  const name = fields[1];
  const category = fields[2];
  if (name.endsWith(', First>')) {
    pendingFirst = { code, category };
    continue;
  }
  let first = code;
  if (name.endsWith(', Last>')) {
    assert.ok(pendingFirst !== undefined, `${name}: Last without First`);
    assert.equal(category, pendingFirst.category, `${name}: category mismatch`);
    first = pendingFirst.code;
    pendingFirst = undefined;
  }
  if (category === 'Zs') whitespace.push([first, code]);
  if (category.startsWith('P') || category.startsWith('S')) punctuation.push([first, code]);
  if (category.startsWith('P')) cmarkGfmPunctuation.push([first, code]);
  if (category === 'Cc') control.push([first, code]);
  if (category.startsWith('L')) letter.push([first, code]);
}
assert.equal(pendingFirst, undefined, 'unterminated UnicodeData range');

/** The code points of a property file whose lines read `first..last ; value # comment`, by a test of the value. */
function propertyRanges(file, isMember) {
  const ranges = [];
  for (const line of sources.get(file).split('\n')) {
    const data = line.split('#')[0].trim();
    if (data === '') continue;
    const [range, value] = data.split(';').map((field) => field.trim());
    if (!isMember(value)) continue;
    const [first, last = first] = range.split('..').map((code) => Number.parseInt(code, 16));
    ranges.push([first, last]);
  }
  assert.ok(ranges.length > 0, `${file}: no code point has the property`);
  return ranges;
}

const emojiPresentation = new Set();
for (const [first, last] of propertyRanges('emoji-data.txt', (value) => value === 'Emoji_Presentation')) {
  for (let code = first; code <= last; code += 1) emojiPresentation.add(code);
}
const cjk = propertyRanges('Scripts.txt', (value) => value === 'Hangul');
for (const [first, last] of propertyRanges('EastAsianWidth.txt', (value) => ['W', 'F', 'H'].includes(value))) {
  for (let code = first; code <= last; code += 1) if (!emojiPresentation.has(code)) cjk.push([code, code]);
}

const caseFolding = {};
for (const line of sources.get('CaseFolding.txt').split('\n')) {
  if (line.length === 0 || line.startsWith('#')) continue;
  const [code, status, mapping] = line.split('; ');
  if (status !== 'C' && status !== 'F') continue;
  const character = String.fromCodePoint(Number.parseInt(code, 16));
  assert.equal(caseFolding[character], undefined, `${code}: folded twice`);
  caseFolding[character] = String.fromCodePoint(...mapping.split(' ').map((unit) => Number.parseInt(unit, 16)));
}

function merge(ranges) {
  ranges.sort((left, right) => left[0] - right[0] || left[1] - right[1]);
  const merged = [];
  for (const [first, last] of ranges) {
    assert.ok(Number.isInteger(first) && first >= 0 && last >= first && last <= 0x10ffff);
    const previous = merged.at(-1);
    if (previous !== undefined && first <= previous[1] + 1) previous[1] = Math.max(previous[1], last);
    else merged.push([first, last]);
  }
  return merged;
}

const table = {
  whitespace: merge(whitespace),
  punctuation: merge(punctuation),
  cmarkGfmPunctuation: merge(cmarkGfmPunctuation),
  control: merge(control),
  letter: merge(letter),
  cjk: merge(cjk),
  caseFolding,
};
const generated = `${JSON.stringify(table)}\n`;
if (process.argv.includes('--check')) {
  const committed = await readFile(output, 'utf8').catch(() => undefined);
  if (committed !== generated) {
    console.error('data/unicode-18.0.0-tables.json differs from what the generator gives: run node scripts/gen-unicode-tables.mjs');
    process.exit(1);
  }
} else {
  await writeFile(output, generated);
  console.log(`Unicode ${metadata.unicodeVersion}: ${table.whitespace.length} whitespace ranges, ` +
    `${table.punctuation.length} punctuation ranges, ${table.cmarkGfmPunctuation.length} cmark-gfm punctuation ranges, ` +
    `${table.control.length} control ranges, ${table.letter.length} letter ranges, ${table.cjk.length} CJK ranges, ` +
    `${Object.keys(caseFolding).length} case foldings.`);
}
