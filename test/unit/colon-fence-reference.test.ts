// Decision 6 of build 2a: the reader reads colon fences (spec §3.2 steps 1 to 5) as a second, independent reading
// does, test/helpers/colon-fence-reference.ts, over generated sources of colon fences, paragraph lines and blank lines
// inside block quotes and list items.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { type Node, parse } from '../../src/index.ts';
import { type FenceCounts, type FenceReading, readColonFences } from '../helpers/colon-fence-reference.ts';
import { generator } from '../helpers/generator.ts';

/** The reader's fenced containers and `container/unclosed` warnings, in the form of the reference. */
function readerFences(source: string): FenceReading {
  const result = parse(source);
  if (result.status !== 'ok') throw new Error(`the reading gives ${result.status}`);
  const nesting: string[] = [];
  const stack: { node: Node; around: number }[] = [{ node: result.document, around: 0 }];
  while (stack.length > 0) {
    const { node, around } = stack.pop()!;
    let inner = around;
    if (node.type === 'container' && node.form === 'fenced') {
      inner = result.annotations.forNode(node)!.start.line;
      nesting.push(`${inner} < ${around}`);
    }
    const children = (node as { children?: Node[] }).children ?? [];
    for (let index = children.length - 1; index >= 0; index -= 1) stack.push({ node: children[index]!, around: inner });
  }
  const unclosed = result.warnings.filter((warning) => warning.code === 'container/unclosed')
    .map((warning) => warning.range.start.line);
  return { nesting, unclosed };
}

const prefixes = ['> ', '- ', '  '];
const contents = ['p', '', ':::', '::::', ':::::', '::: ', '::: w', ':::: w', '::::: w', ':::w'];

/** Up to 3 container prefixes. */
function generatedPrefixes(next: () => number): string[] {
  const tokens: string[] = [];
  for (let count = next() % 4; count > 0; count -= 1) {
    const token = prefixes[next() % prefixes.length]!;
    // Two indentations in a row could make indented code, and one after a list marker a wider content column.
    const last = tokens[tokens.length - 1];
    if (token === '  ' && (last === '  ' || last === '- ')) continue;
    tokens.push(token);
  }
  return tokens;
}

/**
 * A source within the reference's domain, of lines that each hold up to 3 container prefixes and one content. A line
 * takes new prefixes, or those of the last line that took them. Or two lines hold paragraph text: the first after
 * those prefixes, the second after fewer of them, which makes a lazy continuation line, as the third line of
 * `> ::: a\n> p\np\n> :::` is.
 */
function generatedSource(next: () => number): string {
  const lines: string[] = [];
  let tokens: string[] = [];
  for (let count = 1 + (next() % 12); count > 0; count -= 1) {
    const kind = next() % 4;
    if (kind === 0) {
      lines.push(`${tokens.join('')}p`);
      if (tokens.length > 0) lines.push(`${tokens.slice(0, next() % tokens.length).join('')}p`);
      continue;
    }
    if (kind === 1) tokens = generatedPrefixes(next);
    const content = contents[next() % contents.length]!;
    // A list item that starts with a blank line is outside the domain.
    lines.push(tokens.join('') + (tokens[tokens.length - 1] === '- ' && content === '' ? 'p' : content));
  }
  return lines.join('\n');
}

test('the reference reads the spec examples of colon fences as they state', () => {
  // fenced.nested, fenced.nested-longer, fenced.interrupts-paragraph, fenced.in-list-item, fenced.unclosed,
  // fenced.closer-outside-item, fenced.opener-in-new-quote.
  assert.deepEqual(readColonFences('::: note\n::: tip\nx\n:::\n:::\n'), { nesting: ['1 < 0', '2 < 1'], unclosed: [] });
  assert.deepEqual(readColonFences('::::\n:::\nx\n:::\n::::\n'), { nesting: ['1 < 0', '2 < 1'], unclosed: [] });
  assert.deepEqual(readColonFences('Text\n::: note\nx\n:::\n'), { nesting: ['2 < 0'], unclosed: [] });
  assert.deepEqual(readColonFences('- ::: note\n  x\n  :::\n'), { nesting: ['1 < 0'], unclosed: [] });
  assert.deepEqual(readColonFences('::: note\nx\n'), { nesting: ['1 < 0'], unclosed: [1] });
  assert.deepEqual(readColonFences('- ::: note\n  x\n:::\n'), { nesting: ['1 < 0', '3 < 0'], unclosed: [1, 3] });
  assert.deepEqual(readColonFences('::: note\n> :::\n> x\n> :::\n:::\n'), {
    nesting: ['1 < 0', '2 < 1'],
    unclosed: [],
  });
});

test('the reader reads generated colon fences as the reference does', () => {
  // The high bits, as the low bits of the generator repeat after a few numbers.
  const random = generator(23);
  const next = () => random() >>> 16;
  const failures: string[] = [];
  let containers = 0;
  let nested = 0;
  let warnings = 0;
  const counts: FenceCounts = { lazyAroundFenced: 0, bareAfterOpened: 0 };
  for (let round = 0; round < 4000; round += 1) {
    const source = generatedSource(next);
    const expected = readColonFences(source, counts);
    const actual = readerFences(source);
    containers += expected.nesting.length;
    nested += expected.nesting.filter((entry) => !entry.endsWith('< 0')).length;
    warnings += expected.unclosed.length;
    if (!isDeepStrictEqual(actual, expected)) {
      failures.push(`${JSON.stringify(source)}\n  reader    ${JSON.stringify(actual)}\n` +
        `  reference ${JSON.stringify(expected)}`);
    }
  }
  assert.deepEqual(failures.slice(0, 5), []);
  // The sources hold containers, nested ones, and containers that the fences close and that stay open; lazy
  // continuation lines around containers, and bare fences that their line keeps from closing one (step 2).
  assert.ok(containers > 4000 && nested > 1000 && warnings > 1000 && warnings < containers,
    `${containers} containers, ${nested} nested, ${warnings} unclosed`);
  assert.ok(counts.lazyAroundFenced > 100 && counts.bareAfterOpened > 100, JSON.stringify(counts));
});
