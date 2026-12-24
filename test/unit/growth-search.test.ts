import assert from 'node:assert/strict';
import test from 'node:test';

import { startReaderMeasurement } from '../../scripts/growth-search.ts';
import { growthSources, judgeGrowth, shortenGrowth, sourceOf } from '../helpers/growth-search.ts';
import type { Measure, Shape } from '../helpers/growth-search.ts';

const repeated: Shape = { kind: 'repeat', prefix: '', middle: 'a', suffix: '' };

test('growth sources repeat the scaling parts of each shape', () => {
  assert.equal(sourceOf({ kind: 'repeat', prefix: '[', middle: 'ab', suffix: ']' }, 3), '[ababab]');
  assert.equal(sourceOf({ kind: 'nest', opening: '<m>', core: 'a', closing: '</m>' }, 2), '<m><m>a</m></m>');
  assert.equal(sourceOf({ kind: 'sequence', prefix: '> ', first: 'a', second: 'b' }, 3), '> aaabbb');

  const first = (seed: number) => {
    const sources = growthSources(seed);
    return Array.from({ length: 18 }, () => sources.next().value);
  };
  assert.deepEqual(first(11), first(11));
  assert.notDeepEqual(first(11), first(12));
  assert.deepEqual(new Set(first(11).map(({ kind }) => kind)), new Set(['repeat', 'nest', 'sequence']));
});

test('the growth judgement accepts n log n and quadratic work, and rejects linear work and levelling off', async () => {
  const cases: { name: string; work: (n: number) => number; status: string; samples: number }[] = [
    { name: 'linear', work: (n) => 3 * n, status: 'flat', samples: 2 },
    { name: 'n log n', work: (n) => n * Math.log2(n), status: 'growth', samples: 5 },
    { name: 'quadratic', work: (n) => n * n, status: 'growth', samples: 5 },
    // Every increase clears 5%, but the last one is only 70% of the previous increase.
    { name: 'bounded rate', work: (n) => n * (10 - 6 * 0.7 ** Math.log2(n / 1024)), status: 'flat', samples: 5 },
  ];
  for (const { name, work, status, samples } of cases) {
    const lengths: number[] = [];
    const result = await judgeGrowth(repeated, async (source) => {
      lengths.push(source.length);
      return work(source.length);
    });
    assert.equal(result.status, status, name);
    assert.deepEqual(lengths, [1024, 2048, 4096, 8192, 16384].slice(0, samples), name);
  }
});

test('a resource limit stops the judgement', async () => {
  const result = await judgeGrowth(repeated, async (source) =>
    source.length >= 4096 ? 'resource' : source.length ** 2);
  assert.deepEqual(result, { status: 'resource' });
});

test('shortening leaves the parts that keep the growth', async () => {
  const shape: Shape = { kind: 'repeat', prefix: 'start', middle: 'xnoisey', suffix: 'end' };
  const measure: Measure = async (source) =>
    source.includes('x') && source.includes('y') ? source.length ** 2 : source.length;
  const result = await judgeGrowth(shape, measure);
  assert.ok(result.status === 'growth');
  const shorter = await shortenGrowth(shape, result, measure);
  assert.deepEqual(shorter, {
    shape: { kind: 'repeat', prefix: '', middle: 'xy', suffix: '' },
    judgment: await judgeGrowth({ kind: 'repeat', prefix: '', middle: 'xy', suffix: '' }, measure),
  });
});

test('only blank lines that reach nested footnotes are excluded', async () => {
  const { measure, stop } = await startReaderMeasurement();
  try {
    assert.equal(await measure('[^a]: [^b]: a\n \n\n'), 'excluded');
    for (const source of ['[^a]: a\n\n[^b]: a\n', '[^a]: [^b]: a\r\n', '- [^a]: [^b]: a\n\n']) {
      assert.equal(typeof await measure(source), 'number', source);
    }
    // This quote exceeds the reader's default frame limit.
    assert.equal(typeof await measure('> '.repeat(1100) + 'a'), 'number');
  } finally {
    await stop();
  }
});
