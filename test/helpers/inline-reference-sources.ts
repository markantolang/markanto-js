/**
 * The sources on which the reader is compared with the inline references: for delimiters (§4.1, §4.2, §4.5) and for
 * metadata tags (§5.1 to §5.3), every sequence of up to 4 tokens of a few after an `a`, and 10,000 distinct sources of a
 * seeded generator.
 */

import { generator } from './generator.ts';

export interface InlineSources {
  readonly enumerated: readonly string[];
  readonly seeded: readonly string[];
}

/** The first 10,000 distinct sources. */
function distinct(sources: Iterable<string>): string[] {
  const seen = new Set<string>();
  for (const source of sources) {
    seen.add(source);
    if (seen.size === 10_000) break;
  }
  return [...seen];
}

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

function* seededDelimiters(): Iterable<string> {
  const random = generator(4502);
  const count = (limit: number) => (random() >>> 12) % limit;
  const pick = (choices: readonly string[]) => choices[count(choices.length)]!;
  for (let round = 0; round < 20_000; round += 1) {
    if (round % 100 === 0) {
      // A failed */2/both search must leave the later */2/close-only search free to reach its opener.
      yield `a${round} *_**_**`;
      // Two inside runs separated by whitespace or punctuation, and a failed inside search before an outer pair.
      for (const run of ['==', '++']) {
        for (const separator of [' ', '\n', '!']) yield `a${round}${run}b${separator}c${run}d`;
        yield `a${round} ${run}b c${run}d e${run}本`;
      }
    }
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

export function delimiterSources(): InlineSources {
  return {
    enumerated: [...enumerate(['a', ' ', '!', '本', '\na', '*', '_', '~~', '==', '++'], 4)],
    seeded: distinct(seededDelimiters()),
  };
}

// The pieces of metadata sources that the hand-read cases use too.
export const link = '[Talk](talk.mp)';
export const image = '![Cat](cat.jpg)';
export const close = '</m>';
export const lang = '<m lang=fr>';
export const download = '<m download>';
export const video = '<m video>';
export const audio = '<m audio>';
export const plainCaption = '\n*Caption*';
export const hardCaption = '\\\n*Caption*';

const tags = [lang, '<m group=Set data-x.0_=tom>', '<m data-z="&amp;&quot;&#65;" group=One lang=EN>',
  '<m data-label=\'Tom "T"\'>', '<m>', '<m data-=yes>', '<m data-UPPER=yes>', '<m lnag=fr>', '<m group>',
  '<m lang=fr lang=de>', '<m video=no>', '<m video audio>', '<m video>', '<m audio>', '<m embed>', download,
  '<m preview=a.jpg>', '<m download preview=a.jpg>', '<m video preview=a.jpg>', '<m audio preview=a.jpg>',
  '<m embed preview=a.jpg>'];

function* seededMetadata(): Iterable<string> {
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

export function metadataSources(): InlineSources {
  return {
    enumerated: [...enumerate([' word ', lang, close, '<m />', '<m video>', download, link, image, ' *word* ', '\nword'], 4)],
    seeded: distinct(seededMetadata()),
  };
}
