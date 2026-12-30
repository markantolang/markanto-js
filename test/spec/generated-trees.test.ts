// Trees that a program could build (test/helpers/generated-trees.ts): neither `validate` nor `format` throws on one,
// both say the same of it, and an `@` keeps none from being written. A fixed slice of a seeded generator, the same on
// Node and Bun.
import assert from 'node:assert/strict';
import test from 'node:test';

import { format, validate } from '../../src/index.ts';
import { fieldsByType } from '../../src/validator/fields.ts';
import { nodesOf } from '../helpers/children.ts';
import { generatedTrees } from '../helpers/generated-trees.ts';

const COUNT = 6000;

test('validate and format agree on every generated tree, never throw, and write each `@`', () => {
  const outcomes = { ok: 0, invalid: 0, differs: 0, resource: 0 };
  const writtenTypes = new Set<string>();
  const brokenConditions = new Set<number>();
  let writtenWithAt = 0;
  let count = 0;
  for (const tree of generatedTrees(3)) {
    if (count === COUNT) break;
    count += 1;
    const validated = validate(tree);
    const formatted = format(tree);
    outcomes[formatted.status] += 1;
    if (validated.status === 'invalid') {
      assert.deepEqual(formatted, validated, `tree ${count}`);
      for (const { condition } of validated.problems) brokenConditions.add(condition);
    } else {
      assert.deepEqual(validated, { status: 'ok' }, `tree ${count}`);
      assert.notEqual(formatted.status, 'invalid', `tree ${count}`);
      if (formatted.status === 'ok') for (const { type } of nodesOf(tree)) writtenTypes.add(type);
      const json = JSON.stringify(tree);
      if (!json.includes('@')) continue;
      if (formatted.status === 'ok') writtenWithAt += 1;
      // A text can hold an e-mail address (§4.7): what differs does so without the address as well.
      else assert.notEqual(format(JSON.parse(json.replaceAll('@', '%'))).status, 'ok', `tree ${count}: ${json}`);
    }
  }
  // The slice reaches every outcome but a limit, every type in a tree that is written, and every condition.
  assert.ok(outcomes.ok > 500 && outcomes.invalid > 500 && outcomes.differs > 500 && outcomes.resource === 0, JSON.stringify(outcomes));
  assert.ok(writtenWithAt > 500, `${writtenWithAt} trees with an \`@\``);
  assert.deepEqual([...writtenTypes].sort(), Object.keys(fieldsByType).sort());
  assert.deepEqual([...brokenConditions].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
});
