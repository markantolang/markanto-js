// The pathological cases that linear work is promised for: commonmark.js's (test/test.js of commonmark.js 0.31.2, from
// line 175), cmark-gfm's (test/pathological_tests.py of cmark-gfm 0.29.0.gfm.14) where commonmark.js has no case of
// the same family, and each family a review found. Each reads as commonmark.js or cmark-gfm reads it, in the HTML of
// the nodes it gives, and a source that grows a number of times costs at most a bounded multiple of that number of
// times the counted work (`test/helpers/measure-work.ts`).
import assert from 'node:assert/strict';
import test, { after } from 'node:test';

import type { Block, Inline, ListItem, TableRow } from '../../src/ast.ts';
import type { ResourceBudget } from '../../src/index.ts';
import { startWorkCounting } from '../helpers/measure-work.ts';

// The reader loads after work counting starts, so that the blocks of its code are counted.
const workCounter = await startWorkCounting(new URL('../../src/', import.meta.url));
after(() => workCounter.stop());
const { parse } = await import('../../src/index.ts');

const escapeHtml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');

/** The HTML that commonmark.js and cmark-gfm write for the nodes these cases give, without recursion. */
function render(blocks: readonly Block[]): string {
  type Item = Block | ListItem | TableRow | Inline | string;
  let html = '';
  const stack: Item[] = [];
  // Write `items` next, in their order.
  const then = (items: readonly Item[]) => {
    for (let index = items.length - 1; index >= 0; index -= 1) stack.push(items[index]!);
  };
  then(blocks);
  while (stack.length > 0) {
    const item = stack.pop()!;
    if (typeof item === 'string') { html += item; continue; }
    const push = (open: string, children: readonly Item[], close: string) => {
      // A block starts on a line of its own.
      const inline = item.type === 'emphasis' || item.type === 'strong' || item.type === 'link';
      if (open !== '<li>' && !inline && html !== '' && !html.endsWith('\n')) {
        html += '\n';
      }
      html += open;
      stack.push(close);
      then(children);
    };
    // The cells of a row, as `th` or `td`; the tables of these cases have no alignment.
    const row = (tableRow: TableRow, tag: string): Item[] =>
      ['<tr>\n', ...tableRow.children.flatMap((cell) => [`<${tag}>`, ...cell.children, `</${tag}>\n`]), '</tr>\n'];
    switch (item.type) {
      case 'paragraph': push('<p>', item.children, '</p>\n'); break;
      case 'blockQuote': push('<blockquote>\n', item.children, '</blockquote>\n'); break;
      case 'list': push('<ul>\n', item.children, '</ul>\n'); break;
      case 'listItem': {
        // A tight list writes the paragraphs of its items without tags.
        const children = item.children.flatMap((child): (Block | Inline)[] => (child.type === 'paragraph' ? child.children : [child]));
        push('<li>', children, '</li>\n');
        break;
      }
      case 'table': {
        const body = item.body.length === 0 ? [] : ['<tbody>\n', ...item.body.flatMap((bodyRow) => row(bodyRow, 'td')), '</tbody>\n'];
        push('<table>\n', ['<thead>\n', ...row(item.head, 'th'), '</thead>\n', ...body], '</table>\n');
        break;
      }
      // A definition writes nothing.
      case 'definition': break;
      case 'emphasis': push('<em>', item.children, '</em>'); break;
      case 'strong': push('<strong>', item.children, '</strong>'); break;
      case 'link': push(`<a href="${escapeHtml(item.url)}">`, item.children, '</a>'); break;
      case 'text': html += escapeHtml(item.value); break;
      default: throw new Error(`no rendering for ${item.type}`);
    }
  }
  return html;
}

interface Case {
  readonly name: string;
  readonly input: (size: number) => string;
  readonly expected: (size: number) => string;
  readonly sizes?: readonly number[];
  readonly budget?: ResourceBudget;
}

const repeat = (text: string, times: number) => text.repeat(times);

const cases: readonly Case[] = [
  { name: 'nested strong emph', input: (x) => repeat('*a **a ', x) + 'b' + repeat(' a** a*', x),
    expected: (x) => `<p>${repeat('<em>a <strong>a ', x)}b${repeat(' a</strong> a</em>', x)}</p>\n` },
  { name: 'emph closers with no openers', input: (x) => repeat('a_ ', x),
    expected: (x) => `<p>${repeat('a_ ', x - 1)}a_</p>\n` },
  { name: 'emph openers with no closers', input: (x) => repeat('_a ', x),
    expected: (x) => `<p>${repeat('_a ', x - 1)}_a</p>\n` },
  { name: 'openers and closers multiple of 3', input: (x) => 'a**b' + repeat('c* ', x),
    expected: (x) => `<p>a**b${repeat('c* ', x - 1)}c*</p>\n` },
  { name: '#172', input: (x) => repeat('*_* _ ', x),
    expected: (x) => `<p>${repeat('<em>_</em> _ ', x - 1)}<em>_</em> _</p>\n` },
  { name: 'link closers with no openers', input: (x) => repeat('a] ', x),
    expected: (x) => `<p>${repeat('a] ', x - 1)}a]</p>\n` },
  { name: 'link openers with no closers', input: (x) => repeat('[a ', x),
    expected: (x) => `<p>${repeat('[a ', x - 1)}[a</p>\n` },
  { name: 'link openers and emph closers', input: (x) => repeat('[ a_ ', x),
    expected: (x) => `<p>${repeat('[ a_ ', x - 1)}[ a_</p>\n` },
  { name: 'mismatched openers and closers', input: (x) => repeat('*a_ ', x),
    expected: (x) => `<p>${repeat('*a_ ', x - 1)}*a_</p>\n` },
  { name: 'pattern [ (](', input: (x) => repeat('[ (](', x), expected: (x) => `<p>${repeat('[ (](', x)}</p>\n` },
  { name: 'nested brackets', input: (x) => repeat('[', x) + 'a' + repeat(']', x),
    expected: (x) => `<p>${repeat('[', x)}a${repeat(']', x)}</p>\n` },
  // The default limit on open blocks stops a nesting this deep, which the case does not test.
  { name: 'nested block quote', input: (x) => repeat('> ', x) + 'a\n', budget: { maxFrames: 20_000 },
    expected: (x) => `${repeat('<blockquote>\n', x)}<p>a</p>\n${repeat('</blockquote>\n', x)}` },
  // Not one of commonmark.js's cases: each list marker of the line starts a nested list item.
  { name: 'deeply nested lists', input: (x) => repeat('- ', x) + 'a\n', budget: { maxFrames: 30_000 },
    expected: (x) => `${repeat('<ul>\n<li>\n', x - 1)}<ul>\n<li>a</li>\n</ul>\n${repeat('</li>\n</ul>\n', x - 1)}` },
  { name: '[\\\\...', input: (x) => '[' + repeat('\\', x) + '\n', expected: (x) => `<p>[${repeat('\\', x / 2)}</p>\n` },
  // cmark-gfm's cases of families that commonmark.js does not test.
  { name: 'pattern ![[]()', input: (x) => repeat('![[]()', x), expected: (x) => `<p>${repeat('![<a href=""></a>', x)}</p>\n` },
  { name: 'nested list items', input: (x) => Array.from({ length: x }, (_, depth) => repeat('  ', depth) + '* a\n').join(''),
    budget: { maxFrames: 3000 }, sizes: [100, 1000],
    expected: (x) => `${repeat('<ul>\n<li>a\n', x - 1)}<ul>\n<li>a</li>\n</ul>\n${repeat('</li>\n</ul>\n', x - 1)}` },
  { name: 'backtick runs of each length', input: (x) => Array.from({ length: x }, (_, run) => 'e' + repeat('`', run + 1)).join(''),
    sizes: [100, 1000], expected: (x) => `<p>${Array.from({ length: x }, (_, run) => 'e' + repeat('`', run + 1)).join('')}</p>\n` },
  { name: 'unclosed links A', input: (x) => repeat('[a](<b', x), expected: (x) => `<p>${repeat('[a](&lt;b', x)}</p>\n` },
  { name: 'unclosed links B', input: (x) => repeat('[a](b', x), expected: (x) => `<p>${repeat('[a](b', x)}</p>\n` },
  { name: 'unclosed <!--', input: (x) => '</' + repeat('<!--', x), expected: (x) => `<p>&lt;/${repeat('&lt;!--', x)}</p>\n` },
  { name: 'tables', input: (x) => repeat('aaa\rbbb\n-\v\n', x),
    expected: (x) => '<p>aaa</p>\n<table>\n<thead>\n<tr>\n<th>bbb</th>\n</tr>\n</thead>\n<tbody>\n' +
      repeat('<tr>\n<td>aaa</td>\n</tr>\n<tr>\n<td>bbb</td>\n</tr>\n<tr>\n<td>-\v</td>\n</tr>\n', x - 1) + '</tbody>\n</table>\n' },
  // `[0]` names no definition.
  { name: 'many references', sizes: [100, 1000],
    input: (x) => Array.from({ length: 16 * x }, (_, index) => `[${index + 1}]: u\n`).join('') + repeat('[0] ', x),
    expected: (x) => `<p>${repeat('[0] ', x - 1)}[0]</p>\n` },
  // cmark-gfm's reference collisions: keys whose hashes collide in its table. A Map has no fixed hash, so many
  // distinct keys stand for them, and labels spelled unlike their keys, in case, `ß` and whitespace, make finding the
  // key of each one work.
  { name: 'many distinct reference keys', sizes: [1000, 10_000],
    input: (x) => Array.from({ length: x }, (_, index) => `[k${index}]: u\n`).join('') +
      Array.from({ length: x }, (_, index) => `[k${index}]`).join(' '),
    expected: (x) => `<p>${Array.from({ length: x }, (_, index) => `<a href="u">k${index}</a>`).join(' ')}</p>\n` },
  { name: 'reference labels spelled unlike their keys', sizes: [1000, 10_000],
    input: (x) => Array.from({ length: x }, (_, index) => `[Straße ${index}]: u\n`).join('') +
      Array.from({ length: x }, (_, index) => `[STRASSE \t ${index}]`).join(' '),
    expected: (x) => `<p>${Array.from({ length: x }, (_, index) => `<a href="u">STRASSE \t ${index}</a>`).join(' ')}</p>\n` },
  // The families the reviews found: a link makes the link openers before it inactive down to the first that already
  // is, past the image openers; a link destination nests at most 32 parentheses; the e-mail links of a text walk its
  // segments once, and an inline list is built once.
  { name: 'link openers before links', input: (x) => repeat('[', x) + repeat('[x](u)', x),
    expected: (x) => `<p>${repeat('[', x)}${repeat('<a href="u">x</a>', x)}</p>\n` },
  { name: 'image openers before links', input: (x) => repeat('![', x) + repeat('[x](u)', x),
    expected: (x) => `<p>${repeat('![', x)}${repeat('<a href="u">x</a>', x)}</p>\n` },
  { name: 'unclosed link destinations', input: (x) => repeat('[x](', x), expected: (x) => `<p>${repeat('[x](', x)}</p>\n` },
  { name: 'e-mail links after character references', input: (x) => repeat('&#97;@b.cd ', x),
    expected: (x) => `<p>${repeat('<a href="mailto:a@b.cd">a@b.cd</a> ', x - 1)}<a href="mailto:a@b.cd">a@b.cd</a></p>\n` },
  { name: 'e-mail links between emphasis', input: (x) => repeat('a@b.co *x* ', x),
    expected: (x) => `<p>${repeat('<a href="mailto:a@b.co">a@b.co</a> <em>x</em> ', x - 1)}<a href="mailto:a@b.co">a@b.co</a> <em>x</em></p>\n` },
  // Each `*` inside a word finds no opener, since the rule of 3 keeps it from every `**`, and the emphasis of `_`
  // around it then takes the delimiter before it off the stack.
  { name: 'emphasis around closers that found no opener', input: (x) => repeat('**a ', x) + repeat('_b c*d_ ', x),
    expected: (x) => `<p>${repeat('**a ', x)}${repeat('<em>b c*d</em> ', x - 1)}<em>b c*d</em></p>\n` },
  { name: 'backslashes in unclosed link title', input: (x) => '[test](\\url "' + repeat('\\', x) + '\n',
    expected: (x) => `<p>[test](\\url &quot;${repeat('\\', x / 2)}</p>\n`, sizes: [10, 100, 1000] },
];

test('U+0000 in input', () => {
  const result = parse('abc\u0000xyz\u0000\n');
  assert.equal(result.status === 'ok' && render(result.document.children), '<p>abc�xyz�</p>\n');
});

test('alternate line endings', () => {
  const result = parse('- a\n- b\r- c\r\n- d');
  assert.equal(result.status === 'ok' && render(result.document.children),
    '<ul>\n<li>a</li>\n<li>b</li>\n<li>c</li>\n<li>d</li>\n</ul>\n');
});

// A source n times as long may cost at most this multiple of n times the work.
const LINEAR_SLACK = 1.5;

for (const { name, input, expected, sizes = [1000, 10_000], budget } of cases) {
  test(`${name}: the expected reading, with linear work`, async () => {
    const work: number[] = [];
    const lengths: number[] = [];
    for (const size of sizes) {
      const source = input(size);
      const { units, result } = await workCounter.measure(() => parse(source, budget));
      assert.equal(result.status, 'ok');
      assert.equal(result.status === 'ok' && render(result.document.children), expected(size), `size ${size}`);
      work.push(units);
      lengths.push(source.length);
    }
    for (let index = 1; index < work.length; index += 1) {
      const ratio = work[index]! / work[index - 1]!;
      const growth = lengths[index]! / lengths[index - 1]!;
      assert.ok(ratio <= growth * LINEAR_SLACK,
        `work grew ${ratio.toFixed(1)} times for a source ${growth.toFixed(1)} times as long`);
    }
  });
}
