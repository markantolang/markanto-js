import { MAX_ORDERED_LIST_NUMBER, MIN_ORDERED_LIST_NUMBER } from '../ast.ts';
import type { Block, DocumentBlock, Grid, List, ListItem } from '../ast.ts';
import type { InlineWork } from '../parser/inline/work.ts';
import { blockResourceLine } from '../parser/paragraph.ts';
import type { ContainerContext } from '../parser/blocks.ts';
import { resourceFields, writeCell, writeHeading, writeResource } from '../formatter/units.ts';
import { planParagraph } from '../formatter/inline.ts';
import type { InlinePlanner } from '../formatter/inline.ts';
import { isIdentifier } from '../parser/block-id.ts';
import { isLinedHeaderIntroducer } from '../parser/line-start.ts';
import { containerHeader, isValidTypeString, normalizeType } from '../parser/containers.ts';
import { collectFootnoteReferences } from '../parser/footnotes.ts';
import { isUnicodeWhitespace } from '../parser/inline/unicode.ts';
import { quoteLevelAllowed, quoteListsJoin } from '../parser/quotes.ts';
import { listsJoin, taskLabel } from '../parser/lists.ts';
import { canonicalAttributes, hasAttrs, validDestinationValue } from '../parser/resources.ts';
import { gridGeometry } from './grid.ts';

export function joinedLists(blocks: readonly (DocumentBlock | Grid)[]): boolean {
  return blocks.some((right, i) => listsJoin(blocks[i - 1], right));
}

/** The first item of a list that a rule refuses, the list itself for a fault of its own values, or null. */
function listFault(list: List): List | ListItem | null {
  if (!list.items.length || list.start === 1 || list.kind !== 'ordered' && list.start !== undefined) return list;
  let visible = list.start ?? 1;
  for (let i = 0; i < list.items.length; i += 1) {
    const item = list.items[i]!;
    if (item.children[0]?.type !== 'paragraph' || joinedLists(item.children)) return item;
    if (item.task && list.kind === 'definition') return item;
    if (item.value !== undefined && (!i || list.kind !== 'ordered' || item.value === visible)) return item;
    visible = item.value ?? visible;
    if (!Number.isInteger(visible) || visible < MIN_ORDERED_LIST_NUMBER || visible > MAX_ORDERED_LIST_NUMBER) return item;
    visible += 1;
    if (item.task === undefined && list.kind !== 'definition' && taskLabel(item.children[0].children[0])) return item;
  }
  return null;
}

/**
 * A rule that refuses a part of a block names the part: a list item, a quote record, the first node of an
 * attribution, a row or a cell, a Grid, an inline node. The fault stands where the part starts, and the block
 * still owns it.
 */
export interface PartProblem {
  readonly message: string;
  readonly part: object;
}

/**
 * A problem of a block that a rule refuses: its message, with the part when the rule refuses a part. A block with
 * several problems gives one of them, and which one is not promised.
 */
export function blockProblem(block: Block, placement: ContainerContext, plan: InlinePlanner, work: InlineWork): string | PartProblem | null {
  // The quote consumes every physical prefix before reading its blocks (§3.15.3).
  // Only the opening line of a comment shares its line with the literal's delimiter.
  if (placement === 'quote' && (block.type === 'codeBlock' || block.type === 'mathBlock' || block.type === 'commentBlock')) {
    work.step(block.value.length);
    if (block.value.includes('\n>') || block.type !== 'commentBlock' && block.value.startsWith('>')) {
      return 'literal line begins with a quote marker';
    }
  }
  switch (block.type) {
    case 'paragraph': {
      const problem = blockResourceLine(block.children, work);
      if (problem) return problem;
      return planParagraph(block.children, work, { placement }) ? null : 'invalid inline sequence';
    }
    case 'heading':
      if (placement === 'list-item' || !Number.isInteger(block.level) || block.level < 1 || block.level > 6) return 'invalid heading level or placement';
      return writeHeading(block, work) === null ? 'invalid inline sequence' : null;
    case 'horizontalRule': return placement === 'list-item' ? 'thematic break in list item' : null;
    case 'footnoteDefinition':
      if (!isIdentifier(block.identifier) || collectFootnoteReferences(block.children, work).length) return 'invalid footnote definition';
      return plan(block.children, { footnote: true }) ? null : 'invalid inline sequence';
    case 'list': {
      const part = listFault(block);
      return part && { message: 'invalid list item, number or boundary', part };
    }
    case 'quoteRegion': {
      if (placement === 'quote' || !block.children.length) return 'invalid quote region';
      let level = 0;
      for (let i = 0; i < block.children.length; i += 1) {
        const entry = block.children[i]!;
        if (!quoteLevelAllowed(level, entry.level)) return { message: i === 0 ? 'invalid quote region' : 'invalid quote level', part: entry };
        if (quoteListsJoin(block.children[i - 1], entry)) return { message: 'adjacent lists in quote', part: entry };
        level = entry.level;
      }
      // An attribution is a sequence without a start of its own: its first node has one. A tree that no parser
      // made can hold an empty attribution, which is a fault of the region.
      if (block.attribution && !plan(block.attribution)) return { message: 'invalid quote attribution', part: block.attribution[0] ?? block };
      return null;
    }
    case 'container': {
      const { containerType: type, title } = block;
      if (placement !== 'document' && placement !== 'lined-body' && placement !== 'fenced-body' || !block.children.length || joinedLists(block.children)) return 'invalid container content';
      if (type !== null && (!type.length || !isValidTypeString(type) || type !== normalizeType(type))) return 'invalid container type';
      if (title !== null && (type === null || !title.length || /^[ \t]|[ \t]$|[\r\n]/u.test(title))) return 'invalid container title';
      if (block.form === 'lined' && type !== null && isLinedHeaderIntroducer(containerHeader(type, title))) return 'ambiguous lined header';
      for (const child of block.children) {
        if (child.type === 'container' && (block.form !== 'lined' || child.form !== 'fenced')) return 'forbidden container nesting';
        if (child.type === 'grid') {
          // A misplaced Grid is refused as a whole. The geometry names the cell or the row that breaks it.
          const placed = block.form === 'fenced' && block.children.length === 1;
          const geometry = placed ? gridGeometry(child) : { brokenAt: child };
          if ('brokenAt' in geometry) return { message: 'invalid grid geometry or placement', part: geometry.brokenAt };
          for (const rows of [child.header ?? [], child.rows]) for (const row of rows) {
            const part = row.cells.find(cell => joinedLists(cell.children));
            if (part) return { message: 'adjacent lists in grid cell', part };
          }
        }
      }
      return null;
    }
    case 'codeBlock':
      work.step(block.value.length);
      if (block.lang !== undefined && !validCodeLanguage(block.lang, work)) return 'invalid code language';
      return block.value.includes('\r') ? 'carriage return in code' : null;
    case 'mathBlock':
      work.step(block.value.length);
      return block.value.includes('\r') ? 'carriage return in math' : null;
    case 'commentBlock':
      work.step(block.value.length);
      return block.value.includes('-->') || block.value.includes('\r') ? 'invalid comment value' : null;
    case 'table':
      if (!block.alignments.length) return 'empty table alignment';
      for (const row of [block.head, ...block.body]) {
        if (row.cells.length !== block.alignments.length) return { message: 'table width mismatch', part: row };
        const part = row.cells.find(cell => writeCell(cell, plan) === null);
        if (part) return { message: 'invalid table cell', part };
      }
      return null;
    case 'imageBlock': case 'audioBlock': case 'videoBlock': case 'embedBlock': case 'downloadBlock': {
      const { target, kind } = resourceFields(block);
      if (block.attrs && (!hasAttrs(block.attrs) || !canonicalAttributes(kind ?? 'image', block.attrs, work))) return 'invalid resource attributes';
      if (!validDestinationValue(target, work) || block.title !== undefined && !validDestinationValue(block.title, work)) return 'invalid resource target or title';
      return writeResource(block, work) === null ? 'invalid resource label or caption' : null;
    }
    default: return 'invalid block type';
  }
}

export function validCodeLanguage(value: string, work: InlineWork): boolean {
  work.step(value.length);
  return value.length > 0 && value !== 'math' && !value.includes('`') &&
    ![...value].some(c => isUnicodeWhitespace(c.codePointAt(0)!));
}
