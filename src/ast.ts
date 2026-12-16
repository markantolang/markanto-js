/**
 * The tree of shared syntax (spec §7.1): the nodes CommonMark and GFM give, as plain records.
 *
 * A node's fields are the ones §7.1 lists for it, in that order. Ranges and warnings are not part of the tree; a
 * reading gives them beside it (§7.3). Markanto's own constructs of chapters 3 to 5 add nodes and fields in a later
 * build.
 */

export interface Document {
  type: 'document';
  children: Block[];
}

export type Block =
  | Paragraph
  | Heading
  | ThematicBreak
  | BlockQuote
  | List
  | CodeBlock
  | HtmlBlock
  | Definition
  | Table
  | FootnoteDefinition;

export interface Paragraph {
  type: 'paragraph';
  children: Inline[];
}

export interface Heading {
  type: 'heading';
  level: 1 | 2 | 3 | 4 | 5 | 6;
  children: Inline[];
}

export interface ThematicBreak {
  type: 'thematicBreak';
}

export interface BlockQuote {
  type: 'blockQuote';
  children: Block[];
}

export interface List {
  type: 'list';
  ordered: boolean;
  /** The number of the first item, for an ordered list only. */
  start?: number;
  tight: boolean;
  children: ListItem[];
}

export interface ListItem {
  type: 'listItem';
  /** Present on a task list item only. */
  checked?: boolean;
  children: Block[];
}

export interface CodeBlock {
  type: 'codeBlock';
  info?: string;
  value: string;
}

export interface HtmlBlock {
  type: 'htmlBlock';
  value: string;
}

/** A link reference definition, kept in its place (§3.4). */
export interface Definition {
  type: 'definition';
  /** The label as written between the brackets. */
  label: string;
  url: string;
  title?: string;
}

export type Alignment = 'none' | 'left' | 'center' | 'right';

export interface Table {
  type: 'table';
  /** One entry per column. */
  align: Alignment[];
  head: TableRow;
  body: TableRow[];
}

export interface TableRow {
  type: 'tableRow';
  children: TableCell[];
}

export interface TableCell {
  type: 'tableCell';
  children: Inline[];
}

/** A footnote definition, kept in its place (§3.4). */
export interface FootnoteDefinition {
  type: 'footnoteDefinition';
  /** The label as written between `[^` and `]`. */
  label: string;
  children: Block[];
}

export type Inline =
  | Text
  | SoftBreak
  | HardBreak
  | CodeSpan
  | Emphasis
  | Strong
  | Strikethrough
  | Link
  | Image
  | HtmlInline
  | FootnoteReference;

export interface Text {
  type: 'text';
  value: string;
}

export interface SoftBreak {
  type: 'softBreak';
}

export interface HardBreak {
  type: 'hardBreak';
}

export interface CodeSpan {
  type: 'codeSpan';
  value: string;
}

export interface Emphasis {
  type: 'emphasis';
  children: Inline[];
}

export interface Strong {
  type: 'strong';
  children: Inline[];
}

export interface Strikethrough {
  type: 'strikethrough';
  children: Inline[];
}

/** How a reference link names its definition: `[text][label]`, `[label][]` or `[label]`. */
export interface Reference {
  kind: 'full' | 'collapsed' | 'shortcut';
  /** The label as written. */
  label: string;
}

export interface Link {
  type: 'link';
  url: string;
  /** Absent when empty: an absent title and an empty one are the same value. */
  title?: string;
  reference?: Reference;
  children: Inline[];
}

export interface Image {
  type: 'image';
  url: string;
  title?: string;
  reference?: Reference;
  alt: Inline[];
}

export interface HtmlInline {
  type: 'htmlInline';
  value: string;
}

export interface FootnoteReference {
  type: 'footnoteReference';
  label: string;
}

export type Node = Document | Block | ListItem | TableRow | TableCell | Inline;

/**
 * Limits on the work of one reading. They are implementation policy, not grammar: hitting one gives the `resource`
 * status instead of a tree.
 */
export interface ResourceBudget {
  /**
   * The most nodes a reading may make besides the document: the nodes of the tree, and the texts of delimiter runs
   * that later pair into emphasis or strikethrough. No limit by default.
   */
  maxNodes?: number;
  /**
   * The most blocks open at once, the document among them: the nesting of open blocks. Default
   * {@link DEFAULT_MAX_FRAMES}.
   */
  maxFrames?: number;
  /** The largest source in UTF-8 bytes. No limit by default. */
  maxSourceBytes?: number;
}

/** The default for {@link ResourceBudget.maxFrames}. */
export const DEFAULT_MAX_FRAMES = 1000;
