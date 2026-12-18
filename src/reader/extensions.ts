/**
 * The extension points of the reader, named in one place (AGENTS.md, "Architecture").
 *
 * The block parser (`blocks.ts`) and the inline parser (`inlines.ts`) are ports of commonmark.js; everything beyond
 * CommonMark attaches here. The GFM extensions of `gfm/` follow cmark-gfm 0.29.0.gfm.14, but for task list items,
 * which follow spec §1.1, item 3. Markanto's own blocks of spec chapter 3, in `own/`, attach at the same points; its
 * own inlines and resources of chapters 4 and 5 in a later build.
 *
 * 1. **Block start:** a function tried at the start of a line, in the order of `blockStarts`, and the behaviour of the
 *    block it opens (`blockTypes`).
 * 2. **Paragraph finalisation:** a function run on each paragraph once the block phase has closed every block, in the
 *    order of `paragraphFinalisations`. It may take blocks, or a task list item marker, from the start of the
 *    paragraph's content, or a block ID from its end.
 * 3. **Inline special characters:** a character that ends a run of text, and the inline it may start.
 * 4. **Delimiter processing:** what a matched opener and closer of a delimiter character make.
 * 5. **Postprocessing:** the steps of spec §1.5 that this build implements, in order, after cmark-gfm's footnote
 *    pass, which ends the reading of inlines (§3.4).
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
import { strikethroughCharacter, strikethroughDelimiters } from './gfm/strikethrough.ts';
import { tableBlock, tableStart } from './gfm/table.ts';
import { taskListItemMarker } from './gfm/tasklist.ts';
import { attributions, noteCreditStart } from './own/attribution.ts';
import { bindBlockIdLines, blockIdLineStart, headingBlock, idLineBlock, paragraphBlockId } from './own/block-id.ts';
import {
  definitionDetailsBlock,
  definitionItemBlock,
  definitionListBlock,
  definitionMarkerStart,
} from './own/definition-lists.ts';
import { colonFenceStart, fencedContainerBlock } from './own/fenced-containers.ts';
import { linedContainerBlock, underscoreFenceStart } from './own/lined-containers.ts';
import { mathBlocks } from './own/math-blocks.ts';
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
 * What attaches at each point in this build: CommonMark (`blocks.ts`, `inlines.ts`), the GFM extensions, and
 * Markanto's own blocks of spec chapter 3.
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
    definitionList: definitionListBlock,
    definitionItem: definitionItemBlock,
    definitionDetails: definitionDetailsBlock,
  },
  // A task list item marker is read once the definitions are taken (spec §1.1, item 3), and a block ID once they are
  // removed (§3.1): from the paragraph that remains after the marker, whose inline content the marker is not part of.
  paragraphFinalisations: [linkReferenceDefinitions, taskListItemMarker, paragraphBlockId, noteCreditStart],
  specialCharacters: [strikethroughCharacter, wwwCharacter, urlCharacter],
  delimiterProcessors: [strikethroughDelimiters],
  brackets: footnoteBrackets,
  // The steps of §1.5 that this build implements, in its order: 1 the e-mail autolinks, 3 the texts, 5 the math
  // blocks, 7 the block-ID lines, 8 the attributions, and 9 the definitions. One of them depends on another: an
  // attribution stops when its block quote has an id (§3.6 step 4), which a block-ID line after the quote gives in
  // step 7 (`attribution.credit-id-duplicate`).
  postprocessing: [
    unresolvedFootnoteReferences,
    emailAutolinks,
    mergeTexts,
    mathBlocks,
    bindBlockIdLines,
    attributions,
    definitionWarnings,
  ],
};
