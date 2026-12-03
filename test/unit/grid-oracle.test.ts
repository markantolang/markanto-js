import assert from 'node:assert/strict';
import test from 'node:test';
import { gridBodies } from '../helpers/grid-bodies.ts';
import { compare, expectation } from '../helpers/grid-oracle.ts';

for (const seed of [20261130, 7, 11]) {
  test(`a Grid cell reads as its blocks read alone (seed ${seed})`, { timeout: 120_000 }, () => {
    let grids = 0;
    for (const body of gridBodies(700, seed)) {
      for (const opener of [':::\n', '___\n\n::: Box\n']) {
        const context = (content: string) => opener + content + '\n:::\n' + (opener.startsWith('___') ? '___\n' : '');
        const expected = expectation(body, context, opener.length);
        if (expected.kind === 'grid') grids += 1;
        if (expected.kind === 'skipped') continue;
        const source = context(body.join('\n'));
        for (const strict of [false, true]) for (const errorRecovery of [false, true]) {
          const verdict = compare(source, expected, { strict, errorRecovery });
          assert.ok(verdict.agrees, JSON.stringify(source) + (verdict.agrees ? '' : ' ' + verdict.reason));
        }
      }
    }
    assert.ok(grids > 50);
  });
}

test('the cell oracle permits IDs in an ordinary fenced body', () => {
  for (const body of [['# h {#i}'], ['p', '{#i}'], ['```', '--', '```', '{#i}']]) {
    for (const grid of [false, true]) {
      const lines = grid ? [...body, '--', 'q'] : body;
      const expected = expectation(lines);
      assert.equal(expected.kind, grid ? 'invalid' : 'ordinary');
      for (const strict of [false, true]) for (const errorRecovery of [false, true]) {
        assert.ok(compare(':::\n' + lines.join('\n') + '\n:::\n', expected, { strict, errorRecovery }).agrees);
      }
    }
  }
});
