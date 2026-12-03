import assert from 'node:assert/strict';
import test from 'node:test';

import type { Document, Heading, List } from '../../src/ast.ts';
import { adoptDocument, parse, validate } from '../../src/index.ts';
import { deeplyNestedList } from '../helpers/ast-builders.ts';

function counter(): () => string {
  let n = 0;
  return () => `g${(n += 1)}`;
}

function documentOf(source: string): Document {
  const result = parse(source);
  assert.equal(result.status, 'ok', source);
  if (result.status !== 'ok') throw new Error('unreachable');
  return result.document;
}

for (const depth of [1_000, 5_000]) {
  test(`adoptDocument clones a list nested ${depth} levels deep`, () => {
    const list = deeplyNestedList(depth);
    const source: Document = { type: 'document', children: [list], footnotes: [] };
    const result = adoptDocument(source, counter());
    assert.equal(result.addedIds, 1);
    assert.equal(list.id, undefined);
    let original = list;
    let copy = result.document.children[0];
    assert.ok(copy?.type === 'list' && copy.id === 'g1');
    for (let i = 1; i < depth; i += 1) {
      const child = original.items[0].children[1];
      assert.ok(child?.type === 'list');
      original = child;
      copy = copy.items[0].children[1];
      assert.ok(copy?.type === 'list' && copy.id === undefined);
    }
    assert.notEqual(copy.items[0].children[0], original.items[0].children[0]);
    assert.deepEqual(copy.items[0].children, original.items[0].children);
    const limited = adoptDocument(source, () => assert.fail('budget exceeded before ID assignment'), { maxFrames: depth - 1 });
    assert.ok(limited.status === 'resource' && limited.diagnostics[0]?.category === 'resource');
    const exact = adoptDocument(source, counter(), { maxFrames: depth });
    assert.ok(exact.status === 'ok' && exact.addedIds === 1);
  });
}

test('adoptDocument fills every document-level block that lacks an id', () => {
  const source = documentOf('# One\n\nTwo.\n\n> Quote.\n');
  const { document, addedIds } = adoptDocument(source, counter());
  assert.equal(addedIds, 3);
  assert.deepEqual(document.children.map((child) => (child as { id?: string }).id), ['g1', 'g2', 'g3']);
  // The original is untouched.
  assert.equal((source.children[0] as { id?: string }).id, undefined);
});

test('adoptDocument rejects a cycle in the input tree', () => {
  const list: List = { type: 'list', kind: 'unordered', items: [
    { type: 'listItem', children: [{ type: 'paragraph', children: [{ type: 'text', value: 'x' }] }] },
  ] };
  list.items[0].children.push(list);
  assert.throws(() => adoptDocument({ type: 'document', children: [list], footnotes: [] }, counter()), /cyclic document/u);
});

test('budgeted adoption reports node exhaustion and malformed shapes before generating IDs', () => {
  const createId = () => assert.fail('unexpected ID assignment');
  const limited = adoptDocument(documentOf('Text.\n'), createId, { maxNodes: 1 });
  assert.equal(limited.status, 'resource');
  const invalid = adoptDocument({ type: 'document', children: [null], footnotes: [] } as never, createId, {});
  assert.equal(invalid.status, 'invalid');
});

test('adoptDocument never overwrites an explicit id and is idempotent', () => {
  const base: Document = {
    type: 'document',
    children: [
      { type: 'heading', level: 1, id: 'keep', children: [{ type: 'text', value: 'A' }] } as Heading,
      { type: 'paragraph', children: [{ type: 'text', value: 'b' }] },
    ],
    footnotes: [],
  };
  const once = adoptDocument(base, counter());
  assert.equal(once.addedIds, 1);
  assert.equal((once.document.children[0] as { id?: string }).id, 'keep');
  assert.equal((once.document.children[1] as { id?: string }).id, 'g1');

  const twice = adoptDocument(once.document, counter());
  assert.equal(twice.addedIds, 0);
  assert.deepEqual(
    twice.document.children.map((child) => (child as { id?: string }).id),
    once.document.children.map((child) => (child as { id?: string }).id),
  );
});

test('an id in the author\'s attributes reserves no block id', () => {
  const { document, addedIds } = adoptDocument(documentOf('<m data-id=g1>x</m>\n'), counter());
  assert.equal(addedIds, 1);
  assert.equal((document.children[0] as { id?: string }).id, 'g1');
});

test('adoptDocument does not collide with an existing id', () => {
  const base: Document = {
    type: 'document',
    children: [
      { type: 'heading', level: 1, id: 'g1', children: [{ type: 'text', value: 'A' }] } as Heading,
      { type: 'paragraph', children: [{ type: 'text', value: 'b' }] },
    ],
    footnotes: [],
  };
  const { document } = adoptDocument(base, counter());
  const ids = document.children.map((child) => (child as { id?: string }).id);
  assert.equal(ids[0], 'g1');
  assert.equal(ids[1], 'g2');
});

test('adoptDocument assigns ids to direct container children but not to grid / quote / list contents', () => {
  const source = documentOf('::: Note\nInside paragraph.\n\n> Quote inside.\n:::\n');
  const { document } = adoptDocument(source, counter());
  const container = document.children[0]!;
  assert.equal(container.type, 'container');
  if (container.type !== 'container') return;
  assert.equal((container as { id?: string }).id, 'g1');
  for (const child of container.children) {
    assert.notEqual((child as { id?: string }).id, undefined);
  }
});

test('adoptDocument assigns an id to a footnote definition (spec §5.1) and the result validates strictly', () => {
  const source = documentOf('Ref.[^a]\n\n[^a]: note.\n');
  const { document, addedIds } = adoptDocument(source, counter());
  assert.equal(addedIds, 2); // the paragraph and the footnote definition
  assert.notEqual(document.footnotes[0]!.id, undefined);
  assert.equal(validate(document).status, 'ok');
  assert.equal(validate(document, { identity: 'required' }).status, 'ok');
});

test('adoptDocument leaves a comment block without an id', () => {
  const source = documentOf('<!-- a -->\n\nText.\n');
  const { document } = adoptDocument(source, counter());
  const comment = document.children.find((child) => child.type === 'commentBlock');
  assert.ok(comment !== undefined);
  assert.equal((comment as { id?: string }).id, undefined);
});

test('adoptDocument rejects a non-conforming createId (M5)', () => {
  const doc: Document = { type: 'document', children: [{ type: 'paragraph', children: [{ type: 'text', value: 'x' }] }], footnotes: [] };

  assert.throws(() => adoptDocument(doc, () => 'not a valid id'), /not a valid block identifier/u);
  assert.throws(() => adoptDocument(doc, () => ''), /not a valid block identifier/u);

  const doc2: Document = {
    type: 'document',
    children: [{ type: 'heading', level: 1, id: 'taken', children: [{ type: 'text', value: 'A' }] } as Heading, { type: 'paragraph', children: [{ type: 'text', value: 'b' }] }],
    footnotes: [],
  };
  assert.throws(() => adoptDocument(doc2, () => 'taken'), /did not produce a fresh identifier/u);
});
