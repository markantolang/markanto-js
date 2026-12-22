import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { parse } from '../../src/index.ts';
import { generator } from '../helpers/generator.ts';
import { MetadataDomainError, type MetadataReading, readMetadata } from '../helpers/metadata-reference.ts';
import { extractExamples } from '../helpers/spec-examples.ts';

function orderedAttrs(tree: unknown): unknown {
  return JSON.parse(JSON.stringify(tree, (key, value: unknown) =>
    key === 'attrs' && typeof value === 'object' && value !== null ? Object.entries(value) : value));
}

function warningsInOrder(warnings: readonly { code: string; line: number }[]) {
  return warnings.slice().sort((first, second) => first.line - second.line || first.code.localeCompare(second.code));
}

test('the metadata reference reads the Markanto resource examples in its domain', () => {
  const specification = readFileSync(new URL('../../vendor/spec/spec.md', import.meta.url), 'utf8');
  const covered: string[] = [];
  for (const example of extractExamples(specification)) {
    if (!['5.1', '5.2', '5.3'].includes(example.section)) continue;
    const source = new TextDecoder().decode(example.source);
    let reading: MetadataReading;
    try {
      reading = readMetadata(source);
    } catch (error) {
      if (error instanceof MetadataDomainError) continue;
      throw error;
    }
    covered.push(example.id);
    assert.deepEqual(orderedAttrs({ type: 'document', children: [reading.block] }), orderedAttrs(example.tree), example.id);
    assert.deepEqual(reading.warnings.map(({ code }) => code).sort(), [...example.warnings].sort(), example.id);
  }
  assert.deepEqual(covered, [
    'image-block.alone', 'image-block.caption', 'image-block.caption-soft-break', 'image-block.id',
    'image-block.linked', 'image-block.in-sentence',
    'metadata.span', 'metadata.as-written', 'metadata.single-quotes', 'metadata.reference', 'metadata.nested',
    'metadata.lines', 'metadata.unpaired', 'metadata.crossing', 'metadata.malformed', 'metadata.warns-once',
    'metadata.other-tags',
    'resource.video', 'resource.image', 'resource.download-inline', 'resource.download-block',
    'resource.inline-video', 'resource.no-link', 'resource.preview-on-image',
  ]);
});

const link = '[Talk](talk.mp)';
const image = '![Cat](cat.jpg)';
const close = '</m>';
const lang = '<m lang=fr>';
const download = '<m download>';
const video = '<m video>';
const audio = '<m audio>';
const plainCaption = '\n*Caption*';
const hardCaption = '\\\n*Caption*';
const paragraph = (...children: unknown[]) => ({ type: 'paragraph', children });
const text = (value: string) => ({ type: 'text', value });
const html = (value: string) => ({ type: 'htmlInline', value });
const emphasis = (...children: unknown[]) => ({ type: 'emphasis', children });
const span = (attrs: Record<string, string>, ...children: unknown[]) => ({ type: 'metadataSpan', attrs, children });
const softBreak = { type: 'softBreak' };
const hardBreak = { type: 'hardBreak' };
const linked = { type: 'link', url: 'talk.mp', children: [text('Talk')] };
const pictured = { type: 'image', url: 'cat.jpg', alt: [text('Cat')] };
const warn = (code: MetadataReading['warnings'][number]['code'], line: number) => ({ code, line });

interface Case {
  source: string;
  block: unknown;
  warnings: MetadataReading['warnings'];
}

function procedureCases(): Case[] {
  const caption = emphasis(text('Caption'));
  const cases: Case[] = [
    {
      source: 'A word. More.\nHere.',
      block: paragraph(text('A word. More.'), softBreak, text('Here.')),
      warnings: [],
    },
    {
      source: 'a *\\\nword*',
      block: paragraph(text('a '), emphasis({ type: 'hardBreak' }, text('word'))),
      warnings: [],
    },
    {
      source: `*${lang}Word*${close}`,
      block: paragraph(emphasis(html(lang), text('Word')), html(close)),
      warnings: [warn('metadata/unpaired', 1), warn('metadata/unpaired', 1)],
    },
    {
      source: `a${close}\n<m lang=fr />${lang}`,
      block: paragraph(text('a'), html(close), { type: 'softBreak' }, html('<m lang=fr />'), html(lang)),
      warnings: [warn('metadata/unpaired', 1), warn('metadata/unpaired', 2), warn('metadata/unpaired', 2)],
    },
    {
      source: '<m lnag=fr>word\nword</m>',
      block: paragraph(html('<m lnag=fr>'), text('word'), softBreak, text('word'), html(close)),
      warnings: [warn('metadata/attributes', 1)],
    },
    {
      source: `a\n${close} word`,
      block: paragraph(text('a'), softBreak, html(close), text(' word')),
      warnings: [warn('metadata/unpaired', 2)],
    },
    {
      source: `a\n${lang}word\nword`,
      block: paragraph(text('a'), softBreak, html(lang), text('word'), softBreak, text('word')),
      warnings: [warn('metadata/unpaired', 2)],
    },
    {
      source: `a ${lang}<m lang=de>word`,
      block: paragraph(text('a '), html(lang), html('<m lang=de>'), text('word')),
      warnings: [warn('metadata/unpaired', 1), warn('metadata/unpaired', 1)],
    },
    {
      source: `a ${lang}\nword<m />`,
      block: paragraph(text('a '), html(lang), softBreak, text('word'), html('<m />')),
      warnings: [warn('metadata/unpaired', 1), warn('metadata/unpaired', 2)],
    },
    {
      source: 'a <m lang=fr/>',
      block: paragraph(text('a '), html('<m lang=fr/>')),
      warnings: [warn('metadata/unpaired', 1)],
    },
    {
      source: `a <m lang=fr/>b${close}`,
      block: paragraph(text('a '), html('<m lang=fr/>'), text('b'), html(close)),
      warnings: [warn('metadata/unpaired', 1), warn('metadata/unpaired', 1)],
    },
    {
      source: `a ${lang}${close}`,
      block: paragraph(text('a '), span({ lang: 'fr' })),
      warnings: [],
    },
    // The inner tags have already been visited when the outer span forms (§5.2 step 5).
    {
      source: `a ${lang}x <m>y${close} z${close}`,
      block: paragraph(text('a '), span({ lang: 'fr' }, text('x '), html('<m>'), text('y'), html(close), text(' z'))),
      warnings: [warn('metadata/attributes', 1)],
    },
    {
      source: `a ${lang}x <m /> z${close}`,
      block: paragraph(text('a '), span({ lang: 'fr' }, text('x '), html('<m />'), text(' z'))),
      warnings: [warn('metadata/unpaired', 1)],
    },
    {
      source: `${lang}word  \nword${close}`,
      block: paragraph(span({ lang: 'fr' }, text('word'), hardBreak, text('word'))),
      warnings: [],
    },
    {
      source: '<m data-n0=d data-a_b=u data-a.b=p data-a-b=h>word</m>',
      block: paragraph(span({ 'data-n0': 'd', 'data-a_b': 'u', 'data-a.b': 'p', 'data-a-b': 'h' }, text('word'))),
      warnings: [],
    },
    {
      source: '<m lang="">word</m>',
      block: paragraph(span({ lang: '' }, text('word'))),
      warnings: [],
    },
    {
      source: '<m data-zero=&#0; data-surrogate=&#xD800; data-beyond=&#x110000;>word</m>',
      block: paragraph(span({ 'data-zero': '\uFFFD', 'data-surrogate': '\uFFFD', 'data-beyond': '\uFFFD' },
        text('word'))),
      warnings: [],
    },
    {
      source: `${lang}One <m group=X>Two${close} Three${close}`,
      block: paragraph({
        type: 'metadataSpan', attrs: { lang: 'fr' },
        children: [text('One '), { type: 'metadataSpan', attrs: { group: 'X' }, children: [text('Two')] }, text(' Three')],
      }),
      warnings: [],
    },
    {
      source: `a <m data-z='&quot;&#65;' group="one &amp; two" lang=EN data-a=&#x42;>word${close}`,
      block: paragraph(text('a '), {
        type: 'metadataSpan', attrs: { 'data-z': '"A', group: 'one & two', lang: 'EN', 'data-a': 'B' },
        children: [text('word')],
      }),
      warnings: [],
    },
    {
      source: `a ${download}${link}${close} here`,
      block: paragraph(text('a '), { type: 'metadataSpan', kind: 'download', children: [linked] }, text(' here')),
      warnings: [],
    },
    {
      source: `${download}${link}${plainCaption}${close} {#file}`,
      block: { type: 'downloadBlock', url: 'talk.mp', id: 'file', label: [text('Talk')], caption: [text('Caption')] },
      warnings: [],
    },
    {
      source: `a\n${download}${link}${plainCaption}${close}`,
      block: paragraph(text('a'), { type: 'softBreak' }, html(download), linked, { type: 'softBreak' },
        emphasis(text('Caption')), html(close)),
      warnings: [warn('resource/content', 2)],
    },
    {
      source: `<m embed preview=still.jpg>[Talk](talk.mp "A talk")${hardCaption}${close} {#talk}`,
      block: { type: 'embedBlock', url: 'talk.mp', title: 'A talk', attrs: { preview: 'still.jpg' }, id: 'talk',
        label: [text('Talk')], caption: [text('Caption')] },
      warnings: [],
    },
    {
      source: `${video}${link}${close}`,
      block: { type: 'videoBlock', url: 'talk.mp', label: [text('Talk')] },
      warnings: [],
    },
    {
      source: `${audio}${link}${close}`,
      block: { type: 'audioBlock', url: 'talk.mp', label: [text('Talk')] },
      warnings: [],
    },
    {
      source: `${image} *Caption*`,
      block: paragraph(pictured, text(' '), caption),
      warnings: [],
    },
    {
      source: `${image} word${plainCaption}`,
      block: paragraph(pictured, text(' word'), softBreak, caption),
      warnings: [],
    },
    {
      source: `${image}${plainCaption} word`,
      block: paragraph(pictured, softBreak, caption, text(' word')),
      warnings: [],
    },
    {
      source: `${video}${link} *Caption*${close}`,
      block: paragraph(html(video), linked, text(' '), caption, html(close)),
      warnings: [warn('resource/content', 1)],
    },
    {
      source: `${video}${link}${plainCaption} word${close}`,
      block: paragraph(html(video), linked, softBreak, caption, text(' word'), html(close)),
      warnings: [warn('resource/content', 1)],
    },
    {
      source: `${image}  \n*Caption*`,
      block: { type: 'imageBlock', url: 'cat.jpg', alt: [text('Cat')], caption: [text('Caption')] },
      warnings: [],
    },
    {
      source: `${lang}${image}${hardCaption}${close} {#cat}`,
      block: { type: 'imageBlock', url: 'cat.jpg', attrs: { lang: 'fr' }, id: 'cat',
        alt: [text('Cat')], caption: [text('Caption')] },
      warnings: [],
    },
    {
      source: `[${image}](cat)`,
      block: paragraph({ type: 'link', url: 'cat', children: [pictured] }),
      warnings: [],
    },
    {
      source: `${image}\nCaption`,
      block: paragraph(pictured, { type: 'softBreak' }, text('Caption')),
      warnings: [],
    },
  ];
  for (const tag of ['<m>', '<m video audio>', '<m lang>', '<m lnag=fr>', '<m data-=u>', '<m data-Z=u>',
    '<m embed=yes>', '<m preview=a.jpg>', '<m download preview=a.jpg>', '<m lang=fr lang=de>']) {
    cases.push({
      source: `a\n${tag}${link}${close}`,
      block: paragraph(text('a'), { type: 'softBreak' }, html(tag), linked, html(close)),
      warnings: [warn('metadata/attributes', 2)],
    });
  }
  return cases;
}

test('metadata pairing, fallback and resource promotion preserve content and warning lines', () => {
  for (const { source, block, warnings } of procedureCases()) {
    const actual = readMetadata(source);
    assert.deepEqual(orderedAttrs(actual.block), orderedAttrs(block), JSON.stringify(source));
    assert.deepEqual(warningsInOrder(actual.warnings), warningsInOrder(warnings), JSON.stringify(source));
  }
});

function* enumerate(alphabet: readonly string[], remaining: number, prefix = 'a'): Iterable<string> {
  yield prefix;
  if (remaining > 0) for (const token of alphabet) yield* enumerate(alphabet, remaining - 1, prefix + token);
}

const tags = [lang, '<m group=Set data-x.0_=tom>', '<m data-z="&amp;&quot;&#65;" group=One lang=EN>',
  '<m data-label=\'Tom "T"\'>', '<m>', '<m data-=yes>', '<m data-UPPER=yes>', '<m lnag=fr>', '<m group>',
  '<m lang=fr lang=de>', '<m video=no>', '<m video audio>', '<m video>', '<m audio>', '<m embed>', download,
  '<m preview=a.jpg>', '<m download preview=a.jpg>', '<m video preview=a.jpg>', '<m audio preview=a.jpg>',
  '<m embed preview=a.jpg>'];

function* randomSources(): Iterable<string> {
  const random = generator(5203);
  const count = (limit: number) => (random() >>> 12) % limit;
  const pick = (choices: readonly string[]) => choices[count(choices.length)]!;
  const nonCaptions = [' *Caption*', `${plainCaption} word`];
  for (let round = 0; round < 20_000; round += 1) {
    const tag = pick(tags);
    const kind = pick([video, audio, '<m embed>', download]);
    const word = Array.from({ length: 5 }, () => String.fromCharCode(97 + count(26))).join('');
    const picture = `![Cat](${word}-2.jpg)`;
    const caption = pick([plainCaption, hardCaption]);
    const target = pick([`[Our talk](${word}-2.mp4)`, `[Talk](${word}-2.mp4 "A talk")`, `[${picture}](cat-2)`]);
    const id = pick(['', ` {#${word}}`, ` {#${word}-id}`]);
    const surround = (value: string) => pick([value, `Before ${value}`, `${value} After`]);
    switch (count(18)) {
      case 0: yield tag + target + close + id; break;
      case 1: yield surround(kind + target + pick(['', caption]) + close) + id; break;
      case 2: yield kind + target + pick(['', caption]) + close + id; break;
      case 3: yield kind + pick([picture, word, target + ' ' + word, target + '\n' + word]) + close + id; break;
      case 4: yield lang + picture + pick(['', caption]) + close + id; break;
      case 5: yield picture + pick(['', caption, '\n' + word]) + id; break;
      case 6: yield `[${picture}](cat)${id}`; break;
      case 7: yield `${tag}${word} ${pick(tags)}${word}${close}${close}${id}`; break;
      case 8: yield `*${lang}${word}*${close}${id}`; break;
      case 9: yield `${lang}*${word}${close}*${id}`; break;
      case 10: yield `${word}. ${word}\n${tag}${word}.${id}`; break;
      case 11: yield `${word}\n${close}${word} <m lang=fr />${id}`; break;
      case 12: yield `<M lang=fr>${word}</M>${id}`; break;
      case 13: yield `a${Array.from({ length: 1 + count(8) }, () =>
        pick([' ' + word, lang, close, '<m />', ' *word* ', target, ' \n' + word])).join('')}${id}`; break;
      case 14: yield count(2) === 0 ? lang + word + ' ' + target + close + id : `*${kind}${target}${close}*${id}`; break;
      case 15: yield `<m lnag=fr>${word}\n${word}${close}${id}`; break;
      case 16: yield picture + pick(nonCaptions) + id; break;
      case 17: yield video + target + pick(nonCaptions) + close + id; break;
    }
  }
}

const enumerated = [...enumerate([' word ', lang, close, '<m />', '<m video>', download, link, image,
  ' *word* ', '\nword'], 4)];
const seeded = new Set<string>();
for (const source of randomSources()) {
  seeded.add(source);
  if (seeded.size === 10_000) break;
}
const sources = [...enumerated, ...seeded];

test('the generated metadata sources witness pairing, validation and promotion rules', (context) => {
  const counts = new Map<string, number>();
  for (const source of sources) readMetadata(source, (rule) => counts.set(rule, (counts.get(rule) ?? 0) + 1));
  assert.equal(enumerated.length, 11_111);
  assert.equal(seeded.size, 10_000);
  context.diagnostic(`${enumerated.length} enumerated, ${seeded.size} seeded`);
  context.diagnostic(JSON.stringify(Object.fromEntries(counts)));
  const floors: Record<string, number> = {
    push: 100, 'empty stack': 100, pop: 100, 'pop nested': 100, 'malformed attributes': 100,
    'kind does not fit': 100, 'span formed': 100, 'opener left': 100, 'pair across parents refused': 100,
    'self-closing': 100, 'uppercase tag': 100,
    'no attributes': 25, 'multiple kinds': 25, 'unknown attribute': 25, 'missing value': 25,
    'kind with value': 25, 'repeated attribute': 25, 'preview without kind': 25, 'preview with download': 25,
    'fits: missing first link': 100, 'fits: invalid tail': 100, 'fits: inline download': 100,
    'fits: preceded by a sibling': 100, 'fits: followed by a sibling': 100, 'fits: within an inline parent': 100,
    '5.1 bare image': 100, '5.1 image caption': 100, '5.1 paragraph stays': 100, 'linked image stays': 100,
    '5.3 image': 100, '5.3 paragraph stays': 100, 'caption: softBreak': 100, 'caption: hardBreak': 100,
  };
  for (const kind of ['video', 'audio', 'embed', 'download']) {
    if (kind !== 'download') floors[`preview with ${kind}`] = 25;
    floors[`fits: ${kind} alone`] = 100;
    floors[`fits: ${kind} with caption`] = 100;
    floors[`fits: outside paragraph boundary (${kind})`] = 25;
    floors[`5.3 ${kind} block`] = 100;
  }
  for (const [rule, floor] of Object.entries(floors)) assert.ok((counts.get(rule) ?? 0) >= floor, rule);
});

// Build 2b turns this flag off when the reader implements chapter 5.
const awaitsBuild2bMetadata = true;
test('the metadata comparison checks the cases and all enumerated and seeded sources', (context) => {
  const compared = [...procedureCases().map(({ source }) => source), ...sources];
  let differences = 0;
  for (const source of compared) {
    const expected = readMetadata(source);
    const result = parse(source);
    assert.equal(result.status, 'ok', JSON.stringify(source));
    const actual = {
      document: orderedAttrs(result.document),
      warnings: warningsInOrder(result.warnings.map(({ code, range }) => ({ code, line: range.start.line }))),
    };
    const reference = {
      document: orderedAttrs({ type: 'document', children: [expected.block] }),
      warnings: warningsInOrder(expected.warnings),
    };
    if (isDeepStrictEqual(actual, reference)) continue;
    differences += 1;
    if (!awaitsBuild2bMetadata) {
      assert.fail(`${JSON.stringify(source)}\nreference: ${JSON.stringify(reference)}\nreader: ${JSON.stringify(actual)}`);
    }
  }
  context.diagnostic(`${differences} of ${compared.length} metadata sources differ from the reader`);
  if (awaitsBuild2bMetadata) {
    assert.ok(differences > 0, 'All metadata comparisons agree. Turn off awaitsBuild2bMetadata.');
  }
});

test('the metadata reference refuses sources outside its paragraph grammar', () => {
  for (const [source, reason] of [
    ['', 'blank'], ['a\n\nb', 'line 2'], ['    a', 'outside a paragraph'], ['<m>\nword', 'outside a paragraph'],
    ['a <x>word</x>', '<x>'], ['a <m lang="fr>word', '<m'], ['a [One 2](u)', '[One 2]'],
    ['a ![Cat](cat "title")', '![Cat]'], ['a [Word](has_underscore)', 'has_underscore'], ['a {#bad id}', '{#bad id}'],
    ['a **bold**', '**bold**'], ['a *word', 'unclosed emphasis'], ['a \\word', '\\\\word'],
    ['a word.word', '.word'], ['a word.</m>', '.</m>'],
    ['a <m lang="&nbsp;">word</m>', '&nbsp;'],
  ] as const) {
    assert.throws(() => readMetadata(source), (error) =>
      error instanceof MetadataDomainError && error.message.includes(reason), JSON.stringify(source));
  }
});
