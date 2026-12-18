import assert from 'node:assert/strict';
import test from 'node:test';

import type { Block } from '../../src/index.ts';
import { compare, enumerate, examples, reader, seeded, witnesses } from '../helpers/block-reference-check.ts';
import { type BlockIdReading, readBlockIds } from '../helpers/block-id-reference.ts';
import { wholeId } from '../helpers/block-reference-source.ts';
import type { TreeNode } from '../helpers/spec-examples.ts';

function readerIds(source: string): BlockIdReading {
  const { document, position, slice, warnings } = reader(source);
  const ids: BlockIdReading['ids'] = [];
  const standalone: BlockIdReading['standalone'] = [];
  function visit(blocks: Block[]) {
    for (const block of blocks) {
      const range = position(block);
      if ('id' in block && block.id !== undefined) ids.push({ kind: block.type, line: range.start.line, id: block.id });
      if (block.type === 'paragraph' && block.id === undefined && range.start.line === range.end.line) {
        const { text } = slice(range);
        if (wholeId(text) !== undefined) standalone.push({ line: range.start.line, text });
      }
      if (block.type === 'list') for (const item of block.children) visit(item.children);
      if (block.type === 'blockQuote') visit(block.children);
    }
  }
  visit(document.children);
  ids.sort((a, b) => a.line - b.line || a.kind.localeCompare(b.kind));
  return { ids, standalone, warnings: warnings('block-id/') };
}

test('block ID comparison detects a moved ID, a dropped ID and a dropped warning', () => {
  const cases: [string, (reading: BlockIdReading) => BlockIdReading][] = [
    ['# Title {#a}\n***', (reading) => ({ ...reading, ids: [{ kind: 'thematicBreak', line: 2, id: 'a' }] })],
    ['Text\n    {#a}', (reading) => ({ ...reading, ids: [] })],
    ['T {#a.b}', (reading) => ({ ...reading, ids: [{ kind: 'paragraph', line: 1, id: 'a.b' }] })],
    ['a {#b{#c}', (reading) => ({ ...reading, ids: [{ kind: 'paragraph', line: 1, id: 'c' }] })],
    [' {#}\n\t{#}', (reading) => ({ ...reading, warnings: [] })],
    ['Text\n    {#a {#b}', (reading) => ({ ...reading, ids: [{ kind: 'paragraph', line: 1, id: 'b' }] })],
    ['[a]: /u\n    {#a}', (reading) => ({ ...reading, warnings: [] })],
    ['***\n    {#a}', (reading) => ({ ...reading, ids: [{ kind: 'thematicBreak', line: 1, id: 'a' }] })],
  ];
  for (const [source, change] of cases) {
    const reading = readerIds(source);
    const expected = readBlockIds(source);
    compare(source, expected, reading);
    assert.throws(() => compare(source, expected, change(reading)), { name: 'AssertionError' }, JSON.stringify(source));
  }
});

test('block ID reference reads its §3.1 examples', () => {
  function specIds(node: TreeNode): string[] {
    const children = (node['children'] as TreeNode[] | undefined) ?? [];
    const own = typeof node['id'] === 'string' ? [`${node.type} ${node['id']}`] : [];
    return own.concat(children.flatMap(specIds));
  }
  const covered = examples('3.1', readBlockIds, ({ tree, warnings, id }, source, reading) => {
    assert.deepEqual(reading.ids.map((entry) => `${entry.kind} ${entry.id}`).sort(), specIds(tree).sort(), id);
    assert.deepEqual(reading.warnings.map(({ code }) => code).sort(), warnings.filter((code) => code.startsWith('block-id/')).sort(), id);
    compare(source, reading, readerIds(source));
  });
  assert.equal(covered.length, 22, covered.join(', '));
});

const forms = ['', 'Text', 'é 1.', '{#a}', '{#bad id}', 'Text {#a}', '# T {#h}', '##', '***', '---'];

test('block ID reference agrees on lines of text, IDs and block boundaries', () => {
  const counts = witnesses({
    'whole candidate': 100, 'line-end candidate': 100, 'block-id/unattached': 100, 'block-id/malformed': 100,
    'block-id/duplicate': 100, 'ID-line block': 100, 'attached sibling': 100, 'setext': 100,
    'ID after blank or start': 100, 'ID after quote blank': 100, 'lazy text': 50,
    'finalise after definitions': 100, 'finalise after task marker': 100, 'overlapping candidate': 100,
    'already named sibling': 100, 'ineligible sibling': 100, 'malformed ID-line block': 100,
    'list context': 100, 'quote context': 100, 'ID in code': 100, 'attached table': 100, 'attached codeBlock': 100,
    'deep whole-brace continuation': 100, 'period in malformed ID': 100, 'unseparated inner brace': 100,
    'indented code with brace': 100,
  });
  const check = (source: string) => compare(source, readBlockIds(source, counts.met), readerIds(source));
  for (const source of enumerate(forms, 4)) check(source);
  const random = seeded(3101);
  const sources = random.sources(10_000, () => {
    const word = random.word();
    const brace = random.pick([`{#${word}-1}`, `{#_${word}}`, `{#bad ${word}}`, `{#é${word}}`, '{#}', `{#${word}}`, `{#${word}}  `]);
    return random.pick([
      () => Array.from({ length: random.count(9) }, () => random.pick(forms)),
      () => [random.pick(['> T', '- T']), `Lazy ${word}.`, brace],
      () => [random.pick(['> T', '- T']), random.pick(['', 'More.']), brace],
      () => [random.pick(['# T', '***', '<!-- note -->', '[a]: /u']), ' '.repeat(random.count(3)) + brace],
      () => ['- Text', random.pick(['  ', '\t']) + brace],
      () => [`> ${word}`, '>', '> ' + brace, '> More.'],
      () => ['T', ' ' + brace, '==='],
      () => [`T {#first ${brace}`],
      () => [`# T\t{#old} ${brace} ###`],
      () => [`# ${brace}`],
      () => ['> ### T', '> ' + brace],
      () => ['- T', '- A', '  ' + brace],
      () => ['- # T', '- ' + brace],
      () => ['```', '{#literal}', '```', `{#${word}}`],
      () => ['| T |', '| --- |', `| ${word} |`, '{#table}'],
      () => [random.pick(['- [x] ', '- [X] Text ', '- [ ] ']) + brace],
      () => ['[a]: /u', `Title ${brace}`, '==='],
      () => [random.pick([`a {#${word}{#c}`, `T {#a.${word}}`])],
      () => [`Text ${word}`, random.pick(['    ', '\t']) + brace],
      () => [`Text ${word}`, '    {#a {#b}'],
      () => ['[a]: /u', `    {#${word}}`],
      () => ['***', `    {#${word}}`],
    ])();
  });
  for (const source of sources) check(source);
  counts.check();
});

test('block ID reference refuses lines outside its domain', () => {
  for (const line of ['a *b*', 'a *b {#outer {#inner}', 'a {#id} b', 'a:b', '> > x', '    x', '___', ': detail', '| a |', '~~~', '[^a]: x', 'a\\{#x}']) {
    assert.throws(() => readBlockIds(`Text\n\n${line}`), /line 3 is outside the domain/u, line);
  }
  assert.throws(() => readBlockIds('- First\n  - Nested'), /line 2 is outside the domain/u);
  assert.throws(() => readBlockIds('- First\n  > Nested'), /line 2 is outside the domain/u);
  assert.throws(() => readBlockIds('1. a\n{#x}'), /line 1 is outside the domain/u);
});
