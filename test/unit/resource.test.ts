// Resource limits: the nodes of the tree, the nesting of open blocks and the size of the source. Hitting one gives the
// `resource` status instead of a tree.
import assert from 'node:assert/strict';
import test from 'node:test';

import { DEFAULT_MAX_FRAMES, parse, type ResourceBudget } from '../../src/index.ts';
import { InternalRangeError } from '../../src/shared/internal-range-error.ts';
import { ResourceExceeded, resourceFailure } from '../../src/shared/resource.ts';

function statusOf(source: string | Uint8Array, budget: ResourceBudget): string {
  const result = parse(source, budget);
  return result.status === 'ok' ? 'ok' : `resource: ${result.message}`;
}

test('maxNodes bounds the nodes a reading makes', () => {
  // paragraph, the texts `a `, `*`, `b`, `*`, and the emphasis that takes the place of the two `*`
  assert.equal(statusOf('a *b*', { maxNodes: 6 }), 'ok');
  assert.equal(statusOf('a *b*', { maxNodes: 5 }), 'resource: the reading makes more nodes than maxNodes (5)');
  assert.equal(statusOf('', { maxNodes: 0 }), 'ok');
  // paragraph, the texts `[`, `^` and `a`, the footnote reference that takes their place, and the text it becomes
  assert.equal(statusOf('[^a]', { maxNodes: 6 }), 'ok');
  assert.equal(statusOf('[^a]', { maxNodes: 5 }), 'resource: the reading makes more nodes than maxNodes (5)');
  // paragraph, the two tags, the text, the span that takes the place of the tags
  assert.equal(statusOf('<m lang=a>b</m>', { maxNodes: 5 }), 'ok');
  assert.equal(statusOf('<m lang=a>b</m>', { maxNodes: 4 }), 'resource: the reading makes more nodes than maxNodes (4)');
  // paragraph, the texts `![` and `a`, the image, and the block that takes the place of the paragraph
  assert.equal(statusOf('![a](b)', { maxNodes: 5 }), 'ok');
  assert.equal(statusOf('![a](b)', { maxNodes: 4 }), 'resource: the reading makes more nodes than maxNodes (4)');
});

test('maxFrames bounds the nesting of open blocks', () => {
  // document, two block quotes and a paragraph
  assert.equal(statusOf('> > a', { maxFrames: 4 }), 'ok');
  assert.equal(statusOf('> > a', { maxFrames: 3 }), 'resource: the open blocks nest deeper than maxFrames (3)');
  // The document is a frame of its own.
  assert.equal(statusOf('', { maxFrames: 1 }), 'ok');
  assert.equal(statusOf('', { maxFrames: 0 }), 'resource: the open blocks nest deeper than maxFrames (0)');
  assert.equal(statusOf('> '.repeat(DEFAULT_MAX_FRAMES - 1), {}), 'ok');
  assert.equal(statusOf('> '.repeat(DEFAULT_MAX_FRAMES), {}),
    `resource: the open blocks nest deeper than maxFrames (${DEFAULT_MAX_FRAMES})`);
});

test('maxFrames bounds the nesting of Markanto\'s own blocks (decision 7 of build 2a)', () => {
  const deeper = (frames: number) => `resource: the open blocks nest deeper than maxFrames (${frames})`;
  // document, two fenced containers and a paragraph, closed or not
  assert.equal(statusOf('::: a\n::: b\nx\n:::\n:::', { maxFrames: 4 }), 'ok');
  assert.equal(statusOf('::: a\n::: b\nx\n:::\n:::', { maxFrames: 3 }), deeper(3));
  assert.equal(statusOf('::: a\n'.repeat(DEFAULT_MAX_FRAMES - 1), {}), 'ok');
  assert.equal(statusOf('::: a\n'.repeat(DEFAULT_MAX_FRAMES), {}), deeper(DEFAULT_MAX_FRAMES));
  // document, definition list, item, details and paragraph
  assert.equal(statusOf('t\n: d', { maxFrames: 5 }), 'ok');
  assert.equal(statusOf('t\n: d', { maxFrames: 4 }), deeper(4));
  // document, lined container and paragraph
  assert.equal(statusOf('A\n___\nx\n___', { maxFrames: 3 }), 'ok');
  assert.equal(statusOf('A\n___\nx\n___', { maxFrames: 2 }), deeper(2));
});

test('a reading adds at most 100,000 cells to short table rows, or as many as its text is long', () => {
  // A table of 1,001 columns, whose rows of one cell each lack 1,000.
  const table = (rows: number, cell = 'a'): string => `${'|a'.repeat(1001)}|\n${'|-'.repeat(1001)}|\n${`${cell}\n`.repeat(rows)}`;
  const lacking = (limit: number) => `resource: the short rows of the tables lack more cells than the reading adds (${limit})`;
  assert.equal(statusOf(table(100), {}), 'ok');
  assert.equal(statusOf(`${table(100)}\n|a|b|\n|-|-|\n|a|b|\n`, {}), 'ok');
  assert.equal(statusOf(`${table(100)}\n|a|b|\n|-|-|\n|a|\n`, {}), lacking(100_000));
  // One count for all tables of the source.
  assert.equal(statusOf(`${table(50)}\n> ${table(50).trimEnd().replaceAll('\n', '\n> ')}`, {}), 'ok');
  assert.equal(statusOf(`${table(50)}\n> ${table(51).trimEnd().replaceAll('\n', '\n> ')}`, {}), lacking(100_000));

  // The text is longer than 100,000 characters, which are not its bytes.
  const text = `${table(120)}\n${'ä'.repeat(120_000)}`;
  const spare = text.length - 120_000;
  assert.equal(statusOf(text.slice(0, -spare), {}), 'ok');
  assert.equal(statusOf(text.slice(0, -spare - 1), {}), lacking(119_999));

  // A long generated table whose rows lack 2 cells each.
  assert.equal(statusOf(`|a|b|c|\n|-|-|-|\n${'|1|\n'.repeat(50_000)}`, {}), 'ok');
  // A long row lacks none, so that it makes up for no short one.
  assert.equal(statusOf(`${table(100)}${'|a'.repeat(3000)}|\na\n`, {}), lacking(100_000));
});

test('maxSourceBytes bounds the source in UTF-8 bytes', () => {
  assert.equal(statusOf(new Uint8Array(4), { maxSourceBytes: 4 }), 'ok');
  assert.equal(statusOf(new Uint8Array(5), { maxSourceBytes: 4 }), 'resource: the source of 5 bytes exceeds maxSourceBytes (4)');
  assert.equal(statusOf('é😀', { maxSourceBytes: 6 }), 'ok');
  assert.equal(statusOf('é😀', { maxSourceBytes: 5 }), 'resource: the source of 6 bytes exceeds maxSourceBytes (5)');
});

test('a limit that is no number of 0 or more is the caller\'s error', () => {
  assert.throws(() => parse('a', { maxNodes: -1 }), new TypeError('the resource limit maxNodes must be a number of 0 or more, not -1'));
  assert.throws(() => parse('a', { maxFrames: Number.NaN }), /maxFrames must be a number of 0 or more, not NaN/u);
  assert.throws(() => parse('a', { maxSourceBytes: '9' as unknown as number }), /maxSourceBytes must be a number/u);
  assert.equal(statusOf('a', { maxNodes: Infinity, maxSourceBytes: 0 }), 'resource: the source of 1 bytes exceeds maxSourceBytes (0)');
});

test('a refused allocation is a resource failure, and every other error is thrown on', () => {
  assert.deepEqual(resourceFailure(new ResourceExceeded('limit')), { status: 'resource', message: 'limit' });
  assert.deepEqual(resourceFailure(new RangeError('Invalid string length')), { status: 'resource', message: 'Invalid string length' });
  const outOfMemory = Object.assign(new Error('out of memory'), { name: 'OutOfMemoryError' });
  assert.deepEqual(resourceFailure(outOfMemory), { status: 'resource', message: 'out of memory' });
  const internal = new InternalRangeError('index 3 is outside 0..2');
  assert.throws(() => resourceFailure(internal), (error) => error === internal);
  assert.equal(internal.name, 'InternalRangeError');
  assert.throws(() => resourceFailure(new TypeError('bug')), TypeError);
  assert.throws(() => resourceFailure('text'), (error) => error === 'text');
});

test('long lists of nodes, text segments and warnings take no call of unbounded arity, which overflows the stack', () => {
  // Node takes about 120,000 arguments in one call; each source makes a list longer than that.
  // a text of 140,000 segments, the `x` and escaped `|` stretches, joined to the `&` before it
  assert.equal(statusOf('|a|\n|-|\n|&amp;' + 'x\\|'.repeat(70_000) + '|\n', {}), 'ok');
  // 140,000 segments of the label of a footnote reference with an address
  assert.equal(statusOf('|[^' + '\\|'.repeat(140_000) + 'a@b.co]|\n|-|\n', {}), 'ok');
  // 140,000 nodes of the e-mail links of one text
  assert.equal(statusOf('a@b.co '.repeat(70_000), {}), 'ok');
  // 150,000 definitions taken from one paragraph, and the warnings of the duplicates
  assert.equal(statusOf('[a]: u\n'.repeat(150_000) + 'x\n', {}), 'ok');
  // 150,000 definitions before a setext heading
  assert.equal(statusOf('[a]: u\n'.repeat(150_000) + 'x\n===\n', {}), 'ok');
});
