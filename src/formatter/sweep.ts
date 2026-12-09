import type { Inline } from '../ast.ts';
import { headingSuffixAt } from '../parser/block-id.ts';
import { closingHashes } from '../parser/blocks.ts';
import { InlineTables } from '../parser/inline/boundaries.ts';
import type { InlineClosers } from '../parser/inline/brackets.ts';
import { characterReference, longestReference } from '../parser/inline/entities.ts';
import { GrowingFill } from '../parser/inline/markers.ts';
import { beginsAt, readToken, type Beginning, type InlineContext, type Kind, type ReaderRun, type ReaderScope, type TokenBreaks } from '../parser/inline/scanner.ts';
import { delimiterAt, escapable, footnoteEnd, isInlineStart, mayBeginInline, literalDelimiterEscape, rawTagLength } from '../parser/inline/tokens.ts';
import type { InlineWork } from '../parser/inline/work.ts';
import { hardBreakStart } from '../parser/paragraph.ts';
import { guardDefinition, planBrackets, type BracketPlan } from './bracket-plan.ts';
import { entityEscapes, type Piece } from './pieces.ts';
import type { ParagraphLines } from './lines.ts';
import { OWNER, WrittenRun } from './run.ts';

interface Frame { kind: Kind | 'root'; delimiter: string }
const ROOT: Frame = { kind: 'root', delimiter: '' };

/** The reader's scope around the position that is written, as the pieces after it give it. */
interface Scope {
  end: number;
  /** Where the reader goes on after the scope's closer. */
  after: number;
  context: InlineContext;
  readonly frames: Frame[];
  readonly openCounts: Map<string, number>;
  /** The end of the sequence whose brackets the scope reads: its own end, and for a label that of the scope around it. */
  sequenceEnd: number;
}

/** What the reader must answer where a structural piece stands. */
type Plan =
  | { kind: 'open'; delimiter: string; frame: Kind }
  | { kind: 'close' }
  | { kind: 'node'; node: Inline; length: number }
  | { kind: 'body'; start: number; end: number; after: number; context: InlineContext };

/**
 * The delimiter written last. Whether a delimiter opens or closes depends on the character before it (§10.3), so
 * the reader's answer there is asked again once that character is written. A bare URL also needs its left word boundary
 * when the reader recognizes its scheme (`test/unit/reader-answer.test.ts`).
 */
interface Pending { position: number; plan: Plan }

/** How a character of Text is written: as itself, after a backslash, or as a character reference. */
type Spelling = 'plain' | 'escape' | 'reference';

/**
 * One character of Text or one delimiter of a run of one delimiter character, which is decided from its left end.
 */
interface Shared { piece: Piece; text: boolean; spelling: Spelling; removedEscape?: true }

const escapedText = (member: Shared | undefined): boolean => member !== undefined && member.text && member.spelling === 'escape';

function sameToken(found: Inline, planned: Inline): boolean {
  if (found.type !== planned.type) return false;
  switch (found.type) {
    case 'inlineCode': case 'inlineMath': case 'sup': case 'sub': return found.value === (planned as typeof found).value;
    case 'autolink': return found.kind === (planned as typeof found).kind && found.value === (planned as typeof found).value;
    case 'footnoteReference': return found.identifier === (planned as typeof found).identifier;
    default: return false;
  }
}

function sameContext(found: InlineContext, planned: InlineContext): boolean {
  return (found.insideLink === true) === (planned.insideLink === true) && found.parentKind === planned.parentKind;
}

function asPlanned(found: Beginning, plan: Plan, position: number): boolean {
  switch (plan.kind) {
    case 'open': return found.kind === 'open' && found.delimiter === plan.delimiter && found.frame === plan.frame;
    case 'close': return found.kind === 'close';
    case 'node': return found.kind === 'node' && found.end === position + plan.length && sameToken(found.node, plan.node);
    case 'body': return found.kind === 'body' && found.body.start === plan.start && found.body.end === plan.end &&
      found.body.after === plan.after && sameContext(found.body.context, plan.context);
  }
}

/** The opener of each closer of a scope. */
function scopeOpeners(pieces: readonly Piece[]): Map<number, number> | null {
  const openers = new Map<number, number>();
  const open: number[] = [];
  for (let i = 0; i < pieces.length; i += 1) {
    const { kind } = pieces[i]!;
    if (kind === 'enter') open.push(i);
    if (kind === 'leave') {
      const opener = open.pop();
      if (opener === undefined) return null;
      openers.set(i, opener);
    }
  }
  return open.length === 0 ? openers : null;
}

/** First unit of the suffix that can be copied without asking the inline reader. */
function ordinaryStart(value: string, end: number, least: number, table: boolean, heading: boolean): number {
  let from = end;
  while (from > least) {
    const code = value.charCodeAt(from - 1);
    // A scheme can continue into the suffix already written from this piece. An h in the piece's last unit is
    // ordinary: adjacent Text nodes are an invalid sequence, and no other piece begins with t.
    if (mayBeginInline(value, from - 1, value.length) ||
        code === 0x5d || table && code === 0x7c || heading && (code === 0x23 || code === 0x7b)) break;
    from--;
  }
  return from;
}

/** Number of ordinary Text units to emit directly, or null when the sweep must decide the spelling. */
function ordinaryUnits(pieces: readonly Piece[], table: boolean, heading: boolean): number | null {
  let units = 0;
  for (const piece of pieces) {
    if (piece.kind === 'boundary') continue;
    if (piece.kind !== 'text' || ordinaryStart(piece.value, piece.value.length, 0, table, heading) !== 0) return null;
    units += piece.value.length;
  }
  return units;
}

/**
 * Write a run from its last piece to its first, and decide every character of Text by asking the reader what begins
 * there (`beginsAt`), in the scope and with the frames the pieces give, over the text already written after it
 * (§10.8). A character is written as itself when the reader reads it as itself; otherwise after a backslash; where a
 * backslash does not change what the reader does, as a character reference. Every structural piece is asked as
 * well: the reader must answer what the tree plans there. Null when it does not, and for a tree no spelling of its
 * Text makes it so.
 */
export function sweepPieces(pieces: readonly Piece[], table: boolean, work: InlineWork, options: SweepOptions = {}): string | null {
  const first = pieces[0];
  const writeOptions = options.documentStart && first?.value.charCodeAt(0) === 0xfeff
    ? { ...options, initialReference: true } : options;
  const units = writeOptions.initialReference || options.finalReference ? null : ordinaryUnits(pieces, table, !!options.heading);
  if (units !== null) {
    // The full sweep charges its own Text. Charge here only when this path writes it.
    work.step(units);
    const value = first && pieces.length === 1 ? first.value : pieces.map(piece => piece.value).join('');
    if (!options.paragraph) return value;
    // Paragraphs have no block-boundary pieces. The line guards can still escape their Text.
    return options.paragraph.prepend({ value, text: new Uint8Array(value.length).fill(1) }, true) ? '' : null;
  }
  const guard = (options.paragraph || options.footnote) && first?.value.startsWith('[') ? new Set<number>() : undefined;
  let brackets = planBrackets(pieces, work);
  while (brackets) {
    const written = writePieces(pieces, table, work, writeOptions, brackets, guard);
    if (typeof written === 'string' || written === null) return written;
    options.paragraph?.reset();
    brackets = written;
  }
  return null;
}

interface SweepOptions {
  heading?: { hasId: boolean }; paragraph?: ParagraphLines; footnote?: boolean; documentStart?: boolean; initialReference?: boolean;
  /** The last character of the run is Text and is written as a character reference. */
  finalReference?: boolean;
}

function writePieces(pieces: readonly Piece[], table: boolean, work: InlineWork, options: SweepOptions,
  brackets: BracketPlan, guard?: Set<number>): string | null | BracketPlan {
  const { paragraph, heading } = options;
  const hidden = entityEscapes(pieces, work, table);
  const openers = scopeOpeners(pieces);
  if (hidden === null || openers === null) return null;

  let capacity = longestReference * (2 * pieces.length + 2);
  work.step(pieces.length);
  for (const piece of pieces) {
    capacity += piece.kind === 'text' ? 2 * piece.value.length + longestReference * (hidden.get(piece)?.size ?? 0) : piece.value.length;
  }
  const run = new WrittenRun(capacity);
  const fill = new GrowingFill(run, capacity, work);
  const tables = new InlineTables(run, 0, capacity, work, { growing: fill, tableCell: table });
  const rewind = (position: number): void => {
    fill.forget(position);
    run.rewind(position);
  };
  /** The label whose opener was written last: its body and its `]`. */
  let lastLabel: { body: number; close: number } | null = null;
  /**
   * The reader's questions about brackets, answered from the plan: the fate of a planned label's opener, none for a
   * bracket of Text (the plan has decided each), and the open brackets before a written unit.
   */
  const closers: InlineClosers = {
    carrier: (position, sequence) => {
      const bracket = run.charCodeAt(position) === 0x5b ? position : run.startsWith('![', position) ? position + 1 : -1;
      if (bracket < 0) return null;
      // A group that spells a footnote reference holds nothing that could answer its bracket but its own `]`.
      const note = footnoteEnd(run, bracket, sequence.end, work);
      const close = lastLabel !== null && bracket + 1 === lastLabel.body ? lastLabel.close
        : note > bracket && note < sequence.end && run.charCodeAt(note) === 0x28 ? note - 1 : -1;
      return close < 0 ? null : { start: bracket + 1, close, target: tables.destinations.afterLabel(close, sequence.end) };
    },
    open: position => run.openBefore(position),
  };
  const reader: ReaderRun = { tables, closers, underscoreEnd: 0 };

  // Break position to start of following content. An insertion can move either end in the written suffix.
  const softBreaks = new Map<number, number>();
  const writtenBreaks: TokenBreaks = { kind: 'written', positions: softBreaks };
  const rootScope = (end: number): Scope => ({ end, after: end, context: {},
    frames: [ROOT], openCounts: new Map(), sequenceEnd: end });
  let scope = rootScope(capacity);
  let contentEnd = capacity;
  let trailingHashes: number | undefined;
  const outer: Scope[] = [];
  /** The label a wrapper's primary gave, until the wrapper's opener is reached. */
  let primary: { start: number; end: number; context: InlineContext } | null = null;
  let pending: Pending | null = null;
  /** Whether a bracket is open before the unit that is written next, as the plan gives it. */
  let open = false;
  /**
   * The piece before a Text is written and asked together with the first character of that Text
   * (`pieceBeforeHolds`): `ahead` is the piece that stands written already, `asked` the one whose answer still holds.
   */
  let ahead = -1;
  let asked = -1;
  /** The line ending written last, while only backslashes of Text stand before it. */
  let lineEnd: { position: number; hard: boolean } | null = null;

  // What is not written yet ends with unit `offset` of `pieces[index]`.
  let index = pieces.length - 1;
  let offset = index >= 0 ? pieces[index]!.value.length : 0;
  const lengthOf = (at: number): number => at >= 0 ? pieces[at]!.value.length : 0;
  // The actual left neighbour while replaying Text after a character reference.
  let reference: { piece: number; end: number } | null = null;
  /**
   * The one or two units before unit `to` of piece `at`: what the reader sees when it looks back. Before the run
   * that is a line ending, as before a line of a source.
   */
  const tail = (at: number, to: number): string => {
    if (reference?.piece === at && reference.end === to) return ';';
    if (at < 0 || at === 0 && to === 0) return '\n';
    const own = pieces[at]!.value.slice(Math.max(0, to - 2), to);
    return own.length === 2 || at === 0 ? own : pieces[at - 1]!.value.slice(-(2 - own.length)) + own;
  };
  /** Whether a position that follows unit `to` of piece `at` is the first of the reader's scope. */
  const firstAfter = (at: number, to: number): boolean =>
    at < 0 || to === 0 && at === 0 || (to === lengthOf(at) || to === 0) && scopeEdge(to === 0 ? at - 1 : at);
  const scopeEdge = (at: number): boolean => at < 0 || pieces[at]!.kind === 'enter' || pieces[at]!.kind === 'hard' || pieces[at]!.kind === 'boundary';

  /**
   * What the reader finds at `position`. For a character of Text any answer but text is enough; where a piece
   * stands, the reader also reads the token that begins there (`whole`), so that the answer can be the planned one.
   */
  const dispatch = (position: number, first: boolean, whole = false): Beginning => {
    work.step();
    const state: ReaderScope = { start: first ? position : 0, end: scope.end, context: scope.context,
      sequence: { start: 0, end: scope.sequenceEnd }, frames: scope.frames, openCounts: scope.openCounts };
    const found = beginsAt(reader, state, position);
    return whole && found.kind === 'token' ? readToken(reader, state, position, found.token, writtenBreaks) : found;
  };
  const ask = (position: number, first: boolean, whole = false): Beginning => {
    reader.underscoreEnd = 0;
    return dispatch(position, first, whole);
  };
  const write = (value: string, owner: typeof OWNER[keyof typeof OWNER]): void => {
    work.step(value.length);
    run.prepend(value, owner, open);
  };
  const writeSpelled = (character: string, spelling: Spelling): void => {
    if (spelling === 'plain') write(character, OWNER.text);
    else if (spelling === 'reference') write(characterReference(character.codePointAt(0)!), OWNER.spelled);
    else {
      write(character, OWNER.spelled);
      write('\\', OWNER.structure);
    }
  };
  const pairs = new Map<number, boolean>();
  /** Whether the reader takes two of this character as one delimiter: such a run is read from its left end. */
  const takenInPairs = (code: number): boolean => {
    let known = pairs.get(code);
    if (known === undefined) {
      const two = String.fromCharCode(code, code);
      known = delimiterAt(two, 0, 2) === two;
      pairs.set(code, known);
    }
    return known;
  };

  /** The piece written last still reads as planned, with what is now written before it. */
  const pendingHolds = (first: boolean): boolean => pending === null || asPlanned(ask(pending.position, first, true), pending.plan, pending.position);

  /** The paragraph reader counts the entire trailing backslash run. The actual
   * preceding code point suffices to tell whether that run fills its line. */
  const writeLineEnd = (): boolean => {
    const { value } = pieces[index]!;
    let from = offset - 1;
    while (from > 0 && value.charCodeAt(from - 1) === 0x5c) from -= 1;
    const count = offset - from;
    const left = tail(index, from);
    const prefix = left.slice(left.lastIndexOf('\n') + 1);
    const end = lineEnd!.position;
    const hard = lineEnd!.hard;
    for (const candidate of ['\\'.repeat(2 * count - 1), '\\'.repeat(2 * count),
      characterReference(0x5c) + '\\'.repeat(2 * count - 2)]) {
      write(candidate, OWNER.spelled);
      run.preview(prefix);
      const inlineEnd = end + Number(hard);
      const found = hardBreakStart(run, { inlineStart: run.start - prefix.length, inlineEnd }, inlineEnd, work);
      if ((hard ? found === end : found === null) && (from > 0 || pieceBeforeHolds())) {
        offset = from;
        lineEnd = null;
        return true;
      }
      rewind(end);
    }
    return false;
  };

  /**
   * Something begins at a character of Text that cannot take a backslash (the `h` of a bare URL): the escape goes to
   * the first character of Text after it that can take one (§10.8, the leftmost effective character).
   */
  const escapeAhead = (position: number, first: boolean): boolean => {
    for (let at = position + 1; at < run.length && run.owner(at) === OWNER.text; at += 1) {
      work.step();
      if (!escapable(run.charCodeAt(at))) continue;
      fill.forget(at);
      run.replace(at, at, '\\', OWNER.structure);
      run.own(at, OWNER.spelled);
      return ask(position - 1, first).kind === 'text';
    }
    return false;
  };

  const writeCharacter = (): boolean => {
    const piece = pieces[index]!;
    const last = piece.value.charCodeAt(offset - 1);
    const units = offset >= 2 && last >= 0xdc00 && last <= 0xdfff ? 2 : 1;
    const character = piece.value.slice(offset - units, offset);
    const code = units === 1 ? last : -1;
    const beforeOffset = offset - units;
    const first = firstAfter(index, beforeOffset);
    const left = tail(index, beforeOffset);
    const before = run.start;
    // A pipe of a cell is always written `\|` (§12.4); a tag that would end a wrapper elsewhere only as a reference.
    const hiddenTag = hidden.get(piece)?.get(offset - 1);
    // Escaping an attribute character may already have broken a raw opener.
    // Ask on the suffix the reader will see before requiring a reference.
    let hide = false;
    if (hiddenTag) {
      run.preview('<');
      hide = rawTagLength(run, before - 1, scope.end, hiddenTag, '</' + hiddenTag[1] + '>', work, table) !== 0;
    }
    const unit = brackets.starts[index]! + beforeOffset;
    let escape = brackets.escaped[unit] === 1;
    // Rule 5 applies to the actual output: another escape in the identifier may already break the reference.
    if (code === 0x5e && piece.value[beforeOffset - 1] === '[' && !brackets.escaped[unit - 1]) {
      run.preview('[^');
      const note = footnoteEnd(run, before - 2, scope.sequenceEnd, work);
      escape = note >= 0 && (note === scope.sequenceEnd || run.charCodeAt(note) !== 0x28);
    }
    const final = options.finalReference && index === pieces.length - 1 && offset === piece.value.length;
    const spellings: readonly Spelling[] = index === 0 && beforeOffset === 0 && options.initialReference || final || hide ? ['reference']
      : table && code === 0x7c || escape ? ['escape']
        : escapable(code) ? ['plain', 'escape', 'reference'] : ['plain', 'reference'];
    let moved = false;
    for (const spelling of spellings) {
      if (run.start !== before) {
        rewind(before);
        ahead = asked = -1;
      }
      writeSpelled(character, spelling);
      let position = run.start;
      run.preview(left);
      // What the pieces beside the character need of it comes first: the escape below cannot be taken back. The
      // piece before it stays written when it reads as planned, so the character is asked with it in place.
      if (pendingHolds(false) && (beforeOffset > 0 || pieceBeforeHolds())) {
        let reads = true;
        if (spelling !== 'plain' || code >= 0 && isInlineStart(code)) {
          const found = ask(position, first);
          if (spelling === 'plain') {
            reads = found.kind === 'text';
            if (!reads && !escapable(code)) {
              moved = run.owner(position + 1) === OWNER.text;
              asked = -1;
              reads = escapeAhead(position, first);
              position -= 1;
            }
          } else {
            reads = found.kind === 'spelled' && found.end === before && (spelling === 'escape' || found.value === character);
          }
        }
        if (reads && spelling === 'plain' && heading) {
          if (code === 0x7b && !heading.hasId) reads = !headingSuffixAt(run, position - 1, contentEnd);
          if (code === 0x23 && left.at(-1) === ' ') {
            trailingHashes ??= closingHashes(run, position, contentEnd);
            reads = trailingHashes !== position;
          }
        }
        if (reads) {
          // A reference ends in punctuation. If the reader now recognizes the
          // following Text as markup, write it again with its actual neighbour.
          if (spelling === 'reference' && offset < piece.value.length && run.owner(before) === OWNER.text &&
              isInlineStart(run.charCodeAt(before)) && ask(before, false).kind !== 'text') {
            if (reference?.piece === index && reference.end === offset) return false;
            reference = { piece: index, end: offset };
            const next = run.charCodeAt(before);
            let count = 1;
            // Delimiters in a run are decided together by writeShared.
            if (takenInPairs(next)) {
              while (offset + count < piece.value.length && run.owner(before + count) === OWNER.text &&
                  run.charCodeAt(before + count) === next) {
                work.step();
                count++;
              }
            }
            rewind(before + count);
            ahead = asked = -1;
            pending = null;
            offset += count;
            return true;
          }
          if (reference?.piece === index && reference.end === offset) reference = null;
          if (guard && code === 0x5d && spelling === 'plain') run.markTextClose(position, unit);
          pending = null;
          if (code !== 0x5c) lineEnd = null;
          offset = beforeOffset;
          return true;
        }
      }
      // An escape that was written into the text after this character stays there: no other spelling is tried.
      if (moved) return false;
    }
    return false;
  };

  /**
   * A run of one delimiter character that Text and delimiters share, or that Text has alone: the reader takes it
   * from its left end, two characters at a time where it can, so it is decided from there, each position with the
   * rest of the run as it stands.
   */
  const sharedRun = (): { members: Shared[]; character: string; index: number; offset: number } | null => {
    const head = pieces[index]!;
    const code = head.kind === 'text' ? head.value.charCodeAt(offset - 1) : head.value.charCodeAt(0);
    if (!takenInPairs(code)) return null;
    const members: Shared[] = [];
    let at = index;
    let to = offset;
    while (at >= 0) {
      work.step();
      const piece = pieces[at]!;
      const text = piece.kind === 'text';
      if (text ? piece.value.charCodeAt(to - 1) !== code || hidden.get(piece)?.has(to - 1) === true
        : members.length > 0 && piece.kind !== 'open' && piece.kind !== 'close' || piece.value.charCodeAt(piece.value.length - 1) !== code) break;
      if (!text && piece.kind !== 'open' && piece.kind !== 'close' && piece.node?.type !== 'sub') break;
      members.push({ piece, text, spelling: 'plain' });
      to = text ? to - 1 : 0;
      if (to === 0) { at -= 1; to = lengthOf(at); }
    }
    return members.length > 1 ? { members: members.reverse(), character: String.fromCharCode(code), index: at, offset: to } : null;
  };

  const planOf = (piece: Piece): Plan => piece.kind === 'open' ? { kind: 'open', delimiter: piece.value, frame: piece.node!.type as Kind }
    : piece.kind === 'close' ? { kind: 'close' } : { kind: 'node', node: piece.node!, length: piece.value.length };

  /** Cross a delimiter in either direction on the same reader stack. */
  const crossPiece = (piece: Piece, direction: 'left' | 'right'): boolean => {
    if (piece.kind !== 'open' && piece.kind !== 'close') return true;
    const { frames, openCounts } = scope;
    const delimiter = piece.value;
    const push = direction === 'left' ? piece.kind === 'close' : piece.kind === 'open';
    if (push) {
      frames.push({ kind: piece.node!.type as Kind, delimiter });
      openCounts.set(delimiter, (openCounts.get(delimiter) ?? 0) + 1);
    } else {
      if (frames.length === 1 || frames.at(-1)!.delimiter !== delimiter) return false;
      frames.pop();
      openCounts.set(delimiter, openCounts.get(delimiter)! - 1);
    }
    return true;
  };

  const writeShared = (members: Shared[], character: string, beforeIndex: number, beforeOffset: number): boolean => {
    const end = run.start;
    const first = firstAfter(beforeIndex, beforeOffset);
    const left = tail(beforeIndex, beforeOffset);
    const allText = members.every(member => member.text);
    if (allText) {
      // Try the intact run first. An escape inside a run of underscores can
      // make the reader consume the entire run as one literal.
      const count = members.length;
      const candidates = character === '_' ? [-1, 0, 1] : [-1];
      for (const escape of candidates) {
        if (escape < 0) write(character.repeat(count), OWNER.text);
        else {
          write(character.repeat(count - escape - 1), OWNER.text);
          writeSpelled(character, 'escape');
          write(character.repeat(escape), OWNER.text);
        }
        run.preview(left);
        let cursor = run.start;
        let decoded = 0;
        reader.underscoreEnd = 0;
        while (cursor < end) {
          const found = dispatch(cursor, cursor === run.start && first);
          if (found.kind === 'text') {
            cursor += found.length;
            decoded += found.length;
          } else if (found.kind === 'spelled') {
            cursor = found.end;
            decoded += found.value.length;
          } else break;
        }
        if (cursor === end && decoded === count && pendingHolds(false)) {
          pending = null;
          index = beforeIndex;
          offset = beforeOffset;
          lineEnd = null;
          return true;
        }
        rewind(end);
      }
    }
    if (allText && character !== '_') {
      // The reader can take one literal character or a pair. Keep the longest
      // literal suffix that it consumes as such. This leaves an escape, when
      // needed between neighbours, on the leftmost effective one.
      let remaining = members.length;
      while (remaining > 0) {
        let taken = 0;
        for (const width of remaining > 1 ? [2, 1] : [1]) {
          const start = run.start;
          write(character.repeat(width), OWNER.text);
          run.preview(remaining === width ? left : character);
          const found = ask(run.start, remaining === width && first);
          if (found.kind === 'text' && found.length === width && pendingHolds(false)) {
            taken = width;
            break;
          }
          rewind(start);
        }
        if (taken === 0) {
          writeSpelled(character, 'escape');
          if (!pendingHolds(false)) return false;
          taken = 1;
        }
        pending = null;
        remaining -= taken;
      }
      index = beforeIndex;
      offset = beforeOffset;
      lineEnd = null;
      return true;
    }
    const positions = new Array<number>(members.length);
    const lay = (): void => {
      rewind(end);
      for (let k = members.length - 1; k >= 0; k -= 1) {
        const { piece, text, spelling } = members[k]!;
        if (text) writeSpelled(character, spelling);
        else write(piece.value, OWNER.structure);
        positions[k] = run.start;
      }
      run.preview(left);
    };
    // The run as its characters, while it is asked: a backslash before a later character changes nothing for an
    // earlier one that the reader has already taken, so the escapes are written once, at the end.
    lay();
    if (!pendingHolds(false)) return false;
    pending = null;

    // The frames at the left end of the run, from those at its right end.
    const crossLeft = (): boolean => {
      for (let k = members.length - 1; k >= 0; k -= 1) {
        if (!crossPiece(members[k]!.piece, 'left')) return false;
      }
      return true;
    };
    if (!crossLeft()) return false;

    // A reference before the first delimiter ends the leading run of Text.
    // Leave its prefix to the ordinary run writer with that reference in place.
    const firstDelimiter = members.findIndex(member => !member.text);
    let prefix = 0;
    let escaped = false;
    let leftmost: Pending | null = null;
    const literalEnds = new Set<number>();
    reader.underscoreEnd = 0;
    for (let k = 0; k < members.length;) {
      const member = members[k]!;
      const found = dispatch(positions[k]!, k === 0 && first, !member.text);
      if (member.text) {
        let taken = found.kind === 'text' ? found.length : 0;
        for (let j = k; j < k + taken; j += 1) if (members[j]?.text !== true) taken = 0;
        if (taken === 2) literalEnds.add(k + taken);
        if (taken === 0) {
          // The reader's own escape of the delimiter it sees here: both characters of `**` and `~~`, whose single
          // character is a delimiter itself, and the first of every other (§10.8).
          const delimiter = delimiterAt(run, positions[k]!, scope.end);
          taken = delimiter !== null && literalDelimiterEscape(delimiter).length === 2 * delimiter.length && members[k + 1]?.text === true ? 2 : 1;
          for (let j = k; j < k + taken; j += 1) {
            members[j]!.spelling = 'escape';
          }
          escaped = true;
        }
        k += taken;
        continue;
      }
      const plan = planOf(member.piece);
      // The character before the run may have to be a reference: it is decided when it is written.
      const beforeIsText = k === 0 && beforeIndex >= 0 && pieces[beforeIndex]!.kind === 'text';
      // Only a delimiter looks at its neighbours. Preview its adjacent
      // spelling in place, keeping the indices of all the later members.
      const probe = (before: string, escapeAfter: boolean): boolean => {
        escaped = true;
        const original = run.start;
        const position = positions[k]!;
        const stop = position + member.piece.value.length;
        rewind(stop);
        if (escapeAfter) write('\\', OWNER.structure);
        write(member.piece.value, OWNER.structure);
        run.preview(before);
        const tested = run.start;
        reader.underscoreEnd = 0;
        const holds = asPlanned(dispatch(tested, first && k === 0, true), plan, tested);
        rewind(stop);
        write(member.piece.value, OWNER.structure);
        run.rewind(original);
        return holds;
      };
      const before = k === 0 ? left : character;
      let reads = asPlanned(found, plan, positions[k]!);
      if (!reads && beforeIsText) reads = probe(';', false);
      const after = members[k + 1];
      if (!reads && after?.text && (probe(before, true) || beforeIsText && probe(';', true))) {
        after.spelling = 'escape';
        escaped = reads = true;
      }
      const earlier = members[k - 1];
      if (!reads && earlier?.text && probe(';', false)) {
        earlier.spelling = 'reference';
        if (k === firstDelimiter) prefix = k - 1;
        escaped = reads = true;
      }
      if (!reads) return false;
      if (k === 0) leftmost = { position: positions[k]!, plan };
      if (!crossPiece(member.piece, 'right')) return false;
      k += after?.text === true && after.spelling !== 'plain' ? 2 : 1;
    }
    if (escaped) {
      // The run is written with its escapes, the last member first. An escape that stands before another escape
      // was decided with the rest of the run as it stood; with that escape in place the reader may read the
      // character as itself, and then that is what is written (`+\++x`, not `\+\++x`). The member before it
      // must still read as it did: an escape does, and a delimiter is asked again.
      rewind(end);
      const leftOf = (k: number): string => k === 0 ? left : character;
      const readsAt = (k: number, whole: boolean): Beginning => {
        run.preview(leftOf(k));
        reader.underscoreEnd = 0;
        return dispatch(run.start, k === 0 && first, whole);
      };
      let trailingText = members.length;
      while (trailingText > 0 && members[trailingText - 1]!.text) trailingText--;
      for (let k = members.length - 1; k >= prefix; k -= 1) {
        const member = members[k]!;
        if (!crossPiece(member.piece, 'left')) return false;
        if (!member.text) {
          write(member.piece.value, OWNER.structure);
          const after = members[k + 1];
          if (after?.text === true && after.spelling === 'plain' && after.removedEscape &&
              !readsAsPlanned(planOf(member.piece), run.start,
                k === 0 && first, leftOf(k), k === 0 && beforeIndex >= 0 && pieces[beforeIndex]!.kind === 'text')) {
            // The delimiter needs the escape that was taken from the character after it.
            rewind(positions[k + 1]! + 1);
            after.spelling = 'escape';
            writeSpelled(character, 'escape');
            positions[k + 1] = run.start;
            write(member.piece.value, OWNER.structure);
          }
        } else if (member.spelling === 'escape' &&
            (k === 0 || literalEnds.has(k) || escapedText(members[k - 1]) || members[k - 1]!.text === false)) {
          writeSpelled(character, 'plain');
          const found = readsAt(k, false);
          // A literal pair may consume the next plain character when the
          // planned token after that pair begins at its original boundary.
          const pairFits = members[k + 1]?.text && members[k + 1]!.spelling === 'plain' &&
            (!members[k + 2]?.text || members[k + 2]!.spelling !== 'plain');
          if (found.kind === 'text' && (found.length === 1 || found.length === 2 && pairFits) || character === '_' && found.kind === 'spelled' &&
              k >= trailingText && found.value.length === members.length - k) {
            member.spelling = 'plain';
            // Marks the character as one whose escape was taken, for the delimiter before it.
            member.removedEscape = true;
          } else {
            rewind(run.start + 1);
            writeSpelled(character, 'escape');
          }
        } else writeSpelled(character, member.spelling);
        positions[k] = run.start;
      }
      run.preview(left);
    } else if (!crossLeft()) return false;
    pending = leftmost === null ? null : { ...leftmost, position: positions[0]! };
    lineEnd = null;
    index = beforeIndex;
    offset = beforeOffset;
    if (prefix > 0) {
      if (pieces[beforeIndex] !== members[0]!.piece) {
        index++;
        offset = 0;
      }
      offset += prefix;
    }
    return true;
  };

  /** The reader's answer where a piece stands is the planned one, with what stands before it or with a reference there. */
  const readsAsPlanned = (plan: Plan, position: number,
    first: boolean, left: string, leftIsText: boolean): boolean => {
    reader.underscoreEnd = 0;
    run.preview(left);
    if (asPlanned(dispatch(position, first, true), plan, position)) return true;
    // A delimiter looks at the character before it (§10.3). That character is Text here and not written yet: as a
    // reference it ends in `;`, and it is spelled so when it is written, if nothing less makes the delimiter read.
    if (!leftIsText || plan.kind !== 'open' && plan.kind !== 'close') return false;
    run.preview(';');
    return asPlanned(dispatch(position, false, true), plan, position);
  };

  /** A structural piece is written: the reader must answer what the tree plans there. */
  const settle = (plan: Plan, at: number): boolean => {
    if (asked !== at && !readsAsPlanned(plan, run.start, firstAfter(index, offset), tail(index, offset),
      index >= 0 && pieces[index]!.kind === 'text')) return false;
    pending = plan.kind === 'open' || plan.kind === 'close' ? { position: run.start, plan } : null;
    return true;
  };

  /**
   * The first character of a Text is written: the delimiter or the token before it must still read as planned with
   * this character after it (a delimiter beside whitespace or a word character, a footnote reference before `(`).
   * It is asked here, while the character can still be spelled otherwise, with the piece written for the question.
   */
  const pieceBeforeHolds = (): boolean => {
    const at = index - 1;
    const piece = at < 0 ? undefined : pieces[at]!;
    if (piece === undefined || piece.kind !== 'open' && piece.kind !== 'close' && (piece.kind !== 'raw' || piece.node === undefined)) return true;
    if (!crossPiece(piece, 'left')) return false;
    const written = run.start;
    write(piece.value, OWNER.structure);
    const holds = readsAsPlanned(planOf(piece), run.start, firstAfter(at - 1, lengthOf(at - 1)),
      tail(at - 1, lengthOf(at - 1)), at > 0 && pieces[at - 1]!.kind === 'text');
    crossPiece(piece, 'right');
    if (!holds) {
      rewind(written);
    }
    ahead = asked = holds ? at : -1;
    return holds;
  };

  const writePiece = (): boolean => {
    const at = index;
    const piece = pieces[at]!;
    const { kind, value } = piece;
    if (ahead === at) ahead = -1;
    else write(value, OWNER.structure);
    const position = run.start;
    index -= 1;
    offset = lengthOf(index);
    if (!pendingHolds(kind === 'enter' || kind === 'hard' || kind === 'boundary')) return false;
    pending = null;
    lineEnd = null;
    switch (kind) {
      case 'boundary':
        if (outer.length || scope.frames.length > 1) return false;
        scope = rootScope(position);
        contentEnd = position;
        return true;
      case 'hard':
        // No inline construct crosses a hard break (§10.7): the reader reads the lines before it as a run of their own.
        if (outer.length > 0 || scope.frames.length > 1) return false;
        softBreaks.clear();
        scope = rootScope(position);
        lineEnd = { position, hard: true };
        return true;
      case 'raw':
        if (piece.node !== undefined) return settle({ kind: 'node', node: piece.node, length: value.length }, at);
        // A line ending: the reader gives up the line-local frames there (§10.7), so the tree may have none open.
        if (scope.frames.length > 1 && ['obsolete', 'insert', 'mark'].includes(scope.frames[scope.frames.length - 1]!.kind)) return false;
        softBreaks.set(position, position + 1);
        lineEnd = { position, hard: false };
        return true;
      case 'close': case 'open':
        return crossPiece(piece, 'left') && settle(planOf(piece), at);
      case 'leave': {
        const opener = pieces[openers.get(at)!]!;
        const { parentKind: _parentKind, ...inherited } = scope.context;
        const label = opener.value === '[' || opener.value === '![';
        // The reader's context in the scope, as it derives it; its answer at the opener confirms it.
        const context: InlineContext = label ? { ...inherited, insideLink: true }
          : opener.value === '<i>' ? { ...scope.context, parentKind: 'em' }
          : opener.value === '<b>' ? { ...scope.context, parentKind: 'strong' } : scope.context;
        outer.push(scope);
        scope = { end: position, after: position + value.length, context, frames: [ROOT], openCounts: new Map(),
          sequenceEnd: label ? scope.sequenceEnd : position };
        return true;
      }
      case 'enter': {
        const inner = scope;
        if (inner.frames.length > 1) return false;
        scope = outer.pop()!;
        if (piece.value === '[' || piece.value === '![') {
          lastLabel = { body: position + value.length, close: inner.end };
          if (index >= 0 && pieces[index]!.primary === true) {
            // The reader does not stand here: it reads the wrapper and this label as one scope.
            primary = { start: position + value.length, end: inner.end, context: inner.context };
            return true;
          }
          return settle({ kind: 'body', start: position + value.length, end: inner.end, after: inner.after, context: inner.context }, at);
        }
        if (piece.primary === true) {
          if (primary === null) return false;
          const plan: Plan = { kind: 'body', start: primary.start, end: primary.end, after: inner.after, context: primary.context };
          primary = null;
          return settle(plan, at);
        }
        return settle({ kind: 'body', start: position + value.length, end: inner.end, after: inner.after, context: inner.context }, at);
      }
      case 'text': return false;
    }
  };

  /**
   * Characters of Text that begin nothing are written as they are, as the reader takes them in one slice, once the
   * piece after them has its answer. A `]` is decided by the bracket plan.
   */
  const writeOrdinary = (): boolean => {
    if (pending !== null) return false;
    const { value } = pieces[index]!;
    // The first character is asked about with the piece before it (`pieceBeforeHolds`).
    const before = index > 0 ? pieces[index - 1]! : undefined;
    const least = before !== undefined && (before.kind === 'open' || before.kind === 'close' || before.kind === 'raw' && before.node !== undefined) ? 1 : 0;
    const protectFirst = index === 0 && options.initialReference;
    if (options.finalReference && index === pieces.length - 1 && offset === value.length) return false;
    const from = ordinaryStart(value, offset, protectFirst ? 1 : least, table, !!heading);
    if (from === offset) return false;
    write(value.slice(from, offset), OWNER.text);
    lineEnd = null;
    offset = from;
    return true;
  };

  let lineStop = capacity;
  const finishLine = (first: boolean): boolean => {
    if (!paragraph) return true;
    const value = run.slice(run.start, lineStop);
    const text = run.textMask(run.start, lineStop);
    // The following line can still receive a separator or caption escape when
    // this line reaches the reader. Both are in the same growing buffer.
    const line = { end: lineStop };
    const accepted = paragraph.prepend({ value, text, onEscape(distance) {
      const position = line.end - distance;
      fill.forget(position);
      run.replace(position, position, '\\', OWNER.structure);
      run.own(position, OWNER.spelled);
      const shift = (p: number): number => p >= 0 && p < position ? p - 1 : p;
      if (lastLabel) lastLabel = { body: shift(lastLabel.body), close: shift(lastLabel.close) };
      if (pending) pending.position = shift(pending.position);
      let active = scope;
      for (let i = outer.length; active.end < position; i--) {
        active.end = shift(active.end);
        active.after = shift(active.after);
        active.sequenceEnd = shift(active.sequenceEnd);
        if (!i) break;
        active = outer[i - 1]!;
      }
      if (lineStop < position) {
        const next = softBreaks.get(lineStop);
        if (next !== undefined) {
          softBreaks.delete(lineStop);
          softBreaks.set(lineStop - 1, shift(next));
        }
        lineStop--;
      }
    } }, first);
    // An insertion in the successor moves this line and its end.
    line.end = lineStop;
    return accepted;
  };

  while (index >= 0) {
    work.step();
    open = brackets.open[brackets.starts[index]! + (pieces[index]!.kind === 'text' ? offset - 1 : 0)] === 1;
    if (pieces[index]!.kind === 'text' && writeOrdinary()) {
      if (offset === 0) {
        index -= 1;
        offset = lengthOf(index);
      }
      continue;
    }
    if (pieces[index]!.kind === 'text' && pieces[index]!.value.charCodeAt(offset - 1) === 0x5c) {
      if (lineEnd !== null) {
        if (!writeLineEnd()) return null;
        if (offset === 0) { index -= 1; offset = lengthOf(index); }
        continue;
      }
      // In front of a written backslash, every preceding literal backslash is
      // an escape pair. Leave the first character to its neighbouring piece.
      if (run.charCodeAt(run.start) === 0x5c && offset > 1) {
        let from = offset - 1;
        while (from > 1 && pieces[index]!.value.charCodeAt(from - 1) === 0x5c) from -= 1;
        write('\\'.repeat(2 * (offset - from)), OWNER.spelled);
        offset = from;
        continue;
      }
    }
    const piece = pieces[index]!;
    if (paragraph && (piece.kind === 'hard' || piece.kind === 'raw' && !piece.node)) {
      if (!finishLine(false)) return null;
      lineStop = run.start - 1;
    }
    const shared = sharedRun();
    if (shared !== null && ahead === index) {
      // The piece that was written with the Text after it begins a run that is decided from its left end.
      rewind(run.start + pieces[index]!.value.length);
      ahead = asked = -1;
    }
    if (shared !== null) {
      if (!writeShared(shared.members, shared.character, shared.index, shared.offset)) return null;
    } else if (pieces[index]!.kind === 'text' ? !writeCharacter() : !writePiece()) return null;
    if (offset === 0 && index >= 0) {
      index -= 1;
      offset = lengthOf(index);
    }
  }
  if (!pendingHolds(true) || outer.length > 0 || scope.frames.length > 1) return null;
  if (guard) {
    const revised = guardDefinition(pieces, run, work, guard);
    if (revised !== undefined) return revised;
  }
  if (!finishLine(true)) return null;
  if (paragraph) return ''; // Its completed lines were delivered to ParagraphLines.
  return run.spelling();
}
