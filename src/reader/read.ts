/**
 * One reading (spec §1.2): decode the source (§2.1), read its blocks and inlines, postprocess the tree (§1.5), and
 * give the tree with its ranges and warnings beside it (§7.3).
 */

import type { Document, Node, ResourceBudget } from '../ast.ts';
import type { Warning } from '../diagnostics.ts';
import { limitsOf, ResourceExceeded, resourceFailure } from '../shared/resource.ts';
import { decodeSource } from '../source/decode.ts';
import { LineMap, type Range } from '../source/position.ts';
import { utf8ByteLength } from '../source/utf8.ts';
import { BlockParser } from './blocks.ts';
import { syntax } from './extensions.ts';
import { Reading, type Span } from './reading.ts';

/** The ranges of a reading's nodes, beside the tree (§7.3). */
export interface Annotations {
  /** The range of a node of this reading's tree; undefined for any other node. */
  forNode(node: Node): Range | undefined;
}

export interface ReadOk {
  readonly status: 'ok';
  readonly document: Document;
  readonly annotations: Annotations;
  readonly warnings: readonly Warning[];
}

/** A resource limit ran out: the reading gives no tree. */
export interface ReadResource {
  readonly status: 'resource';
  readonly message: string;
}

export type ReadResult = ReadOk | ReadResource;

/**
 * The order of the warnings, the source order of where their spans start; the sort keeps the order of two that start
 * together. Sorting m warnings is work of m·log m beside the reading's linear work (`test/unit/pathological.test.ts`).
 */
export function warningOrder(a: { readonly span: Span }, b: { readonly span: Span }): number {
  return a.span.start - b.span.start;
}

export function read(source: string | Uint8Array, budget: ResourceBudget = {}): ReadResult {
  const limits = limitsOf(budget);
  try {
    const size = typeof source === 'string' ? utf8ByteLength(source) : source.length;
    if (size > limits.maxSourceBytes) {
      throw new ResourceExceeded(`the source of ${size} bytes exceeds maxSourceBytes (${limits.maxSourceBytes})`);
    }
    const decoded = decodeSource(source);
    const reading = new Reading(decoded.text, limits);
    const document = new BlockParser(syntax, reading).parse();
    for (const step of syntax.postprocessing) step(document, reading);

    const lines = new LineMap(decoded.text);
    const ranges = new WeakMap<Node, Range>();
    for (const [node, span] of reading.spans) ranges.set(node, lines.rangeAt(span.start, span.end));
    const found: { code: Warning['code']; message: string; span: Span }[] = decoded.insertedRuns.map((run) => ({
      code: 'encoding/ill-formed',
      message: `Decoding replaced ${run.end - run.start} ill-formed part(s) of the source with U+FFFD.`,
      span: run,
    }));
    for (const warning of reading.warnings) found.push(warning);
    found.sort(warningOrder);
    const warnings: Warning[] = found.map((warning) => ({
      code: warning.code,
      message: warning.message,
      range: lines.rangeAt(warning.span.start, warning.span.end),
    }));
    return { status: 'ok', document, annotations: { forNode: (node) => ranges.get(node) }, warnings };
  } catch (error) {
    return resourceFailure(error);
  }
}
