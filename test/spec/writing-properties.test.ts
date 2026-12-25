// What the specification says of every tree of a reading and of its canonical writing (spec §7.2), over every recorded,
// enumerated and seeded input of the tests: the tree meets the conditions, which `format` checks first, the writing
// reads as the tree that was written, which it checks last, and written again it is the same text. The trees of these
// inputs without such a writing (§7.2) stand in writing-faults.ts.
import assert from 'node:assert/strict';
import test from 'node:test';

import type { Document } from '../../src/ast.ts';
import { format, parse } from '../../src/index.ts';
import { BlockWriter } from '../../src/writer/blocks.ts';
import { everySource } from '../helpers/every-source.ts';
import { items, type WritingFault, writingFaults } from './writing-faults.ts';

function treeOf(source: string | Uint8Array): Document {
  const result = parse(source);
  if (result.status !== 'ok') throw new Error(`${result.status}: ${result.message}`);
  return result.document;
}

/** What is wrong with the writing of what `source` reads as, or null. */
function writingFault(source: string | Uint8Array): string | null {
  const written = format(treeOf(source));
  if (written.status === 'invalid') return `its tree is invalid: ${JSON.stringify(written.problems)}`;
  if (written.status !== 'ok') return written.status;
  const again = format(treeOf(written.source));
  if (again.status === 'ok' && again.source === written.source) return null;
  return `${JSON.stringify(written.source)} is written otherwise`;
}

/** What is wrong with an entry of the closed list, or null. */
function entryFault({ source, written }: WritingFault): string | null {
  const document = treeOf(source);
  const { status } = format(document);
  if (status !== 'differs') return status === 'ok' ? 'reads back' : status;
  const writing = new BlockWriter(document).write();
  return writing === written ? null : `is written ${JSON.stringify(writing)}`;
}

test('every reading gives a valid tree, whose writing reads back and, written again, is the same text', () => {
  const listed = new Set(writingFaults.map(({ source }) => source));
  const failures: string[] = [];
  let count = 0;
  for (const source of everySource()) {
    count += 1;
    if (typeof source === 'string' && listed.has(source)) continue;
    const fault = writingFault(source);
    if (fault === null) continue;
    const text = typeof source === 'string' ? source : new TextDecoder().decode(source);
    failures.push(`${JSON.stringify(text)}: ${fault}`);
  }
  assert.deepEqual(failures.slice(0, 10), []);
  assert.ok(count > 120_000, `${count} sources`);
});

test('each entry of the closed list is written as the rules say, and that does not read back', () => {
  const failures = writingFaults.flatMap((entry) => {
    const fault = entryFault(entry);
    return fault === null ? [] : [`${JSON.stringify(entry.source)}: ${fault}`];
  });
  assert.deepEqual(failures, []);
  assert.deepEqual(new Set(writingFaults.map(({ item }) => item)), new Set(Object.keys(items)), 'an item without an entry');
  assert.equal(new Set(writingFaults.map(({ source }) => source)).size, writingFaults.length, 'an input stands twice');
});

test('the check of the closed list finds an entry that reads back and one that is written otherwise', () => {
  assert.equal(entryFault({ item: 'tight-item', source: 'a', written: 'a\n' }), 'reads back');
  assert.equal(entryFault({ item: 'open-html', source: ':::\n<!--', written: '' }), 'is written ":::\\n<!--\\n:::\\n"');
});
