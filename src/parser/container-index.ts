import type { InlineWork } from './inline/work.ts';
import type { LineCursor, PhysicalLine } from '../source/index.ts';
import { leadingSpaces, onlyAsciiBlank, runLength, type BlockWork, type BlockState } from './blocks.ts';
import { codeFenceOpener, commentCloseOnLine, commentContentStart } from './literal-lines.ts';

interface Fence {
  line: number;
  length: number;
  longer: Fence | undefined;
}

/** Lengths strictly increase along the links. A query for length r visits at most r shorter fences. */
function atLeast(head: Fence | undefined, length: number, work?: BlockWork): Fence | undefined {
  while (head !== undefined && head.length < length) {
    if (work) work.steps += 1;
    head = head.longer;
  }
  return head;
}

export function linedFenceRun(text: string, line: PhysicalLine, work?: InlineWork): number {
  const run = runLength(text, line.start, 0x5f, line.contentEnd, work);
  return run >= 3 && onlyAsciiBlank(text, line.start + run, line.contentEnd, work) ? run : 0;
}

/** The run of a line that can close a fenced container: colons from the baseline, then only blanks (§2.7.3). */
export function fencedCloserRun(text: string, line: PhysicalLine, work?: InlineWork): number {
  const run = runLength(text, line.start, 0x3a, line.contentEnd, work);
  return run >= 3 && onlyAsciiBlank(text, line.start + run, line.contentEnd, work) ? run : 0;
}

/**
 * What a container's opener may know before its body is read. Where the body ends is not among it:
 * the body's own sequence meets its closer (§15.1, step 1). Indexes are physical line numbers.
 */
export class ContainerIndex {
  /** The longest lined fence on a later line. A shorter one means that no line can close the container. */
  readonly linedAfter: Uint32Array;
  /** The same for the lines that can close a fenced container. */
  readonly fencedAfter: Uint32Array;
  /** The longest line that can close a fenced container from this line on, outside the code fences and comments
   * that a reading from this line meets on the baseline. Recovery asks it where it resumes. */
  readonly exposedFencedFrom: Uint32Array;
  /** Whether a lined fence directly followed by its outer closer stands on a later line, outside the code
   * fences and comments of the baseline. It tells a nested lined container from a last line of text. */
  readonly doubleLined: Uint8Array;

  constructor(lines: LineCursor, state: BlockState) {
    const { text, inlineWork, work } = state;
    const end = lines.lineCount + 1;
    const literals = new Map<number, Fence>();
    let commentEnd = end;
    let followingFences = 0;
    let atTail = true;
    this.linedAfter = new Uint32Array(end);
    this.fencedAfter = new Uint32Array(end);
    this.exposedFencedFrom = new Uint32Array(end + 1);
    this.doubleLined = new Uint8Array(end);

    const first = lines.current!.number;
    for (let i = end - 1; i >= first; i -= 1) {
      inlineWork.step();
      const line = lines.lineAt(i)!;
      const lined = linedFenceRun(text, line, inlineWork);
      const fenced = fencedCloserRun(text, line, inlineWork);
      if (i > first) {
        this.linedAfter[i - 1] = Math.max(lined, this.linedAfter[i]!);
        this.fencedAfter[i - 1] = Math.max(fenced, this.fencedAfter[i]!);
      }

      let next = i + 1;
      const fence = codeFenceOpener(text, line, inlineWork);
      const comment = commentContentStart(text, line);
      if (fence !== null) {
        const candidates = literals.get(fence.char);
        const match = atLeast(candidates, fence.length, work);
        next = match === undefined ? end : match.line + 1;
        // Only a fence without an info string can close the literal of a line above it.
        if (onlyAsciiBlank(text, line.start + leadingSpaces(text, line) + fence.length, line.contentEnd)) {
          literals.set(fence.char, { line: i, length: fence.length, longer: atLeast(candidates, fence.length + 1, work) });
        }
      } else if (comment >= 0 && commentCloseOnLine(text, line, comment) < 0) {
        next = Math.min(commentEnd + 1, end);
      }
      if (commentCloseOnLine(text, line, line.start) >= 0) commentEnd = i;
      // A literal that opens here hides its lines. Reading goes on after it.
      this.exposedFencedFrom[i] = Math.max(next === i + 1 ? fenced : 0, this.exposedFencedFrom[next]!);

      // Two adjacent lined fences count only when the second is followed by another fence or EOF.
      const pair = lined >= 3 && (followingFences >= 2 || (atTail && followingFences >= 1));
      if (!lines.isWhitespaceOnly(line)) {
        if (lined) followingFences += 1;
        else { followingFences = 0; atTail = false; }
      }
      this.doubleLined[i] = pair ? 1 : this.doubleLined[next] ?? 0;
    }
  }
}
