import type { InlineWork } from '../parser/inline/work.ts';
import { InlineTables } from '../parser/inline/boundaries.ts';
import {
  atomic, bracketAutolink, canClose, canOpen, closingFlanks, delimiterAt, emailAutolinkCandidate, emphasisTag,
  escapable, footnoteEnd, isInlineStart, literalDelimiterEscape, rawTagLength, startsInlineMath, urlSchemeLength, type RawOpener,
} from '../parser/inline/tokens.ts';
import { scanEntity } from '../parser/inline/entities.ts';
import { characterClass, codePointBefore, isUnicodeWhitespace } from '../parser/inline/unicode.ts';
import { startsMOpen } from '../parser/resources.ts';

export interface Piece {
  kind: 'raw' | 'text' | 'open' | 'close' | 'enter' | 'leave' | 'hard';
  value: string;
  label?: boolean;
  lead?: string;
  tail?: string;
}
/**
 * A delimiter that would close an enclosing frame needs its own scope.
 * Select the nearest intervening emphasis carrier, which can use a raw tag.
 * Frame indices increase in every stack, including when an ancestor is promoted.
 */
export function isolateDelimiters(pieces: Piece[], work: InlineWork): boolean {
  work.step(pieces.length);
  const live = new Map<string, number[]>();
  const frames: number[] = [];
  const emphasis: number[] = [];
  const islands: number[] = [];
  const promoted = new Set<number>();
  for (let i = 0; i < pieces.length; i += 1) {
    const piece = pieces[i]!;
    if (piece.kind === 'enter') islands.push(i);
    if (piece.kind === 'leave') islands.pop();
    if (piece.kind === 'open') {
      const d = piece.value;
      const convertible = d === '*' || d === '**' || d === '__';
      const stack = live.get(d) ?? [];
      live.set(d, stack);
      const barrier = islands.at(-1) ?? -1;
      const top = frames.at(-1) ?? -1;
      const before = pieces[i - 1]?.value ?? '';
      const after = pieces[i + 1]?.value ?? '';
      const prev = codePointBefore(before, before.length, 0);
      const same = stack.at(-1) ?? -1;
      const underscore = pieces[i + 1]?.kind === 'text' && after[0] === '_' ? delimiterAt(after, 0, after.length) : null;
      const escaped = underscore !== null && (after.length === 1 || canOpen(after, 0, underscore, 0, after.length));
      const afterCp = escaped ? 0x5c : after.codePointAt(0) ?? -1;
      const conflicts = same > barrier && closingFlanks(prev, afterCp);
      const closesEm = top > barrier && pieces[top]!.value === '*' && d === '**' && closingFlanks(prev, 0x2a);
      if (conflicts || closesEm) {
        const isolate = convertible ? i : emphasis.at(-1) ?? -1;
        if (isolate < (closesEm ? top : same)) return false;
        const open = pieces[isolate]!;
        const tag = open.value === '*' ? 'i' : 'b';
        promoted.add(isolate);
        open.kind = 'enter'; open.value = '<' + tag + '>';
        islands.push(isolate);
      }
      if (convertible) emphasis.push(i);
      frames.push(i);
      stack.push(i);
    } else if (piece.kind === 'close') {
      const open = frames.pop()!;
      live.get(piece.value)!.pop();
      if (emphasis.at(-1) === open) emphasis.pop();
      if (promoted.has(open)) {
        piece.kind = 'leave';
        piece.value = pieces[open]!.value === '<i>' ? '</i>' : '</b>';
        islands.pop();
      }
    }
  }
  return true;
}

export interface Surface { value: string; text: Uint8Array }

/** All insertions after assembly go through this ownership check. */
export function insertBackslashes(surface: Surface, positions: readonly number[], work: InlineWork): Surface | null {
  if (!positions.length) return surface;
  work.step(positions.length + surface.value.length);
  const parts: string[] = [];
  const text = new Uint8Array(surface.value.length + positions.length);
  let from = 0;
  for (let i = 0; i < positions.length; i += 1) {
    const pos = positions[i]!;
    if (surface.text[pos] !== 1) return null;
    parts.push(surface.value.slice(from, pos), '\\', surface.value[pos]!);
    text.set(surface.text.subarray(from, pos), from + i);
    from = pos + 1;
  }
  parts.push(surface.value.slice(from));
  text.set(surface.text.subarray(from), from + positions.length);
  return { value: parts.join(''), text };
}

interface Range { start: number; end: number; terminator?: number; last?: Map<string, number> }
interface Located { piece: Piece; start: number; end: number; slice: Range; body?: Range }

interface Tag { open: boolean; piece: Piece; position: number }

/** A raw reader sees balanced tags even inside literal tokens. Preserve every
 * balanced pair. Only Text can hide a surplus marker from the enclosing reader. */
function entityEscapes(pieces: readonly Piece[], work: InlineWork): Map<Piece, Set<number>> | null {
  const escapes = new Map<Piece, Set<number>>();
  for (const [opener, closer] of [['<m', '</m>'], ['<i>', '</i>'], ['<b>', '</b>']] as const) {
    const frames: Tag[][] = [];
    work.step(pieces.length);
    for (const piece of pieces) {
      if (piece.kind === 'enter' && piece.value.startsWith(opener)) {
        frames.push([]);
        continue;
      }
      if (piece.kind === 'leave' && piece.value === closer) {
        const tags = frames.pop()!;
        if (!balanceTags(tags, escapes, work)) return null;
        continue;
      }
      const tags = frames.at(-1);
      if (tags) collectRawTags(piece, opener, closer, tags, work);
    }
  }
  return escapes;
}

function collectRawTags(piece: Piece, opener: RawOpener, closer: string, tags: Tag[], work: InlineWork): void {
  work.step(piece.value.length);
  for (let pos = piece.value.indexOf('<'); pos >= 0;) {
    const marker = rawTagLength(piece.value, pos, piece.value.length, opener, closer, work);
    if (marker) tags.push({ open: marker > 0, piece, position: pos });
    pos = piece.value.indexOf('<', pos + Math.max(1, Math.abs(marker)));
  }
}

function balanceTags(tags: Tag[], escapes: Map<Piece, Set<number>>, work: InlineWork): boolean {
  work.step(2 * tags.length);
  // A prefix needs at least as many openers as closers. The reverse scan
  // enforces the corresponding suffix constraint after surplus closes are hidden.
  for (const forward of [true, false]) {
    let depth = 0;
    const removable: Tag[] = [];
    for (let i = 0; i < tags.length; i += 1) {
      const tag = tags[forward ? i : tags.length - 1 - i]!;
      if (escapes.get(tag.piece)?.has(tag.position)) continue;
      if (tag.open === forward) depth += 1;
      else {
        if (tag.piece.kind === 'text') removable.push(tag);
        if (depth > 0) depth -= 1;
        else {
          const extra = removable.pop();
          if (!extra) return false;
          const positions = escapes.get(extra.piece) ?? new Set<number>();
          positions.add(extra.position);
          escapes.set(extra.piece, positions);
        }
      }
    }
  }
  return true;
}

function writeLiteral(piece: Piece, prev: Piece | undefined, next: Piece | undefined, table: boolean,
  start: number, lineStart: number, entities: ReadonlySet<number> | undefined, write: (value: string, text: number) => void, work: InlineWork): void {
  const { value } = piece;
  work.step(value.length);
  let lastAngle: number | undefined;
  let literal: InlineTables | undefined;
  let pair = -1;
  let complete = false;
  let from = 0;
  for (let i = 0; i < value.length; i += 1) {
    const c = value[i]!;
    const first = i === 0;
    const last = i === value.length - 1;
    // Literal escapes protect inline starts, piece edges, label closers and table pipes.
    if (!first && !last && c !== ']' && c !== '|' && !isInlineStart(value.charCodeAt(i))) continue;
    let replacement: string | undefined;
    const looseHyphen = last && i > 0 && next?.kind === 'close' && next.value === '--' &&
      isUnicodeWhitespace(codePointBefore(value, i, 0));
    const edge = first && (c === piece.lead || prev?.kind === 'open' && (prev.value === '*' || prev.value === '--') && prev.value[0] === c) ||
      last && (c === piece.tail || next?.kind === 'close' && next.value[0] === c && !looseHyphen);
    if (first && start === lineStart && next?.kind === 'hard' && /^\\+$/u.test(value)) replacement = '&#92;';
    else if (last && first && c === '_' && prev?.kind === 'open' && next?.kind === 'close' && prev.value !== '__') replacement = '\\_';
    else if (edge || c === '$' && startsInlineMath(value, i, value.length) || c === '`' || table && c === '|' || piece.label && (c === '[' || c === ']')) replacement = '\\' + c;
    else if (c === '[') {
      if (pair < i) {
        const next = value.indexOf('](', i + 1);
        pair = next < 0 ? value.length : next;
        complete = next >= 0 && (literal ??= new InlineTables(value, 0, value.length, work)).destinations.closesParentheses(next + 1);
      }
      if (complete || value[i + 1] === '^' && footnoteEnd(value, i, value.length, work) >= 0) replacement = '\\[';
    }
    else if (c === '\\') {
      const beforeBreak = next?.value === '\n' || next?.kind === 'hard';
      const endsReader = !next || next.kind === 'leave' && next.value.startsWith('</');
      const atBoundary = beforeBreak ? start + i > lineStart || next?.kind === 'hard' : !endsReader || value.length === 1;
      if (last ? atBoundary : escapable(value.charCodeAt(i + 1))) replacement = '\\\\';
    } else if (c === '<') {
      const tag = emphasisTag(value, i, value.length);
      const m = startsMOpen(value, i, value.length);
      if (entities?.has(i)) replacement = '&lt;';
      else if (tag || m || urlSchemeLength(value, i + 1, value.length) &&
          (lastAngle ??= value.lastIndexOf('>')) > i) replacement = '\\<';
    } else if (c === '&' && scanEntity(value, i, value.length, work).kind === 'decoded') replacement = '\\&';
    const delimiter = replacement === undefined ? delimiterAt(value, i, value.length) : null;
    if (delimiter !== null) {
      if (canOpen(value, i, delimiter, 0, value.length)) replacement = literalDelimiterEscape(delimiter);
      else if (delimiter.length === 2 && i + 2 === value.length && c === piece.tail) replacement = ('\\' + c).repeat(2);
      // Commit the whole run, as the scanner does, including a non-opening pair.
      if (replacement === undefined) { i += delimiter.length - 1; continue; }
    }
    if (replacement === undefined) continue;
    write(value.slice(from, i), 1);
    if (delimiter?.length === 2 && replacement.length === 3) {
      write(replacement.slice(0, 2), 0);
      write(replacement[2]!, 1);
    } else write(replacement, 0);
    i += (delimiter?.length ?? 1) - 1;
    from = i + 1;
  }
  write(value.slice(from), 1);
}

function assemble(pieces: readonly Piece[], table: boolean, entities: Map<Piece, Set<number>>, work: InlineWork) {
  const parts: string[] = [];
  const owned: number[] = [];
  const located: Located[] = [];
  const ranges: Range[] = [{ start: 0, end: 0 }];
  let lineStart = 0;
  const write = (value: string, text: number): void => {
    parts.push(value);
    work.step(value.length);
    for (let i = 0; i < value.length; i += 1) owned.push(text);
  };
  work.step(pieces.length);
  for (let p = 0; p < pieces.length; p += 1) {
    const piece = pieces[p]!;
    const { value, kind } = piece;
    const start = owned.length;
    if (kind === 'leave') {
      const inner = ranges.pop()!;
      inner.end = start; inner.terminator = p;
    }
    if (kind === 'hard') ranges.pop()!.end = start;
    const slice = ranges.at(-1) ?? { start, end: start };
    if (kind === 'text') writeLiteral(piece, pieces[p - 1], pieces[p + 1], table, start, lineStart, entities.get(piece), write, work);
    else write(value, 0);
    const end = owned.length;
    const span: Located = { piece, start, end, slice };
    located.push(span);
    if (kind === 'enter' || kind === 'hard') {
      span.body = { start: end, end };
      ranges.push(span.body);
    }
    if (kind === 'hard' || value === '\n') lineStart = end;
  }
  ranges[0]!.end = owned.length;
  return { source: parts.join(''), owned, located };
}

function indexDelimiters(source: string, owned: readonly number[], located: readonly Located[], work: InlineWork): void {
  work.step(located.length);
  // A literal opener at a sibling boundary can survive unmatched at the slice root.
  // Only a later token visible to that root can change the recovered text.
  const depths = new Map<Range, number>();
  for (const { piece, start, end, slice } of located) {
    const depth = depths.get(slice) ?? 0;
    const mark = (d: string, pos: number): void => { (slice.last ??= new Map()).set(d, pos); };
    if (piece.kind === 'close') depths.set(slice, depth - 1);
    if (piece.kind === 'open') {
      const d = piece.value;
      if (!depth || canClose(source, start, d, slice.start, slice.end)) mark(d, start);
      if (!depth && d === '**' && canClose(source, start, '*', slice.start, slice.end)) mark('*', start);
      depths.set(slice, depth + 1);
    }
    if (piece.kind === 'enter' && depth === 0 && (piece.value === '<i>' || piece.value === '<b>')) {
      mark(piece.value === '<i>' ? '*' : '**', start);
      mark(piece.value === '<i>' ? '_' : '__', start);
    }
    if (piece.kind === 'text') {
      work.step(end - start);
      // The scanner's start set includes the first character of every delimiter closer.
      for (let pos = start; pos < end; pos += 1) {
        if (!owned[pos] || !isInlineStart(source.charCodeAt(pos))) continue;
        const d = delimiterAt(source, pos, slice.end);
        if (d && canClose(source, pos, d, slice.start, slice.end)) mark(d, pos);
      }
    }
  }
}

export function renderPieces(pieces: readonly Piece[], table: boolean, work: InlineWork): Surface | null {
  const entities = entityEscapes(pieces, work);
  if (entities === null) return null;
  const { source, owned, located } = assemble(pieces, table, entities, work);
  const boundaries = new InlineTables(source, 0, source.length, work, owned);
  indexDelimiters(source, owned, located, work);
  work.step(located.length);
  const marks = new Uint8Array(source.length);
  let frames: string[] = [];
  let counts = new Map<string, number>();
  const parents: { frames: string[]; counts: Map<string, number> }[] = [];
  let ancestor = '';
  const ancestors: string[] = [];
  for (let index = 0; index < located.length; index += 1) {
    const { piece, start, end, slice } = located[index]!;
    switch (piece.kind) {
      case 'open':
        if (!frames.length && (piece.value === ancestor || piece.value === '__' && ancestor === '**')) return null;
        frames.push(piece.value);
        counts.set(piece.value, (counts.get(piece.value) ?? 0) + 1);
        continue;
      case 'close':
        frames.pop();
        counts.set(piece.value, counts.get(piece.value)! - 1);
        continue;
      case 'enter': {
        const inner = located[index]!.body!;
        const close = located[inner.terminator!]!;
        if (piece.value.startsWith('<')) {
          const tag = piece.value.startsWith('<m') ? '<m' : piece.value === '<i>' ? '<i>' : '<b>';
          if (boundaries.wrapperEnd(tag, end) !== close.start) return null;
        } else if (boundaries.labelEnd(end) !== close.start) return null;
        ancestors.push(ancestor);
        const active = frames.at(-1) ?? ancestor;
        if (piece.value === '<i>' || piece.value === '<b>') {
          ancestor = piece.value === '<i>' ? '*' : '**';
          if (ancestor === active || ancestor === '**' && active === '__') return null;
        } else if (!piece.value.startsWith('<m')) ancestor = '';

        parents.push({ frames, counts });
        frames = []; counts = new Map();
        continue;
      }
      case 'leave':
        ({ frames, counts } = parents.pop()!);
        ancestor = ancestors.pop()!;
        continue;
      case 'text': break;
      default: continue;
    }
    work.step(end - start);
    // Bracketed forms, bare URLs, math, delimiter runs and atomic sup/sub start in the scanner's set.
    for (let pos = start; pos < end; pos += 1) {
      if (owned[pos] !== 1 || !isInlineStart(source.charCodeAt(pos))) continue;
      const c = source[pos]!;
      if (c === '[') {
        const close = boundaries.labelEnd(pos + 1);
        const literalClose = boundaries.literalLabelEnd(pos + 1);
        if (literalClose >= 0 && literalClose < slice.end && source[literalClose + 1] === '(' ||
            close >= 0 && close < slice.end && source[close + 1] === '(' ||
            source.startsWith('[^', pos) && footnoteEnd(source, pos, slice.end, work) >= 0) marks[pos] = 1;
      } else if (c === '<') {
        const close = boundaries.angleClose(pos);
        if (close >= 0 && close < slice.end && (bracketAutolink(source, pos, close, work) ||
            emailAutolinkCandidate(source.slice(pos + 1, close)))) marks[pos] = 1;
      } else if (c === 'h') {
        const scheme = urlSchemeLength(source, pos, slice.end);
        if (scheme && (pos === start || characterClass(codePointBefore(source, pos, slice.start)) !== 'W')) marks[pos + scheme - 3] = 1;
      } else if (c === '$' && startsInlineMath(source, pos, slice.end)) marks[pos] = 1;
      else {
        const d = delimiterAt(source, pos, slice.end);
        const top = frames.at(-1);
        const closesTop = top && source.startsWith(top, pos) && canClose(source, pos, top, slice.start, slice.end);
        const closesFrame = d && counts.get(d) && canClose(source, pos, d, slice.start, slice.end);
        const repeatsAncestor = ancestor === d || ancestor === '*' && d === '_' || ancestor === '**' && d === '__';
        const opensFrame = d && canOpen(source, pos, d, slice.start, slice.end) &&
          (top !== undefined || repeatsAncestor || (slice.last?.get(d) ?? -1) >= pos + d.length);
        if (closesTop || closesFrame || opensFrame) {
          marks[pos] = 1;
          if ((d === '**' || d === '~~') && pos + 1 < end && owned[pos + 1] === 1) marks[++pos] = 1;
        } else if ((c === '^' || c === '~') && atomic(source, pos, slice.end, c.charCodeAt(0), work)) {
          marks[pos] = 1;
        } else if (d !== null) pos += d.length - 1;
      }
    }
  }
  // An escape between two adjacent carets (or tildes) gives the formerly empty
  // atomic span a backslash body. Protect its opener too, working from right to left.
  const escapes: number[] = [];
  work.step(marks.length);
  for (let pos = marks.length - 1; pos >= 0; pos -= 1) {
    if (marks[pos + 1] && owned[pos] && source[pos] === source[pos + 1] &&
        (source[pos] === '^' || source[pos] === '~')) marks[pos] = 1;
    if (marks[pos]) escapes.push(pos);
  }
  escapes.reverse();
  const surface = { value: source, text: Uint8Array.from(owned) };
  return insertBackslashes(surface, escapes, work);
}
