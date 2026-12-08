import type { InlineWork } from '../parser/inline/work.ts';
import { gridContinuation } from '../parser/grid.ts';
import { taskState } from '../parser/lists.ts';
import { LineFacts, type LineSpan } from '../parser/line-facts.ts';
import { lineStart, type LineScope, type LineStart } from '../parser/line-start.ts';
import { resourceLine } from '../parser/resources.ts';
import { tableHeader } from '../parser/tables.ts';
import { wholeLine } from '../source/lines.ts';
import { insertBackslashes, type Surface } from './pieces.ts';

export interface LineContext {
  placement: LineScope['context'];
  untasked?: boolean;
  bullet?: boolean;
  soleCellBlock?: boolean;
  /** Settle the preceding item when the nested item's first line has been spelled. */
  tightBefore?: (line: PlannedLine) => PlannedLine | null;
}

export interface PlannedLine extends Surface { readonly facts: LineFacts }

function plannedLine(surface: Surface, work: InlineWork): PlannedLine {
  return { ...surface, facts: new LineFacts(surface.value, 0, surface.value.length, work) };
}

/** Editing any Text-owned separator punctuation breaks its separator grammar. */
function escapeSeparator(surface: Surface, work: InlineWork): Surface | null {
  for (let i = 0; i < surface.value.length; i += 1) {
    work.step();
    if (surface.text[i] && '|:-'.includes(surface.value[i]!)) return insertBackslashes(surface, [i], work);
  }
  return null;
}

/** A canonical container fence has three characters (§2.7.3). */
function writtenScope({ placement }: LineContext): LineScope {
  if (placement === 'lined-body') return { context: placement, closer: { kind: 'lined', run: 3 } };
  if (placement === 'grid-cell' || placement === 'fenced-body') {
    return { context: placement, closer: { kind: 'fenced', run: 3 }, grid: true };
  }
  return { context: placement };
}

/** The parser's answer to what starts at a written line, given the line written after it. */
function writtenStart(value: string, next: string | null, first: boolean, context: LineContext): LineStart {
  const position = first ? 'first' : 'continuation';
  if (next === null) return lineStart(value, wholeLine(value), null, writtenScope(context), position);
  const text = value + '\n' + next;
  const line = wholeLine(value, 0, 1, true);
  const following = wholeLine(next, line.end, 2);
  return lineStart(text, line, following, writtenScope(context), position);
}

/** At the baseline of a fenced body an attribution made of blanks would be a
 * column separator. An entity preserves the first blank as attribution content. */
export function attributionNeedsReference(value: string, context: LineContext): boolean {
  return writtenStart('-- ' + value, null, true, context).kind === 'boundary';
}

/** A thematic break ends when any one of its characters is escaped: the leftmost that is Text. */
function escapeRule(surface: Surface, work: InlineWork): Surface | null {
  const { value } = surface;
  for (let i = 0; i < value.length; i += 1) {
    work.step();
    if (surface.text[i] && (value[i] === '*' || value[i] === '-')) return insertBackslashes(surface, [i], work);
  }
  return null;
}

/** One escape defeats the start the classifier names. The canonical one is the leftmost character that is Text and effective. */
function defuse(surface: Surface, start: LineStart, work: InlineWork): Surface | null {
  const { value } = surface;
  switch (start.kind) {
    case 'text': return surface;
    // A paragraph line holds content: the tree has no such line.
    case 'blank': case 'attribution': return null;
    case 'footnote': return insertBackslashes(surface, [start.contentStart - 2], work);
    case 'thematicBreak': return escapeRule(surface, work);
    case 'setext': return value.startsWith('=') ? insertBackslashes(surface, [0], work) : escapeRule(surface, work);
    // Two delimiters can belong to an inline token. Escape the third when Text owns it.
    case 'fence': return insertBackslashes(surface, [surface.text[0] !== 1 && surface.text[2] ? 2 : 0], work);
    case 'list': return insertBackslashes(surface, [start.marker.punctuation], work);
    case 'boundary': case 'suffix': case 'lined': case 'fenced': case 'comment': case 'heading': case 'quote':
      return insertBackslashes(surface, [0], work);
  }
}

/**
 * The first pass, on one line: what starts at it by itself, and where it stands in a list item. Nothing here reads
 * another line as text to be parsed; the one look at the next planned line is the canonical escape of the release
 * line for a pipe that leads a line above separator characters.
 */
function guardLine(surface: PlannedLine, first: boolean, last: boolean, plannedNext: string, context: LineContext, work: InlineWork): Surface | null {
  const { value } = surface;
  // The classifier inspects a fixed number of passes over this line.
  work.step(value.length);
  const start = writtenStart(value, null, first, context);
  if (start.kind !== 'text') return defuse(surface, start, work);
  // A lone marker as its slot's only line with content continues a neighbour (§2.7.7, step 6). The writer
  // puts no blank line into a one-line cell, so only that cell needs the backslash.
  if (context.soleCellBlock && first && last && gridContinuation(value, wholeLine(value), work)) {
    return insertBackslashes(surface, [0], work);
  }
  if (first && context.bullet && writtenStart('- ' + value, null, true, context).kind === 'thematicBreak') return escapeRule(surface, work);
  if (first && context.untasked && taskState(value, 0, value.length)) return insertBackslashes(surface, [0], work);
  if (value.startsWith('|') && plannedNext.length) {
    const next = { text: plannedNext, start: 0, end: plannedNext.length };
    if (tableHeader(surface.facts, next)) return insertBackslashes(surface, [0], work);
  }
  return surface;
}

type LinePairContext = { kind: 'paragraph'; first: boolean; context: LineContext } | { kind: 'item'; itemPrefix: string };
interface SettledPair { line: PlannedLine; next: PlannedLine | undefined }

/** Second pass. At a paragraph boundary the successor is a finished line. Across a tight nested item its
 * structural prefix also contributes separator characters, but only its content can own an escape. */
export function settleLine(line: PlannedLine, next: PlannedLine | undefined, placement: LinePairContext,
  work: InlineWork): SettledPair | null {
  const tight = placement.kind === 'item';
  for (let round = 0; round < 4; round += 1) {
    const value = tight ? placement.itemPrefix + next!.value : next?.value;
    const following: LineSpan | null = value === undefined ? null : { text: value, start: 0, end: value.length };
    work.step(line.value.length + (value?.length ?? 0));
    if (!tight && writtenStart(line.value, value ?? null, placement.first, placement.context).kind !== 'text') return null;

    const header = tableHeader(line.facts, following);
    if (header) {
      if (tight) {
        const escaped = insertBackslashes(line, header.cells.pipes, work);
        if (escaped) {
          line = plannedLine(escaped, work);
          continue;
        }
      }
      const escaped = next && escapeSeparator(next, work);
      if (!escaped) return null;
      next = plannedLine(escaped, work);
      continue;
    }
    // The table question is the only one that crosses two list items.
    if (tight || resourceLine(line.facts, following) === null) return { line, next };
    if (next && resourceLine(line.facts, null) === null) {
      // An image before a hard break: the claim rests on the carrier's leading asterisk.
      const escaped = insertBackslashes(next, [0], work);
      if (!escaped) return null;
      next = plannedLine(escaped, work);
    } else {
      const escaped = insertBackslashes(line, [0], work);
      if (!escaped) return null;
      line = plannedLine(escaped, work);
    }
  }
  return null;
}

/** The sweep delivers complete physical lines, last first. Keep one successor
 * for the classifiers whose answer spans two lines. */
export class ParagraphLines {
  readonly lines: PlannedLine[] = [];
  private nextBeforeGuard = '';
  private readonly context: LineContext;
  private readonly work: InlineWork;

  constructor(context: LineContext, work: InlineWork) {
    this.context = context;
    this.work = work;
  }

  reset(): void {
    this.lines.length = 0;
    this.nextBeforeGuard = '';
  }

  prepend(surface: Surface, first: boolean): boolean {
    const planned = plannedLine(surface, this.work);
    const guarded = guardLine(planned, first, this.lines.length === 0, this.nextBeforeGuard, this.context, this.work);
    if (!guarded) return false;
    this.nextBeforeGuard = surface.value;
    const pair = settleLine(guarded === planned ? planned : plannedLine(guarded, this.work), this.lines.at(-1),
      { kind: 'paragraph', first, context: this.context }, this.work);
    if (!pair) return false;
    if (pair.next) this.lines[this.lines.length - 1] = pair.next;
    let line = pair.line;
    if (first && this.context.tightBefore) {
      const settled = this.context.tightBefore(line);
      if (!settled) return false;
      line = settled;
    }
    this.lines.push(line);
    return true;
  }
}
