/**
 * The fields of spec §7.1 that hold nodes, in one place: the blocks a block holds, and the fields of blocks and
 * inlines that hold inlines. Every postprocessing step (§1.5) walks the tree through these functions, so that each of
 * them reaches every field of every node type, in the order of the source. Each switch names every type, so that the
 * type check fails until a node type that §7.1 adds has its case in each.
 */

import type {
  Block,
  DefinitionDetails,
  DefinitionItem,
  Document,
  Inline,
  ListItem,
  TableCell,
  TableRow,
} from '../ast.ts';

/** A node of the tree that is no inline. */
export type BlockLike = Document | Block | ListItem | DefinitionItem | DefinitionDetails | TableRow | TableCell;

/** The `children` of a node when they are blocks that may stand wherever a block may (§7.1 "children (blocks)"). */
function blockChildrenOf(node: BlockLike): Block[] | undefined {
  switch (node.type) {
    case 'document':
    case 'blockQuote':
    case 'listItem':
    case 'footnoteDefinition':
    case 'container':
    case 'definitionDetails':
      return node.children;
    case 'paragraph':
    case 'heading':
    case 'thematicBreak':
    case 'list':
    case 'codeBlock':
    case 'htmlBlock':
    case 'definition':
    case 'table':
    case 'definitionList':
    case 'definitionItem':
    case 'mathBlock':
    case 'imageBlock':
    case 'videoBlock':
    case 'audioBlock':
    case 'embedBlock':
    case 'downloadBlock':
    case 'tableRow':
    case 'tableCell':
      return undefined;
  }
}

/** What a block holds, in source order: the blocks it holds, and its fields that hold inlines, each as one list. */
export function partsOf(node: BlockLike): readonly (BlockLike | Inline[])[] {
  switch (node.type) {
    case 'paragraph':
    case 'heading':
    case 'tableCell':
      return [node.children];
    // A term stands before its details, an attribution after the blocks of its quote.
    case 'definitionItem':
      return [node.term, ...node.children];
    case 'blockQuote':
      return node.attribution === undefined ? node.children : [...node.children, node.attribution];
    case 'document':
    case 'listItem':
    case 'footnoteDefinition':
    case 'container':
    case 'definitionDetails':
    case 'list':
    case 'definitionList':
    case 'tableRow':
      return node.children;
    case 'table':
      return [node.head, ...node.body];
    case 'imageBlock':
      return node.caption === undefined ? [node.alt] : [node.alt, node.caption];
    case 'videoBlock':
    case 'audioBlock':
    case 'embedBlock':
    case 'downloadBlock':
      return node.caption === undefined ? [node.label] : [node.label, node.caption];
    case 'thematicBreak':
    case 'codeBlock':
    case 'htmlBlock':
    case 'definition':
    case 'mathBlock':
      return [];
  }
}

/** The inlines an inline holds: the children of a span or a link, the alt text of an image. */
export function inlinesIn(node: Inline): Inline[] | undefined {
  switch (node.type) {
    case 'emphasis':
    case 'strong':
    case 'strikethrough':
    case 'mark':
    case 'insert':
    case 'link':
    case 'metadataSpan':
      return node.children;
    case 'image':
      return node.alt;
    case 'text':
    case 'softBreak':
    case 'hardBreak':
    case 'codeSpan':
    case 'superscript':
    case 'subscript':
    case 'inlineMath':
    case 'htmlInline':
    case 'footnoteReference':
      return undefined;
  }
}

/** The document and the blocks it holds, in document order: each before the blocks inside it. */
export function blocksInOrder(document: Document): BlockLike[] {
  const blocks: BlockLike[] = [];
  const stack: BlockLike[] = [document];
  while (stack.length > 0) {
    const node = stack.pop()!;
    blocks.push(node);
    const parts = partsOf(node);
    for (let i = parts.length - 1; i >= 0; i -= 1) {
      const part = parts[i]!;
      if (!Array.isArray(part)) stack.push(part);
    }
  }
  return blocks;
}

/** The lists of blocks of the document (`blockChildrenOf`), in document order: each list before the lists inside it. */
export function blockLists(document: Document): Block[][] {
  const lists: Block[][] = [];
  for (const node of blocksInOrder(document)) {
    const children = blockChildrenOf(node);
    if (children !== undefined) lists.push(children);
  }
  return lists;
}

/** The fields of the document's blocks that hold inlines, in document order. */
export function inlineContents(document: Document): Inline[][] {
  const contents: Inline[][] = [];
  const stack: (BlockLike | Inline[])[] = [document];
  while (stack.length > 0) {
    const part = stack.pop()!;
    if (Array.isArray(part)) {
      contents.push(part);
      continue;
    }
    const inner = partsOf(part);
    for (let i = inner.length - 1; i >= 0; i -= 1) stack.push(inner[i]!);
  }
  return contents;
}

/** Every list of inlines of the document: the inline fields of its blocks, and the inlines its inlines hold. */
export function inlineLists(document: Document): Inline[][] {
  const lists: Inline[][] = [];
  const stack = inlineContents(document).reverse();
  while (stack.length > 0) {
    const inlines = stack.pop()!;
    lists.push(inlines);
    for (let i = inlines.length - 1; i >= 0; i -= 1) {
      const inner = inlinesIn(inlines[i]!);
      if (inner !== undefined) stack.push(inner);
    }
  }
  return lists;
}
