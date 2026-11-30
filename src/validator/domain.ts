import { MAX_ORDERED_LIST_NUMBER, MIN_ORDERED_LIST_NUMBER } from '../ast.ts';
import type { Block, DocumentBlock, Grid, List } from '../ast.ts';
import type { InlineWork } from '../parser/inline/work.ts';
import { blockResourceLine } from '../parser/paragraph.ts';
import type { ContainerContext } from '../parser/blocks.ts';
import { guardHeading, paragraphLines } from '../formatter/lines.ts';
import type { InlinePlanner } from '../formatter/inline.ts';
import { isIdentifier } from '../parser/block-id.ts';
import { isLinedHeaderIntroducer } from '../parser/line-start.ts';
import { containerHeader, isValidTypeString, normalizeType } from '../parser/containers.ts';
import { collectFootnoteReferences } from '../parser/footnotes.ts';
import { isUnicodeWhitespace } from '../parser/inline/unicode.ts';
import { taskLabel } from '../parser/lists.ts';
import { canonicalAttributes, hasAttrs, validDestinationValue } from '../parser/resources.ts';
import { gridGeometry } from './grid.ts';

export function joinedLists(blocks: readonly (DocumentBlock | Grid)[]): boolean {
  return blocks.some((right, i) => {
    const left = blocks[i - 1];
    return left?.type === 'list' && left.id === undefined && right.type === 'list' && left.kind === right.kind;
  });
}

function validList(list: List): boolean {
  if (!list.items.length || list.start === 1 || list.kind !== 'ordered' && list.start !== undefined) return false;
  let visible = list.start ?? 1;
  for (let i = 0; i < list.items.length; i += 1) {
    const item = list.items[i]!;
    if (item.children[0]?.type !== 'paragraph' || joinedLists(item.children)) return false;
    if (item.task && list.kind === 'definition') return false;
    if (item.value !== undefined && (!i || list.kind !== 'ordered' || item.value === visible)) return false;
    visible = item.value ?? visible;
    if (!Number.isInteger(visible) || visible < MIN_ORDERED_LIST_NUMBER || visible > MAX_ORDERED_LIST_NUMBER) return false;
    visible += 1;
    if (item.task === undefined && list.kind !== 'definition' && taskLabel(item.children[0].children[0])) return false;
  }
  return true;
}

export function blockProblem(block: Block, placement: ContainerContext, plan: InlinePlanner | undefined, work: InlineWork): string | null {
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
      break;
    }
    case 'heading':
      if (placement === 'list-item' || !Number.isInteger(block.level) || block.level < 1 || block.level > 6) return 'invalid heading level or placement';
      break;
    case 'horizontalRule': return placement === 'list-item' ? 'thematic break in list item' : null;
    case 'footnoteDefinition':
      if (!isIdentifier(block.identifier) || collectFootnoteReferences(block.children, work).length) return 'invalid footnote definition';
      break;
    case 'list': return validList(block) ? null : 'invalid list item, number or boundary';
    case 'quoteRegion': {
      if (placement === 'quote' || block.children[0]?.level !== 1) return 'invalid quote region';
      let level = 0;
      for (let i = 0; i < block.children.length; i += 1) {
        const entry = block.children[i]!;
        if (!Number.isInteger(entry.level) || entry.level < 1 || entry.level > level + 1) return 'invalid quote level';
        if (i > 0 && entry.level === level && joinedLists([block.children[i - 1]!.block, entry.block])) return 'adjacent lists in quote';
        level = entry.level;
      }
      if (plan && block.attribution && !plan(block.attribution)) return 'invalid quote attribution';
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
          if (block.form !== 'fenced' || block.children.length !== 1 || plan && gridGeometry(child) === null) return 'invalid grid geometry or placement';
          for (const rows of [child.header ?? [], child.rows]) for (const row of rows) {
            if (row.cells.some(cell => joinedLists(cell.children))) return 'adjacent lists in grid cell';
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
        if (row.cells.length !== block.alignments.length) return 'table width mismatch';
        for (const cell of row.cells) {
          if (plan && cell.children.length && !plan(cell.children, { table: true, edges: true })) return 'invalid table cell';
        }
      }
      return null;
    case 'imageBlock': case 'audioBlock': case 'videoBlock': case 'embedBlock': case 'downloadBlock': {
      const label = block.type === 'imageBlock' ? block.alt : block.label;
      const target = block.type === 'embedBlock' ? block.target : block.type === 'downloadBlock' ? block.href : block.src;
      const kind = block.type === 'imageBlock' ? 'image' : block.type === 'audioBlock' ? 'audio' :
        block.type === 'videoBlock' ? 'video' : block.type === 'embedBlock' ? 'embed' : 'download';
      if (block.attrs && (!hasAttrs(block.attrs) || !canonicalAttributes(kind, block.attrs, work))) return 'invalid resource attributes';
      if (!validDestinationValue(target, work) || block.title !== undefined && !validDestinationValue(block.title, work)) return 'invalid resource target or title';
      if (plan && (label.length && !plan(label, { label: true }) || block.caption && !plan(block.caption))) return 'invalid resource label or caption';
      return null;
    }
    default: return 'invalid block type';
  }
  if (!plan) return null;
  const surface = plan(block.children, { breaks: block.type === 'paragraph', edges: block.type !== 'footnoteDefinition' });
  if (surface === null) return 'invalid inline sequence';
  if (block.type === 'paragraph' && paragraphLines(surface, { placement }, work) === null) return 'unrepresentable paragraph line';
  if (block.type === 'heading' && guardHeading(surface, work) === null) return 'unrepresentable heading';
  return null;
}

export function validCodeLanguage(value: string, work: InlineWork): boolean {
  work.step(value.length);
  return value.length > 0 && value !== 'math' && !value.includes('`') &&
    ![...value].some(c => isUnicodeWhitespace(c.codePointAt(0)!));
}
