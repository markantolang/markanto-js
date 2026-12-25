/**
 * The canonical writing of a document's blocks (spec §6.1 and the canonical forms of chapter 3 and §5).
 *
 * The writer goes through the tree with a stack of the open containers and puts one text together. What a container
 * writes before each of its lines, the `> ` of a block quote or the indentation of a list item, is a prefix on that
 * stack; its marker stands before its first line, which its first block goes on. A bullet and the length of a colon
 * fence depend on what the container holds: they are slots of the text, filled when it closes.
 */

import type {
  Block,
  BlockQuote,
  Container,
  Definition,
  DefinitionDetails,
  DefinitionItem,
  DefinitionList,
  Document,
  FootnoteDefinition,
  Heading,
  Image,
  ImageBlock,
  Inline,
  Link,
  List,
  ListItem,
  MetadataSpan,
  Paragraph,
  ResourceBlock,
  ResourceKind,
  Table,
  TableRow,
} from '../ast.ts';
import { normalizeLabel } from '../reader/common.ts';
import { scanFootnoteDefinition } from '../reader/gfm/footnotes.ts';
import { reAlertMarker } from '../reader/own/alerts.ts';
import { blocksInOrder } from '../reader/walk.ts';
import { CELL, type Place, settleDefinition } from './escapes.ts';
import { endOfHtmlBlock, htmlStartCondition } from './html-blocks.ts';
import { writeInlines } from './inlines.ts';
import type { Definitions } from './row.ts';
import { alertMarkerLine, codeFences, containerHeader, destinationAndTitle, INDENTATION } from './strings.ts';

type ContainerNode = Document | BlockQuote | List | ListItem | FootnoteDefinition | Container | DefinitionList |
  DefinitionItem | DefinitionDetails;

type ChildNode = Block | ListItem | DefinitionItem | DefinitionDetails;

/** A block that is a paragraph of the source. */
type ParagraphBlock = Paragraph | ImageBlock | ResourceBlock;

/**
 * A first line that a bullet of its character before it could make a thematic break: one of `-`, `*` or `_`, repeated
 * `count` times with spaces between; an empty line is none of any.
 */
interface BreakLine {
  readonly character: string;
  readonly count: number;
}

const EMPTY_LINE: BreakLine = { character: '', count: 0 };

/** What stands before each line of the open containers. */
interface Prefix {
  readonly line: string;
  /** What stands in a blank line. */
  readonly blank: string;
}

/** A container whose children are being written. */
interface Frame {
  readonly node: ContainerNode;
  index: number;
  /** Whether a blank line separates its children. */
  readonly isLoose: boolean;
  /** Itself, if it is a fenced container, or the nearest one around it. */
  fenced: Frame | null;
  /** The parts of the text that wait for its bullet or its fence. */
  readonly slots: number[];
  /** Of a fenced container: the greatest fence length of the ones without a header that it is the nearest around. */
  innerFence: number;
  /** Of a list item whose first line is written: the first line; undefined before, null for any other line. */
  firstLine: BreakLine | null | undefined;
  /** Of a bullet list: the first line of its first item, and the bullets that would make a break of an item. */
  firstItem: BreakLine | null | undefined;
  unfitBullets: string;
  /** The marker of the list that is its last child so far, or the empty text. */
  lastMarker: string;
  /** Of a list: the marker of the list that it directly follows, or the empty text. */
  followedMarker: string;
  /** Of a list or a definition list: the least columns from a marker to the content after it (§6.1 rule 6.2). */
  minimumWidth: number;
  /** Of a fenced container: whether the line of its opener opens a block quote or a list item before it. */
  opensAfterMarker: boolean;
  /** Of a task item: its box, until it is written. */
  box: string | null;
  /** Whether a child before the current one is no definition. */
  isPastDefinitions: boolean;
}

const MAX_NUMBER = 999_999_999;

const delimiterCells = { none: '---', left: ':--', right: '--:', center: ':-:' } as const;

/** Whether a block is an HTML block that begins with a space or a tab: after a marker, that would belong to it. */
function beginsWithSpace(node: ChildNode | undefined): boolean {
  return node?.type === 'htmlBlock' && /^[ \t]/.test(node.value);
}

/** The spaces that an HTML block begins with, or 0 for any other block. */
function leadingSpaces(node: ChildNode | undefined): number {
  return node?.type === 'htmlBlock' ? /^ */.exec(node.value)![0].length : 0;
}

/** §6.1 rule 10: a definition that would read as a footnote definition, unless the line before it goes on. */
function readsAsFootnote(node: ChildNode): boolean {
  return node.type === 'definition' && scanFootnoteDefinition(definitionText(node).split('\n', 1)[0]!, 0) !== null;
}

/** §6.1 rule 8.5: the box of a task item. */
function boxOf({ checked }: ListItem): '[ ] ' | '[x] ' {
  return checked ? '[x] ' : '[ ] ';
}

/** §6.1 rule 1: whether a blank line separates the next child of a container from the one before it. */
function separatesNext({ node, index, isLoose }: Frame): boolean {
  if (index === 0 || !isLoose) return false;
  const areDefinitions = node.children[index - 1]!.type === 'definition' && node.children[index]!.type === 'definition';
  // In an item or a details, the blank line between two definitions makes the tree loose (rule 1.3).
  return !areDefinitions || node.type === 'listItem' || node.type === 'definitionDetails';
}

/** The child before the one that is being written. */
function previousOf({ node, index }: Frame): ChildNode | undefined {
  return node.children[index - 2];
}

function lastLineOf(definition: Definition): string {
  return definitionText(definition).split('\n').at(-1)!;
}

function breakLineOf(line: string): BreakLine | null {
  if (!/^[-*_][-*_ \t]*$/.test(line)) return null;
  const character = line.charAt(0);
  let count = 0;
  for (const each of line) {
    if (each === character) count += 1;
    else if (each !== ' ' && each !== '\t') return null;
  }
  return { character, count };
}

function isParagraphBlock(node: ChildNode): node is ParagraphBlock {
  switch (node.type) {
    case 'paragraph':
    case 'imageBlock':
    case 'videoBlock':
    case 'audioBlock':
    case 'embedBlock':
    case 'downloadBlock':
      return true;
    default:
      return false;
  }
}

/** Whether the reader takes a `:` after `node` for a definition marker (§3.5 steps 1 to 3). */
function takesDetails(node: ChildNode): boolean {
  return isParagraphBlock(node) || node.type === 'definitionItem' ||
    (node.type === 'definitionList' && node.id === undefined);
}

/** §5.1 and §5.3: an image or resource block as the inlines of the paragraph it is written as. */
function inlinesOf(block: ParagraphBlock): readonly Inline[] {
  if (block.type === 'paragraph') return block.children;
  const { url, title, reference, attrs, caption } = block;
  const target = { url, ...(title !== undefined && { title }), ...(reference !== undefined && { reference }) };
  const node: Image | Link = block.type === 'imageBlock'
    ? { type: 'image', ...target, alt: block.alt }
    : { type: 'link', ...target, children: block.label };
  const children: Inline[] = [node];
  if (caption !== undefined) children.push({ type: 'hardBreak' }, { type: 'emphasis', children: caption });
  if (block.type === 'imageBlock' && attrs === undefined) return children;
  const kind = block.type === 'imageBlock' ? {} : { kind: block.type.slice(0, -'Block'.length) as ResourceKind };
  const span: MetadataSpan = { type: 'metadataSpan', ...kind, ...(attrs !== undefined && { attrs }), children };
  return [span];
}

/** The definitions that bind: the first of each key (§3.4). */
export function bindingDefinitions(document: Document): Definitions {
  const definitions = new Map<string, { readonly url: string; readonly title?: string }>();
  for (const block of blocksInOrder(document)) {
    if (block.type !== 'definition') continue;
    const key = normalizeLabel(block.label);
    if (!definitions.has(key)) definitions.set(key, block);
  }
  return definitions;
}

export class BlockWriter {
  private readonly parts: string[] = [];
  private readonly stack: Frame[] = [];
  private readonly definitions: Definitions;
  private readonly prefixes: Prefix[] = [{ line: '', blank: '' }];
  /** Whether a line is begun: by the marker of a container, whose first block goes on in it. */
  private isLineOpen = false;
  /** Whether the open line opens a block quote or a list item. */
  private opensQuoteOrItem = false;
  /** Whether the open line holds nothing but block quote markers so far, so that it counts as blank (§3.1 step 1). */
  private isLineBlank = true;
  /** Whether the line before the current one is one that is not blank. */
  private followsLine = false;
  /** Whether a blank line here would belong to the `htmlBlock` above (§6.1 rule 1.1). */
  private wouldExtendHtml = false;
  /** Whether a blank line stands before the next line, unless the block that begins there has none (§6.1 rule 1). */
  private isBlankDue = false;

  constructor(document: Document) {
    this.definitions = bindingDefinitions(document);
    this.push(document, true);
  }

  write(): string {
    const { stack } = this;
    while (stack.length > 0) {
      const frame = stack[stack.length - 1]!;
      const child = childrenOf(frame.node)[frame.index];
      if (child === undefined) {
        this.close(frame);
        stack.pop();
        continue;
      }
      if (frame.box !== null) {
        // The definitions before a box follow each other directly (§6.1 rule 8.5).
        if (child.type !== 'definition') this.writeBox(frame, child);
      } else if (separatesNext(frame)) {
        this.isBlankDue = !this.wouldExtendHtml;
      }
      frame.index += 1;
      const previous = previousOf(frame);
      if (previous !== undefined && previous.type !== 'definition') frame.isPastDefinitions = true;
      this.writeChild(child, frame);
    }
    return this.parts.join('');
  }

  private push(node: ContainerNode, isLoose: boolean): Frame {
    const around = this.stack.at(-1)?.fenced ?? null;
    const frame: Frame = {
      node,
      index: 0,
      isLoose,
      fenced: around,
      slots: [],
      innerFence: 0,
      firstLine: undefined,
      firstItem: undefined,
      unfitBullets: '',
      lastMarker: '',
      followedMarker: '',
      minimumWidth: 0,
      opensAfterMarker: false,
      box: null,
      isPastDefinitions: false,
    };
    this.stack.push(frame);
    return frame;
  }

  /** Go on in the open line, or begin one with the prefixes of the open containers. */
  private begin(text: string): void {
    if (!this.isLineOpen) {
      if (this.isBlankDue) this.emptyLine();
      this.parts.push(this.prefixes.at(-1)!.line);
      this.isLineBlank = true;
    }
    this.parts.push(text);
    if (/[^ \t]/.test(text)) this.isLineBlank = false;
    this.isLineOpen = true;
    this.isBlankDue = false;
    this.wouldExtendHtml = false;
  }

  private endLine(): void {
    this.parts.push('\n');
    this.isLineOpen = false;
    this.opensQuoteOrItem = false;
    this.followsLine = !this.isLineBlank;
  }

  private line(text: string): void {
    this.begin(text);
    this.endLine();
  }

  /** The lines of `text`, which may hold blank ones. */
  private lines(text: string): void {
    for (const line of text.split('\n')) {
      if (line === '' && !this.isLineOpen) this.emptyLine();
      else this.line(line);
    }
  }

  private emptyLine(): void {
    this.parts.push(this.prefixes.at(-1)!.blank, '\n');
    this.followsLine = false;
  }

  /** Write the `> ` of a block quote or an alert before each further line, until it closes. */
  private quote(): void {
    const { line } = this.prefixes.at(-1)!;
    this.prefixes.push({ line: `${line}> `, blank: `${line}>` });
  }

  /**
   * Indent each further line by `width`, until the container closes. The blank lines of a footnote definition in a
   * block quote or an alert are indented as well, since `>` alone would end it (§3.4 rule 3).
   */
  private indent(width: number, isFootnote: boolean): void {
    const around = this.prefixes.at(-1)!;
    const line = around.line + ' '.repeat(width);
    this.prefixes.push({ line, blank: isFootnote && around.blank !== '' ? line : around.blank });
  }

  /** A block-ID line directly after the block (§3.1 rule 3). */
  private idLine(id: string | undefined): void {
    if (id !== undefined) this.line(`{#${id}}`);
  }

  /** The bullet or fence that the slots of a container waited for. */
  private fill(slots: readonly number[], text: string): void {
    for (const slot of slots) this.parts[slot] = text;
  }

  /** Begin a line with a part that is filled later. */
  private beginWithSlot({ slots }: Frame): void {
    this.begin('');
    this.isLineBlank = false;
    slots.push(this.parts.length - 1);
  }

  private writeChild(node: ChildNode, parent: Frame): void {
    const { lastMarker } = parent;
    parent.lastMarker = '';
    if (parent.node.type === 'listItem' && parent.firstLine === undefined) parent.firstLine = null;
    switch (node.type) {
      case 'paragraph':
      case 'imageBlock':
      case 'videoBlock':
      case 'audioBlock':
      case 'embedBlock':
      case 'downloadBlock':
        this.writeParagraph(node, parent);
        break;
      case 'heading':
        this.writeHeading(node, parent);
        break;
      case 'thematicBreak':
        this.firstLineOf(parent, '***');
        this.line('***');
        this.idLine(node.id);
        break;
      case 'codeBlock':
        this.writeCode(node.info ?? '', node.value, node.id);
        break;
      case 'mathBlock':
        this.writeCode(node.info === undefined ? 'math' : `math ${node.info}`, node.value, node.id);
        break;
      case 'htmlBlock':
        this.lines(node.value.endsWith('\n') ? node.value.slice(0, -1) : node.value);
        this.wouldExtendHtml = endOfHtmlBlock(node.value) === 'container';
        break;
      case 'definition':
        if (readsAsFootnote(node)) {
          this.isBlankDue = false;
          this.begin(INDENTATION);
        }
        this.lines(definitionText(node));
        break;
      case 'table':
        this.writeTable(node);
        break;
      case 'blockQuote':
        this.openQuote(node, node.children.length === 0 ? '>' : '> ');
        break;
      case 'container':
        this.openContainer(node);
        break;
      case 'list':
        this.openList(node, parent).followedMarker = lastMarker;
        break;
      case 'listItem':
        this.openItem(node, parent);
        break;
      case 'footnoteDefinition':
        this.begin(`[^${node.label}]:`);
        this.openContent(node, 1, INDENTATION.length, true);
        break;
      case 'definitionList':
        this.openList(node, parent);
        break;
      case 'definitionItem':
        this.openDefinitionItem(node, parent);
        break;
      case 'definitionDetails': {
        const list = this.stack[this.stack.length - 2]!;
        const width = Math.max(2, list.minimumWidth);
        this.begin(':');
        this.openContent(node, width - 1, width, parent.isLoose);
        break;
      }
    }
  }

  /** Keep the first line of `text`, the block being written, when it stands first in the item `parent`. */
  private firstLineOf(parent: Frame, text: string): void {
    if (parent.node.type === 'listItem' && parent.index === 1 && parent.node.checked === undefined) {
      parent.firstLine = breakLineOf(text.split('\n', 1)[0]!);
    }
  }

  /** §6.1 rule 8.5: the box of a task item, which goes on into a paragraph, or stands on a line of its own. */
  private writeBox(frame: Frame, child: ChildNode): void {
    this.begin(frame.box!);
    frame.box = null;
    // Where no other blank line can make the list loose, the one after the box does.
    const list = this.stack[this.stack.length - 2]!.node as List;
    const hasOneChild = frame.index === childrenOf(frame.node).length - 1;
    const makesLoose = frame.isLoose && list.children.length === 1 && hasOneChild;
    if (isParagraphBlock(child) && !makesLoose) return;
    this.endLine();
    if (frame.isLoose) this.emptyLine();
  }

  /** §6.1 rule 2, §5.1 and §5.3. */
  private writeParagraph(node: ParagraphBlock, parent: Frame): void {
    const { node: around, index } = parent;
    // The definitions before it in a tight item begin the same paragraph.
    const mayBeTask = around.type === 'listItem' && around.checked === undefined && !parent.isPastDefinitions &&
      (index === 1 || !parent.isLoose);
    const isAlertStart = around.type === 'container' && around.form === 'alert' && index === 1;
    const place = this.linesPlace(parent);
    const text = this.linesAfter(parent, inlinesOf(node), {
      ...place,
      ...(isAlertStart && { lineAbove: alertMarkerLine(around), inAlert: true, mayBeIdLine: false }),
      marker: mayBeTask ? 'task' : around.type === 'blockQuote' && index === 1 ? 'alert' : null,
      mayBeCredit: around.type === 'blockQuote' && index > 1 && index === around.children.length &&
        around.attribution === undefined && (around.id === undefined || node.id === undefined),
      mayBeMath: place.before === '',
    }, node.id);
    this.firstLineOf(parent, text);
    // §3.8 rule 3: the marker of an alert is no text here, but a shortcut reference.
    if (around.type === 'blockQuote' && index === 1 && reAlertMarker.test(text.split('\n', 1)[0]!)) {
      this.parts[this.parts.length - 1] = '>';
      this.endLine();
    }
    this.lines(text);
  }

  /** The place of the lines of a paragraph, a term or a heading that is a child of `parent`. */
  private linesPlace(parent: Frame): Place {
    const { node } = parent;
    const box = node.type === 'listItem' && node.checked !== undefined && !parent.isPastDefinitions ? boxOf(node) : '';
    const before = this.isLineOpen ? box : '';
    // A box alone on its line is a paragraph to the reader, which the lines follow after a blank line.
    const followsBox = box !== before;
    const previous = previousOf(parent);
    const goesOn = previous?.type === 'definition' && !this.isBlankDue && !followsBox;
    return {
      ...CELL,
      form: 'lines',
      before,
      startsText: this.parts.length === 0,
      lineAbove: goesOn ? lastLineOf(previous) : null,
      mayBeIdLine: this.followsLine && !this.isBlankDue && !goesOn && before === '',
      followsTerm: followsBox || (previous !== undefined && takesDetails(previous)),
    };
  }

  /**
   * The lines of a paragraph, a term or a heading that is a child of `parent`. Where the first of them would begin an
   * HTML block after a blank line, it goes on with the paragraph of the definition before it (§6.1 rule 1.2).
   */
  private linesAfter(parent: Frame, nodes: readonly Inline[], place: Place, id?: string): string {
    const text = this.inlineText(nodes, place, id);
    const firstLine = text.split('\n', 1)[0]!;
    const previous = previousOf(parent);
    if (!this.isBlankDue || previous?.type !== 'definition' || htmlStartCondition(firstLine) === 0) return text;
    this.isBlankDue = false;
    return this.inlineText(nodes, { ...place, lineAbove: lastLineOf(previous) }, id);
  }

  /** The inlines of a block with its line-end ID (§3.1 rule 2). */
  private inlineText(nodes: readonly Inline[], place: Place, id: string | undefined): string {
    const text = writeInlines(nodes, { ...place, hasId: id !== undefined }, this.definitions);
    return id === undefined ? text : `${text} {#${id}}`;
  }

  /** §6.1 rule 3. */
  private writeHeading({ level, id, children }: Heading, parent: Frame): void {
    if (children.length === 0) {
      this.line('#'.repeat(level));
      this.idLine(id);
      return;
    }
    const text = this.inlineText(children, { ...CELL, form: 'heading' }, id);
    if (level > 2 || !text.includes('\n')) {
      this.lines(`${'#'.repeat(level)} ${text}`);
      return;
    }
    const lines = this.linesAfter(parent, children, this.linesPlace(parent), id);
    this.firstLineOf(parent, lines);
    this.lines(lines);
    this.line(level === 1 ? '===' : '---');
  }

  /** §6.1 rule 5, and §3.7. */
  private writeCode(info: string, value: string, id: string | undefined): void {
    const { opening, closing } = codeFences(info, value);
    this.line(opening);
    if (value !== '') this.lines(value.endsWith('\n') ? value.slice(0, -1) : value);
    this.line(closing);
    this.idLine(id);
  }

  /** §6.1 rule 9. */
  private writeTable({ align, head, body, id }: Table): void {
    const row = (cells: readonly string[]): void => this.line(`| ${cells.join(' | ')} |`);
    const cellsOf = ({ children }: TableRow): string[] =>
      children.map((cell) => writeInlines(cell.children, CELL, this.definitions));
    row(cellsOf(head));
    row(align.map((alignment) => delimiterCells[alignment]));
    for (const each of body) row(cellsOf(each));
    this.idLine(id);
  }

  /** §6.1 rule 7. */
  private openQuote(node: BlockQuote | Container, marker: '>' | '> '): void {
    const isLineBlank = !this.isLineOpen || this.isLineBlank;
    this.begin(marker);
    this.isLineBlank = isLineBlank;
    this.opensQuoteOrItem = true;
    this.quote();
    this.push(node, true);
  }

  /**
   * The content of an item, a footnote definition or a details after its marker: `spaces` before the first block, and
   * `width` columns of indentation for each further line. An empty one is its marker alone, and so is the first line of
   * one that begins with an indented HTML block (§6.1 rule 6.1): its content stands 1 column after the marker.
   */
  private openContent(node: ListItem | FootnoteDefinition | DefinitionDetails, spaces: number, width: number,
    isLoose: boolean): Frame {
    const isTask = node.type === 'listItem' && node.checked !== undefined;
    const isMarkerAlone = !isTask && (node.children.length === 0 || beginsWithSpace(node.children[0]));
    if (isMarkerAlone) this.endLine();
    else this.begin(' '.repeat(spaces));
    this.indent(isMarkerAlone ? width - spaces + 1 : width, node.type === 'footnoteDefinition');
    const frame = this.push(node, isLoose);
    if (isMarkerAlone) frame.firstLine = EMPTY_LINE;
    return frame;
  }

  /** §3.2, §3.3 and §3.8. */
  private openContainer(node: Container): void {
    switch (node.form) {
      case 'fenced': {
        const header = containerHeader(node);
        const frame = this.push(node, true);
        frame.fenced = frame;
        frame.opensAfterMarker = this.opensQuoteOrItem;
        this.beginWithSlot(frame);
        this.line(header === '' ? '' : ` ${header}`);
        break;
      }
      case 'lined':
        this.line(containerHeader(node));
        this.line('___');
        if (node.children.length > 0) this.emptyLine();
        this.push(node, true);
        break;
      case 'alert': {
        const [first] = node.children;
        this.openQuote(node, '> ');
        this.line(alertMarkerLine(node));
        // §3.8 rule 2
        if (first !== undefined && first.type !== 'paragraph' && !readsAsFootnote(first)) this.emptyLine();
        break;
      }
    }
  }

  /** §6.1 rules 6.2 and 8, and §3.5: a list that an indented HTML block follows has its content right of that. */
  private openList(node: List | DefinitionList, parent: Frame): Frame {
    const frame = this.push(node, node.type === 'definitionList' || !node.tight);
    if (node.id === undefined) frame.minimumWidth = leadingSpaces(childrenOf(parent.node)[parent.index]) + 1;
    return frame;
  }

  private openItem(node: ListItem, list: Frame): void {
    const { ordered, start } = list.node as List;
    let markerLength = 1;
    if (ordered) {
      const marker = `${Math.min(start! + list.index - 1, MAX_NUMBER)}${this.orderedDelimiter(list)}`;
      markerLength = marker.length;
      this.begin(marker);
    } else {
      this.beginWithSlot(list);
    }
    this.opensQuoteOrItem = true;
    const width = Math.max(markerLength + 1, list.minimumWidth);
    const frame = this.openContent(node, width - markerLength, width, list.isLoose);
    if (node.checked !== undefined) frame.box = boxOf(node);
  }

  private orderedDelimiter(list: Frame): string {
    return list.followedMarker === '.' ? ')' : '.';
  }

  /** §3.5 rules 2 and 3. */
  private openDefinitionItem(node: DefinitionItem, list: Frame): void {
    // The term of the first item stands where the list does.
    const outer = this.stack[this.stack.length - 2]!;
    const parent = list.index === 1 ? outer : list;
    const text = this.linesAfter(parent, node.term, this.linesPlace(parent), node.id);
    this.firstLineOf(parent, text);
    this.lines(text);
    if (!node.tight) this.emptyLine();
    this.push(node, !node.tight);
  }

  private close(frame: Frame): void {
    const { node } = frame;
    switch (node.type) {
      case 'document':
      case 'definitionItem':
        break;
      case 'blockQuote':
        this.closeQuote(node);
        break;
      case 'list':
        this.closeList(frame, node);
        break;
      case 'listItem':
        this.closeItem(frame);
        break;
      case 'footnoteDefinition':
      case 'definitionDetails':
        if (this.isLineOpen) this.endLine();
        this.prefixes.pop();
        if (node.type === 'footnoteDefinition') this.closeFootnote(node.id);
        break;
      case 'definitionList':
        this.idLine(node.id);
        break;
      case 'container':
        this.closeContainer(frame, node);
        break;
    }
  }

  private closeFootnote(id: string | undefined): void {
    // In a block quote or an alert, the blank line after it ends it, and an HTML block in it (§6.1 rule 1.1).
    if (this.prefixes.at(-1)!.blank !== '') this.wouldExtendHtml = false;
    this.idLine(id);
  }

  /** §3.6: the attribution of a quote follows its last child. */
  private closeQuote({ attribution, id }: BlockQuote): void {
    if (this.isLineOpen) this.endLine();
    if (attribution !== undefined) {
      if (!this.wouldExtendHtml) this.emptyLine();
      const place: Place = { ...CELL, form: 'lines', before: '-- ' };
      this.lines(place.before + writeInlines(attribution, place, this.definitions));
    }
    this.closeQuoteLines(id);
  }

  private closeQuoteLines(id: string | undefined): void {
    this.prefixes.pop();
    // The end of the quote ends an HTML block in it.
    this.wouldExtendHtml = false;
    this.idLine(id);
  }

  private closeContainer(frame: Frame, node: Container): void {
    switch (node.form) {
      case 'fenced': {
        const length = frame.innerFence === 0 ? 3 : frame.innerFence + 1;
        this.endHtmlBlock(node);
        this.fill(frame.slots, ':'.repeat(length));
        this.line(':'.repeat(length));
        // A bare colon fence on a line that opens a block quote or a list item closes nothing (§3.2 step 2).
        const outer = this.stack[this.stack.length - 2]!.fenced;
        const wouldClose = containerHeader(node) === '' && !frame.opensAfterMarker;
        if (outer !== null && wouldClose) outer.innerFence = Math.max(outer.innerFence, length);
        break;
      }
      case 'lined':
        this.endHtmlBlock(node);
        this.line('___');
        break;
      case 'alert':
        this.closeQuoteLines(node.id);
        break;
    }
  }

  /** §3.2 rule 6 and §3.3 rule 4: the blank line without which the closer would belong to the HTML block before it. */
  private endHtmlBlock({ children }: Container): void {
    const last = children.at(-1);
    if (last?.type === 'htmlBlock' && endOfHtmlBlock(last.value) === 'blankLine') this.emptyLine();
  }

  private closeItem(frame: Frame): void {
    const list = this.stack[this.stack.length - 2]!;
    if (frame.box !== null) this.begin(frame.box);
    if (this.isLineOpen) this.endLine();
    this.prefixes.pop();
    const line = frame.firstLine ?? null;
    if (list.firstItem === undefined) list.firstItem = line;
    if (line !== null && line.count >= 2) list.unfitBullets += line.character;
  }

  /** §6.1 rules 8.1 and 8.2: the bullet of a list is known once all its items are. */
  private closeList(frame: Frame, node: List): void {
    const outer = this.stack[this.stack.length - 2]!;
    if (node.ordered) {
      outer.lastMarker = this.orderedDelimiter(frame);
    } else {
      const unfit = frame.unfitBullets + frame.followedMarker;
      // The items and the list before can rule out all three: then no writing reads back (§7.2), whichever stands here.
      const bullet = ['-', '*', '+'].find((each) => !unfit.includes(each)) ?? '-';
      this.fill(frame.slots, bullet);
      outer.lastMarker = bullet;
      this.passFirstLine(frame, bullet, outer);
    }
    this.idLine(node.id);
  }

  /** A list that stands first in an item begins the item's first line with its bullet. */
  private passFirstLine({ firstItem }: Frame, bullet: string, outer: Frame): void {
    if (outer.node.type !== 'listItem' || outer.index !== 1 || outer.node.checked !== undefined) return;
    if (firstItem === undefined || firstItem === null) return;
    if (firstItem.count === 0 || firstItem.character === bullet) {
      outer.firstLine = { character: bullet, count: firstItem.count + 1 };
    }
  }
}

/** §6.1 rule 10. */
function definitionText({ label, url, title }: Definition): string {
  return settleDefinition(`[${label}]: ${destinationAndTitle(url, title, '\n')}`);
}

function childrenOf(node: ContainerNode): readonly ChildNode[] {
  return node.children;
}
