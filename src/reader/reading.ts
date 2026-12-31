/**
 * What one reading collects beside the tree: the source span of every node, the definitions with their bindings, and
 * the counts the resource limits bound. Every phase of the reader writes here; `read.ts` turns it into the result.
 */

import type { FootnoteReference, HtmlInline, Node, Paragraph, Text } from '../ast.ts';
import type { WarningCode } from '../diagnostics.ts';
import { type Limits, ResourceExceeded } from '../shared/resource.ts';
import type { ContentMap } from './content-map.ts';

/** A stretch of the decoded text, as [start, end) code-unit offsets. */
export interface Span {
  start: number;
  end: number;
}

/** Where a node stands, and those of its fields that have a range of their own. */
export interface NodeSpan extends Span {
  /** Its destination, without the `<` and `>` around it. A node with a `reference` has none: its definition has it. */
  readonly url: Span | undefined;
  readonly attrs: AttributeSpans | undefined;
}

/** The value of each attribute of a node, without the quotes around it, by the name of the attribute. */
export type AttributeSpans = ReadonlyMap<string, Span>;

/** The attributes that a tag or a brace group gives a node. */
export interface Attributes {
  readonly values: Record<string, string>;
  readonly spans: AttributeSpans;
}

/** Where an inline starts in the content of its block, whose map leads to the source. */
export interface ContentPlace {
  readonly map: ContentMap;
  readonly offset: number;
}

/**
 * A stretch of a `text` value and the source it was read from. A verbatim stretch copies the source character for
 * character from `start` on; any other stretch, such as a decoded entity, stands for the source as a whole.
 */
export interface TextSegment {
  /** Length of this stretch in the value. */
  readonly length: number;
  readonly start: number;
  readonly end: number;
  readonly verbatim: boolean;
  /** The footnote reference without a definition that it is a part of: a node made of it spans all of that (§7.3). */
  readonly reference?: Span;
}

/** A link reference or footnote definition, for binding (spec §3.4) and its warnings. */
export interface DefinitionRecord {
  readonly kind: 'link' | 'footnote';
  /** The normalised label (CommonMark §4.7). */
  readonly key: string;
  /** Where the definition starts: the definition that starts first binds. */
  readonly start: number;
  /** The label from `[` to `]`, the range of the definition's warnings (§7.3). */
  readonly label: Span;
}

export interface LinkTarget {
  readonly destination: string;
  readonly title: string;
}

/** An ID-line block (spec §3.1), which stands in the tree as a paragraph until postprocessing binds it (step 7). */
export interface IdLine {
  /** The identifier of its ID brace, or null when the brace is malformed. */
  readonly identifier: string | null;
  /** The ID brace, the range of its warnings (§7.3). */
  readonly brace: Span;
}

/** A warning of the reading, by source offsets (spec §7.3). */
export interface SpanWarning {
  readonly code: WarningCode;
  readonly message: string;
  readonly span: Span;
}

/**
 * The most cells that a reading adds to the short rows of its tables, or the length of its text when that is more. A
 * cell added costs memory that no character of the source stands for: 12 KB of short rows under a wide header would make
 * millions. An honest table passes, such as a generated one of 50,000 rows that each lack 2 cells.
 */
const MAX_ADDED_CELLS = 100_000;

export class Reading {
  /** The decoded text the reading reads. */
  readonly text: string;
  readonly limits: Limits;
  readonly spans = new Map<Node, NodeSpan>();
  /** The source of each `text` stretch, for the postprocessing that splits a `text` (spec §1.5 step 1). */
  readonly textSegments = new Map<Text, TextSegment[]>();
  /** The source of the text between the brackets of each footnote reference, which stays text without a definition. */
  readonly labelSegments = new Map<FootnoteReference, TextSegment[]>();
  /** The place of each tag that may open a metadata span, for the ranges of its attributes (§5.2). */
  readonly tagPlaces = new Map<HtmlInline, ContentPlace>();
  readonly definitions: DefinitionRecord[] = [];
  /** The binding link reference definition of each key, with its target. */
  readonly links = new Map<string, { readonly record: DefinitionRecord; readonly target: LinkTarget }>();
  /** The binding footnote definition of each key. */
  readonly footnotes = new Map<string, DefinitionRecord>();
  /** The paragraphs that stand for ID-line blocks until postprocessing binds them (§3.1). */
  readonly idLines = new Map<Paragraph, IdLine>();
  /** The ID brace that gave a paragraph its `id` (§3.1), the range of the warning of its attribution (§3.6). */
  readonly paragraphIdBraces = new Map<Paragraph, Span>();
  /** Whether a fenced code block's info string starts with `math`: only then does postprocessing look for math blocks. */
  mathInfo = false;
  /** Whether a paragraph in a block quote starts with `--`: only then does postprocessing look for attributions. */
  creditStart = false;
  /** Whether an angle autolink stands after an open bracket: only then does postprocessing look for links in links. */
  autolinkInBrackets = false;
  /** Whether an HTML tag's name starts with `m`: only then does postprocessing look for metadata spans. */
  metadataTag = false;
  /** Whether a paragraph starts with `![` or `<m`: only then does postprocessing look for image and resource blocks. */
  resourceStart = false;
  readonly warnings: SpanWarning[] = [];
  /** The first place in the source that gives each `id` (§3.1). */
  private readonly idPlaces = new Map<string, Span>();
  private nodes = 0;
  private addedCells = 0;

  constructor(text: string, limits: Limits) {
    this.text = text;
    this.limits = limits;
  }

  /** Count one more node against `maxNodes`. */
  countNode(): void {
    this.nodes += 1;
    if (this.nodes > this.limits.maxNodes) {
      throw new ResourceExceeded(`the reading makes more nodes than maxNodes (${this.limits.maxNodes})`);
    }
  }

  /** Count the cells that a short table row lacks, before it is filled, over all tables of the reading. */
  countAddedCells(count: number): void {
    this.addedCells += count;
    const limit = Math.max(MAX_ADDED_CELLS, this.text.length);
    if (this.addedCells > limit) {
      throw new ResourceExceeded(`the short rows of the tables lack more cells than the reading adds (${limit})`);
    }
  }

  /**
   * Note that `place`, an ID brace or the `#` field of a brace group, gives a block the `id` `identifier`. Of two that
   * give the same one, the later in the source warns (§3.1 steps 18 and 19), in whatever order the reader finds them.
   */
  noteId(identifier: string, place: Span): void {
    const known = this.idPlaces.get(identifier);
    const isFirst = known === undefined || place.start < known.start;
    if (isFirst) this.idPlaces.set(identifier, place);
    if (known === undefined) return;
    this.warnings.push({
      code: 'block-id/duplicate',
      message: `The id \`${identifier}\` stands earlier in the source too, so a link to it reaches only one block.`,
      span: isFirst ? known : place,
    });
  }

  setSpan(node: Node, start: number, end: number, url?: Span, attrs?: AttributeSpans): void {
    this.spans.set(node, { start, end, url, attrs });
  }

  /** Record a definition, and make it the binding one of its key if it starts before the one found so far. */
  define(record: DefinitionRecord, target?: LinkTarget): void {
    this.definitions.push(record);
    if (record.kind === 'footnote') {
      const known = this.footnotes.get(record.key);
      if (known === undefined || record.start < known.start) this.footnotes.set(record.key, record);
    } else {
      const known = this.links.get(record.key);
      if (known === undefined || record.start < known.record.start) this.links.set(record.key, { record, target: target! });
    }
  }
}
