import assert from 'node:assert/strict';
import test from 'node:test';

import type { Block } from '../../src/index.ts';
import { compare, enumerate, examples, reader, seeded, witnesses } from '../helpers/block-reference-check.ts';
import { type DefinitionReading, readDefinitionLists } from '../helpers/definition-list-reference.ts';
import type { TreeNode } from '../helpers/spec-examples.ts';

function readerDefinitions(source: string): DefinitionReading {
  const { document, position, slice, warnings } = reader(source);
  const definitions: DefinitionReading['definitions'] = [];
  const bullets: DefinitionReading['bullets'] = [];
  function visit(blocks: Block[]) {
    for (const block of blocks) {
      if (block.type === 'list') {
        bullets.push({ line: position(block).start.line, tight: block.tight });
        for (const item of block.children) visit(item.children);
      }
      if (block.type === 'definitionList') {
        definitions.push({
          items: block.children.map((item) => ({
            term: slice({ start: position(item.term[0]!).start, end: position(item.term.at(-1)!).end }),
            markers: item.children.map((details) => position(details).start.line),
            tight: item.tight,
          })),
        });
        for (const item of block.children) for (const details of item.children) visit(details.children);
      }
    }
  }
  visit(document.children);
  return { definitions, bullets, warnings: warnings('definition/') };
}

test('definition list comparison detects tightness, term and marker faults', () => {
  const source = '- Red\n  apple\n  : Fruit.\n\n    More.';
  const expected = readDefinitionLists(source);
  const actual = readerDefinitions(source);
  compare(source, expected, actual);
  const termSource = '  Red\r\n   apple.  \r: Fruit.';
  const term = { first: 1, last: 2, text: 'Red\r\n   apple.' };
  assert.deepEqual(readDefinitionLists(termSource).definitions[0]!.items[0]!.term, term);
  compare(termSource, readDefinitionLists(termSource), readerDefinitions(termSource));
  const item = actual.definitions[0]!.items[0]!;
  for (const changed of [
    { ...actual, bullets: [{ line: 1, tight: !actual.bullets[0]!.tight }] },
    { ...actual, definitions: [{ items: [{ ...item, tight: !item.tight }] }] },
    { ...actual, definitions: [{ items: [{ ...item, term: { first: 1, last: 1, text: 'Red' }, markers: [2, 3] }] }] },
  ]) assert.throws(() => compare(source, expected, changed), { name: 'AssertionError' });
});

test('definition list reference reads its §3.5 examples', () => {
  function specLists(node: TreeNode): unknown[] {
    const children = (node['children'] as TreeNode[] | undefined) ?? [];
    const own = node.type === 'definitionList'
      ? [children.map((item) => [item['tight'], (item['children'] as TreeNode[]).length])]
      : [];
    return [...own, ...children.flatMap(specLists)];
  }
  const covered = examples('3.5', readDefinitionLists, ({ tree, warnings, id }, source, reading) => {
    assert.deepEqual(reading.definitions.map(({ items }) => items.map((item) => [item.tight, item.markers.length])), specLists(tree), id);
    assert.deepEqual(reading.warnings.map(({ code }) => code).sort(), [...warnings].sort(), id);
    compare(source, reading, readerDefinitions(source));
  });
  assert.equal(covered.length, 14, covered.join(', '));
});

const forms = ['', 'Term', 'é 1.', ':', ': A.', '  : B', '  text', ':\tWide', '# Heading'];

test('definition list reference agrees on terms, markers and tightness', () => {
  const counts = witnesses({
    'open term': 100, 'closed term': 100, 'extra details after blank': 100, 'extra details without blank': 100,
    'another item': 100, 'new definition list': 100,
    'marker without term': 100, 'multiline term': 100, 'reference without term': 100, 'definitions before term': 100,
    'lazy continuation': 100, 'lazy rejected marker': 100, 'empty details': 100, 'blank after empty details': 100,
    'blank between details blocks': 100, 'blank inside code': 100, 'wide marker': 100, 'code at marker': 100,
    'tab after marker': 100, 'task marker in term': 100, 'nested definition list': 100, 'duplicate definition': 100,
    'blank between bullet blocks': 100, 'blank between bullet items': 100,
  });
  const check = (source: string) => compare(source, readDefinitionLists(source, counts.met), readerDefinitions(source));
  for (const source of enumerate(forms, 4)) check(source);
  const random = seeded(3505);
  const sources = random.sources(10_000, () => {
    const term = random.pick(['Apple', 'Pear.', 'Ω2', 'Red apple']) + ' ' + random.word();
    const definition = random.pick(['[a]: /u', '[b]: /v', '[Q]: /z']) + random.word();
    const detail = random.pick([': Detail', ':  Detail', ':\tDetail']);
    return random.pick([
      () => Array.from({ length: random.count(9) }, () => random.pick(forms)),
      () => [term, ': A', '', random.pick(['  Second.', '\tSecond.']), ': B'],
      () => [term, ':     Code', '', '      More code'],
      () => [term, ': A', '', 'Pear', detail],
      () => [definition, '', random.pick(['', term]), detail],
      () => [definition, term, detail],
      () => ['- [x] ' + term, random.pick(['  ' + detail, '']), '  ' + detail],
      () => ['- ' + term, '', '  # Heading', '', '- Next', '  ' + detail],
      () => [term, ':', '', '  Text'],
      () => [term, ': A.', 'lazy text.', '  : B.'],
      () => [term, ': Inner', '  : B.', '    \tContinuation', ': End.'],
      () => [definition, definition, term, detail],
      () => ['- ' + term, '  : D', '', '    Part.', '- Next', '  : E'],
      () => [term + '  ', '   Ω   ', detail],
      () => ['- ' + term, ': Lazy.', '  ' + detail],
    ])();
  });
  for (const source of sources) check(source);
  counts.check();
});

test('definition list reference refuses lines outside its domain', () => {
  for (const line of ['a *b*', 'a: b', ':A', '::: tip', '___', '> quote', '[a] [b]', 'a {#id}', '| a |', '+ item']) {
    assert.throws(() => readDefinitionLists(`Term\r\n\r\n${line}`), /line 3 is outside the domain/u, line);
  }
  assert.throws(() => readDefinitionLists('Term\n[a]: /u\n: D'), /line 2 is outside the domain/u);
});
