/**
 * The postprocessing steps of spec §1.5 that belong to shared syntax: step 3 (texts) and step 9 (definitions). Step 1,
 * the e-mail autolinks, comes with the autolink extension (`gfm/autolink.ts`); the other steps belong to Markanto's own
 * constructs.
 */

import type { Document, Inline } from '../ast.ts';
import { normalizeLabel } from './common.ts';
import type { Postprocess } from './extensions.ts';
import type { DefinitionRecord, Reading } from './reading.ts';

/** Every inline list of the document: block contents, and the children and alt texts of inlines. */
export function inlineLists(document: Document): Inline[][] {
  const lists: Inline[][] = [];
  const stack: object[] = [document];
  while (stack.length > 0) {
    const node = stack.pop() as { type: string; children?: object[]; alt?: Inline[]; head?: object; body?: object[] };
    const inlines = node.type === 'image' ? node.alt! : node.children;
    if (
      node.type === 'paragraph' || node.type === 'heading' || node.type === 'tableCell' || node.type === 'emphasis' ||
      node.type === 'strong' || node.type === 'strikethrough' || node.type === 'link' || node.type === 'image'
    ) {
      lists.push(inlines as Inline[]);
    }
    const children = node.type === 'table' ? [node.head!, ...node.body!] : inlines ?? [];
    for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]!);
  }
  return lists;
}

/** Join each run of adjacent texts into one, which spans all of them. */
export function joinAdjacentTexts(nodes: Inline[], reading: Reading): void {
  let write = 0;
  for (const node of nodes) {
    const previous = write > 0 ? nodes[write - 1]! : undefined;
    if (node.type === 'text' && previous?.type === 'text') {
      previous.value += node.value;
      reading.spans.get(previous)!.end = reading.spans.get(node)!.end;
      const segments = reading.textSegments.get(previous)!;
      for (const segment of reading.textSegments.get(node)!) segments.push(segment);
      reading.spans.delete(node);
      reading.textSegments.delete(node);
    } else {
      nodes[write] = node;
      write += 1;
    }
  }
  nodes.length = write;
}

/** Spec §1.5 step 3: remove each empty `text`, and merge adjacent `text` nodes; a merged text spans all of them. */
export const mergeTexts: Postprocess = (document: Document, reading: Reading) => {
  for (const nodes of inlineLists(document)) {
    let write = 0;
    for (const node of nodes) {
      if (node.type === 'text' && node.value === '') {
        reading.spans.delete(node);
        reading.textSegments.delete(node);
      } else {
        nodes[write] = node;
        write += 1;
      }
    }
    nodes.length = write;
    joinAdjacentTexts(nodes, reading);
  }
};

function describe(record: DefinitionRecord): string {
  return record.kind === 'link' ? 'link reference definition' : 'footnote definition';
}

/**
 * Spec §1.5 step 9 and §3.4 rules 2 and 3: a definition that does not bind is a duplicate; a binding one that no
 * reference uses is unused. A reference uses a definition when it stays in the tree: a footnote reference drops the
 * nodes after its label, and a reference among them uses nothing. The range is the definition's label, from `[` to
 * `]`.
 */
export const definitionWarnings: Postprocess = (document: Document, reading: Reading) => {
  const used = new Set<DefinitionRecord>();
  for (const inlines of inlineLists(document)) {
    for (const node of inlines) {
      if ((node.type === 'link' || node.type === 'image') && node.reference !== undefined) {
        used.add(reading.links.get(normalizeLabel(node.reference.label))!.record);
      } else if (node.type === 'footnoteReference') {
        used.add(reading.footnotes.get(normalizeLabel(node.label))!);
      }
    }
  }
  const records = [...reading.definitions].sort((a, b) => a.start - b.start);
  for (const record of records) {
    const binding = record.kind === 'link' ? reading.links.get(record.key)!.record : reading.footnotes.get(record.key)!;
    const prefix = record.kind === 'link' ? 'definition' : 'footnote';
    if (binding !== record) {
      reading.warnings.push({
        code: `${prefix}/duplicate`,
        message: `This ${describe(record)} repeats the key of an earlier one, which binds instead.`,
        span: record.label,
      });
    } else if (!used.has(record)) {
      reading.warnings.push({
        code: `${prefix}/unused`,
        message: `No reference uses this ${describe(record)}.`,
        span: record.label,
      });
    }
  }
};
