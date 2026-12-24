/**
 * Repeat pieces of syntax and look for sustained growth in the work per character. The repeated middle and nested
 * shapes follow cmark-gfm's quadratic fuzzers. The work judgement follows comrak's growth fuzzer.
 */

import type { Node, ParseOk } from '../../src/index.ts';
import { childrenOf } from './children.ts';
import { generator } from './generator.ts';

export type Shape =
  | { kind: 'repeat'; prefix: string; middle: string; suffix: string }
  | { kind: 'nest'; opening: string; core: string; closing: string }
  | { kind: 'sequence'; prefix: string; first: string; second: string };

// CommonMark, including incomplete markers and the whitespace at their boundaries.
const spacing = [' ', '  ', '    ', '\t', '\n', '\n\n', '\n \n', '\r', '\r\n', '\v', '\f'];
const links = ['[a](u)', '![a](u)', '[a][r]', '[a](', '[a](<u', '[^a]', '<ab:c>'];
const runs = ['*', '**', '_', '__', '`', '``', '```', '~', '~~', '==', '++', '^', '$', '$$'];
const urls = ['www.', 'www.a.bc/', 'https://x.org/', 'http://a.bc/'];
const boundaries = [' ', '.', '<b>', '</em>', '\n'];
const pieces = [
  ...spacing, ...links, ...runs, ...urls, ...boundaries,
  'a', 'b', '.', '\\', '&amp;', 'a  \nb', 'a\\\nb', '# ', 'a\n===\n', '---\n', '- ', '1. ', '> ',
  '[', ']', '![', '](', ')', '[r]: /u\n', '<div>\n', '<!--', '-->', '<?', '<!A', '<![CDATA[', '```ts\n', '\n```\n',
  // GFM extensions, including the footnote syntax defined by cmark-gfm.
  'a@b.co', '| a | b |\n| :- | -: |\n', '| x | y |\n', '- [ ] ', '- [x] ', '[^a]: ',
  // Spec chapter 3, blocks.
  ' {#a}', '{#a}\n', '::: note {#a x=1}\n', ':::\n', 'Note\n___\n', '___\n',
  'term\n: detail\n', '> a\n>\n> -- b\n', '> [!NOTE] a\n', '```math\nx^2\n```\n',
  // Chapter 4, inlines. The individual delimiters are in runs.
  '~~a~~', '==a==', '++a++', '^a^', '~a~', '$a$', '$$a$$', '$`a`', '字**「字」**字', '[<ab:c>](u)',
  // Chapter 5, resources.
  '![a](u)\n*b*\n\n', '<m lang=fr>', '</m>', '<m>', '<m video>', '<m audio>', '<m embed>', '<m download>',
  '<m download>[a](u)</m>\n\n',
];

const wrappers = [
  ['[', '](u)'], ['![', '](u)'], ['[^', ']'], ['<m lang=fr>', '</m>'], ['<m>', '</m>'],
  ['> ', ''], ['- ', ''], ['[^a]: ', ''], ['::: note\n', '\n:::\n'],
] as const;

/** Interleave free combinations with draws that keep the syntax of an inline or a container in reach. */
export function* growthSources(seed: number): Generator<Shape, never> {
  const random = generator(seed);
  const choose = <T>(values: readonly T[]): T => values[(random() >>> 16) % values.length]!;
  const join = (count: number) => Array.from({ length: count }, () => choose(pieces)).join('');
  const flank = () => choose(['a', 'b', '字', '']) + choose(runs) + choose(['a', 'b', '字', '']) + choose(boundaries);
  const inline = () => choose([flank(), choose(links), choose(wrappers)[0]]);

  for (;;) {
    yield { kind: 'repeat', prefix: join(choose([0, 0, 1, 2])), middle: join(choose([1, 2, 3, 4])),
      suffix: join(choose([0, 0, 1, 2])) };
    const [opening, closing] = choose(wrappers);
    yield { kind: 'nest', opening, core: join(choose([1, 2, 3])), closing };
    yield { kind: 'sequence', prefix: join(choose([0, 0, 1])), first: choose(pieces), second: choose(pieces) };
    yield { kind: 'sequence', prefix: 'a ', first: inline(), second: inline() };
    // Escapes at the boundary of a run, both in plain text and beside a potential autolink.
    yield { kind: 'repeat', prefix: '', middle: choose(['', '', ...urls]) + '\\' + choose(runs) + choose(boundaries),
      suffix: '' };
    yield { kind: 'repeat', prefix: 'a ', middle: flank() + choose(['', '', flank(), choose(links)]), suffix: '' };
  }
}

export function sourceOf(shape: Shape, repetitions: number): string {
  switch (shape.kind) {
    case 'repeat': return shape.prefix + shape.middle.repeat(repetitions) + shape.suffix;
    case 'nest': return shape.opening.repeat(repetitions) + shape.core + shape.closing.repeat(repetitions);
    case 'sequence': return shape.prefix + shape.first.repeat(repetitions) + shape.second.repeat(repetitions);
  }
}

interface Sample {
  readonly length: number;
  readonly perCharacter: number;
}

type Unjudged = 'resource' | 'excluded';
export type Measure = (source: string) => Promise<number | Unjudged>;
export type Judgment = { status: 'flat' | Unjudged } | { status: 'growth'; samples: readonly Sample[] };

const BASE_LENGTH = 1024;
const DOUBLINGS = 4;
const MIN_GROWTH = 1.05;
const MIN_SUSTAINED = 0.75;
const characters = (source: string) => [...source].length;

/** Judge the first sample and four doublings, stopping as soon as the rate fails to grow. */
export async function judgeGrowth(shape: Shape, measure: Measure): Promise<Judgment> {
  const fixed = characters(sourceOf(shape, 0));
  const repeated = characters(sourceOf(shape, 1)) - fixed;
  if (repeated === 0) return { status: 'flat' };
  let repetitions = Math.max(1, Math.floor((BASE_LENGTH - fixed) / repeated));
  const samples: Sample[] = [];
  let previous = 0;
  let lastIncrease = 0;
  for (let doubling = 0; doubling <= DOUBLINGS; doubling += 1) {
    const source = sourceOf(shape, repetitions);
    const length = fixed + repeated * repetitions;
    const work = await measure(source);
    if (typeof work !== 'number') return { status: work };
    const perCharacter = work / length;
    if (doubling > 0 && perCharacter <= previous * MIN_GROWTH) return { status: 'flat' };
    const increase = perCharacter - previous;
    if (doubling === DOUBLINGS && increase < lastIncrease * MIN_SUSTAINED) return { status: 'flat' };
    samples.push({ length, perCharacter });
    previous = perCharacter;
    lastIncrease = increase;
    repetitions *= 2;
  }
  return { status: 'growth', samples };
}

/** Delete chunks of each part, down to single characters, and repeat until no further deletion helps. */
export async function shortenGrowth(
  shape: Shape, judgment: Extract<Judgment, { status: 'growth' }>, measure: Measure,
): Promise<{ shape: Shape; judgment: Extract<Judgment, { status: 'growth' }> }> {
  for (;;) {
    const before = shape;
    const parts: [string, string][] = Object.entries(shape);
    for (const [part, value] of parts) {
      if (part === 'kind') continue;
      let text = [...value];
      for (let size = text.length; size >= 1; size = Math.floor(size / 2)) {
        for (let start = 0; start + size <= text.length;) {
          const shorter = text.slice(0, start).concat(text.slice(start + size));
          const candidate = { ...shape, [part]: shorter.join('') };
          const result = await judgeGrowth(candidate, measure);
          if (result.status === 'growth') {
            shape = candidate;
            judgment = result;
            text = shorter;
          } else {
            start += 1;
          }
        }
      }
    }
    if (shape === before) return { shape, judgment };
  }
}

/** A physical blank line can descend through nested footnotes, whose four columns may leave more of it to scan. */
export function nestedFootnotesUnderBlankLines(source: string, reading: ParseOk): boolean {
  if (!source.includes('[^') || !source.includes('\n') && !source.includes('\r')) return false;
  const lines = source.split(/\r\n?|\n/);
  if (lines.at(-1) === '') lines.pop(); // A terminal line ending ends the preceding line.
  const blank = lines.map((line) => /^[ \t]*$/.test(line));
  if (!blank.includes(true)) return false;

  const stack: { node: Node; inFootnote: boolean; inItem: boolean }[] =
    [{ node: reading.document, inFootnote: false, inItem: false }];
  while (stack.length > 0) {
    const { node, inFootnote, inItem: isInside } = stack.pop()!;
    // A physical blank line closes a quote.
    if (node.type === 'blockQuote') continue;
    // A list item or details takes all of an empty line and stops the descent, but leaves the spaces beyond its content.
    const inItem = isInside || node.type === 'listItem' || node.type === 'definitionDetails';
    const isFootnote = node.type === 'footnoteDefinition';
    if (isFootnote && inFootnote) {
      const range = reading.annotations.forNode(node);
      if (range === undefined) throw new Error('the reader gave a footnote definition without a range');
      // The first blank after the range can still reach it: the range ends at the last line with content.
      for (let index = range.start.line; index <= range.end.line; index += 1) {
        if (blank[index] && !(inItem && lines[index] === '')) return true;
      }
    }
    for (const child of childrenOf(node)) stack.push({ node: child, inFootnote: inFootnote || isFootnote, inItem });
  }
  return false;
}
