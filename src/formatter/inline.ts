import { ParagraphLines, type PlannedLine, type LineContext } from './lines.ts';
import { equalsOnly } from '../parser/paragraph.ts';
import type { InlineWork } from '../parser/inline/work.ts';
import type { Inline } from '../ast.ts';
import { allowsSoftBreak } from '../parser/inline/scanner.ts';
import { openingFlanks, closingFlanks } from '../parser/inline/tokens.ts';
import { codePointBefore, isAsciiBlankCode, isUnicodeWhitespace } from '../parser/inline/unicode.ts';
import { hasUnpairedBracket } from '../parser/inline/lexemes.ts';
import { hasAttrs } from '../parser/resources.ts';
import { isolateDelimiters, type Piece } from './pieces.ts';
import { sweepPieces } from './sweep.ts';
import { boundaryBacktickLeft, boundaryBacktickRight, encodeCellPipes, formatDestination, formatMOpen, formatTitle, longestBacktickRun, validOptionalTitle } from './values.ts';

const delimiters = { em: '*', strong: '**', deletion: '~~', obsolete: '--', insert: '++', mark: '==' } as const;
type SpanKind = keyof typeof delimiters;

function facing(node: Inline | undefined, first: boolean): number {
  if (node === undefined || node.type === 'softBreak' || node.type === 'hardBreak') return -1;
  if (node.type !== 'text') return 0x3c; // structured nodes have punctuation at both edges
  return first ? node.value.codePointAt(0) ?? -1 : codePointBefore(node.value, node.value.length, 0);
}

interface Context {
  breaks: boolean; label: boolean; table: boolean; depth: number; parent?: SpanKind | 'metadataSpan'; underline?: boolean;
  /** The reader's sequence here is that of a label: its bracket is open at every position (§10.5.1). */
  open?: boolean;
}

/**
 * Whether a superscript or subscript with an unpaired bracket stands among these nodes as the reader's sequence
 * has them: directly, or in a span written with paired delimiters. Where a bracket is open it would be no
 * superscript or subscript; an emphasis around it then takes its tags, whose content is a sequence of its own.
 */
function holdsBracketScript(children: readonly Inline[], work: InlineWork): boolean {
  const pending = [children];
  while (pending.length > 0) {
    const nodes = pending.pop()!;
    work.step(nodes.length);
    for (const node of nodes) {
      if ((node.type === 'sup' || node.type === 'sub') && hasUnpairedBracket(node.value)) return true;
      if (node.type === 'deletion' || node.type === 'obsolete' || node.type === 'insert' || node.type === 'mark') pending.push(node.children);
    }
  }
  return false;
}

// A token is written as its node says; whether that spelling is the token is the reader's answer where the sweep
// writes it (`sweepPieces`), not a second check here.
interface Children { children: readonly Inline[]; context: Context }
function* build(pieces: Piece[], children: readonly Inline[], context: Context, work: InlineWork): Generator<Children, boolean> {
  if (children.length === 0) return false;
  const nested = { ...context, depth: context.depth + 1, underline: false };
  const put = (value: string, kind: Piece['kind'] = 'raw', node?: Inline): void => { pieces.push({ kind, value, ...(node && { node }) }); };
  work.step(children.length);
  for (let i = 0; i < children.length; i += 1) {
    const node = children[i]!;
    if ('value' in node) work.step(node.value.length);
    const breaks = context.breaks && allowsSoftBreak(node.type);
    const before = children[i - 1];
    const after = children[i + 1];
    switch (node.type) {
      case 'text':
        if (before?.type === 'text' || !node.value.length || /[\n\r]/u.test(node.value)) return false;
        put(node.value, 'text');
        break;
      case 'softBreak': case 'hardBreak':
        if (!context.breaks || node.type === 'hardBreak' && context.depth > 1 || before === undefined || after === undefined ||
            before.type === 'softBreak' || before.type === 'hardBreak' || after.type === 'softBreak' || after.type === 'hardBreak' ||
            isUnicodeWhitespace(facing(before, false)) || isUnicodeWhitespace(facing(after, true))) return false;
        put(node.type === 'softBreak' ? '\n' : '\\\n', node.type === 'softBreak' ? 'raw' : 'hard');
        break;
      case 'inlineCode': {
        if (!node.value.length || /[\n\r]/u.test(node.value) || before?.type === 'inlineCode') return false;
        const fence = '`'.repeat(longestBacktickRun(node.value, work) + 1);
        put(fence + (boundaryBacktickLeft(node.value, work) ? ' ' : '') + encodeCellPipes(node.value, context.table) +
          (boundaryBacktickRight(node.value, work) ? ' ' : '') + fence, 'raw', node);
        break;
      }
      case 'inlineMath':
        if (!node.value.length || /[\n\r]/u.test(node.value)) return false;
        put('$`' + encodeCellPipes(node.value, context.table) + '`$', 'raw', node);
        break;
      case 'em': case 'strong': case 'obsolete': case 'insert': case 'mark': case 'deletion': {
        if (context.parent === node.type) return false;
        const left = facing(before, false);
        const right = facing(after, true);
        const first = node.children[0];
        const last = node.children.at(-1);
        let delimiter: string = delimiters[node.type];
        let close = delimiter;
        let underline = false;
        if (node.type === 'em' || node.type === 'strong') {
          const soleStrong = node.type === 'em' && first?.type === 'strong' && node.children.length === 1;
          const image = children[i - 2];
          const caption = before?.type === 'hardBreak' && image?.type === 'inlineImage' && image.attrs === undefined &&
            (i === 2 || children[i - 3]?.type === 'softBreak' || children[i - 3]?.type === 'hardBreak');
          if (!openingFlanks(left, facing(first, true)) || !closingFlanks(facing(last, false), right) || caption || !soleStrong && (after?.type === 'em' || after?.type === 'strong') ||
              first === last && first?.type === 'text' && /^[*_]+$/u.test(first.value) && !(context.underline && !first.value.includes('_')) ||
              soleStrong && first.children.some(child => child.type === 'em') ||
              context.underline && ([first, last].some(edge => edge && edge.type in delimiters)) ||
              context.open && holdsBracketScript(node.children, work)) {
            delimiter = node.type === 'em' ? '<i>' : '<b>';
            close = node.type === 'em' ? '</i>' : '</b>';
          } else if (context.underline && node.type === 'strong') {
            delimiter = '__'; close = delimiter;
          } else underline = soleStrong;
        }
        const isolated = delimiter[0] === '<';
        put(delimiter, isolated ? 'enter' : 'open', node);
        yield { children: node.children, context: { ...nested, parent: node.type, underline, breaks, open: !isolated && context.open === true } };
        put(close, isolated ? 'leave' : 'close', node);
        break;
      }
      case 'sup': case 'sub': {
        const d = node.type === 'sup' ? '^' : '~';
        put(d + encodeCellPipes(node.value, context.table) + d, 'raw', node);
        break;
      }
      case 'link': case 'inlineImage': {
        const image = node.type === 'inlineImage';
        if (!image && context.label || node.attrs !== undefined && !hasAttrs(node.attrs)) return false;
        const label = image ? node.alt : node.children;
        const download = !image && node.download === true;
        if (!image && !download && (node.attrs !== undefined || !label.length)) return false;
        const dest = formatDestination(image ? node.src : node.href, context.table, work);
        if (dest === null || !validOptionalTitle(node.title, work)) return false;
        const wrapped = download || node.attrs !== undefined;
        if (wrapped) {
          const opener = formatMOpen(download ? 'download' : null, node.attrs ?? {}, download ? 'download' : 'image', work, context.table);
          if (opener === null) return false;
          pieces.push({ kind: 'enter', value: opener, primary: true });
        }
        put(image ? '![' : '[', 'enter');
        if (label.length) yield { children: label, context: { breaks, label: true, table: context.table, depth: nested.depth, open: true } };
        put('](' + dest + formatTitle(node.title, context.table, work) + ')', 'leave');
        if (wrapped) put('</m>', 'leave');
        break;
      }
      case 'autolink':
        if (context.label) return false;
        put('<' + encodeCellPipes(node.value, context.table) + '>', 'raw', node);
        break;
      case 'footnoteReference':
        if (context.label || isAsciiBlankCode(facing(before, false))) return false;
        put('[^' + node.identifier + ']', 'raw', node);
        break;
      case 'metadataSpan': {
        if (context.parent === node.type || node.children.length === 1 && node.children[0].type === 'inlineImage' && !node.children[0].attrs) return false;
        const opener = formatMOpen(null, node.attrs, 'generic', work, context.table);
        if (opener === null) return false;
        put(opener, 'enter');
        yield { children: node.children, context: { ...nested, parent: node.type, breaks, open: false } };
        put('</m>', 'leave');
        break;
      }
      default: return false;
    }
  }
  return true;
}

interface InlineOptions { footnote?: boolean; breaks?: boolean; label?: boolean; table?: boolean; edges?: boolean; initialReference?: boolean }

export function inlinePieces(children: readonly Inline[], work: InlineWork,
  { breaks = false, label = false, table = false, edges = false }: InlineOptions = {}): Piece[] | null {
  if (edges && (isUnicodeWhitespace(facing(children[0], true)) || isUnicodeWhitespace(facing(children.at(-1), false)))) return null;
  const pieces: Piece[] = [];
  if (children.length === 0) return pieces;
  const stack = [build(pieces, children, { breaks, label, table, depth: 1, open: label }, work)];
  while (stack.length) {
    work.step();
    const frame = stack.at(-1)!.next();
    if (frame.done) {
      if (!frame.value) return null;
      stack.pop();
    } else stack.push(build(pieces, frame.value.children, frame.value.context, work));
  }
  return isolateDelimiters(pieces, work) ? pieces : null;
}

export type InlinePlanner = (children: readonly Inline[], options?: InlineOptions) => string | null;

export function inlinePlanner(work: InlineWork): InlinePlanner {
  return (children, options = {}) => {
    const pieces = inlinePieces(children, work, options);
    return pieces?.length ? sweepPieces(pieces, options.table === true, work, options) : null;
  };
}

export function planParagraph(children: readonly Inline[], work: InlineWork, context: LineContext, documentStart = false): PlannedLine[] | null {
  const paragraph = new ParagraphLines(context, work);
  const only = children.length === 1 ? children[0] : undefined;
  if (only?.type === 'text' && equalsOnly(only.value, 0, only.value.length, work)) {
    if (!paragraph.prepend({ value: only.value, text: new Uint8Array(only.value.length).fill(1) }, true)) return null;
  } else {
    const pieces = inlinePieces(children, work, { edges: true, breaks: true });
    if (!pieces?.length || sweepPieces(pieces, false, work, { paragraph, documentStart }) === null) return null;
  }
  // The block writer retains only finished lines, without a reference to the run.
  for (const line of paragraph.lines) delete line.onEscape;
  return paragraph.lines.reverse();
}
