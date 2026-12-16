// commonmark.js's pathological cases (test/test.js of commonmark.js 0.31.2, from line 175): each reads as commonmark.js
// renders it, and a source ten times as long costs at most a bounded multiple of ten times the counted work.
import assert from 'node:assert/strict';
import test from 'node:test';

import type { Block, Inline, ListItem } from '../../src/ast.ts';
import { parse, type ResourceBudget } from '../../src/index.ts';
import { measureWork } from '../helpers/measure-work.ts';

const escapeHtml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');

/** The HTML that commonmark.js writes for the nodes these cases give, without recursion. */
function render(blocks: readonly Block[]): string {
  let html = '';
  const stack: (Block | ListItem | Inline | string)[] = [...blocks].reverse();
  while (stack.length > 0) {
    const item = stack.pop()!;
    if (typeof item === 'string') { html += item; continue; }
    const push = (open: string, children: readonly (Block | ListItem | Inline)[], close: string) => {
      // A block starts on a line of its own.
      if (open !== '<li>' && item.type !== 'emphasis' && item.type !== 'strong' && html !== '' && !html.endsWith('\n')) {
        html += '\n';
      }
      html += open;
      stack.push(close, ...[...children].reverse());
    };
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
      case 'emphasis': push('<em>', item.children, '</em>'); break;
      case 'strong': push('<strong>', item.children, '</strong>'); break;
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

// A source ten times as long may cost at most this multiple of ten times the work.
const LINEAR_SLACK = 1.5;

for (const { name, input, expected, sizes = [1000, 10_000], budget } of cases) {
  test(`${name}: the expected reading, with linear work`, () => {
    const work = sizes.map((size) => {
      const source = input(size);
      const { units, result } = measureWork(() => parse(source, budget));
      assert.equal(result.status, 'ok');
      assert.equal(result.status === 'ok' && render(result.document.children), expected(size), `size ${size}`);
      return units;
    });
    for (let index = 1; index < work.length; index += 1) {
      const ratio = work[index]! / work[index - 1]!;
      assert.ok(ratio <= 10 * LINEAR_SLACK, `work grew ${ratio.toFixed(1)} times for a source 10 times as long`);
    }
  });
}
