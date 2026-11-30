import assert from 'node:assert/strict';
import test from 'node:test';
import type { ParseResult } from '../../src/parser-contract.ts';
import { parseBlocks } from '../../src/parser/parse.ts';
import { measureWork } from '../helpers/measure-work.ts';
import { measuredParse, assertParseGrowth } from '../helpers/inline-scaling.ts';
import { blockFamilies } from '../helpers/block-families.ts';

function checkRecovery(result: ParseResult, length: number, name: string): void {
  if (result.status !== 'invalid') return;
  assert.ok(result.recovery && result.annotations, name);
  const errors = result.recovery.children.filter(node => node.type === 'errorBlock');
  const total = errors.reduce((sum, error) => sum + error.rawContent.length, 0);
  assert.ok(total <= length, `${name}: ${total} recovery units for ${length} input units`);
  const ranges = errors.map(error => result.annotations!.forNode(error)!.range);
  ranges.sort((a, b) => a.start.offset - b.start.offset);
  for (let i = 1; i < ranges.length; i += 1) {
    assert.ok(ranges[i - 1]!.end.offset <= ranges[i]!.start.offset, `${name}: overlapping error blocks`);
  }
}

// Repeated parses of large fixtures can exceed Bun's default timeout on CI.
test('block work stays bounded per source unit in normal, recovery and strict parsing', { timeout: 120_000 }, () => {
  const small = blockFamilies(4096);
  const large = blockFamilies(32768);
  const doubling = [small, blockFamilies(8192), blockFamilies(16384)];
  const invalid = new Set(['compactContinuation', 'unclosed', 'decreasing', 'gridRecovery', 'sharedCloser', 'sharedGridCells', 'interleavedGridCells', 'sharedGridSpans',
    'unclosedComment', 'unclosedListComment', 'unclosedContainerComment', 'unclosedGridComment',
    'altMalformedSpans', 'altMalformedRagged', 'altValidGrid', 'altHeadingErrors', 'interleavedAlt',
    'increasingClosers', 'balancedSameLength', 'linedWrappingAlt']);
  for (const [name, source] of Object.entries(large)) {
    for (const errorRecovery of [false, true]) {
      const samples = doubling.map(families => {
        const input = families[name]!;
        return { length: input.length, units: measuredParse(input, { errorRecovery }).units };
      });
      assertParseGrowth(samples, name);
    }
    for (const mode of ['normal', 'recovery', 'strict']) {
      const recovery = mode === 'recovery';
      const strict = mode === 'strict';
      const from = small[name]!;
      const a = measureWork(work => parseBlocks(from, { errorRecovery: recovery, strict }, work));
      const b = measureWork(work => parseBlocks(source, { errorRecovery: recovery, strict }, work));
      const status = invalid.has(name) ? 'invalid' : 'ok';
      if (strict && status === 'ok') {
        for (const { result } of [a, b]) {
          assert.ok(result.status === 'ok' || result.diagnostics.some(d => d.category === 'noncanonical'), name);
        }
      } else {
        assert.equal(a.result.status, status, name);
        assert.equal(b.result.status, status, name);
      }
      if (recovery) {
        checkRecovery(a.result, from.length, name);
        checkRecovery(b.result, source.length, name);
      }
      const perUnit = b.units / source.length;
      const growth = perUnit / (a.units / from.length);
      assert.ok(perUnit <= (strict ? 128 : 32), `${name}, mode=${mode}: ${perUnit} work/source unit`);
      assert.ok(growth <= 1.20, `${name}, mode=${mode}: work/source unit grew ${growth}x`);
    }
  }
});
