/**
 * The tree (spec §7.1): the nodes CommonMark and GFM give, and those of Markanto's own constructs of chapters 3 to 5,
 * as plain records.
 *
 * A node's fields are the ones §7.1 lists for it, in that order. Ranges and warnings are not part of the tree; a
 * reading gives them beside it (§7.3).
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
  | FootnoteDefinition
  | Container
  | DefinitionList
  | MathBlock
  | ImageBlock
  | ResourceBlock;

export interface Paragraph {
  type: 'paragraph';
  /** An identifier (§3.1). */
  id?: string;
  children: Inline[];
}

export interface Heading {
  type: 'heading';
  level: 1 | 2 | 3 | 4 | 5 | 6;
  id?: string;
  children: Inline[];
}

export interface ThematicBreak {
  type: 'thematicBreak';
  id?: string;
}

export interface BlockQuote {
  type: 'blockQuote';
  id?: string;
  /** The source of the quotation (§3.6); present only on a block quote with children. */
  attribution?: Inline[];
  children: Block[];
}

export interface List {
  type: 'list';
  ordered: boolean;
  /** The number of the first item, for an ordered list only. */
  start?: number;
  tight: boolean;
  id?: string;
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
  id?: string;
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
  id?: string;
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
  id?: string;
  children: Block[];
}

/** A fenced (§3.2) or lined (§3.3) container of blocks, or an alert (§3.8). */
export interface Container {
  type: 'container';
  form: 'fenced' | 'lined' | 'alert';
  /** A run of TYPE characters (§3.2); a lined container's starts with a letter; an alert's is one of five words. */
  containerType?: string;
  /** Absent when empty: an absent title and an empty one are the same value. */
  title?: string;
  /** Names to values, in their order. */
  attrs?: Record<string, string>;
  id?: string;
  children: Block[];
}

/** A definition list (§3.5). */
export interface DefinitionList {
  type: 'definitionList';
  id?: string;
  children: DefinitionItem[];
}

export interface DefinitionItem {
  type: 'definitionItem';
  tight: boolean;
  id?: string;
  /** The inlines of the term's paragraph. */
  term: Inline[];
  /** One for each definition marker. */
  children: DefinitionDetails[];
}

export interface DefinitionDetails {
  type: 'definitionDetails';
  children: Block[];
}

/** A formula of a fenced code block whose info string starts with the word `math` (§3.7). */
export interface MathBlock {
  type: 'mathBlock';
  /** The rest of the info string after `math`. */
  info?: string;
  id?: string;
  value: string;
}

/** An image alone in a paragraph (§5.1), or in a metadata span alone in one (§5.3). */
export interface ImageBlock {
  type: 'imageBlock';
  url: string;
  title?: string;
  reference?: Reference;
  /** The attributes of the metadata span around the image, in their order. */
  attrs?: Record<string, string>;
  id?: string;
  alt: Inline[];
  caption?: Inline[];
}

/** What a resource is (§5.2). */
export type ResourceKind = 'video' | 'audio' | 'embed' | 'download';

/** A link to a resource alone in a paragraph (§5.3). */
export interface ResourceBlock {
  type: `${ResourceKind}Block`;
  url: string;
  title?: string;
  reference?: Reference;
  attrs?: Record<string, string>;
  id?: string;
  /** The children of the link. */
  label: Inline[];
  caption?: Inline[];
}

export type Inline =
  | Text
  | SoftBreak
  | HardBreak
  | CodeSpan
  | Emphasis
  | Strong
  | Strikethrough
  | Mark
  | Insert
  | Superscript
  | Subscript
  | InlineMath
  | Link
  | Image
  | HtmlInline
  | FootnoteReference
  | MetadataSpan;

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

/** A highlight (§4.2). */
export interface Mark {
  type: 'mark';
  children: Inline[];
}

/** An insertion (§4.2). */
export interface Insert {
  type: 'insert';
  children: Inline[];
}

export interface Superscript {
  type: 'superscript';
  value: string;
}

export interface Subscript {
  type: 'subscript';
  value: string;
}

/** An inline formula (§4.4). */
export interface InlineMath {
  type: 'inlineMath';
  value: string;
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

/** The inlines between `<m …>` and `</m>` (§5.2). */
export interface MetadataSpan {
  type: 'metadataSpan';
  /** A span of any other kind is a {@link ResourceBlock} (§7.2). */
  kind?: 'download';
  /** The attributes other than the kind: names to values, in their order. */
  attrs?: Record<string, string>;
  children: Inline[];
}

export type Node = Document | Block | ListItem | TableRow | TableCell | DefinitionItem | DefinitionDetails | Inline;

/**
 * Limits on the work of one reading. They are implementation policy, not grammar: hitting one gives the `resource`
 * status instead of a tree.
 */
export interface ResourceBudget {
  /**
   * The most nodes a reading may make besides the document: the nodes of the tree, the texts of delimiter runs that
   * later pair, and the nodes that postprocessing replaces. No limit by default.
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
