import type { InlineWork } from './inline/work.ts';
import type { InlineWithoutBreak, QuoteBlock, QuoteRegion } from '../ast.ts';
import type { LineCursor, PhysicalLine } from '../source/index.ts';
import { frameLimitExceeded, onlyAsciiBlank, sequenceScope, type BlockFrame, type BlockResult, type BlockState } from './blocks.ts';
import { listsJoin } from './lists.ts';
import { parseInline } from './inline/scanner.ts';
import { BLANK_BEFORE_REFERENCE, blankBeforeReference } from './inline/text-edges.ts';
import { lineStart, type LineScope, type LineStart } from './line-start.ts';

export interface QuotePrefix { readonly depth: number; readonly contentStart: number; readonly empty: boolean }
type PrefixResult = QuotePrefix | { readonly error: string } | null;

export function scanQuotePrefix(text: string, line: PhysicalLine, work?: InlineWork): PrefixResult {
  let cursor = line.start;
  if (text.charCodeAt(cursor) !== 0x3e) return null;
  let depth = 0;
  while (cursor < line.contentEnd && text.charCodeAt(cursor) === 0x3e) {
    work?.step();
    depth += 1; cursor += 1;
    if (text.charCodeAt(cursor) === 0x09) return { error: 'tab in quote prefix' };
    if (text.charCodeAt(cursor) === 0x20) cursor += 1;
  }
  return { depth, contentStart: cursor, empty: onlyAsciiBlank(text, cursor, line.contentEnd, work) };
}

/** §3.15.4 measures a rise from the preceding content. Leading blanks can only state level one. */
export function quoteLevelAllowed(previous: number, level: number, empty = false): boolean {
  const limit = empty ? Math.max(1, previous) : previous + 1;
  return Number.isInteger(level) && level >= 1 && level <= limit;
}

export function quoteListsJoin(previous: QuoteBlock | undefined, entry: QuoteBlock): boolean {
  return previous?.level === entry.level && listsJoin(previous.block, entry.block);
}

/**
 * `scope` names what ends the sequence that owns the quote (a container's closer, a Grid separator): the line
 * after the quote is reported as a lazy-continuation candidate only when it does not end that sequence (§3.7).
 */
export function* recognizeQuote(lines: LineCursor, state: BlockState, outerDepth: number, first: Extract<LineStart, { kind: 'quote' }>,
  scope: LineScope): BlockFrame<BlockResult> {
  const { text, annotations, onAdvisory } = state;
  const opener = lines.current!;

  const runs: { depth: number; first: number; last: number }[] = [];
  let regionEnd = opener.contentEnd;
  let currentDepth = 0;
  while (lines.current !== null) {
    const line = lines.current;
    const start = line === opener ? first : lineStart(text, line, lines.peek(1), scope, 'first');
    if (start.kind !== 'quote') break;
    const prefix = start.prefix;
    if ('error' in prefix) { lines.advance(); return error(prefix.error, opener.start, line.contentEnd); }
    if (line === opener && prefix.depth !== 1) { lines.advance(); return error('quote must start at depth 1', opener.start, opener.contentEnd); }
    if (!quoteLevelAllowed(currentDepth, prefix.depth, prefix.empty)) {
      lines.advance();
      if (prefix.empty || currentDepth === 0) {
        const message = prefix.empty
          ? 'empty quote line opens a deeper level: put content on the first line of the new level'
          : 'the first non-empty quote line must start at level one: write its content with one quote marker';
        // The rest of this region still belongs to the failed quote. A deeper continuation
        // read as a fresh document block would report a second, spurious depth error.
        let recoveryEnd = line.contentEnd;
        while (state.recovery && lines.current && lineStart(text, lines.current, lines.peek(1), scope, 'first').kind === 'quote') {
          recoveryEnd = lines.advance()!.contentEnd;
        }
        return { status: 'error', message, start: line.start, safeEnd: line.contentEnd, from: opener.start, recoveryEnd };
      }
      return error('quote depth rises by more than one', opener.start, line.contentEnd);
    }
    if (!prefix.empty) currentDepth = prefix.depth;
    if (outerDepth + prefix.depth > state.frameLimit) return frameLimitExceeded;
    const run = runs.at(-1);
    if (run?.depth === prefix.depth) run.last = line.number;
    else runs.push({ depth: prefix.depth, first: line.number, last: line.number });
    lines.strip(line, prefix.contentStart);
    regionEnd = line.contentEnd;
    lines.advance();
  }

  const children: QuoteBlock[] = [];
  let nodeCount = 1;
  for (const run of runs) {
    const parsed = yield {
      lines: lines.region(run.first, run.last), scope: sequenceScope(state, 'quote'), depth: outerDepth + run.depth,
      onBlock(block, start, end) {
        const entry: QuoteBlock = { level: run.depth, block: block as QuoteBlock['block'] };
        if (quoteListsJoin(children.at(-1), entry)) {
          return 'adjacent lists in quote: put the empty line at the level of the list items';
        }
        annotations.set(entry, start, end);
        children.push(entry);
      },
    };
    if (parsed.status === 'resource') return parsed;
    if (parsed.status === 'error') {
      if (parsed.from !== undefined) return { ...parsed, from: opener.start, recoveryEnd: regionEnd };
      return { ...parsed, start: opener.start, safeEnd: regionEnd };
    }
    nodeCount += parsed.nodeCount + parsed.blocks.length;
  }
  if (children.length === 0) return error('empty quote region', opener.start, regionEnd, 'semantic');

  let attribution: InlineWithoutBreak[] | undefined;
  const postfix = lines.current;
  const start = postfix && lineStart(text, postfix, lines.peek(1), scope, 'afterQuote');
  if (postfix !== null && start?.kind === 'attribution') {
    const parsed = parseInline(text, start.contentStart, postfix.contentEnd, annotations, { onAdvisory }, state.inlineWork);
    if (parsed.status === 'error' || parsed.nodes.length === 0 || parsed.nodes.some((node) => node.type === 'softBreak' || node.type === 'hardBreak')) {
      lines.advance(); return error(parsed.status === 'error' ? parsed.message : 'invalid quote attribution', opener.start, postfix.contentEnd, parsed.status === 'error' ? parsed.category ?? 'syntax' : 'semantic');
    }
    // An attribution keeps the whitespace at its start (§3.17), so the scanner left this edge to it.
    if (blankBeforeReference(parsed.nodes[0], parsed.nodes[1])) {
      lines.advance(); return error(BLANK_BEFORE_REFERENCE, opener.start, postfix.contentEnd, 'semantic');
    }
    attribution = parsed.nodes as InlineWithoutBreak[]; nodeCount += parsed.nodeCount; regionEnd = postfix.contentEnd; lines.advance();
  } else if (postfix !== null && start !== null) {
    if (start.kind !== 'blank' && start.kind !== 'boundary' && start.kind !== 'suffix') {
      onAdvisory('a line without `>` ends the quote: start it with `>` to continue the quote, or put a blank line before it', postfix.start, postfix.contentEnd);
    }
  }
  const node: QuoteRegion = attribution === undefined
    ? { type: 'quoteRegion', children: children as QuoteRegion['children'] }
    : { type: 'quoteRegion', children: children as QuoteRegion['children'], attribution: attribution as NonNullable<QuoteRegion['attribution']> };
  annotations.set(node, opener.start, regionEnd);
  return { status: 'ok', node, start: opener.start, end: regionEnd, nodeCount };
}

function error(message: string, start: number, safeEnd: number, category: 'syntax' | 'semantic' = 'syntax'): BlockResult {
  return { status: 'error', message, start, safeEnd, category };
}
