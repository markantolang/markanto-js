import assert from 'node:assert/strict';
import test from 'node:test';

import type { Block } from '../../src/index.ts';
import { compare, enumerate, examples, reader, seeded, witnesses } from '../helpers/block-reference-check.ts';
import { type DefinitionReading, readDefinitionLists } from '../helpers/definition-list-reference.ts';
import type { TreeNode } from '../helpers/spec-examples.ts';

function readerDefinitions(source: string): DefinitionReading {
  const { document, position, slice, warnings } = reader(source);
  const scopes: DefinitionReading['scopes'] = [];
  const bullets: DefinitionReading['bullets'] = [];
  function visit(blocks: Block[], kind: DefinitionReading['scopes'][number]['kind'], line: number) {
    const ordered: DefinitionReading['scopes'][number]['blocks'] = [];
    for (const block of blocks) {
      if (block.type === 'definition') ordered.push({ kind: 'definition', line: position(block).start.line });
      if (block.type === 'list') {
        bullets.push({ line: position(block).start.line, tight: block.tight });
        for (const item of block.children) visit(item.children, 'bulletItem', position(item).start.line);
      }
      if (block.type === 'definitionList') {
        ordered.push({
          kind: 'definitionList',
          items: block.children.map((item) => ({
            term: slice({ start: position(item.term[0]!).start, end: position(item.term.at(-1)!).end }),
            id: item.id,
            markers: item.children.map((details) => position(details).start.line),
            tight: item.tight,
          })),
        });
        for (const item of block.children) {
          for (const details of item.children) visit(details.children, 'details', position(details).start.line);
        }
      }
    }
    if (ordered.length > 0) scopes.push({ kind, line, blocks: ordered });
  }
  visit(document.children, 'document', 1);
  return { scopes, bullets, warnings: warnings('block-id/') };
}

function definitionLists(reading: DefinitionReading) {
  return reading.scopes.flatMap(({ blocks }) => blocks.filter((block) => block.kind === 'definitionList'))
    .sort((a, b) => a.items[0]!.term.first - b.items[0]!.term.first);
}

test('definition list comparison detects faults in tightness, terms, markers and definitions', () => {
  const outer = 'Term\n: Inner\n  : X\n\n  Other\n  : Y';
  const bullet = '- Term\n  : X\n\n  Other\n  : Y\n- Next';
  const separate = 'Apple\n: A\n\n[a]: /u\nPear\n: B';
  const multiline = '  Red\r\n   apple.  \r: Fruit.';
  assert.deepEqual(definitionLists(readDefinitionLists(multiline))[0]!.items[0]!.term,
    { first: 1, last: 2, text: 'Red\r\n   apple.' });
  const cases: [string, (reading: DefinitionReading) => void][] = [
    [outer, (reading) => { definitionLists(reading)[0]!.items[0]!.tight = false; }],
    [bullet, (reading) => { reading.bullets[0]!.tight = false; }],
    ['Term\n: A\n  # H', (reading) => { definitionLists(reading)[0]!.items[0]!.tight = false; }],
    [multiline, (reading) => { definitionLists(reading)[0]!.items[0]!.markers.unshift(2); }],
    [separate, (reading) => {
      const [first, second] = definitionLists(reading);
      first!.items.push(...second!.items);
      reading.scopes[0]!.blocks.pop();
    }],
    ['[a]: /u\nTerm\n: D', (reading) => { reading.scopes[0]!.blocks.reverse(); }],
    ['Term {#a}\n: D', (reading) => {
      const items = definitionLists(reading)[0]!.items;
      items[0] = { ...items[0]!, id: undefined };
    }],
    ['Term\n{#a}\n: D', (reading) => {
      const items = definitionLists(reading)[0]!.items;
      items[0] = { ...items[0]!, id: undefined };
    }],
    ['Term {#a.b}\n: D', (reading) => { reading.warnings.pop(); }],
    ['T {#a.b}', (reading) => { reading.warnings.pop(); }],
  ];
  for (const [source, change] of cases) {
    const reading = readerDefinitions(source);
    const expected = readDefinitionLists(source);
    compare(source, expected, reading);
    change(reading);
    assert.throws(() => compare(source, expected, reading), { name: 'AssertionError' }, JSON.stringify(source));
  }
  for (const source of ['Term\n:A', 'Term\n    : A']) {
    compare(source, readDefinitionLists(source), readerDefinitions(source));
  }
});

test('definition list reference reads its §3.5 examples', () => {
  function specLists(node: TreeNode): unknown[] {
    const children = (node['children'] as TreeNode[] | undefined) ?? [];
    const own = node.type === 'definitionList'
      ? [children.map((item) => [item['tight'], (item['children'] as TreeNode[]).length, item['id']])]
      : [];
    return [...own, ...children.flatMap(specLists)];
  }
  const covered = examples('3.5', readDefinitionLists, ({ tree, warnings, id }, source, reading) => {
    assert.deepEqual(definitionLists(reading).map(({ items }) => items.map((item) => [item.tight, item.markers.length, item.id])),
      specLists(tree), id);
    assert.deepEqual(reading.warnings.map(({ code }) => code).sort(), warnings.filter((code) => code.startsWith('block-id/')).sort(), id);
    compare(source, reading, readerDefinitions(source));
  });
  assert.equal(covered.length, 15, covered.join(', '));
});

const forms = ['', 'Term', 'é 1.', ':', ': A.', '  : B', '  text', ':\tWide', '# Heading'];

test('definition list reference agrees on terms, markers and tightness', () => {
  const counts = witnesses({
    'open term': 100, 'closed term': 100, 'extra details after blank': 100, 'extra details without blank': 100,
    'another item': 100, 'new definition list': 100,
    'marker without term': 100, 'multiline term': 100, 'reference without term': 100, 'definitions before term': 100,
    'lazy continuation': 100, 'lazy rejected marker': 100, 'empty details': 100, 'blank after empty details': 100,
    'blank between details blocks': 100, 'blank inside code': 100, 'wide marker': 100, 'code at marker': 100,
    'tab after marker': 100, 'task marker in term': 100, 'nested definition list': 100,
    'blank between bullet blocks': 100, 'blank between bullet items': 100,
    'merge into list in details': 100, 'merge into list in bullet': 100, 'definition separates lists': 100,
    'details blocks without a blank': 100, 'colon without separator': 100, 'colon after four columns': 100,
    'ID on term': 100, 'malformed term ID': 100, 'marker after three columns': 100,
    'ID line after term': 100, 'malformed paragraph ID': 100,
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
      () => [term, ': Inner', '  : X', '', '  Other', '  : Y'],
      () => ['- ' + term, '  : X', '', '  Other', '  : Y', '- Next'],
      () => [term, ': A', '', definition, 'Pear', ': B'],
      () => [term, ': A', '  # H'],
      () => [term, ':A', detail],
      () => [term, '    : A', detail],
      () => [`${term} {#a}`, detail],
      () => [`${term} {#a.b}`, detail],
      () => [term, '   : A'],
      () => [term, '{#a}', detail],
      () => [`${term} {#a.b}`],
    ])();
  });
  for (const source of sources) check(source);
  counts.check();
});

test('definition list reference refuses lines outside its domain', () => {
  for (const line of ['a *b*', 'a: b', '::: tip', '___', '> quote', '[a] [b]', 'a {#id} b', '| a |', '+ item']) {
    assert.throws(() => readDefinitionLists(`Term\r\n\r\n${line}`), /line 3 is outside the domain/u, line);
  }
  assert.throws(() => readDefinitionLists('Term\n[a]: /u\n: D'), /line 2 is outside the domain/u);
  assert.throws(() => readDefinitionLists('1. a\n: b'), /line 1 is outside the domain/u);
});
