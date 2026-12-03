import type { InlineTables, Lookup } from './boundaries.ts';
import { destinationControl } from './markers.ts';
import type { InlineWork } from './work.ts';
import type { InlineText } from './text.ts';
import { isAsciiBlankCode, isUnicodeWhitespace } from './unicode.ts';

interface BareStop { stop: number; balanced: boolean; lastControl: number }
interface LiteralStop { stop: number; lastControl: number }
interface Slice { from: number; to: number }
/** The stop is beyond the scope. Recognition is complete, but reporting the
 * fault needs the balance and controls of the visible prefix. */
export interface CutDestination { status: 'cut'; start: number; end: number }
export interface LinkTarget { value: Slice; title?: Slice; end: number }
export type Target = LinkTarget | { fault: string } | CutDestination;
interface DestinationParts {
  angle: boolean;
  start: number;
  value: LiteralStop;
  balanced: boolean;
  afterSpace: number;
  title?: LiteralStop;
  close: number;
}
interface Destination { parts: DestinationParts; target: Target }

const UNBALANCED_DESTINATION = 'an unbalanced parenthesis in the destination — write it as `\\(` or `\\)`';
const SPACE_IN_DESTINATION = 'a space in the destination — put the destination in `<…>` or write the space as `%20`';
const UNCLOSED_DESTINATION = 'the destination is not closed with `)`';
const CONTROL_IN_DESTINATION = 'a control character in the destination';

/** Each suffix ends at a delimiter, an unescaped stop character, or the run end. */
export class DestinationTables {
  private readonly run: InlineTables;
  private blanks?: Lookup<number>;
  private bare?: Lookup<BareStop>;
  private readonly literals = new Map<string, Lookup<LiteralStop>>();

  constructor(run: InlineTables) {
    this.run = run;
  }

  private bareTable(): Lookup<BareStop> {
    const { text, end } = this.run;
    const terminal = { stop: end, balanced: true, lastControl: -1 };
    return this.run.sweep(terminal, (p, right) => {
      const code = text.charCodeAt(p);
      if (code === 0x29 || isUnicodeWhitespace(code) || destinationControl(code)) {
        return { stop: p, balanced: true, lastControl: -1 };
      }
      if (code === 0x5c) {
        const tail = right(p + 2);
        return p + 1 < end && destinationControl(text.charCodeAt(p + 1)) && tail.lastControl < 0
          ? { ...tail, lastControl: p + 1 } : tail;
      }
      if (code !== 0x28) return right(p + 1);
      const inner = right(p + 1);
      if (inner.stop === end || text.charCodeAt(inner.stop) !== 0x29) return { ...inner, balanced: false };
      const tail = right(inner.stop + 1);
      return inner.lastControl > tail.lastControl ? { ...tail, lastControl: inner.lastControl } : tail;
    });
  }

  private literal(start: number, closer: '>' | '"' | "'" | ')'): LiteralStop {
    let lookup = this.literals.get(closer);
    if (!lookup) {
      const { text, end } = this.run;
      const delimiter = closer.charCodeAt(0);
      lookup = this.run.closerSweep([closer, 'control', 'escapePair'], { stop: end, lastControl: -1 }, (p, right) => {
        const code = text.charCodeAt(p);
        if (code === delimiter || closer === '>' && destinationControl(code)) return { stop: p, lastControl: -1 };
        const last = code === 0x5c && p + 1 < end ? p + 1 : p;
        const tail = right(last + 1);
        return tail.lastControl < 0 && destinationControl(text.charCodeAt(last)) ? { ...tail, lastControl: last } : tail;
      });
      this.literals.set(closer, lookup);
    }
    return lookup(start);
  }

  private afterBlanks(start: number): number {
    const { text, end } = this.run;
    if (start >= end || !isAsciiBlankCode(text.charCodeAt(start))) return start;
    if (start + 1 === end || !isAsciiBlankCode(text.charCodeAt(start + 1))) return start + 1;
    this.blanks ??= this.run.sweep(end, (p, right) => isAsciiBlankCode(text.charCodeAt(p)) ? right(p + 1) : p);
    return this.blanks(start);
  }

  afterLabel(close: number, end: number): Target | null {
    if (close < 0 || close + 1 >= end || this.run.text.charCodeAt(close + 1) !== 0x28) return null;
    return this.read(close + 1, end).target;
  }

  read(paren: number, scopeEnd = this.run.end): Destination {
    const { text, end } = this.run;
    const start = paren + 1;
    const angle = text.charCodeAt(start) === 0x3c;
    const bare = angle ? undefined : (this.bare ??= this.bareTable())(start);
    const value = bare ?? this.literal(start + 1, '>');
    const afterSpace = this.afterBlanks(angle ? value.stop + 1 : value.stop);
    const parts: DestinationParts = { angle, start, value, balanced: bare?.balanced ?? true, afterSpace, close: afterSpace };
    const quote = text.charCodeAt(afterSpace);
    if (afterSpace < end && (quote === 0x22 || quote === 0x27 || quote === 0x28)) {
      parts.title = this.literal(afterSpace + 1, quote === 0x28 ? ')' : quote === 0x22 ? '"' : "'");
      parts.close = this.afterBlanks(parts.title.stop + 1);
    }
    return { parts, target: readDestinationParts(text, parts, scopeEnd) };
  }
}

/** Interpret already indexed stops in the reader's visible range. A committed failure can
 * have a different diagnostic where a wrapper cuts its bare value, angle or title. */
function readDestinationParts(text: InlineText, parts: DestinationParts, end: number): Target {
  const { angle, start, value } = parts;
  const beforeSpace = angle ? value.stop + 1 : value.stop;
  const from = angle ? start + 1 : start;
  if (angle) {
    if (value.stop >= end) return { fault: 'the destination opened with `<` has no `>`' };
    if (text.charCodeAt(value.stop) !== 0x3e) return { fault: CONTROL_IN_DESTINATION };
  } else {
    if (value.stop < end && destinationControl(text.charCodeAt(value.stop))) return { fault: CONTROL_IN_DESTINATION };
    if (value.stop > end) return { status: 'cut', start, end };
    if (!parts.balanced) return { fault: UNBALANCED_DESTINATION };
  }

  let title: Slice | undefined;
  if (parts.title && parts.afterSpace <= end) {
    const from = parts.afterSpace + 1;
    if (parts.title.stop >= end) return { fault: 'the link title is not closed' };
    if (parts.title.lastControl >= from) return { fault: 'a control character in the link title' };
    title = { from, to: parts.title.stop };
  } else if (beforeSpace === start && Math.min(parts.afterSpace, end) > start) {
    return { fault: SPACE_IN_DESTINATION };
  }
  if (value.lastControl >= from) return { fault: CONTROL_IN_DESTINATION };
  if (parts.close >= end || text.charCodeAt(parts.close) !== 0x29) {
    if (title) return { fault: 'a malformed title — only `)` may follow it' };
    return { fault: parts.close > beforeSpace && parts.close < end ? SPACE_IN_DESTINATION : UNCLOSED_DESTINATION };
  }
  return { value: { from, to: value.stop }, ...(title && { title }), end: parts.close + 1 };
}

/** Called only when the reader reports the fault. The writer needs only its recognition. */
export function cutDestinationMessage(text: InlineText, cut: CutDestination, work: InlineWork): string {
  let depth = 0;
  let control = false;
  for (let i = cut.start; i < cut.end; i += 1) {
    work.step();
    const code = text.charCodeAt(i);
    if (code === 0x5c && i + 1 < cut.end) {
      i += 1;
      if (destinationControl(text.charCodeAt(i))) control = true;
    } else if (code === 0x28) depth += 1;
    else if (code === 0x29) depth -= 1;
  }
  if (depth) return UNBALANCED_DESTINATION;
  return control ? CONTROL_IN_DESTINATION : UNCLOSED_DESTINATION;
}
