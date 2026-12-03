import type { Inline } from '../ast.ts';
import type { InlineWork } from '../parser/inline/work.ts';
import { canOpen, closingFlanks, delimiterAt, rawTagLength, type RawOpener } from '../parser/inline/tokens.ts';
import { codePointBefore } from '../parser/inline/unicode.ts';

/**
 * One part of a run as the tree orders it: Text, a token without inline content (`raw`, with its node; a line ending
 * is a `raw` without one), a paired delimiter (`open`, `close`), the opener and the closer of a scope (`enter`,
 * `leave`: a label or a wrapper), or a hard break.
 */
export interface Piece {
  kind: 'raw' | 'text' | 'open' | 'close' | 'enter' | 'leave' | 'hard' | 'boundary';
  /** Block syntax separates inline scopes. A wrapper may also own the primary line’s raw tag search. */
  wrapper?: 'start' | 'end' | 'caption';
  value: string;
  node?: Inline;
  /** A wrapper whose content is one primary: the reader reads the wrapper and the primary's label as one scope (§4.3, §4.4). */
  primary?: boolean;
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

export interface Surface {
  value: string;
  text: Uint8Array;
  /** A paragraph still on the sweep reports insertions by distance from line end. */
  onEscape?: (fromEnd: number) => void;
}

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
  for (let i = positions.length - 1; i >= 0; i--) {
    surface.onEscape?.(surface.value.length - positions[i]! + positions.length - 1 - i);
  }
  return { ...surface, value: parts.join(''), text };
}

interface Tag { open: boolean; piece: Piece; position: number }

/**
 * The `<` of Text that must be written as a reference: a wrapper's closer is searched among all tags of its kind,
 * escaped or not and inside literal tokens too, so a surplus tag inside a wrapper would end it elsewhere. Every
 * balanced pair stays as it is; only Text can hide a surplus tag.
 */
type TagEscapes = Map<Piece, Map<number, RawOpener>>;

export function entityEscapes(pieces: readonly Piece[], work: InlineWork, table: boolean): TagEscapes | null {
  const escapes: TagEscapes = new Map();
  for (const [opener, closer] of [['<m', '</m>'], ['<i>', '</i>'], ['<b>', '</b>']] as const) {
    const frames: Tag[][] = [];
    work.step(pieces.length);
    for (const piece of pieces) {
      if ((piece.kind === 'enter' || piece.wrapper === 'start') && piece.value.startsWith(opener)) {
        frames.push([]);
        continue;
      }
      if ((piece.kind === 'leave' && piece.value === closer || (piece.wrapper === 'end' || piece.wrapper === 'caption') && opener === '<m')) {
        const tags = frames.pop()!;
        if (!balanceTags(tags, opener, escapes, work, piece.wrapper === 'caption')) return null;
        continue;
      }
      const tags = frames.at(-1);
      if (tags) collectRawTags(piece, opener, closer, tags, work, table);
    }
  }
  return escapes;
}

function collectRawTags(piece: Piece, opener: RawOpener, closer: string, tags: Tag[], work: InlineWork, table: boolean): void {
  work.step(piece.value.length);
  for (let pos = piece.value.indexOf('<'); pos >= 0;) {
    const marker = rawTagLength(piece.value, pos, piece.value.length, opener, closer, work, table);
    if (marker) tags.push({ open: marker > 0, piece, position: pos });
    pos = piece.value.indexOf('<', pos + Math.max(1, Math.abs(marker)));
  }
}

function balanceTags(tags: Tag[], opener: RawOpener, escapes: TagEscapes, work: InlineWork, caption: boolean): boolean {
  work.step(tags.length * (caption ? 1 : 2));
  // A prefix needs at least as many openers as closers. The reverse scan
  // enforces the corresponding suffix constraint after surplus closes are hidden.
  for (const forward of caption ? [true] : [true, false]) {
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
          const positions = escapes.get(extra.piece) ?? new Map<number, RawOpener>();
          positions.set(extra.position, opener);
          escapes.set(extra.piece, positions);
        }
      }
    }
  }
  return true;
}
