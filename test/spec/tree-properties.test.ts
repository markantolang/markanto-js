// What the specification says of every tree about links and texts, over every recorded, enumerated and seeded input of
// the tests: no link holds a link at any depth (CommonMark §6.3, §4.6), no text is empty, and no two texts stand next
// to each other (§7.1). And a field that a node does not have is left out, not `undefined`.
import assert from 'node:assert/strict';
import test from 'node:test';

import { type Node, parse } from '../../src/index.ts';
import {
  attributionSources, blockIdSources, colonFenceSources, definitionListSources, linedContainerSources,
} from '../helpers/block-reference-sources.ts';
import { childrenOf } from '../helpers/children.ts';
import { delimiterSources, metadataSources } from '../helpers/inline-reference-sources.ts';
import { pieceSources } from '../helpers/piece-sources.ts';
import { readComrakRecordings, recordedInputs, recordingSets } from '../helpers/recordings.ts';

function* everySource(): Iterable<string | Uint8Array> {
  for (const set of recordingSets) for (const { bytes } of recordedInputs(set)) yield bytes;
  for (const { source } of readComrakRecordings()) yield source;
  for (const { enumerated, seeded } of [delimiterSources(), metadataSources()]) {
    yield* enumerated;
    yield* seeded;
  }
  yield* attributionSources();
  yield* blockIdSources();
  yield* colonFenceSources();
  yield* definitionListSources();
  yield* linedContainerSources();
  yield* pieceSources();
}

/** The properties that a tree breaks. */
function treeFaults(document: Node): string[] {
  const faults: string[] = [];
  const stack = [{ node: document, inLink: false }];
  while (stack.length > 0) {
    const { node, inLink } = stack.pop()!;
    if (node.type === 'link' && inLink) faults.push('a link in a link');
    if (node.type === 'text' && node.value === '') faults.push('an empty text');
    if (Object.values(node).includes(undefined)) faults.push('an undefined field');
    const children = childrenOf(node);
    // A term, a caption or an attribution is a list of its own, so its first text follows no text of the list before.
    for (const list of Object.values(node).filter((value) => Array.isArray(value)) as Node[][]) {
      if (list.some((child, index) => child.type === 'text' && list[index - 1]?.type === 'text')) faults.push('two texts');
    }
    for (const child of children) stack.push({ node: child, inLink: inLink || node.type === 'link' });
  }
  return faults;
}

test('no link holds a link, no text is empty, no two texts touch and no field is undefined, in every reading', () => {
  const failures: string[] = [];
  let count = 0;
  for (const source of everySource()) {
    count += 1;
    const result = parse(source);
    assert.equal(result.status, 'ok');
    for (const fault of treeFaults(result.document)) {
      const text = typeof source === 'string' ? source : new TextDecoder().decode(source);
      failures.push(`${fault}: ${JSON.stringify(text)}`);
    }
  }
  assert.deepEqual(failures.slice(0, 10), []);
  assert.ok(count > 120_000, `${count} sources`);
});

test('the properties find a tree that breaks them', () => {
  const paragraph = (...children: unknown[]) => ({ type: 'document', children: [{ type: 'paragraph', children }] }) as Node;
  const text = (value: string) => ({ type: 'text', value });
  const link = (...children: unknown[]) => ({ type: 'link', url: 'u', children });
  assert.deepEqual(treeFaults(paragraph(link(text('a')), link(text('b')), text('c'))), []);
  assert.deepEqual(treeFaults(paragraph(link({ type: 'emphasis', children: [link(text('a'))] }))), ['a link in a link']);
  assert.deepEqual(treeFaults(paragraph(text(''))), ['an empty text']);
  assert.deepEqual(treeFaults(paragraph({ ...link(text('a')), title: undefined })), ['an undefined field']);
  assert.deepEqual(treeFaults(paragraph({ type: 'image', url: 'u', alt: [text('a'), text('b')] })), ['two texts']);
});
