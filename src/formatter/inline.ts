import type { InlineWork } from '../parser/inline/work.ts';
import type { Inline } from '../ast.ts';
import { InlineTables } from '../parser/inline/boundaries.ts';
import { isIdentifier } from '../parser/block-id.ts';
import { atomic, isEmailAutolink, isUrlAutolink } from '../parser/inline/tokens.ts';
import { characterClass, codePointBefore, isUnicodeWhitespace } from '../parser/inline/unicode.ts';
import { hasAttrs } from '../parser/resources.ts';
import { renderPieces, isolateDelimiters, type Piece, type Surface } from './pieces.ts';
import { boundaryBacktickLeft, boundaryBacktickRight, cellPipes, formatDestination, formatMOpen, formatTitle, longestBacktickRun, validOptionalTitle } from './values.ts';

export class InlineFrameBudgetError extends Error {}
const delimiters = { em: '*', strong: '**', deletion: '~~', obsolete: '--', insert: '++', mark: '==' } as const;
type SpanKind = keyof typeof delimiters;

function facing(node: Inline | undefined, first: boolean): number {
  if (node === undefined || node.type === 'softBreak' || node.type === 'hardBreak') return -1;
  if (node.type !== 'text') return 0x3c; // structured nodes have punctuation at both edges
  return first ? node.value.codePointAt(0) ?? -1 : codePointBefore(node.value, node.value.length, 0);
}

// Keep the canonical protection of text immediately adjacent to these carriers.
function carrier(node: Inline | undefined): string {
  switch (node?.type) {
    case 'em': case 'strong': return '*';
    case 'sup': return '^';
    case 'sub': return '~';
    case 'obsolete': case 'deletion': case 'mark': case 'insert': return delimiters[node.type][0]!;
    case 'inlineMath': case 'inlineCode': return '$';
    case 'link': case 'inlineImage': return '!';
    default: return '';
  }
}

interface Context { breaks: boolean; label: boolean; table: boolean; depth: number; parent?: SpanKind | 'metadataSpan'; underline?: boolean }

interface Children { children: readonly Inline[]; context: Context }
function* build(pieces: Piece[], children: readonly Inline[], context: Context, work: InlineWork): Generator<Children, boolean> {
  if (children.length === 0) return false;
  const nested = { ...context, depth: context.depth + 1, underline: false };
  const put = (value: string, kind: Piece['kind'] = 'raw'): void => { pieces.push({ kind, value }); };
  work.step(children.length);
  for (let i = 0; i < children.length; i += 1) {
    const node = children[i]!;
    if ('value' in node) work.step(node.value.length);
    const before = children[i - 1];
    const after = children[i + 1];
    switch (node.type) {
      case 'text':
        if (before?.type === 'text' || !node.value.length || /[\n\r]/u.test(node.value)) return false;
        pieces.push({ kind: 'text', value: node.value, label: context.label, lead: carrier(before), tail: carrier(after) });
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
        put(fence + (boundaryBacktickLeft(node.value, work) ? ' ' : '') + cellPipes(node.value, context.table) +
          (boundaryBacktickRight(node.value, work) ? ' ' : '') + fence);
        break;
      }
      case 'inlineMath':
        if (!node.value.length || /[\n\r]/u.test(node.value) || node.value.includes('`$')) return false;
        put('$`' + cellPipes(node.value, context.table) + '`$');
        break;
      case 'em': case 'strong': case 'obsolete': case 'insert': case 'mark': case 'deletion': {
        if (context.parent === node.type) return false;
        const left = facing(before, false);
        const right = facing(after, true);
        const first = node.children[0];
        const last = node.children.at(-1);
        const tight = characterClass(facing(first, true)) !== 'S' && characterClass(facing(last, false)) !== 'S';
        const flank = characterClass(left) !== 'W' && characterClass(right) !== 'W';
        let delimiter: string = delimiters[node.type];
        let close = delimiter;
        let underline = false;
        if (node.type === 'em' || node.type === 'strong') {
          const soleStrong = node.type === 'em' && first?.type === 'strong' && node.children.length === 1;
          const image = children[i - 2];
          const caption = before?.type === 'hardBreak' && image?.type === 'inlineImage' && image.attrs === undefined &&
            (i === 2 || children[i - 3]?.type === 'softBreak' || children[i - 3]?.type === 'hardBreak');
          if (!tight || !flank || caption || !soleStrong && (after?.type === 'em' || after?.type === 'strong') ||
              first === last && first?.type === 'text' && /^[*_]+$/u.test(first.value) && !(context.underline && !first.value.includes('_')) ||
              soleStrong && first.children.some(child => child.type === 'em') ||
              context.underline && ([first, last].some(edge => edge && edge.type in delimiters))) {
            delimiter = node.type === 'em' ? '<i>' : '<b>';
            close = node.type === 'em' ? '</i>' : '</b>';
          } else if (context.underline && node.type === 'strong') {
            delimiter = '__'; close = delimiter;
          } else underline = soleStrong;
        } else if (!tight || !flank || node.type === 'obsolete' && (left === 0x2d || before?.type === 'obsolete')) return false;
        const isolated = delimiter[0] === '<';
        put(delimiter, isolated ? 'enter' : 'open');
        yield { children: node.children, context: { ...nested, parent: node.type, underline,
          breaks: context.breaks && (node.type === 'em' || node.type === 'strong' || node.type === 'deletion') } };
        put(close, isolated ? 'leave' : 'close');
        break;
      }
      case 'sup': case 'sub': {
        const d = node.type === 'sup' ? '^' : '~';
        if (context.table && node.value.includes('\\|')) return false;
        const token = d + cellPipes(node.value, context.table) + d;
        if (atomic(token, 0, token.length, d.charCodeAt(0), work)?.end !== token.length) return false;
        put(token);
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
          const opener = formatMOpen(download ? 'download' : null, node.attrs ?? {}, download ? 'download' : 'image', work);
          if (opener === null) return false;
          put(opener, 'enter');
        }
        put(image ? '![' : '[', 'enter');
        if (label.length) yield { children: label, context: { breaks: context.breaks, label: true, table: context.table, depth: nested.depth } };
        put('](' + dest + formatTitle(node.title, context.table, work) + ')', 'leave');
        if (wrapped) put('</m>', 'leave');
        break;
      }
      case 'autolink':
        if (context.label || !(node.kind === 'url' ? isUrlAutolink(node.value, work) : isEmailAutolink(node.value, work))) return false;
        put('<' + cellPipes(node.value, context.table) + '>');
        break;
      case 'footnoteReference':
        if (context.label || !isIdentifier(node.identifier) || before?.type === 'text' && /[ \t]$/u.test(before.value)) return false;
        put('[^' + node.identifier + ']');
        break;
      case 'metadataSpan': {
        if (context.parent === node.type || node.children.length === 1 && node.children[0].type === 'inlineImage' && !node.children[0].attrs) return false;
        const opener = formatMOpen(null, node.attrs, 'generic', work);
        if (opener === null) return false;
        put(opener, 'enter');
        yield { children: node.children, context: { ...nested, parent: node.type } };
        put('</m>', 'leave');
        break;
      }
      default: return false;
    }
  }
  return true;
}

interface InlineOptions { breaks?: boolean; label?: boolean; table?: boolean; edges?: boolean }
export type InlinePlanner = (children: readonly Inline[], options?: InlineOptions) => Surface | null;

export function inlinePlanner(maxFrames: number, work: InlineWork): InlinePlanner {
  return (children, { breaks = false, label = false, table = false, edges = false } = {}) => {
    if (edges && (isUnicodeWhitespace(facing(children[0], true)) || isUnicodeWhitespace(facing(children.at(-1), false)))) return null;
    const pieces: Piece[] = [];
    const stack = [build(pieces, children, { breaks, label, table, depth: 1 }, work)];
    while (stack.length) {
      work.step();
      if (stack.length > maxFrames) throw new InlineFrameBudgetError();
      const frame = stack.at(-1)!.next();
      if (frame.done) {
        if (!frame.value) return null;
        stack.pop();
      } else stack.push(build(pieces, frame.value.children, frame.value.context, work));
    }
    if (!isolateDelimiters(pieces, work)) return null;
    const surface = renderPieces(pieces, table, work);
    if (surface && label) {
      // A nested raw '[' can claim the outer destination. Include it in the label probe.
      const closed = surface.value + '](u)';
      if (new InlineTables(closed, 0, closed.length, work).labelEnd(0) !== surface.value.length) return null;
    }
    return surface;
  };
}
