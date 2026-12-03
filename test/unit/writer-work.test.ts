import assert from 'node:assert/strict';
import test from 'node:test';
import { checkCanonical, format, parse, validate } from '../../src/index.ts';
import { writeDocument } from '../../src/formatter/write.ts';
import { InlineWork } from '../../src/parser/inline/work.ts';
import { measuredScan } from '../helpers/inline-scaling.ts';
import { measureInlineWork } from '../helpers/measure-work.ts';
import { cutFamilies, families } from '../helpers/writer-families.ts';

for (const family of families) {
  test('work per written unit and per additional unit: ' + family.name, { timeout: 120_000 }, () => {
    let previousLength = 0;
    let previousSteps = 0;
    for (const size of family.sizes) {
      const tree = family.tree(size);
      const candidate = writeDocument(tree, new InlineWork(Infinity));
      assert.equal(candidate.status, 'ok');
      const length = candidate.source.length;
      const written = measuredScan(() => format(tree));
      const checked = measureInlineWork(() => validate(tree));
      assert.equal(written.result.status, 'ok');
      assert.equal(checked.result.status, written.result.status);
      assert.equal(checked.units, written.units);
      assert.ok(written.units <= 32 * length + 256, `${written.units} steps for ${length} units`);
      assert.ok(previousLength === 0 || written.units - previousSteps <= 32 * (length - previousLength),
        `${written.units - previousSteps} additional steps for ${length - previousLength} units`);
      previousLength = length;
      previousSteps = written.units;
    }
  });
}

test('canonical sources with a cut destination fit the default budget in every public reading', () => {
  for (const family of cutFamilies) {
    const tree = family.tree(4000);
    const written = format(tree);
    assert.equal(written.status, 'ok', family.name);
    assert.ok(written.source.length > 20_000);
    assert.ok(written.source.includes('[a\\]('.repeat(4000)));
    if (family.name.includes('emphasis')) assert.ok(written.source.includes('<i>'));
    for (const options of [{ strict: true }, { readBack: true }]) {
      const read = parse(written.source, options);
      assert.equal(read.status, 'ok');
      assert.deepEqual(read.document, tree);
    }
    assert.equal(checkCanonical(written.source).status, 'canonical');
  }
});
