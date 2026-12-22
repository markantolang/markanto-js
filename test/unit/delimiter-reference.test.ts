import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { parse } from '../../src/index.ts';
import { DelimiterDomainError, type DelimiterInline, readDelimiters } from '../helpers/delimiter-reference.ts';
import { generator } from '../helpers/generator.ts';
import { parseOracleXml, type XmlElement } from '../helpers/oracle-xml.ts';
import { bytesOf, readComrakRecordings, readRecordings } from '../helpers/recordings.ts';
import { extractExamples } from '../helpers/spec-examples.ts';

function inDomain(source: string): DelimiterInline[] | undefined {
  try {
    return readDelimiters(source);
  } catch (error) {
    if (error instanceof DelimiterDomainError) return undefined;
    throw error;
  }
}

function oracleInlines(nodes: readonly XmlElement[]): DelimiterInline[] {
  const reading: DelimiterInline[] = [];
  for (const node of nodes) {
    const previous = reading.at(-1);
    switch (node.name) {
      case 'text':
        if (previous?.type === 'text') previous.value += node.text;
        else reading.push({ type: 'text', value: node.text });
        break;
      case 'linebreak': reading.push({ type: 'hardBreak' }); break;
      case 'softbreak': reading.push({ type: 'softBreak' }); break;
      case 'emph': reading.push({ type: 'emphasis', children: oracleInlines(node.children) }); break;
      case 'highlight': reading.push({ type: 'mark', children: oracleInlines(node.children) }); break;
      case 'strong':
      case 'strikethrough':
      case 'insert': reading.push({ type: node.name, children: oracleInlines(node.children) }); break;
      default: throw new Error(`unexpected element in a delimiter recording: ${node.name}`);
    }
  }
  return reading;
}

function recordedInlines(xml: string): DelimiterInline[] {
  const root = parseOracleXml(xml);
  assert.equal(root.name, 'document');
  assert.equal(root.children.length, 1);
  assert.equal(root.children[0]?.name, 'paragraph');
  return oracleInlines(root.children[0]!.children);
}

const specUrl = new URL('../../vendor/spec/spec.md', import.meta.url);

const text = (value: string): DelimiterInline => ({ type: 'text', value });
const wrap = (type: 'emphasis' | 'strong' | 'strikethrough' | 'mark' | 'insert',
  ...children: DelimiterInline[]): DelimiterInline => ({ type, children });

function procedureExamples(): [string, DelimiterInline[]][] {
  return [
    // Controls for the flanking branches, run lengths and crossings.
    ['a ~~(b)~~本', [text('a '), wrap('strikethrough', text('(b)')), text('本')]],
    ['a ==(b)==本', [text('a ==(b)==本')]],
    ['a ++(b)++本', [text('a ++(b)++本')]],
    ['a ==b，==c', [text('a ==b，==c')]],
    ['a ++b，++c', [text('a ++b，++c')]],
    ['a ==b😀==c', [text('a ==b😀==c')]],
    ['a ++b😀++c', [text('a ++b😀++c')]],
    ['a==，b==', [text('a==，b==')]],
    ['a++，b++', [text('a++，b++')]],
    ['a==😀b==', [text('a==😀b==')]],
    ['a++😀b++', [text('a++😀b++')]],
    ['a ==b.\uFE0E==c', [text('a '), wrap('mark', text('b.\uFE0E')), text('c')]],
    ['a ++b.\uFE0E++c', [text('a '), wrap('insert', text('b.\uFE0E')), text('c')]],
    ['a ==b.\uFE01==c', [text('a '), wrap('mark', text('b.\uFE01')), text('c')]],
    ['a ++b.\uFE01++c', [text('a '), wrap('insert', text('b.\uFE01')), text('c')]],
    ['a ==b\u2018\uFE01==c', [text('a '), wrap('mark', text('b\u2018\uFE01')), text('c')]],
    ['a ++b\u2018\uFE01++c', [text('a '), wrap('insert', text('b\u2018\uFE01')), text('c')]],
    ['a本\uFE0E*!(b*', [text('a本\uFE0E'), wrap('emphasis', text('!(b'))]],
    ['a本\u{E0100}*!(b*', [text('a本\u{E0100}'), wrap('emphasis', text('!(b'))]],
    ['a。\uFE0E_T._', [text('a。\uFE0E'), wrap('emphasis', text('T.'))]],
    ['a *a\u2018*b', [text('a *a\u2018*b')]],
    ['a *a\u2018\uFE0E*b', [text('a *a\u2018\uFE0E*b')]],
    ['a *a\u2018\uFE01*b', [text('a '), wrap('emphasis', text('a\u2018\uFE01')), text('b')]],
    ['a *a.\uFE0E*b', [text('a *a.\uFE0E*b')]],
    ['a *a.\uFE0E*本', [text('a '), wrap('emphasis', text('a.\uFE0E')), text('本')]],
    ['a *a😀*b', [text('a *a😀*b')]],
    ['a ~~b~~~~', [text('a ~~b~~~~')]],
    ['a ~~~~b~~', [text('a ~~~~b~~')]],
    ['a =b= +b+ ===b=== +++b+++', [text('a =b= +b+ ===b=== +++b+++')]],
    ['a ==b++ and ++b==', [text('a '), wrap('mark', text('b++ and ++b'))]],
    ['a ++b== and ==b++', [text('a '), wrap('insert', text('b== and ==b'))]],
    ['a ==*b==*', [text('a '), wrap('mark', text('*b')), text('*')]],
    ['a _a_~~b~~', [text('a '), wrap('emphasis', text('a')), wrap('strikethrough', text('b'))]],
    ['a ~~a *b~~ c*', [text('a '), wrap('strikethrough', text('a *b')), text(' c*')]],
    ['a *b ~~c* d~~', [text('a '), wrap('emphasis', text('b ~~c')), text(' d~~')]],
    ['a()~~(.***b~~.*** a', [text('a()'), wrap('strikethrough', text('(.***b')), text('.*** a')]],
    // CommonMark's original run lengths and independent opener bottoms.
    ['a*a**', [text('a*a**')]],
    ['a *_*', [text('a '), wrap('emphasis', text('_'))]],
    ['a*a**!*', [text('a'), wrap('emphasis', text('a**!'))]],
    ['a *_**_**', [text('a '), wrap('emphasis', wrap('emphasis', text('**'))), text('*')]],
    ['a  \r\nb \rc\n', [text('a'), { type: 'hardBreak' }, text('b'), { type: 'softBreak' }, text('c')]],
    ['   *a*  \n  _b_', [wrap('emphasis', text('a')), { type: 'hardBreak' }, wrap('emphasis', text('b'))]],
    ['   === \n!b', [text('==='), { type: 'softBreak' }, text('!b')]],
    ['**', [text('**')]],
    ['_ _', [text('_ _')]],
  ];
}

test('the delimiter reference reads the Markanto examples in its alphabet', () => {
  const specification = readFileSync(specUrl, 'utf8');
  const covered: string[] = [];
  for (const example of extractExamples(specification)) {
    if (!['4.1', '4.2', '4.5'].includes(example.section)) continue;
    const source = new TextDecoder().decode(example.source);
    const children = inDomain(source);
    if (children === undefined) continue;
    covered.push(example.id);
    assert.deepEqual({ type: 'document', children: [{ type: 'paragraph', children }] }, example.tree, example.id);
    assert.deepEqual(example.warnings, [], example.id);
  }
  assert.deepEqual(covered, [
    'strikethrough.double', 'highlight.basic', 'highlight.soft-break', 'highlight.run-three',
    'insertion.basic', 'insertion.not-flanking', 'cjk.ambiguous-punctuation', 'cjk.not-cjk',
  ]);
  for (const [source, expected] of procedureExamples()) assert.deepEqual(readDelimiters(source), expected, source);
});

test('the delimiter reference reads CommonMark emphasis examples as recorded', () => {
  const suite = JSON.parse(readFileSync(new URL('../compat/data/commonmark-0.31.2.json', import.meta.url), 'utf8')) as
    { section: string; example: number; markdown: string }[];
  const recordings = new Map(readRecordings('commonmark-0.31.2').map((recording) => [recording.id, recording]));
  let covered = 0;
  for (const { section, example, markdown } of suite) {
    if (section !== 'Emphasis and strong emphasis') continue;
    const reading = inDomain(markdown);
    if (reading === undefined) continue;
    const id = `cm-${example}`;
    const recording = recordings.get(id);
    assert.ok(recording, id);
    assert.equal(new TextDecoder().decode(bytesOf(recording)), markdown, id);
    assert.deepEqual(reading, recordedInlines(recording.commonmarkJs), id);
    covered += 1;
  }
  assert.equal(covered, 100);
});

// Each exception is tied to a recording. A change to this list calls for checking both readings against the rule.
function listedDifferences(): Map<string, string> {
  const differences = new Map<string, string>();
  function add(reason: string, cjk: number[], highlight: number[]) {
    for (const number of cjk) differences.set(`cjk/generated-${number}`, reason);
    for (const number of highlight) differences.set(`highlight/generated-${number}`, reason);
  }
  add('§1.1 baseline.emphasis-beside-tilde', [
    4, 16, 20, 43, 47, 51, 52, 64, 67, 71, 75, 77, 88, 132, 150, 158,
    168, 194, 198, 203, 204, 210, 232, 240, 269, 272, 291, 295, 300, 306, 314, 316,
    341, 354, 360, 362, 370, 388, 424, 442, 456, 478, 485, 491, 494, 495, 526, 528,
    529, 534, 551, 557, 561, 578, 588, 594, 596, 606, 636, 648, 661, 673, 687, 701,
    708, 732, 742, 776, 777, 783, 785, 815, 818, 825, 830, 834, 844, 864, 866, 875,
    899, 901, 908, 928, 936, 948, 959, 961, 964, 968, 971, 981, 985, 999,
  ], [61, 117, 195, 200, 349, 821, 913, 914, 935, 1000]);
  add('§4.2 and CommonMark §6.2 keep the immediate neighbours of all delimiters', [], [
    7, 9, 12, 19, 24, 25, 38, 43, 51, 52, 63, 66, 74, 76, 79, 80,
    81, 85, 98, 101, 107, 114, 116, 127, 138, 146, 148, 149, 171, 172, 176, 177,
    207, 208, 222, 227, 230, 238, 240, 242, 246, 253, 260, 264, 274, 282, 286, 296,
    297, 298, 300, 305, 332, 334, 336, 338, 344, 348, 355, 359, 361, 370, 386, 387,
    391, 395, 415, 418, 430, 437, 447, 456, 458, 477, 479, 492, 502, 510, 515, 535,
    536, 542, 564, 568, 569, 582, 586, 587, 594, 608, 619, 621, 654, 667, 673, 674,
    675, 696, 699, 705, 714, 718, 724, 732, 734, 745, 767, 768, 773, 778, 783, 784,
    794, 807, 809, 817, 818, 825, 830, 849, 864, 871, 884, 885, 891, 898, 901, 907,
    908, 916, 921, 927, 928, 929, 930, 940, 943, 944, 954, 962, 965, 986, 993,
  ]);
  add('§1.1 tilde neighbours and §4.2 immediate neighbours', [], [644, 808, 894, 973]);
  add('either §1.1 tilde neighbours or §4.2 immediate neighbours', [], [911]);
  return differences;
}

test('the delimiter reference agrees with the comrak recordings apart from the listed differences', () => {
  const comrakDifferences = listedDifferences();
  const recordings = readComrakRecordings();
  assert.equal(recordings.length, 2_014);
  const differences = new Map<string, string>();
  let outside = 0;
  for (const { id, source, comrak } of recordings) {
    const actual = inDomain(source);
    if (actual === undefined) {
      outside += 1;
      continue;
    }
    const recorded = recordedInlines(comrak);
    if (!isDeepStrictEqual(actual, recorded)) {
      differences.set(id, `${JSON.stringify(source)}\nreference: ${JSON.stringify(actual)}\ncomrak: ${JSON.stringify(recorded)}`);
    }
  }
  assert.deepEqual([...differences.keys()].filter((id) => !comrakDifferences.has(id))
    .map((id) => [id, differences.get(id)]), []);
  assert.deepEqual([...comrakDifferences].filter(([id]) => !differences.has(id)), []);
  assert.equal(outside, 4);
});

function* enumerate(alphabet: readonly string[], remaining: number, prefix = 'a'): Iterable<string> {
  yield prefix;
  if (remaining > 0) for (const token of alphabet) yield* enumerate(alphabet, remaining - 1, prefix + token);
}

const generatedDelimiters = ['*', '**', '***', '****', '_', '__', '___', '____', '~~', '~~~~'];
const generatedText = ['a', 'b', '4', ' ', '  ', '(', ')', '.', '!', '\n', '  \n'];
// Use a complete prefix so later tokens cannot make a block marker such as 4. or a tilde fence.
const lineStarts = ['a', '4b', '(', '*a', '_a', '~~a', '  a'];
const ownDelimiters = ['=', '==', '===', '+', '++', '+++'];
const cjkText = ['本', '한', '正', '，', '「', '」', '。', '本\uFE0E', '.\uFE0E', '\u2018', '\u2018\uFE0E',
  '\u2018\uFE01', '本\u{E0100}', '😀'];

function* randomSources(): Iterable<string> {
  const random = generator(4502);
  const count = (limit: number) => (random() >>> 12) % limit;
  const pick = (choices: readonly string[]) => choices[count(choices.length)]!;
  for (let round = 0; round < 20_000; round += 1) {
    // A failed */2/both search must leave the later */2/close-only search free to reach its opener.
    if (round % 100 === 0) yield `a${round} *_**_**`;
    const runs = round % 2 === 0 ? generatedDelimiters : [...generatedDelimiters, ...ownDelimiters];
    const words = round % 2 === 0 ? generatedText : [...generatedText, ...cjkText];
    const starts = round % 2 === 0 ? lineStarts : [...lineStarts, '本', '，', '😀', '==a', '++a'];
    const piece = () => {
      const word = pick(words);
      return word.endsWith('\n') ? word + pick(starts) : word;
    };
    const text = () => piece() + (count(3) === 0 ? piece() : '');
    const first = pick(runs);
    const second = count(3) === 0 ? first : pick(runs);
    const prefix = pick(starts) + text();
    switch (count(4)) {
      case 0: yield prefix + first + text() + first + text(); break;
      case 1: yield prefix + first + text() + second + text() + second + text() + first + text(); break;
      case 2: yield prefix + first + text() + second + text() + first + text() + second + text(); break;
      case 3: yield prefix + Array.from({ length: 1 + count(8) }, () => pick(runs) + text()).join(''); break;
    }
  }
}

// Build 2b removes this predicate and requires agreement on all generated sources.
function awaitsBuild2b(source: string): boolean {
  return /[=+]/u.test(source) || [...source].some((character) => character.codePointAt(0)! > 0x7f);
}

const floors: Record<string, number> = {
  'left: ordinary following': 100, 'left: preceding whitespace': 25, 'left: preceding punctuation': 25,
  'left: preceding CJK': 25, 'left: preceding ambiguous punctuation': 10, 'left: preceding ideographic selector': 10,
  'right: ordinary preceding': 100, 'right: following whitespace': 25, 'right: following punctuation': 25,
  'right: following CJK': 25, 'right: ambiguous punctuation': 10,
  'CJK text selector': 25, 'emoji is non-CJK punctuation': 10, 'underscore opens after punctuation sequence': 10,
  'rule of three': 25, 'separate bottoms: kind': 25, 'separate bottoms: length': 25,
  'separate bottoms: closer also opens': 25, 'different delimiters: = to +': 10, 'different delimiters: + to =': 10,
  'literal = single run': 25, 'literal = long run': 25, 'literal + single run': 25, 'literal + long run': 25,
  'literal ~ long run': 25, 'double tilde before longer run': 10, 'double tilde after longer run': 10,
  'line starts with *': 100, 'line starts with _': 100, 'line starts with ~': 100,
  'line starts with =': 100, 'line starts with +': 100, 'line starts with other text': 100,
  'formed emphasis': 100, 'formed strong': 100, 'formed strikethrough': 100, 'formed mark': 25, 'formed insert': 25,
};

for (const delimiter of ['*', '_', '~', '=', '+']) {
  for (const remainder of (delimiter === '*' || delimiter === '_' ? [0, 1, 2] : [2])) {
    for (const opens of [false, true]) floors[`bottom: ${delimiter}/${remainder}/${opens}`] = 10;
  }
}

test('the delimiter comparison checks normal and pending sources', (context) => {
  const counts = new Map<string, number>();
  const witness = (rule: string) => counts.set(rule, (counts.get(rule) ?? 0) + 1);
  const failures = new Map<string, unknown>();
  let pending = 0;
  let pendingDifferences = 0;
  let agreed = 0;
  function check(sources: Iterable<string>): number {
    let count = 0;
    for (const source of sources) {
      count += 1;
      const expected = readDelimiters(source, witness);
      for (const line of source.split('\n')) {
        const first = line.replace(/^ */u, '')[0]!;
        if ('*_~=+'.includes(first)) witness(`line starts with ${first}`);
        else if (!/^[A-Za-z]$/u.test(first)) witness('line starts with other text');
      }
      if (/[^~]~~[A-Za-z0-9]+~{4,}(?:[^~]|$)/u.test(source)) witness('double tilde before longer run');
      if (/[^~]~{4,}[A-Za-z0-9]+~~(?:[^~]|$)/u.test(source)) witness('double tilde after longer run');
      const result = parse(source);
      assert.equal(result.status, 'ok', JSON.stringify(source));
      const reference = { children: [{ type: 'paragraph', children: expected }], warnings: [] };
      const reader = { children: result.document.children, warnings: result.warnings };
      const matches = isDeepStrictEqual(reader, reference);
      if (awaitsBuild2b(source)) {
        pending += 1;
        if (!matches) pendingDifferences += 1;
      } else if (matches) agreed += 1;
      else failures.set(source, { reference, reader });
    }
    return count;
  }
  check(procedureExamples().map(([source]) => source));
  const enumeration = check(enumerate(['a', ' ', '!', '本', '\na', '*', '_', '~~', '==', '++'], 4));
  const seeded = new Set<string>();
  for (const source of randomSources()) {
    seeded.add(source);
    if (seeded.size === 10_000) break;
  }
  const random = check(seeded);
  context.diagnostic(`${enumeration} enumerated, ${random} seeded, ${agreed} agreed outside build 2b, ` +
    `${pendingDifferences} of ${pending} pending sources differ`);
  context.diagnostic(JSON.stringify(Object.fromEntries(counts)));
  assert.equal(enumeration, 11_111);
  assert.equal(random, 10_000);
  if (failures.size > 0) {
    assert.fail(`${failures.size} mismatches: ${JSON.stringify([...failures].slice(0, 10))}`);
  }
  assert.ok(pendingDifferences > 0,
    'All pending delimiter comparisons agree. Remove awaitsBuild2b and its pending check.');
  for (const [rule, floor] of Object.entries(floors)) assert.ok((counts.get(rule) ?? 0) >= floor, rule);
});

test('the delimiter reference refuses sources outside its paragraph alphabet', () => {
  for (const [source, reason] of [
    ['', 'blank line'], ['a\n\nb', 'line 2: blank line'], ['a\t', '\\t'],
    ['*', 'list item'], ['   + word', 'list item'], ['a\n * word', 'line 2: list item'],
    [' *** ', 'thematic break'], ['_ _ _ ', 'thematic break'], ['a\n * * *', 'line 2: thematic break'],
    ['a\n  === ', 'line 2: setext underline'], ['    !b', 'spaces of indentation'],
    ['a\n    b', 'line 2: four or more spaces of indentation'],
    ['a <m>', '<'], ['a ~b', 'single "~"'], ['a /', '/'], ['a ✨', '✨'], ['a \u2028', '\u2028'],
  ] as const) {
    assert.throws(() => readDelimiters(source), (error) =>
      error instanceof DelimiterDomainError && error.message.includes(reason), JSON.stringify(source));
  }
});
