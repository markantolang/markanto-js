import type { AudioBlock, DownloadBlock, EmbedBlock, Heading, ImageBlock, TableRow, VideoBlock } from '../ast.ts';
import { cellAlignment } from '../parser/tables.ts';
import { hasAttrs, isBlockOnlyKind } from '../parser/resources.ts';
import type { InlineWork } from '../parser/inline/work.ts';
import { inlinePieces, type InlinePlanner } from './inline.ts';
import type { Piece } from './pieces.ts';
import { sweepPieces } from './sweep.ts';
import { formatDestination, formatMOpen, formatTitle, validOptionalTitle } from './values.ts';

export function writeHeading(block: Heading, work: InlineWork): string | null {
  if (!Number.isInteger(block.level) || block.level < 1 || block.level > 6) return null;
  const pieces = inlinePieces(block.children, work, { edges: true });
  if (!pieces?.length) return null;
  pieces.unshift({ kind: 'boundary', value: '#'.repeat(block.level) + ' ' });
  if (block.id !== undefined) pieces.push({ kind: 'boundary', value: ` {#${block.id}}` });
  return sweepPieces(pieces, false, work, { heading: { hasId: block.id !== undefined } });
}

export function writeRow(row: TableRow, plan: InlinePlanner, work: InlineWork, couldConfirmHeader = false): string | null {
  let separator = couldConfirmHeader;
  const cells: string[] = [];
  for (const cell of row.cells) {
    const value = cell.children.length ? plan(cell.children, { table: true, edges: true }) : '';
    if (value === null) return null;
    if (separator && cellAlignment(value, 0, value.length, work) === null) separator = false;
    cells.push(value);
  }
  if (separator) cells[0] = '\\' + cells[0];
  return '| ' + cells.join(' | ') + ' |';
}

type ResourceBlock = ImageBlock | VideoBlock | AudioBlock | EmbedBlock | DownloadBlock;

const resourceKinds = { imageBlock: null, audioBlock: 'audio', videoBlock: 'video', embedBlock: 'embed', downloadBlock: 'download' } as const;

export function resourceFields(block: ResourceBlock) {
  const target = block.type === 'embedBlock' ? block.target : block.type === 'downloadBlock' ? block.href : block.src;
  return { target, kind: resourceKinds[block.type] };
}

export function writeResource(block: ResourceBlock, work: InlineWork): string | null {
  const isImage = block.type === 'imageBlock';
  const labelNodes = isImage ? block.alt : block.label;
  const label = inlinePieces(labelNodes, work, { label: true });
  if (label === null || !validOptionalTitle(block.title, work)) return null;
  const { target, kind } = resourceFields(block);
  const destination = formatDestination(target, false, work);
  if (destination === null) return null;
  const pieces: Piece[] = [{ kind: 'enter', value: isImage ? '![' : '[' }, ...label,
    { kind: 'leave', value: '](' + destination + formatTitle(block.title, false, work) + ')' }];
  const attrs = block.attrs ?? {};
  const wrapped = kind !== null || hasAttrs(attrs);
  // A block-only primary before a caption ends at its hard break. The caption
  // reader strips its carrier and any final wrapper closer before reading inlines.
  const balance = wrapped && (block.caption === undefined || !isBlockOnlyKind(kind));
  if (wrapped) {
    const opener = formatMOpen(kind, attrs, kind ?? 'image', work);
    if (opener === null) return null;
    pieces.unshift({ kind: 'boundary', value: opener, ...(balance && { wrapper: 'start' }) });
  }
  if (block.caption !== undefined) {
    const caption = inlinePieces(block.caption, work);
    if (!caption?.length) return null;
    pieces.push({ kind: 'boundary', value: '\\\n*', ...(balance && { wrapper: 'caption' }) });
    for (const piece of caption) pieces.push(piece);
    pieces.push({ kind: 'boundary', value: wrapped ? '*</m>' : '*' });
  } else if (wrapped) pieces.push({ kind: 'boundary', value: '</m>', wrapper: 'end' });
  const result = sweepPieces(pieces, false, work);
  return result && result + (block.id === undefined ? '' : `\n{#${block.id}}`);
}
