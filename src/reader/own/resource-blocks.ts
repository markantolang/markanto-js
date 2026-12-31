// Image blocks (spec §5.1) and resource blocks (§5.3).
//
// A paragraph that holds an image alone, or an image and a caption, becomes an `imageBlock`, also when a metadata span
// around them gives it attributes. A paragraph that holds a metadata span with a kind alone becomes the block of that
// kind. Any other paragraph stays, one that holds a span around text among them, and none warns.

import type { ImageBlock, Inline, Paragraph, ResourceBlock } from '../../ast.ts';
import type { ParagraphFinalisation, Postprocess } from '../extensions.ts';
import { blockLists } from '../walk.ts';
import type { SpanOfAnyKind } from './metadata-spans.ts';

/**
 * The nodes of `nodes` from `start` on as one node and the caption of the caption tail after it, a line break and an
 * emphasis, if one follows; null when they are anything else.
 */
export function captionedNode(nodes: readonly Inline[], start: number): { node: Inline; caption?: Inline[] } | null {
  const node = nodes[start];
  if (node === undefined) return null;
  const count = nodes.length - start;
  if (count === 1) return { node };
  const lineBreak = nodes[start + 1]!;
  const emphasis = nodes[start + 2];
  if (count !== 3 || (lineBreak.type !== 'softBreak' && lineBreak.type !== 'hardBreak')) return null;
  return emphasis!.type === 'emphasis' ? { node, caption: emphasis!.children } : null;
}

/** The metadata span that a paragraph holds alone, or undefined. */
function onlySpanOf({ children }: Paragraph): SpanOfAnyKind | undefined {
  const only = children.length === 1 ? children[0]! : undefined;
  return only?.type === 'metadataSpan' ? only : undefined;
}

/** The block that replaces a paragraph (§5.1 steps 1 to 4, §5.3 steps 1 to 3), or null when the paragraph stays. */
function blockOf(paragraph: Paragraph): ImageBlock | ResourceBlock | null {
  const span = onlySpanOf(paragraph);
  const content = captionedNode(span?.children ?? paragraph.children, 0);
  if (content === null) return null;
  const { node, caption } = content;
  if (node.type !== 'image' && node.type !== 'link') return null;
  const target = {
    url: node.url,
    ...(node.title === undefined ? {} : { title: node.title }),
    ...(node.reference === undefined ? {} : { reference: node.reference }),
    ...(span?.attrs === undefined ? {} : { attrs: span.attrs }),
    ...(paragraph.id === undefined ? {} : { id: paragraph.id }),
  };
  const withCaption = caption === undefined ? {} : { caption };
  // A span with a kind holds a link, or its pair would not have fit (§5.2 step 2.4).
  if (node.type === 'image') return { type: 'imageBlock', ...target, alt: node.alt, ...withCaption };
  return span?.kind === undefined ? null
    : { type: `${span.kind}Block`, ...target, label: node.children, ...withCaption };
}

/**
 * Note a paragraph that starts with an image or a metadata span once its link reference definitions, its task list item
 * marker and its block ID are taken, so that `resourceBlocks` walks the tree only when a paragraph may become a block.
 */
export const noteResourceStart: ParagraphFinalisation = (parser, { content, contentStart }) => {
  if (content.startsWith('![', contentStart) || content.startsWith('<m', contentStart)) {
    parser.reading.resourceStart = true;
  }
  return [];
};

/** Spec §1.5 step 6: replace each paragraph that holds an image or a resource alone by its block. */
export const resourceBlocks: Postprocess = (document, reading) => {
  if (!reading.resourceStart) return;
  for (const blocks of blockLists(document)) {
    for (const [index, paragraph] of blocks.entries()) {
      if (paragraph.type !== 'paragraph') continue;
      const block = blockOf(paragraph);
      if (block === null) continue;
      reading.countNode();
      const { children } = paragraph;
      const inSpan = onlySpanOf(paragraph)?.children;
      reading.spans.set(block, reading.spans.get(paragraph)!);
      // The image or link has the destination, and the span around it, if there is one, the attributes.
      const url = reading.urlSpans.get((inSpan ?? children)[0]!);
      const attributes = reading.attributeSpans.get(children[0]!);
      if (url !== undefined) reading.urlSpans.set(block, url);
      if (attributes !== undefined) reading.attributeSpans.set(block, attributes);
      // The paragraph goes, and with it the span, the image or link, and the line break and emphasis of a caption.
      for (const node of [paragraph, ...children, ...(inSpan ?? [])]) {
        reading.spans.delete(node);
        reading.urlSpans.delete(node);
        reading.attributeSpans.delete(node);
      }
      blocks[index] = block;
    }
  }
};
