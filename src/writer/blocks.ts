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
import { reHtmlBlockOpen } from '../reader/blocks.ts';
import { reAlertMarker } from '../reader/own/alerts.ts';
import { blocksInOrder } from '../reader/walk.ts';
import { CELL, type Place } from './escapes.ts';
import { writeInlines } from './inlines.ts';
import type { Definitions } from './row.ts';
import { alertMarkerLine, codeFences, containerHeader, destinationAndTitle } from './strings.ts';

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
  /** Of a fenced container: whether the line of its opener opens a block quote or a list item before it. */
  opensAfterMarker: boolean;
  /** Of a task item: its box, until it is written. */
  box: string | null;
}

const MAX_NUMBER = 999_999_999;

const delimiterCells = { none: '---', left: ':--', right: '--:', center: ':-:' } as const;

/** §6.1 rule 1: the start conditions 1 to 5 of CommonMark §4.6, whose block a blank line does not end. */
function holdsBlankLines(html: string): boolean {
  const start = /^ {0,3}/.exec(html)![0].length;
  return reHtmlBlockOpen.slice(1, 6).some((open) => {
    open.lastIndex = start;
    return open.test(html);
  });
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
  /** What stands before a line of the open containers, and before a blank one. */
  private readonly prefixes: { readonly line: string; readonly blank: string }[] = [{ line: '', blank: '' }];
  /** Whether a line is begun: by the marker of a container, whose first block goes on in it. */
  private isLineOpen = false;
  /** Whether the open line opens a block quote or a list item. */
  private opensQuoteOrItem = false;
  /** Whether the line before the current one is one that is not blank. */
  private followsLine = false;
  /** Whether a blank line here would belong to the `htmlBlock` above (§6.1 rule 1). */
  private wouldExtendHtml = false;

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
      if (frame.box !== null && child.type !== 'definition') this.writeBox(frame, child);
      else if (frame.index > 0 && frame.isLoose) this.blankLine();
      frame.index += 1;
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
      opensAfterMarker: false,
      box: null,
    };
    this.stack.push(frame);
    return frame;
  }

  /** Go on in the open line, or begin one with the prefixes of the open containers. */
  private begin(text: string): void {
    if (!this.isLineOpen) this.parts.push(this.prefixes.at(-1)!.line);
    this.parts.push(text);
    this.isLineOpen = true;
    this.wouldExtendHtml = false;
  }

  private endLine(): void {
    this.parts.push('\n');
    this.isLineOpen = false;
    this.opensQuoteOrItem = false;
    this.followsLine = true;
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

  /** §6.1 rule 1: the blank line between two blocks, unless it would belong to the HTML block before it. */
  private blankLine(): void {
    if (!this.wouldExtendHtml) this.emptyLine();
    this.wouldExtendHtml = false;
  }

  /** Write `prefix` before each further line, until the container closes. */
  private indent(prefix: string): void {
    const { line, blank } = this.prefixes.at(-1)!;
    const marks = prefix.trimEnd();
    this.prefixes.push({ line: line + prefix, blank: marks === '' ? blank : line + marks });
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
        this.wouldExtendHtml = holdsBlankLines(node.value) && childrenOf(parent.node)[parent.index] === undefined;
        break;
      case 'definition':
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
        this.openList(node, lastMarker);
        break;
      case 'listItem':
        this.openItem(node, parent);
        break;
      case 'footnoteDefinition':
        this.openMarked(node, `[^${node.label}]:`, '    ', true);
        break;
      case 'definitionList':
        this.push(node, true);
        break;
      case 'definitionItem':
        this.openDefinitionItem(node, parent);
        break;
      case 'definitionDetails':
        this.openMarked(node, ':', '  ', !(parent.node as DefinitionItem).tight);
        break;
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
    if (isParagraphBlock(child)) return;
    this.endLine();
    if (frame.isLoose) this.emptyLine();
  }

  /** §6.1 rule 2, §5.1 and §5.3. */
  private writeParagraph(node: ParagraphBlock, parent: Frame): void {
    const { node: around, index } = parent;
    const siblings = childrenOf(around);
    const previous = siblings[index - 2];
    const beginsItem = around.type === 'listItem' &&
      siblings.slice(0, index - 1).every((block) => block.type === 'definition');
    const isTask = beginsItem && around.checked !== undefined;
    // The definitions before it in a tight item begin the same paragraph.
    const mayBeTask = beginsItem && !isTask && (index === 1 || !parent.isLoose);
    const isAlertStart = around.type === 'container' && around.form === 'alert' && index === 1;
    const place = this.linesPlace(previous, parent.isLoose);
    const text = this.inlineText(inlinesOf(node), {
      ...place,
      startsLine: !isTask,
      continuesParagraph: isAlertStart,
      lineAbove: isAlertStart ? alertMarkerLine(around) : place.lineAbove,
      marker: mayBeTask ? 'task' : around.type === 'blockQuote' && index === 1 ? 'alert' : null,
      mayBeCredit: around.type === 'blockQuote' && index > 1 && index === siblings.length &&
        around.attribution === undefined && (around.id === undefined || node.id === undefined),
      mayBeMath: !isTask,
    }, node.id);
    this.firstLineOf(parent, text);
    // §3.8 rule 3: the marker of an alert is no text here, but a shortcut reference.
    if (around.type === 'blockQuote' && index === 1 && reAlertMarker.test(text.split('\n', 1)[0]!)) {
      this.parts[this.parts.length - 1] = '>';
      this.endLine();
    }
    this.lines(text);
  }

  /** The place of the lines of a paragraph, a term or a heading after its sibling `previous`. */
  private linesPlace(previous: ChildNode | undefined, isLoose: boolean): Place {
    return {
      ...CELL,
      form: 'lines',
      startsLine: true,
      startsText: this.parts.length === 0,
      followsLine: this.followsLine,
      lineAbove: previous?.type === 'definition' && !isLoose ? definitionText(previous).split('\n').at(-1)! : null,
      followsTerm: previous !== undefined &&
        (isParagraphBlock(previous) || (previous.type === 'definitionList' && previous.id === undefined)),
    };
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
    const previous = childrenOf(parent.node)[parent.index - 2];
    const lines = this.inlineText(children, this.linesPlace(previous, parent.isLoose), id);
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
  private openQuote(node: BlockQuote | Container, marker: string): void {
    this.begin(marker);
    this.opensQuoteOrItem = true;
    this.push(node, true);
    this.indent('> ');
  }

  /** A container whose first block goes on after its marker and 1 space: an empty one is its marker alone. */
  private openMarked(node: ListItem | FootnoteDefinition | DefinitionDetails, marker: string, indentation: string,
    isLoose: boolean): Frame {
    this.begin(node.children.length === 0 ? marker : `${marker} `);
    const frame = this.push(node, isLoose);
    this.indent(indentation);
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
        this.openQuote(node, `> ${alertMarkerLine(node)}`);
        this.endLine();
        // §3.8 rule 2
        if (first !== undefined && first.type !== 'paragraph') this.emptyLine();
        break;
      }
    }
  }

  /** §6.1 rule 8: a list after a list whose marker was `before`. */
  private openList(node: List, before: string): void {
    this.push(node, !node.tight).followedMarker = before;
  }

  private openItem(node: ListItem, list: Frame): void {
    const { ordered, start } = list.node as List;
    const isTask = node.checked !== undefined;
    let width = 2;
    if (ordered) {
      const marker = `${Math.min(start! + list.index - 1, MAX_NUMBER)}${this.orderedDelimiter(list)}`;
      width = marker.length + 1;
      this.begin(marker);
    } else {
      this.beginWithSlot(list);
    }
    this.opensQuoteOrItem = true;
    const isEmpty = node.children.length === 0 && !isTask;
    if (!isEmpty) this.begin(' ');
    const frame = this.push(node, list.isLoose);
    this.indent(' '.repeat(width));
    if (isTask) frame.box = node.checked === true ? '[x] ' : '[ ] ';
    if (isEmpty) frame.firstLine = EMPTY_LINE;
  }

  private orderedDelimiter(list: Frame): string {
    return list.followedMarker === '.' ? ')' : '.';
  }

  /** §3.5 rules 2 and 3. */
  private openDefinitionItem(node: DefinitionItem, list: Frame): void {
    const outer = this.stack[this.stack.length - 2]!;
    const place = this.linesPlace(childrenOf(outer.node)[outer.index - 2], outer.isLoose);
    const text = this.inlineText(node.term, { ...place, followsTerm: list.index > 1 || place.followsTerm }, node.id);
    if (list.index === 1) this.firstLineOf(outer, text);
    this.lines(text);
    if (!node.tight) this.emptyLine();
    this.push(node, false);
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
        if (node.type === 'footnoteDefinition') this.idLine(node.id);
        break;
      case 'definitionList':
        this.idLine(node.id);
        break;
      case 'container':
        this.closeContainer(frame, node);
        break;
    }
  }

  /** §3.6: the attribution of a quote follows its last child. */
  private closeQuote({ attribution, id }: BlockQuote): void {
    if (this.isLineOpen) this.endLine();
    if (attribution !== undefined) {
      this.emptyLine();
      const place: Place = { ...CELL, form: 'lines', followsLine: false };
      this.lines(`-- ${writeInlines(attribution, place, this.definitions)}`);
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
        this.fill(frame.slots, ':'.repeat(length));
        this.line(':'.repeat(length));
        // A bare colon fence on a line that opens a block quote or a list item closes nothing (§3.2 step 2).
        const outer = this.stack[this.stack.length - 2]!.fenced;
        const wouldClose = containerHeader(node) === '' && !frame.opensAfterMarker;
        if (outer !== null && wouldClose) outer.innerFence = Math.max(outer.innerFence, length);
        break;
      }
      case 'lined':
        this.line('___');
        break;
      case 'alert':
        this.closeQuoteLines(node.id);
        break;
    }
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
  return `[${label}]: ${destinationAndTitle(url, title, '\n')}`;
}

function childrenOf(node: ContainerNode): readonly ChildNode[] {
  return node.children;
}
