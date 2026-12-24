/**
 * The extension points of the reader, named in one place (AGENTS.md, "Architecture").
 *
 * The block parser (`blocks.ts`) and the inline parser (`inlines.ts`) are ports of commonmark.js; everything beyond
 * CommonMark attaches here. The GFM extensions of `gfm/` follow cmark-gfm 0.29.0.gfm.14, but for task list items,
 * which follow spec §1.1, item 3. Markanto's own blocks, inlines and resources of spec chapters 3 to 5, in `own/`,
 * attach at the same points.
 *
 * 1. **Block start:** a function tried at the start of a line, in the order of `blockStarts`, and the behaviour of the
 *    block it opens (`blockTypes`).
 * 2. **Paragraph finalisation:** a function run on each paragraph once the block phase has closed every block, in the
 *    order of `paragraphFinalisations`. It may take blocks, or a task list item marker, from the start of the
 *    paragraph's content, or a block ID from its end, or put another block in the place of the paragraph.
 * 3. **Inline special characters:** a character that ends a run of text, and the inline it may start.
 * 4. **Delimiter runs:** the flanking that decides which run can open and close, and what a matched opener and closer
 *    of a delimiter character make.
 * 5. **Postprocessing:** the steps of spec §1.5, in order, after cmark-gfm's footnote pass, which ends the reading of
 *    inlines (§3.4). The steps for a construct that few sources hold return at once without a cue of the reading
 *    (`reading.ts`), which says that the construct may stand in the source, not that it does.
 *
 * Footnotes need a sixth point that cmark-gfm builds into its inline parser: **brackets** that form no link, and the
 * `![^` that opens no image.
 */

import type { Document } from '../ast.ts';
import type { BlockNode, BlockParser, BlockType } from './blocks.ts';
import type { Bracket, Delimiter, InlineParser } from './inlines.ts';
import type { Reading } from './reading.ts';
import {
  atxHeadingStart,
  blockQuoteStart,
  coreBlockTypes,
  fencedCodeStart,
  htmlBlockStart,
  indentedCodeStart,
  leafBlock,
  linkReferenceDefinitions,
  listItemStart,
  setextHeadingStart,
  thematicBreakStart,
} from './blocks.ts';
import { emailAutolinks, urlCharacter, wwwCharacter } from './gfm/autolink.ts';
import {
  footnoteBrackets,
  footnoteDefinitionBlock,
  footnoteDefinitionStart,
  unresolvedFootnoteReferences,
} from './gfm/footnotes.ts';
import { strikethroughCharacter, wrapperDelimiters } from './gfm/strikethrough.ts';
import { tableBlock, tableStart } from './gfm/table.ts';
import { taskListItemMarker } from './gfm/tasklist.ts';
import { alertMarker } from './own/alerts.ts';
import { attributions, noteCreditStart } from './own/attribution.ts';
import { bindBlockIdLines, blockIdLineStart, headingBlock, idLineBlock, paragraphBlockId } from './own/block-id.ts';
import {
  definitionDetailsBlock,
  definitionItemBlock,
  definitionListBlock,
  definitionMarkerStart,
} from './own/definition-lists.ts';
import { colonFenceStart, fencedContainerBlock } from './own/fenced-containers.ts';
import { cjkFriendlyFlanking } from './own/flanking.ts';
import { highlightCharacter, insertionCharacter } from './own/highlight-insertion.ts';
import { inlineMathCharacter } from './own/inline-math.ts';
import { linedContainerBlock, underscoreFenceStart } from './own/lined-containers.ts';
import { linksInLinks } from './own/links-in-links.ts';
import { dollarParagraph, mathBlocks } from './own/math-blocks.ts';
import { metadataSpans } from './own/metadata-spans.ts';
import { noteResourceStart, resourceBlocks } from './own/resource-blocks.ts';
import { superscriptCharacter } from './own/superscript-subscript.ts';
import { definitionWarnings, mergeTexts } from './postprocess.ts';

/** 0: no match; 1: matched a container, keep going; 2: matched a leaf or used the line, no more block starts. */
export type BlockStartResult = 0 | 1 | 2;

export type BlockStart = (parser: BlockParser, container: BlockNode) => BlockStartResult;

export interface BlockBehaviour {
  /**
   * Whether the block continues on the current line: 0 matched, 1 not matched, 2 the line is done (a closing code
   * fence). Null for a block that continues on every line, until it closes otherwise.
   */
  readonly continue: ((parser: BlockParser, block: BlockNode) => BlockStartResult) | null;
  /** Run when the block closes. */
  readonly finalize: (parser: BlockParser, block: BlockNode) => void;
  /** A leaf that takes the text of its lines. */
  readonly acceptsLines: boolean;
}

/** Returns the blocks to place before the paragraph; the paragraph goes when its remaining content is blank. */
export type ParagraphFinalisation = (parser: BlockParser, paragraph: BlockNode) => BlockNode[];

export interface InlineSpecialCharacter {
  readonly character: string;
  /** Read at the parser's position; false when nothing starts there, and the character becomes text. */
  readonly parse: (parser: InlineParser) => boolean;
}

/** Where a delimiter run stands: whether it is left- and right-flanking, and what the rules of `_` ask beside that. */
export interface Flanking {
  readonly left: boolean;
  readonly right: boolean;
  readonly beforeIsPunctuation: boolean;
  readonly afterIsPunctuation: boolean;
  /** Whether the run pairs only within its word, as a run of `=` or `+` inside a word does (spec §4.2). */
  readonly wordBound: boolean;
}

/** The flanking of the run [start, end) of `subject`. */
export type FlankingRule = (subject: string, start: number, end: number) => Flanking;

export interface DelimiterProcessor {
  readonly character: string;
  /** Called with a matching opener and closer; returns the next closer to look at. */
  readonly insert: (parser: InlineParser, opener: Delimiter, closer: Delimiter) => Delimiter | null;
}

export interface BracketHooks {
  /** Whether `![` at `bracket` (the position of the `[`) opens no image. */
  readonly refusesImage: (subject: string, bracket: number) => boolean;
  /**
   * Called when the `]` at `close` matches `opener` but forms no link or image. Returns true when it read the
   * bracket text, leaving the parser after the `]`.
   */
  readonly unmatched: (parser: InlineParser, opener: Bracket, close: number) => boolean;
}

export type Postprocess = (document: Document, reading: Reading) => void;

export interface InlineSyntax {
  readonly specialCharacters: readonly InlineSpecialCharacter[];
  /** The flanking of the runs of `*`, `_` and `~~`. */
  readonly flanking: FlankingRule;
  readonly delimiterProcessors: readonly DelimiterProcessor[];
  readonly brackets: BracketHooks;
}

export interface Syntax extends InlineSyntax {
  readonly blockStarts: readonly BlockStart[];
  readonly blockTypes: Readonly<Record<BlockType, BlockBehaviour>>;
  readonly paragraphFinalisations: readonly ParagraphFinalisation[];
  readonly postprocessing: readonly Postprocess[];
}

/**
 * What attaches at each point: CommonMark (`blocks.ts`, `inlines.ts`), the GFM extensions, and Markanto's own
 * constructs of spec chapters 3 to 5.
 */
export const syntax: Syntax = {
  // cmark-gfm's order (`blocks.c:1118`): the footnote definition before the list item, the extensions after the
  // blocks of CommonMark. No own block start reads a line that another start before the table reads: the colon fence
  // (§3.2) needs `:::`, the definition marker (§3.5) `:` and a space, a tab or the line's end, the block-ID line
  // (§3.1) `{#`. Their place counts in two cases:
  // - the underscore fence (§3.3) comes right before the thematic break, which reads `___` when the fence opens and
  //   closes nothing (step 4);
  // - the colon fence, the definition marker and the block-ID line come before the table, whose body rows are the
  //   lines where no other block starts (`table.c:428`): a block-ID line after a table binds to it and is no row
  //   (`block-id.table`). A definition marker after a table finds no paragraph and reads as in the baseline, as a row.
  blockStarts: [
    blockQuoteStart,
    atxHeadingStart,
    fencedCodeStart,
    htmlBlockStart,
    setextHeadingStart,
    underscoreFenceStart,
    thematicBreakStart,
    footnoteDefinitionStart,
    listItemStart,
    indentedCodeStart,
    colonFenceStart,
    definitionMarkerStart,
    blockIdLineStart,
    tableStart,
  ],
  blockTypes: {
    ...coreBlockTypes,
    // A heading reads its block ID when it is finalised (§3.1).
    heading: headingBlock,
    table: tableBlock,
    // A table makes its rows and cells closed.
    tableRow: leafBlock,
    tableCell: leafBlock,
    footnoteDefinition: footnoteDefinitionBlock,
    idLine: idLineBlock,
    fencedContainer: fencedContainerBlock,
    linedContainer: linedContainerBlock,
    // An alert is made of a closed block quote.
    alert: leafBlock,
    definitionList: definitionListBlock,
    definitionItem: definitionItemBlock,
    definitionDetails: definitionDetailsBlock,
  },
  // An alert marker is a line of its own, which a definition may follow (§3.8).
  // A task list item marker is read once the definitions are taken (spec §1.1, item 3), and a block ID once they are
  // removed (§3.1): from the paragraph that remains after the marker, whose inline content the marker is not part of.
  // A paragraph that is a formula between two `$$` becomes a math block with the ID it then has (§3.7).
  // The two cues for postprocessing look at the start of what remains.
  paragraphFinalisations: [
    alertMarker,
    linkReferenceDefinitions,
    taskListItemMarker,
    paragraphBlockId,
    dollarParagraph,
    noteCreditStart,
    noteResourceStart,
  ],
  // Each character has one reader, so that their order decides nothing. A run of 1 `~` goes on to the subscript (§4.1).
  specialCharacters: [
    strikethroughCharacter,
    highlightCharacter,
    insertionCharacter,
    superscriptCharacter,
    inlineMathCharacter,
    wwwCharacter,
    urlCharacter,
  ],
  flanking: cjkFriendlyFlanking,
  // `*`, `_` and these pair in one pass, in source order (CommonMark §6.3).
  delimiterProcessors: [
    wrapperDelimiters('~', 'strikethrough'),
    wrapperDelimiters('=', 'mark'),
    wrapperDelimiters('+', 'insert'),
  ],
  brackets: footnoteBrackets,
  // The nine steps of §1.5, in its order. Four of them depend on another:
  // - 2 before 3: the text that a link in a link leaves stands beside the texts around it.
  // - 3 before 4 and 6, which count the nodes of a paragraph: `![a](b)  ` before a line ending leaves an empty text.
  // - 4 before 6: a paragraph that holds a metadata span alone may become the block of the span (§5.3).
  // - 7 before 8: a credit paragraph with an id stays when its block quote has one too (§3.6 step 4), which a block-ID
  //   line after the quote gives (`attribution.credit-id-duplicate`).
  postprocessing: [
    unresolvedFootnoteReferences,
    emailAutolinks,
    linksInLinks,
    mergeTexts,
    metadataSpans,
    mathBlocks,
    resourceBlocks,
    bindBlockIdLines,
    attributions,
    definitionWarnings,
  ],
};
