// `nodeFields`, the fields that hold nodes: what it lists, against the hand-written fields of test/helpers/children.ts,
// and that its order is the one of the source, against the ranges of a reading. And `urlFields`, the fields that hold a
// destination.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { type Link, type MetadataSpan, type Node, nodeFields, parse, urlFields, validate } from '../../src/index.ts';
import { fieldsByType } from '../../src/validator/fields.ts';
import { childrenOf, nodesOf } from '../helpers/children.ts';
import { extractExamples } from '../helpers/spec-examples.ts';

/** The nodes that a node holds, by `nodeFields`. */
function heldBy(node: Node): Node[] {
  const fields = node as unknown as Readonly<Record<string, Node | Node[] | undefined>>;
  return nodeFields[node.type].flatMap((name) => fields[name] ?? []);
}

test('nodeFields names the fields that hold nodes, and none for a type without one', () => {
  assert.deepEqual(nodeFields.table, ['head', 'body']);
  assert.deepEqual(nodeFields.blockQuote, ['children', 'attribution']);
  assert.deepEqual(nodeFields.definitionItem, ['term', 'children']);
  assert.deepEqual(nodeFields.imageBlock, ['alt', 'caption']);
  assert.deepEqual(nodeFields.videoBlock, ['label', 'caption']);
  // A label that is a string holds no node.
  for (const type of ['text', 'thematicBreak', 'codeBlock', 'definition', 'footnoteReference'] as const) {
    assert.deepEqual(nodeFields[type], [], type);
  }
});

test('a walk by nodeFields finds every node of the examples of the specification, in the order of the source', () => {
  const examples = extractExamples(readFileSync(join(import.meta.dirname, '../../vendor/spec/spec.md'), 'utf8'));
  // The one node type that no example holds.
  const embed = { id: 'an embed block', source: '<m embed>[a](b)</m>' };
  const seen = new Set<string>();
  for (const { id, source } of [...examples, embed]) {
    const result = parse(source);
    assert.ok(result.status === 'ok', id);
    for (const node of nodesOf(result.document)) {
      seen.add(node.type);
      const held = heldBy(node);
      assert.deepEqual(held, childrenOf(node), `${id}: ${node.type}`);
      const starts: number[] = held.map((child) => result.annotations.forNode(child)!.start.offset);
      assert.deepEqual(starts, [...starts].sort((a, b) => a - b), `${id}: ${node.type}`);
    }
  }
  assert.deepEqual([...seen].sort(), Object.keys(nodeFields).sort());
});

test('urlFields names the fields that hold a destination, and none for a type without one', () => {
  assert.deepEqual(Object.keys(urlFields), Object.keys(nodeFields));
  for (const type of ['link', 'image', 'definition', 'imageBlock', 'videoBlock', 'audioBlock', 'embedBlock', 'downloadBlock'] as const) {
    assert.deepEqual(urlFields[type], ['url'], type);
  }
  for (const [type, names] of Object.entries(urlFields)) {
    assert.deepEqual(names, Object.keys(fieldsByType[type as Node['type']]).filter((name) => name === 'url'), type);
  }
});

test('the kind of a metadata span is `download` in its type, and `validate` reports another one', () => {
  const link: Link = { type: 'link', url: 'u', children: [] };
  const download: MetadataSpan = { type: 'metadataSpan', kind: 'download', children: [link] };
  // @ts-expect-error No other kind occurs in a tree (§7.2 item 10): a video is a `videoBlock`.
  const video: MetadataSpan = { type: 'metadataSpan', kind: 'video', children: [link] };
  const conditions = (span: MetadataSpan) => {
    const result = validate({ type: 'document', children: [{ type: 'paragraph', children: [span] }] });
    return result.status === 'invalid' ? result.problems.map(({ condition, path }) => [condition, path.at(-1)]) : result.status;
  };
  assert.equal(conditions(download), 'ok');
  assert.deepEqual(conditions(video), [[10, 'kind']]);
});
