// The generator of the random-source tests gives numbers that do not soon repeat, so that more rounds read more
// sources.
import assert from 'node:assert/strict';
import test from 'node:test';

import { generator } from '../helpers/generator.ts';

test('the generator gives 100,000 different numbers in a row', () => {
  const next = generator(37);
  const seen = new Set<number>();
  for (let count = 0; count < 100_000; count += 1) seen.add(next());
  assert.equal(seen.size, 100_000);
});
