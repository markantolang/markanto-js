/**
 * One reading (spec §1.2): decode the source (§2.1), read its blocks and inlines, postprocess the tree (§1.5), and
 * give the tree with its ranges and warnings beside it (§7.3).
 */

import type { Document, Node, ResourceBudget } from '../ast.ts';
import type { Warning } from '../diagnostics.ts';
import { limitsOf, ResourceExceeded, resourceFailure } from '../shared/resource.ts';
import { type DecodedSource, decodeSource } from '../source/decode.ts';
import { LineMap, type Range } from '../source/position.ts';
import { utf8ByteLength } from '../source/utf8.ts';
import { BlockParser } from './blocks.ts';
import { syntax } from './extensions.ts';
import { Reading, type Span } from './reading.ts';

/** The ranges of a reading's nodes and of parts of them, beside the tree (§7.3); none for a node of another tree. */
export interface Annotations {
  /** The range of a node of this reading's tree; undefined for any other node. */
  forNode(node: Node): Range | undefined;
  /**
   * The range of the destination of `node`, as the source writes it, without the `<` and `>` around it. Undefined for a
   * node without a `url`, for one with a `reference`, whose destination stands at its definition, and for an e-mail
   * address in a footnote reference without a definition.
   */
  forUrl(node: Node): Range | undefined;
  /**
   * The range of the value of the attribute `name` in the `attrs` of `node`, as the source writes it, without the quotes
   * around it. Undefined for any other name.
   */
  forAttribute(node: Node, name: string): Range | undefined;
}

export interface ReadOk {
  readonly status: 'ok';
  readonly document: Document;
  readonly annotations: Annotations;
  readonly warnings: readonly Warning[];
  /**
   * The canonical text of the source, which `format` gives for the document. Only strict mode gives it, and not for a
   * document that has no writing (`writing/differs`).
   */
  readonly canonical?: string;
}

/** A resource limit ran out, one of the budget or the one on added table cells: the reading gives no tree. */
export interface ReadResource {
  readonly status: 'resource';
  readonly message: string;
}

export type ReadResult = ReadOk | ReadResource;

/** A reading with the decoded source and the map of its lines, which strict mode compares with the canonical text. */
export interface SourceReading {
  readonly status: 'ok';
  readonly reading: ReadOk;
  readonly decoded: DecodedSource;
  readonly lines: LineMap;
}

/**
 * The order of the warnings, the source order of where their spans start; the sort keeps the order of two that start
 * together. Sorting m warnings is work of m·log m beside the reading's linear work (`test/unit/pathological.test.ts`).
 */
export function warningOrder(a: { readonly span: Span }, b: { readonly span: Span }): number {
  return a.span.start - b.span.start;
}

export function read(source: string | Uint8Array, budget: ResourceBudget = {}): ReadResult {
  const result = readSource(source, budget);
  return result.status === 'ok' ? result.reading : result;
}

export function readSource(source: string | Uint8Array, budget: ResourceBudget): SourceReading | ReadResource {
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

    // Of a string, the byte order mark that the text leaves out counts in the offsets of its positions.
    const lines = new LineMap(decoded.text, typeof source === 'string' && decoded.hasByteOrderMark ? 1 : 0);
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
    const { spans, urlSpans, attributeSpans } = reading;
    const rangeOf = (span: Span | undefined) => span && lines.rangeAt(span.start, span.end);
    const annotations: Annotations = {
      forNode: (node) => rangeOf(spans.get(node)),
      forUrl: (node) => rangeOf(urlSpans.get(node)),
      forAttribute: (node, name) => rangeOf(attributeSpans.get(node)?.get(name)),
    };
    return { status: 'ok', reading: { status: 'ok', document, annotations, warnings }, decoded, lines };
  } catch (error) {
    return resourceFailure(error);
  }
}
