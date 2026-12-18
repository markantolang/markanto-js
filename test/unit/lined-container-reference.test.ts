import assert from 'node:assert/strict';
import test from 'node:test';

import type { Block } from '../../src/index.ts';
import { compare, enumerate, examples, reader, seeded, witnesses } from '../helpers/block-reference-check.ts';
import { type LinedReading, readLinedContainers } from '../helpers/lined-container-reference.ts';
import { trimStart } from '../helpers/block-reference-source.ts';
import type { TreeNode } from '../helpers/spec-examples.ts';

function readerLined(source: string): LinedReading {
  const { document, position, slice, warnings } = reader(source);
  const reports = warnings('container/', 'block-id/');
  const fallback = new Set(reports.filter((warning) => warning.code === 'container/unclosed' && warning.last > warning.first)
    .map((warning) => warning.first));
  function visit(block: Block): LinedReading['blocks'][number] {
    const range = position(block);
    const first = range.start.line;
    const last = range.end.line;
    if (block.type === 'container') {
      const children = block.children.map(visit);
      if (block.form === 'fenced') return { kind: 'fenced', first, last, children };
      // A lined node has one range for its header, fences and body. In this domain the scalar fields occupy
      // literal spans at the start of that range, with only horizontal space between them.
      const header = slice(range).text.split(/\r\n|\r|\n/u, 1)[0]!;
      const type = header.slice(0, block.containerType?.length ?? 0);
      assert.equal(type, block.containerType, JSON.stringify(source));
      const title = trimStart(header.slice(type.length)).slice(0, block.title?.length ?? 0);
      assert.equal(title, block.title ?? '', JSON.stringify(source));
      return {
        kind: 'lined', first, last, children, type,
        ...(title === '' ? {} : { title }),
        ...(block.id === undefined ? {} : { id: block.id }),
      };
    }
    assert.ok(block.type === 'paragraph' || block.type === 'heading' || block.type === 'thematicBreak', block.type);
    return {
      kind: block.type, first, last,
      ...(block.type === 'paragraph' && fallback.has(first) ? { fallback: slice(range) } : {}),
      ...(block.id === undefined ? {} : { id: block.id }),
    };
  }
  return { blocks: document.children.map(visit), warnings: reports };
}

test('lined comparison detects a premature close, a missing child and a dropped warning', () => {
  type LinedBlock = Extract<LinedReading['blocks'][number], { kind: 'lined' }>;
  const closed: [string, (block: LinedBlock) => LinedBlock][] = [
    ['Note\n___\nBody.\n___', (block) => ({ ...block, last: 3 })],
    ['Note\n___\nBody.\n    ___\n___', (block) => ({ ...block, children: [] })],
    ['N.x y\n___\n___', (block) => ({ ...block, type: 'N' })],
    ['Note {x=y=z}\n___\n___', ({ title: _title, ...block }) => block],
  ];
  for (const [source, change] of closed) {
    const expected = readLinedContainers(source);
    const reading = readerLined(source);
    compare(source, expected, reading);
    const [first] = reading.blocks;
    assert.ok(first?.kind === 'lined');
    assert.throws(() => compare(source, expected, { ...reading, blocks: [change(first)] }), { name: 'AssertionError' });
  }
  for (const source of ['Note {#a x=y}\n___', 'Note {#a #b}\n___']) {
    const reading = readerLined(source);
    const expected = readLinedContainers(source);
    compare(source, expected, reading);
    const changed = { ...reading, warnings: reading.warnings.filter(({ code }) => code !== 'block-id/malformed') };
    assert.throws(() => compare(source, expected, changed), { name: 'AssertionError' });
  }
  const indented = 'Note\n    ___';
  compare(indented, readLinedContainers(indented), readerLined(indented));
});

test('lined reference reads its §3.3 examples', () => {
  function specShape(node: TreeNode): unknown {
    if (node.type !== 'container') return node.type;
    const children = (node['children'] as TreeNode[]).map(specShape);
    return node['form'] === 'lined' ? ['lined', node['containerType'], node['title'], node['id'], children] : ['fenced', children];
  }
  function shape(block: LinedReading['blocks'][number]): unknown {
    if (block.kind === 'lined') return ['lined', block.type, block.title, block.id, block.children.map(shape)];
    if (block.kind === 'fenced') return ['fenced', block.children.map(shape)];
    return block.kind;
  }
  const covered = examples('3.3', readLinedContainers, ({ tree, warnings, id }, source, reading) => {
    assert.deepEqual(reading.blocks.map(shape), (tree['children'] as TreeNode[]).map(specShape), id);
    assert.deepEqual(reading.warnings.map(({ code }) => code).sort(), [...warnings].sort(), id);
    compare(source, reading, readerLined(source));
  });
  assert.equal(covered.length, 10, covered.join(', '));
});

const forms = ['', 'Note', '1 note', 'Élan', '___', ' ___ ', '____', '# Heading', '::: tip'];

test('lined reference agrees on headers, fences and body lines', () => {
  const counts = witnesses({
    open: 100, 'unclosed fallback': 100, 'empty close': 100, 'close with children': 100,
    'non-ASCII letter': 100, 'indented header': 100, title: 100, 'long break': 100,
    'fence inside fenced': 100, 'fence without paragraph': 100, 'multiline before fence': 100,
    'nonletter before fence': 100, 'valid group removed': 100, 'malformed group kept': 100, 'fallback ID': 100,
    'fallback malformed ID': 100, 'fallback promotes children': 100, 'close over one-line paragraph': 100,
    'period in type': 100, 'extra equals in attribute field': 100, 'fallback header fields in ID brace': 100,
    'underscore run after four columns': 100,
  });
  const check = (source: string) => compare(source, readLinedContainers(source, counts.met), readerLined(source));
  for (const source of enumerate(forms, 4)) check(source);
  const random = seeded(3303);
  const type = ['Note', 'Élan', 'Ω2', '字'];
  const groups = ['', ' {#a}', ' {x=y}', ' {#a x=y}', ' {bad}', ' {#a #b}', ' {x=y x=z}'];
  const sources = random.sources(10_000, () => {
    const word = random.word();
    const header = ' '.repeat(random.count(4) - 1) + random.pick(type) + word + random.pick(['', ' Read this', '\tTitle']);
    const fence = random.pick(['___', ' ___\t', '   ___  ']);
    return random.pick([
      () => Array.from({ length: random.count(9) }, () => random.pick(forms)),
      () => [header + random.pick(groups), fence, 'Body.', fence],
      () => [header + ' {#a}', fence, 'Body.', '', '# More'],
      () => [header, fence, 'Child', '::: tip', 'Text.', '___', ':::', fence],
      () => ['::: tip', 'Note', fence, ':::', header, fence, fence],
      () => [header, fence, '::: tip', 'Text.', fence],
      () => [header + ' {#bad id}  ', fence, 'Body.', ''],
      () => [header + random.pick(['{#joined}', ' {id=x}', ' {}']), fence, fence],
      () => [header, fence, ':::: tip', ':::', 'Nested.', '___', ':::', '::::', fence],
      () => [`N.${word} y`, fence, fence],
      () => [header + ' {x=y=z}', fence, fence],
      () => [header + random.pick([' {#a x=y}', ' {#a #b}']), fence],
      () => [`Note ${word}`, '    ___'],
    ])();
  });
  for (const source of sources) check(source);
  counts.check();
});

test('lined reference refuses lines outside its domain', () => {
  for (const line of ['a *b*', '    text', '> quote', '- item', ': detail', 'a {#b}', '```', '[a]: /u', '_x_']) {
    assert.throws(() => readLinedContainers(`Note\n___\n${line}`), /line 3 is outside the domain/u, line);
  }
  assert.throws(() => readLinedContainers('Note\n___\n1. a\n___'), /line 3 is outside the domain/u);
});
