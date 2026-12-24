// Decision 2 of build 2a: one walk over the fields of spec §7.1 that every postprocessing step takes, and one
// predicate for which block may stand in which. The walk test finds the fields of a tree that hold nodes on its own, through
// every field of every node, and compares them with what the walk visits; it states §7.1's fields, not the walk's.
import assert from 'node:assert/strict';
import test from 'node:test';

import type { Block, Document, Inline } from '../../src/ast.ts';
import { type BlockType, canContain } from '../../src/reader/blocks.ts';
import { blockLists, inlineContents, inlineLists } from '../../src/reader/walk.ts';

// The inline types of §7.1.
const inlineTypes = new Set(['text', 'softBreak', 'hardBreak', 'codeSpan', 'htmlInline', 'emphasis', 'strong',
  'strikethrough', 'link', 'image', 'footnoteReference', 'mark', 'insert', 'superscript', 'subscript', 'inlineMath',
  'metadataSpan']);
// The blocks of §7.1 that may stand wherever a block may ("children (blocks)").
const blockTypes = new Set(['paragraph', 'heading', 'thematicBreak', 'blockQuote', 'list', 'codeBlock', 'htmlBlock',
  'definition', 'table', 'footnoteDefinition', 'container', 'definitionList', 'mathBlock', 'imageBlock', 'videoBlock',
  'audioBlock', 'embedBlock', 'downloadBlock']);
// Every field of §7.1 that holds inlines.
const inlineFields = ['paragraph.children', 'heading.children', 'tableCell.children', 'definitionItem.term',
  'blockQuote.attribution', 'emphasis.children', 'strong.children', 'strikethrough.children', 'link.children',
  'image.alt', 'mark.children', 'insert.children', 'metadataSpan.children', 'imageBlock.alt', 'imageBlock.caption',
  'videoBlock.label', 'videoBlock.caption', 'audioBlock.label', 'embedBlock.label', 'downloadBlock.label'];

const t = (value: string): Inline => ({ type: 'text', value });

/**
 * A tree with every node type that holds inlines or blocks. The first text of each list of inlines
 * numbers the list in the order of the source; a list of blocks starts with a paragraph numbered the same way.
 */
function everyField(): Document {
  return {
    type: 'document',
    children: [
      { type: 'heading', level: 1, children: [t('1')] },
      {
        type: 'blockQuote',
        children: [
          {
            type: 'paragraph',
            children: [
              t('2'),
              { type: 'emphasis', children: [t('3'), { type: 'strong', children: [t('4')] }] },
              { type: 'link', url: '/u', children: [t('5')] },
              { type: 'image', url: '/i', alt: [t('6')] },
              { type: 'codeSpan', value: 'c' },
              { type: 'softBreak' },
            ],
          },
        ],
        attribution: [t('7'), { type: 'strikethrough', children: [t('8')] }],
      },
      { type: 'list', ordered: false, tight: true, children: [
        { type: 'listItem', children: [{ type: 'paragraph', children: [t('9')] }] },
      ] },
      {
        type: 'table',
        align: ['none'],
        head: { type: 'tableRow', children: [{ type: 'tableCell', children: [t('10')] }] },
        body: [{ type: 'tableRow', children: [{ type: 'tableCell', children: [t('11')] }] }],
      },
      { type: 'footnoteDefinition', label: 'f', children: [{ type: 'paragraph', children: [t('12')] }] },
      {
        type: 'container',
        form: 'fenced',
        children: [
          { type: 'paragraph', children: [t('13')] },
          {
            type: 'definitionList',
            children: [{
              type: 'definitionItem',
              tight: true,
              term: [t('14'), { type: 'footnoteReference', label: 'f' }],
              children: [{ type: 'definitionDetails', children: [{ type: 'paragraph', children: [t('15')] }] }],
            }],
          },
        ],
      },
      {
        type: 'paragraph',
        children: [
          t('16'),
          { type: 'mark', children: [t('17'), { type: 'insert', children: [t('18')] }] },
          { type: 'metadataSpan', attrs: { lang: 'x' }, children: [t('19')] },
          { type: 'superscript', value: 's' },
          { type: 'subscript', value: 's' },
          { type: 'inlineMath', value: 'm' },
        ],
      },
      { type: 'imageBlock', url: '/i', alt: [t('20')], caption: [t('21')] },
      { type: 'videoBlock', url: '/v', label: [t('22')], caption: [t('23')] },
      { type: 'audioBlock', url: '/a', label: [t('24')] },
      { type: 'embedBlock', url: '/e', label: [t('25')] },
      { type: 'downloadBlock', url: '/d', label: [t('26')] },
      { type: 'mathBlock', value: 'x' },
      { type: 'codeBlock', value: 'y' },
      { type: 'thematicBreak' },
      { type: 'htmlBlock', value: '<p>' },
      { type: 'definition', label: 'd', url: '/d' },
    ],
  };
}

interface Found {
  readonly holder: string;
  readonly list: unknown[];
}

/** Every list of nodes in a tree, with the type and field that hold it, found through every field of every node. */
function listsFound(document: Document): Found[] {
  const found: Found[] = [];
  const pending: Record<string, unknown>[] = [document as unknown as Record<string, unknown>];
  while (pending.length > 0) {
    const node = pending.pop()!;
    for (const [field, value] of Object.entries(node)) {
      const nodes = Array.isArray(value) ? value : typeof value === 'object' && value !== null ? [value] : [];
      if (Array.isArray(value)) found.push({ holder: `${node['type']}.${field}`, list: value });
      for (const child of nodes) if (typeof child === 'object' && child !== null) pending.push(child);
    }
  }
  return found;
}

/** The number of a list: its first text, or the first text of its first block. */
function numberOf(list: readonly unknown[]): number {
  let first = list[0] as { type: string; value?: string; children?: unknown[] };
  while (first.type !== 'text') first = first.children![0] as typeof first;
  return Number(first.value);
}

test('the walk visits every field that holds inlines, once each, in the order of the source', () => {
  const document = everyField();
  const found = listsFound(document).filter(({ list }) =>
    list.every((node) => inlineTypes.has((node as { type: string }).type)));
  assert.deepEqual([...new Set(found.map(({ holder }) => holder))].sort(), [...inlineFields].sort());

  const visited = inlineLists(document);
  assert.equal(new Set(visited).size, visited.length);
  assert.deepEqual(new Set(visited), new Set(found.map(({ list }) => list)));
  assert.deepEqual(visited.map(numberOf), [...Array(26).keys()].map((index) => index + 1));

  // The fields of blocks, without the inlines that inlines hold.
  const contents = inlineContents(document);
  const ofBlocks = found.filter(({ holder }) => !inlineTypes.has(holder.split('.')[0]!)).map(({ list }) => list);
  assert.deepEqual(new Set(contents), new Set(ofBlocks));
  assert.deepEqual(contents.map(numberOf), [1, 2, 7, 9, 10, 11, 12, 13, 14, 15, 16, 20, 21, 22, 23, 24, 25, 26]);
});

test('the walk visits every list of blocks that may stand anywhere, in the order of the source', () => {
  const document = everyField();
  const found = listsFound(document).filter(({ holder, list }) => holder.endsWith('.children') &&
    list.every((node) => blockTypes.has((node as { type: string }).type)));
  assert.deepEqual([...new Set(found.map(({ holder }) => holder))].sort(), ['blockQuote.children', 'container.children',
    'definitionDetails.children', 'document.children', 'footnoteDefinition.children', 'listItem.children']);
  const lists: Block[][] = blockLists(document);
  assert.deepEqual(new Set(lists), new Set(found.map(({ list }) => list)));
  assert.deepEqual(lists.slice(1).map(numberOf), [2, 9, 12, 13, 15]);
  assert.equal(lists[0], document.children);
});

test('which block may stand in which follows §7.1', () => {
  const all: BlockType[] = ['document', 'paragraph', 'heading', 'thematicBreak', 'blockQuote', 'list', 'listItem',
    'codeBlock', 'htmlBlock', 'definition', 'table', 'tableRow', 'tableCell', 'footnoteDefinition', 'idLine',
    'fencedContainer', 'linedContainer', 'alert', 'definitionList', 'definitionItem', 'definitionDetails'];
  // Blocks that stand only in their own kind of parent, the document, which stands in none, and a lined container,
  // which stands only in the document (§3.3).
  const bound = new Set<BlockType>(['document', 'listItem', 'tableRow', 'tableCell', 'definitionItem',
    'definitionDetails', 'linedContainer']);
  const own: Partial<Record<BlockType, BlockType>> = { list: 'listItem', table: 'tableRow', tableRow: 'tableCell',
    definitionList: 'definitionItem', definitionItem: 'definitionDetails' };
  const holdsBlocks = new Set<BlockType>(['blockQuote', 'listItem', 'footnoteDefinition', 'fencedContainer',
    'linedContainer', 'alert', 'definitionDetails']);
  for (const parent of all) {
    for (const child of all) {
      const expected = parent === 'document' ? !bound.has(child) || child === 'linedContainer'
        : holdsBlocks.has(parent) ? !bound.has(child)
        : own[parent] === child;
      assert.equal(canContain(parent, child), expected, `${parent} holds ${child}`);
    }
  }
});
