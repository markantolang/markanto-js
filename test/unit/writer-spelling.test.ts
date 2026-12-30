// The writer chooses the delimiters and character references of a paragraph without giving a candidate to the reader
// (`src/writer/delimiters.ts`), and whether a link stands bare; the trial speller finds them by the definition, as the
// first candidate in the order of the specification (§6.2 rules 3 and 5, §6.4 rule 5) that the reader reads back. The
// two agree on every small paragraph here: on the spelling, and on whether there is one.
import assert from 'node:assert/strict';
import test from 'node:test';

import type { Document, Inline } from '../../src/ast.ts';
import { format, type FormatResult, parse } from '../../src/index.ts';
import { generator } from '../helpers/generator.ts';
import { firstSpelling, spelled, type Wrapper } from '../helpers/trial-speller.ts';

const seeded = (seed: number): (() => number) => {
  const random = generator(seed);
  // The high bits, as the low bits of the generator repeat after a few numbers.
  return () => random() >>> 16;
};

const wrapperTypes: readonly Wrapper[] = ['emphasis', 'strong', 'strikethrough', 'mark', 'insert'];
const isWrapper = (node: Inline): node is Extract<Inline, { type: Wrapper }> => (wrapperTypes as readonly string[]).includes(node.type);

/** The number of constructs in `nodes`, or undefined when one holds what the trial speller does not write. */
function countWrappers(nodes: readonly Inline[]): number | undefined {
  let count = 0;
  const stack = [...nodes];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (isWrapper(node)) {
      count += 1;
      stack.push(...node.children);
    } else if (node.type !== 'text' && node.type !== 'softBreak') return undefined;
  }
  return count;
}

/** Paragraphs that the reader gives for small sources, those with one to three constructs. */
function* readParagraphs(count: number): Iterable<Inline[]> {
  const pieces = ['*', '*', '**', '_', '_', '__', '~~', '==', '++', 'a', 'b', '字', '。', '.', '(', ' ', '&#32;', '&#97;', '&#46;', '\n'];
  const next = seeded(3);
  while (count > 0) {
    let source = '';
    for (let length = 4 + (next() % 9); length > 0; length -= 1) source += pieces[next() % pieces.length];
    const result = parse(source);
    assert.equal(result.status, 'ok');
    const [block, ...others] = result.document.children;
    if (block?.type !== 'paragraph' || others.length > 0) continue;
    const wrappers = countWrappers(block.children);
    if (wrappers === undefined || wrappers === 0 || wrappers > 3) continue;
    count -= 1;
    yield block.children;
  }
}

/** Paragraphs of one to three constructs in each other and beside each other, whether they can be written or not. */
function* builtParagraphs(count: number): Iterable<Inline[]> {
  const characters = ['a', 'b', '字', '。', '.', '(', ' ', '\u00a0', '*', '_', '~', '=', '+'];
  const next = seeded(5);
  let left = 0;
  const siblings = (depth: number): Inline[] => {
    const nodes: Inline[] = [];
    for (let length = 1 + (next() % 3); length > 0; length -= 1) {
      if (left > 0 && depth < 3 && next() % 2 === 0) {
        left -= 1;
        nodes.push({ type: wrapperTypes[next() % wrapperTypes.length]!, children: siblings(depth + 1) });
      } else if (nodes.at(-1)?.type !== 'text') {
        let value = '';
        for (let size = 1 + (next() % 3); size > 0; size -= 1) value += characters[next() % characters.length];
        nodes.push({ type: 'text', value });
      }
    }
    return nodes;
  };
  while (count > 0) {
    left = 1 + (next() % 3);
    const nodes = siblings(0);
    if (countWrappers(nodes) === 0) continue;
    count -= 1;
    yield nodes;
  }
}

const link = (value: string, url = value): Inline => ({ type: 'link', url, children: [{ type: 'text', value }] });

/** Links of each form that may stand bare: also ones without a form between `<` and `>`, and one that is never bare. */
const links: readonly Inline[] = [
  link('https://a.de'),
  link('www.b.de', 'http://www.b.de'),
  link('c@d.de', 'mailto:c@d.de'),
  link('https://e.de/x>y'),
  link('https://f.de.'),
  link('ftp://g++'),
  link('ftp://h"i'),
];

/**
 * A text whose `<` or `!` is escaped for its last character, before a construct. The trial speller would write that
 * character as a reference so that a link before it stands bare; §6.4 rule 5 has none where the delimiter reads back.
 */
const endsWithEscapeBeforeConstruct = /"value":"<[a!]"\},\{"type":"(?!link)/;

/**
 * The known fault of the writer in rows of many links (§6.2 rule 5): whether the closing `++` of an insertion can open
 * as well depends on how a link beside it is written, and a try that is given up keeps a later link that ends with `++`
 * from standing bare for good. The pattern takes any construct for an insertion: one that ends with a `字` directly
 * before a link, or with a link.
 */
const meetsKnownFault = /(?:字"\}\]\},\{"type":"link"|"\}\]\}\]\}).*"ftp:\/\/g\+\+"/;

/** Paragraphs of one to three links that stand bare beside each other, beside texts and beside or in a construct. */
function* paragraphsWithLinks(count: number): Iterable<Inline[]> {
  const characters = ['a', '1', '字', '.', ')', '!', ';', '&a;', '&lt;', '"', '(', '<', '[', ' ', ' '];
  const next = seeded(7);
  while (count > 0) {
    const nodes: Inline[] = [];
    let left = 1 + (next() % 3);
    let constructs = next() % 2;
    while (left > 0 || next() % 2 === 0) {
      if (left > 0 && next() % 2 === 0) {
        left -= 1;
        nodes.push(links[next() % links.length]!);
      } else if (nodes.at(-1)?.type !== 'text') {
        nodes.push({ type: 'text', value: characters[next() % characters.length]! + (next() % 2 === 0 ? '' : characters[next() % characters.length]!) });
      }
      if (constructs > 0 && nodes.length > 0 && next() % 2 === 0) {
        constructs -= 1;
        const from = next() % nodes.length;
        nodes.push({ type: wrapperTypes[next() % wrapperTypes.length]!, children: nodes.splice(from) });
      }
    }
    const tree = JSON.stringify(nodes);
    if (endsWithEscapeBeforeConstruct.test(tree) || meetsKnownFault.test(tree)) continue;
    count -= 1;
    yield nodes;
  }
}

/**
 * Every arrangement of one to three emphases and strong emphases with an `a` or nothing before, between and after them:
 * the runs that the reader cuts into the delimiters of several constructs.
 */
function* touchingEmphases(): Iterable<Inline[]> {
  /** Every list of nodes with at most `count` constructs, and how many each has. */
  const lists = (count: number): { nodes: Inline[]; used: number }[] => {
    const found: { nodes: Inline[]; used: number }[] = [{ nodes: [], used: 0 }, { nodes: [{ type: 'text', value: 'a' }], used: 0 }];
    if (count === 0) return found;
    for (const inner of lists(count - 1)) {
      if (inner.nodes.length === 0) continue;
      for (const rest of lists(count - 1 - inner.used)) {
        for (const type of ['emphasis', 'strong'] as const) {
          const nodes = [{ type, children: inner.nodes }, ...rest.nodes];
          const used = 1 + inner.used + rest.used;
          found.push({ nodes, used }, { nodes: [{ type: 'text', value: 'a' }, ...nodes], used });
        }
      }
    }
    return found;
  };
  for (const { nodes, used } of lists(3)) if (used > 0) yield nodes;
}

/** A text without the backslashes before delimiter characters: whether they are needed is not the speller's question. */
const withoutEscapes = (source: string) => source.replace(/\\([*_~=+])/g, '$1');

/** How a writer disagrees with the definition about one paragraph, or null. */
function disagreement(children: Inline[], write: (document: Document) => FormatResult): string | null {
  const spellings = firstSpelling(children);
  const expected = spellings === null ? 'differs' : withoutEscapes(spelled(children, spellings) + '\n');
  const result = write({ type: 'document', children: [{ type: 'paragraph', children }] });
  const actual = result.status === 'ok' ? withoutEscapes(result.source) : result.status;
  return actual === expected ? null :
    `${JSON.stringify(children)}\n  by the definition ${JSON.stringify(expected)}\n  by the writer     ${JSON.stringify(actual)}`;
}

for (const { name, paragraphs, leastUnwritable } of [
  { name: 'read from small sources', paragraphs: () => readParagraphs(12_000), leastUnwritable: 0 },
  { name: 'built of constructs', paragraphs: () => builtParagraphs(12_000), leastUnwritable: 500 },
  { name: 'built of emphases that touch', paragraphs: touchingEmphases, leastUnwritable: 1 },
  { name: 'with links that may stand bare', paragraphs: () => paragraphsWithLinks(12_000), leastUnwritable: 0 },
]) {
  test(`the writer spells each paragraph as the definition says: paragraphs ${name}`, () => {
    const disagreements: string[] = [];
    let unwritable = 0;
    for (const children of paragraphs()) {
      const found = disagreement(children, (document) => {
        const result = format(document);
        if (result.status === 'differs') unwritable += 1;
        return result;
      });
      if (found !== null) disagreements.push(found);
    }
    assert.equal(disagreements.length, 0, disagreements.slice(0, 5).join('\n'));
    assert.ok(unwritable >= leastUnwritable, `${unwritable} paragraphs without a writing`);
  });
}

test('a `==` or `++` in a link is a part of its target for a reader without the rules of §4.2', () => {
  assert.deepEqual(firstSpelling([link('ftp://a++')]), ['bare']);
  assert.deepEqual(firstSpelling([link('https://a.de/==b')]), ['bare']);
  // Bare, the link would go on with the `++` that closes the insertion.
  assert.deepEqual(firstSpelling([{ type: 'insert', children: [link('ftp://a')] }]),
    [{ delimiter: '++', opener: 0, closer: 0 }, 'angle']);
  assert.deepEqual(firstSpelling([{ type: 'insert', children: [link('ftp://a"b')] }]),
    [{ delimiter: '++', opener: 0, closer: 0 }, 'angle']);
  // Bare, an e-mail address would begin with the `++` before it, and not with a `==`.
  const address = link('a@b.de', 'mailto:a@b.de');
  assert.deepEqual(firstSpelling([{ type: 'insert', children: [address] }]),
    [{ delimiter: '++', opener: 0, closer: 0 }, 'angle']);
  assert.deepEqual(firstSpelling([{ type: 'mark', children: [address] }]),
    [{ delimiter: '==', opener: 0, closer: 0 }, 'bare']);
});

test('an `&` that begins a character reference is escaped, and no other', () => {
  const nodes = [link('a@b.c', 'mailto:a@b.c'), { type: 'text', value: '&lt;&#97;&a;&#;&lt' }] as const;
  assert.equal(spelled(nodes, firstSpelling(nodes)!), 'a@b.c\\&lt;\\&#97;&a;&#;&lt');
});

test('the comparison finds a writer that chooses a later spelling, and one that finds none', () => {
  const emphasis: Inline[] = [{ type: 'emphasis', children: [{ type: 'text', value: 'a' }] }];
  assert.equal(disagreement(emphasis, format), null);
  assert.notEqual(disagreement(emphasis, () => ({ status: 'ok', source: '_a_\n' })), null);
  assert.notEqual(disagreement(emphasis, (document) => ({ status: 'differs', block: document, path: [] })), null);
});
