import type { InlineWork } from '../parser/inline/work.ts';
import { splitSameLineId } from '../parser/block-id.ts';
import { closingHashes } from '../parser/blocks.ts';
import { gridContinuation } from '../parser/grid.ts';
import { taskState } from '../parser/lists.ts';
import { LineFacts, type LineSpan } from '../parser/line-facts.ts';
import { lineStart, type LineScope, type LineStart } from '../parser/line-start.ts';
import { resourceLine } from '../parser/resources.ts';
import { rowAlignments, tableHeader } from '../parser/tables.ts';
import { wholeLine } from '../source/lines.ts';
import { insertBackslashes, type Surface } from './pieces.ts';

export interface LineContext { placement: LineScope['context']; untasked?: boolean; bullet?: boolean }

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

export function guardHeading(surface: Surface, work: InlineWork): Surface | null {
  const { value } = surface;
  // Reserve one line scan per suffix classifier and one for closing hashes.
  work.step(3 * value.length);
  const split = splitSameLineId(value, 0, value.length);
  if (split.bodyEnd < value.length) return insertBackslashes(surface, [split.bodyEnd + 1], work);
  if (value.startsWith('{') && writtenStart(value, null, true, { placement: 'document' }).kind === 'suffix') return insertBackslashes(surface, [0], work);
  const hash = closingHashes(value, 0, value.length);
  return hash < value.length ? insertBackslashes(surface, [hash], work) : surface;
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
export function attributionLine(value: string, context: LineContext): string {
  const line = '-- ' + value;
  return writtenStart(line, null, true, context).kind === 'boundary'
    ? '-- &#' + value.charCodeAt(0) + ';' + value.slice(1) : line;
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
function guardLine(surface: Surface, first: boolean, plannedNext: string, context: LineContext, work: InlineWork): Surface | null {
  const { value } = surface;
  // The classifier inspects a fixed number of passes over this line.
  work.step(value.length);
  const start = writtenStart(value, null, first, context);
  if (start.kind !== 'text') return defuse(surface, start, work);
  // Preserve the canonical spelling of literal continuation markers in cell text (§2.7.7).
  if (context.placement === 'grid-cell' && gridContinuation(value, wholeLine(value))) {
    return insertBackslashes(surface, [0], work);
  }
  if (first && context.bullet && writtenStart('- ' + value, null, true, context).kind === 'thematicBreak') return escapeRule(surface, work);
  if (first && context.untasked && taskState(value, 0, value.length)) return insertBackslashes(surface, [0], work);
  // Preserve the canonical protection of a marker followed by a tab.
  if (value.includes('\t')) {
    const spaced = writtenStart(value.replace('\t', ' '), null, true, context);
    switch (spaced.kind) {
      case 'list': return insertBackslashes(surface, [spaced.marker.punctuation], work);
      case 'heading': case 'thematicBreak':
        return insertBackslashes(surface, [0], work);
    }
  }
  if (value.startsWith('|') && rowAlignments(plannedNext, 0, plannedNext.length, work) !== null) return insertBackslashes(surface, [0], work);
  return surface;
}

type LinePairContext = { kind: 'paragraph'; first: boolean; context: LineContext } | { kind: 'item'; itemPrefix: string; itemValue: string };
interface SettledPair { line: PlannedLine; next: PlannedLine | undefined }

/** Second pass. At a paragraph boundary the successor is a finished line. Across a tight nested item its
 * structural prefix also contributes separator characters, but only its content can own an escape. */
export function settleLine(line: PlannedLine, next: PlannedLine | undefined, placement: LinePairContext,
  work: InlineWork): SettledPair | null {
  const tight = placement.kind === 'item';
  for (let round = 0; round < 4; round += 1) {
    const value = tight ? placement.itemPrefix + (next?.value ?? placement.itemValue) : next?.value;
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
  throw new Error('a paragraph line kept a block start after every escape');
}

/** Physical lines retain their Text ownership through both local and inter-block guards. */
export function paragraphLines(surface: Surface, context: LineContext, work: InlineWork): PlannedLine[] | null {
  const values = surface.value.split('\n');
  const lines: PlannedLine[] = [];
  work.step(values.length);
  let offset = 0;
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i]!;
    const planned = { value, text: surface.text.subarray(offset, offset + value.length) };
    offset += value.length + 1;
    const guarded = guardLine(planned, i === 0, values[i + 1] ?? '', context, work);
    if (guarded === null) return null;
    lines.push(plannedLine(guarded, work));
  }
  // From the last line to the first: the line after the one asked is finished when it is read.
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const pair = settleLine(lines[i]!, lines[i + 1], { kind: 'paragraph', first: i === 0, context }, work);
    if (pair === null) return null;
    lines[i] = pair.line;
    if (pair.next) lines[i + 1] = pair.next;
  }
  return lines;
}
