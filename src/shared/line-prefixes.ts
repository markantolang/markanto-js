import type { DocumentBlock, Inline, List, ListItem } from '../ast.ts';
import { ResourceExceeded } from './resource.ts';

export function itemMarker(list: List, item: ListItem, number: number): string {
  const marker = list.kind === 'unordered' ? '- ' : list.kind === 'definition' ? ': ' : `${number}. `;
  return marker + (item.task === undefined ? '' : item.task === 'open' ? '[ ] ' : '[x] ');
}

export function tightSublist(item: ListItem): boolean {
  return item.children.length === 2 && item.children[1]?.type === 'list';
}

function checkPrefixUnits(units: number, limit: number): void {
  if (units > limit) throw new ResourceExceeded('document line prefix budget exceeded');
}

/** Measure the prefixes of the canonical lines, including separators absent in
 * normal input. A blank list line loses its indent, while a blank quote line
 * retains its final '>'. No prefix string or expanded literal is allocated. */
export function prefixUnits(root: DocumentBlock, limit: number): number {
  const stack = [{ block: root, full: 0, blank: 0 }];
  let units = 0;
  while (stack.length) {
    const { block, full, blank } = stack.pop()!;
    switch (block.type) {
      case 'container':
        for (const child of block.children) {
          if (child.type !== 'grid') stack.push({ block: child, full, blank });
          else {
            for (const rows of [child.header ?? [], child.rows]) for (const row of rows) {
              for (const cell of row.cells) for (const inner of cell.children) stack.push({ block: inner, full, blank });
            }
          }
        }
        break;
      case 'quoteRegion': {
        let previous = 0;
        for (const entry of block.children) {
          if (!Number.isInteger(entry.level) || entry.level < 1) continue; // the writer rejects this level
          const width = full + 2 * entry.level;
          checkPrefixUnits(width, limit);
          if (entry.level === previous) units += width - 1;
          stack.push({ block: entry.block, full: width, blank: width - 1 });
          previous = entry.level;
        }
        if (block.attribution) units += full;
        break;
      }
      case 'list': {
        let number = block.start ?? 1;
        for (const [index, item] of block.items.entries()) {
          if (index) number = item.value ?? number + 1;
          // The first paragraph line takes the marker in place of its two spaces.
          units += itemMarker(block, item, number).length - 2;
          if (!tightSublist(item)) units += Math.max(0, item.children.length - 1) * blank;
          for (const child of item.children) stack.push({ block: child, full: full + 2, blank });
        }
        break;
      }
      case 'codeBlock': case 'mathBlock': case 'commentBlock': {
        if (!full) break;
        const comment = block.type === 'commentBlock';
        if (!comment) units += 2 * full; // fences
        const value = block.value;
        if (comment || value.length) {
          let start = 0;
          for (let i = 0; i <= value.length; i++) {
            if (i !== value.length && value.charCodeAt(i) !== 10) continue;
            const hasText = i > start || comment && (start === 0 || i === value.length);
            units += hasText ? full : blank;
            start = i + 1;
          }
        }
        break;
      }
      case 'table': units += (2 + block.body.length) * full; break;
      case 'paragraph':
        if (full) units += full * (1 + inlineBreaks(block.children));
        break;
      default:
        units += full;
        if ('caption' in block && block.caption) units += full;
        break;
    }
    if ('id' in block && block.id !== undefined && block.type !== 'heading' && block.type !== 'horizontalRule') units += full;
    checkPrefixUnits(units, limit);
  }
  return units;
}

function inlineBreaks(nodes: readonly Inline[]): number {
  const stack: (readonly Inline[])[] = [nodes];
  let breaks = 0;
  while (stack.length) for (const node of stack.pop()!) {
    if (node.type === 'softBreak' || node.type === 'hardBreak') breaks++;
    else if ('children' in node) stack.push(node.children);
    else if (node.type === 'inlineImage') stack.push(node.alt);
  }
  return breaks;
}
