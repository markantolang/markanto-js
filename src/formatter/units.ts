import type { AudioBlock, DownloadBlock, EmbedBlock, Heading, ImageBlock, TableCell, TableRow, VideoBlock } from '../ast.ts';
import { splitSameLineId } from '../parser/block-id.ts';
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
  const last = pieces[pieces.length - 1]!;
  pieces.unshift({ kind: 'boundary', value: '#'.repeat(block.level) + ' ' });
  if (block.id !== undefined) pieces.push({ kind: 'boundary', value: ` {#${block.id}}` });
  const written = sweepPieces(pieces, false, work, { heading: { hasId: block.id !== undefined } });
  if (written === null || block.id !== undefined || last.kind !== 'text' || !last.value.endsWith('}')) return written;
  // The sweep escapes a ` {#` of Text before a final `}`. One that stands in code or in a title cannot be escaped,
  // and the reader would still take what follows it for an ID (§5.1). A backslash does not keep the `}` out of
  // that, so the `}` is written as a character reference (§10.8.1), and then no ` {#` needs an escape.
  const suffix = splitSameLineId(written, 0, written.length, work);
  if (suffix.id === undefined && suffix.error === undefined) return written;
  return sweepPieces(pieces, false, work, { heading: { hasId: false }, finalReference: true });
}

export function writeCell(cell: TableCell, plan: InlinePlanner): string | null {
  return cell.children.length ? plan(cell.children, { table: true, edges: true }) : '';
}

export function writeRow(row: TableRow, plan: InlinePlanner): string | null {
  const cells: string[] = [];
  for (const cell of row.cells) {
    const value = writeCell(cell, plan);
    if (value === null) return null;
    cells.push(value);
  }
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
