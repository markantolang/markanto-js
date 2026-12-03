import { labelCloses } from '../parser/definition-label.ts';
import { OpenBrackets } from '../parser/inline/brackets.ts';
import { hasUnpairedBracket } from '../parser/inline/lexemes.ts';
import { footnoteEnd } from '../parser/inline/tokens.ts';
import type { InlineWork } from '../parser/inline/work.ts';
import type { Piece } from './pieces.ts';
import type { WrittenRun } from './run.ts';

/**
 * What the reader carries from the left about brackets, for every unit of the planned pieces: the writer writes a run
 * from its end, where the reader's looks ahead are final, and takes the reader's state at a position from its tree.
 */
export interface BracketPlan {
  /** Where each piece begins in the plan; the last entry is the length of the plan. */
  readonly starts: Int32Array;
  /** 1 where a bracket is open in the reader's sequence before the unit. */
  readonly open: Uint8Array;
  /** 1 at each Text bracket that needs a backslash (§10.8). */
  readonly escaped: Uint8Array;
}

interface Planned {
  brackets: OpenBrackets;
  label: boolean;
  outerOpen: boolean;
}

/**
 * Walk from the left with the reader's bracket operations. In each label the bottom opener belongs to the tree.
 * Its Text brackets can pair freely above it. At a real label closer or an unpaired script, remaining Text
 * openers must be escaped. Repeat the walk with those openers hidden to get the final prefix state for the sweep.
 */
export function planBrackets(pieces: readonly Piece[], work: InlineWork,
  definition?: { escapeOpener?: boolean; protectClose?: (unit: number, inlineEscape: boolean) => boolean }): BracketPlan | null {
  const starts = new Int32Array(pieces.length + 1);
  for (let i = 0; i < pieces.length; i += 1) starts[i + 1] = starts[i]! + pieces[i]!.value.length;
  const length = starts[pieces.length]!;
  const open = new Uint8Array(length + 1);
  const escaped = new Uint8Array(length);
  /** Text openers still pending at a boundary that requires them closed. */
  const escapeOpeners: number[] = [];

  const walk = (again: boolean): boolean => {
    work.step(pieces.length + length);
    if (definition?.escapeOpener) escaped[0] = 1;
    const root = (): Planned => ({ brackets: new OpenBrackets(), label: false, outerOpen: false });
    const outer: Planned[] = [];
    let current = root();
    const isOpen = (): boolean => current.label || current.brackets.any;
    for (let i = 0; i < pieces.length; i += 1) {
      const piece = pieces[i]!;
      const { value, kind, node } = piece;
      const at = starts[i]!;
      if (kind === 'boundary' || kind === 'hard') {
        outer.length = 0;
        current = root();
        continue;
      }
      if (kind !== 'text') {
        if (kind === 'raw' && (node?.type === 'sup' || node?.type === 'sub') && isOpen() && hasUnpairedBracket(node.value)) {
          if (current.label || again) return false;
          current.brackets.clear(opener => { escapeOpeners.push(opener); });
        }
        if (isOpen()) open.fill(1, at, at + value.length);
        if (kind === 'enter') {
          const label = value === '[' || value === '![';
          outer.push(current);
          current = { brackets: new OpenBrackets(), label, outerOpen: isOpen() || current.outerOpen };
        } else if (kind === 'leave') {
          if (current.label) current.brackets.clear(opener => { escapeOpeners.push(opener); });
          const around = outer.pop();
          if (around === undefined) return false;
          current = around;
        }
        continue;
      }
      for (let k = 0; k < value.length; k += 1) {
        const code = value.charCodeAt(k);
        if (isOpen()) open[at + k] = 1;
        if (code !== 0x5b && code !== 0x5d) continue;
        if (code === 0x5b) {
          if (!escaped[at + k]) current.brackets.open(at + k);
        } else {
          const next = value[k + 1];
          const closesLabel = current.label && !current.brackets.any;
          const startsDestination = next === '(' && (isOpen() || current.outerOpen);
          const inlineEscape = closesLabel || startsDestination;
          const startsDefinition = !escaped[0] && definition?.protectClose?.(at + k, inlineEscape);
          if (inlineEscape || startsDefinition) escaped[at + k] = 1;
          else current.brackets.answer();
        }
      }
    }
    if (isOpen()) open[length] = 1;
    return true;
  };

  if (!walk(false)) return null;
  if (escapeOpeners.length === 0) return { starts, open, escaped };
  // With those openers written `\[`, what follows them is decided again: none of them is open any more.
  open.fill(0);
  escaped.fill(0);
  for (const opener of escapeOpeners) escaped[opener] = 1;
  return walk(true) ? { starts, open, escaped } : null;
}

/** Replan a definition-like prefix on its written surface. Undefined keeps the
 * current spelling. Close offsets refer to pieces, so they survive a new sweep. */
export function guardDefinition(pieces: readonly Piece[], run: WrittenRun, work: InlineWork,
  escapes: Set<number>): BracketPlan | null | undefined {
  if (escapes.has(0) || run.charCodeAt(run.start) !== 0x5b) return undefined;
  const first = pieces[0]!;
  const candidates = labelCloses(run, run.start + 1, run.length, work);
  let next = candidates.next().value;
  const count = escapes.size;
  if (!next?.definition) {
    // A footnote identifier has no 999-character limit. Its caret may already be escaped.
    if (count || first.kind !== 'text') return undefined;
    const note = footnoteEnd(first.value, 0, first.value.length, work);
    if (note < 0 || first.value[note] !== ':') return undefined;
    escapes.add(note - 1);
    return planBrackets(pieces, work, { protectClose: unit => escapes.has(unit) });
  }

  // Walk the raw label and the plan together. Protecting a Text close can
  // keep a bracket open at a later `](`, which the plan then escapes too.
  const plan = planBrackets(pieces, work, { protectClose(unit, inlineEscape) {
    if (next && run.closeUnit(next.position) === unit) {
      if (next.definition) escapes.add(unit);
      next = next.definition || inlineEscape ? candidates.next().value : undefined;
    }
    return escapes.has(unit);
  } });
  if (next?.definition && run.closeUnit(next.position) === undefined) {
    // A token owns the close. Discard all definition-only close escapes. A
    // structural link opener must keep its spelling and the reader's advisory.
    escapes.clear();
    escapes.add(0);
    if (first.kind !== 'text' && count === 0) return undefined;
    return planBrackets(pieces, work, { escapeOpener: first.kind === 'text' });
  }
  return escapes.size === count ? undefined : plan;
}
