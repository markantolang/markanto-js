/**
 * Counted work, never time, so that a test can show that the work of a reading grows linearly with its source. The
 * work of a run is the number of times the code blocks of the source files ran, which counts every loop of the reader,
 * plus the characters and elements that the built-in string, regular expression and array operations visited, which
 * the block counts do not see.
 *
 * The block counts are the runtime's precise coverage (the Profiler domain of `node:inspector/promises`, in Node and
 * in Bun). A runtime counts the blocks of code it compiled after counting started, so a test starts counting before
 * it loads the code it measures, in a process or global of its own (`node --test`, `bun test --isolate`); a run that
 * shows no block counts at all fails its measurement.
 *
 * The built-in operations count as follows:
 * - A character access counts 1; a slice, a search or a comparison counts the characters it visits.
 * - A regular expression counts what it covers: a sticky match its length, or 1 when it fails at its position; a
 *   search from `lastIndex` (global) or from the start the distance to the end of its match, or to the end of the
 *   string when it finds none.
 * - An array operation that visits the elements counts them, and so does iteration. A sort of n elements counts
 *   n·⌈log₂(n + 1)⌉ + 1, and its comparator, when it is code of the source files, the block counts of its calls.
 *
 * What the count cannot see, so that work there escapes it:
 * - Code compiled before counting started: its blocks show no counts, and when other code shows counts, the
 *   measurement does not fail.
 * - A sticky regular expression that fails after looking far ahead counts 1. The reader's regular expressions are
 *   RE2-compatible (`test/unit/regexes.test.ts`); no test checks how far one looks before it fails.
 * - The built-in operations it does not wrap, such as string concatenation, `Map` and `Set` access, `push` with many
 *   arguments, and the engine's own work, such as garbage collection.
 *
 * The promise for the named pathological cases that use it (`test/unit/pathological.test.ts`): work linear in the
 * source, plus m·log m for sorting the m warnings of a reading. A measurement reports the charge of the sorts with a
 * given comparator apart, so that a case checks its work without it; a case found later becomes one more of them.
 * Nested footnote definitions under blank lines are not covered: a blank line that reaches them can pass each of
 * them, as cmark-gfm's descent does, since what one leaves of a blank line depends on how the line is spelled (the
 * cases say more).
 *
 * The hooks on the built-in operations last for one synchronous run and are restored even if it throws.
 */

import { Session } from 'node:inspector/promises';

/** A comparator that a sort of the source files is given. */
export type Comparator = (a: never, b: never) => number;

export interface Work<T> {
  /** All the counted work of the run. */
  readonly units: number;
  /**
   * The part of `units` that the sorts with the measurement's comparator charged: their built-in count, and the block
   * counts of the comparator's calls, a function of one block.
   */
  readonly sorting: number;
  readonly result: T;
}

export interface WorkCounter {
  /**
   * The work of `run`, which calls the source files only through code loaded after counting started, with the charge
   * of the sorts that `comparator` orders.
   */
  measure<T>(run: () => T, comparator?: Comparator): Promise<Work<T>>;
  stop(): Promise<void>;
}

/** Start counting the blocks of the files below `directory` (a URL ending in `/`) that load from now on. */
export async function startWorkCounting(directory: URL): Promise<WorkCounter> {
  const session = new Session();
  session.connect();
  await session.post('Profiler.enable');
  await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
  // Taking the coverage resets its counts.
  const blockCounts = async (): Promise<{ count: number; blocks: boolean }> => {
    const { result } = await session.post('Profiler.takePreciseCoverage');
    let count = 0;
    let blocks = false;
    for (const script of result) {
      if (!script.url.startsWith(directory.href)) continue;
      for (const { ranges } of script.functions) {
        // The first range of a function counts its calls, the ranges within it its blocks.
        if (ranges.length > 1) blocks = true;
        for (const range of ranges) count += range.count;
      }
    }
    return { count, blocks };
  };
  return {
    async measure(run, comparator) {
      await blockCounts();
      const { units, sorting, result } = countBuiltinWork(run, comparator);
      const { count, blocks } = await blockCounts();
      if (!blocks) {
        throw new Error(`no block counts below ${directory.href}: the code that ran was compiled before work counting ` +
          'started; load it after startWorkCounting, in a process or global of its own (node --test, bun test --isolate)');
      }
      return { units: units + count, sorting, result };
    },
    async stop() {
      await session.post('Profiler.stopPreciseCoverage');
      await session.post('Profiler.disable');
      session.disconnect();
    },
  };
}

type AnyFunction = (this: unknown, ...args: never[]) => unknown;

/**
 * The work of the built-in string, regular expression and array operations that `run` calls, and the charge of the
 * sorts that `comparator` orders.
 */
function countBuiltinWork<T>(run: () => T, comparator?: Comparator): { units: number; sorting: number; result: T } {
  let units = 0;
  let sorting = 0;
  const restore: (() => void)[] = [];
  // The cost of a call from its receiver, its arguments and its result, each typed as the wrapped method has them.
  function wrap(object: object, key: PropertyKey, cost: (self: any, args: any, result: any) => number): void {
    const target = object as Record<PropertyKey, AnyFunction>;
    const original = target[key]!;
    restore.push(() => { target[key] = original; });
    target[key] = function (this: unknown, ...args: never[]) {
      const result = original.apply(this, args);
      units += cost(this, args, result);
      return result;
    };
  }
  const length = (value: { length: number }) => value.length;
  try {
    const strings = String.prototype;
    for (const key of ['charCodeAt', 'codePointAt', 'charAt', 'at']) wrap(strings, key, () => 1);
    wrap(strings, 'slice', (_self, _args, part: string) => part.length + 1);
    wrap(strings, 'substring', (_self, _args, part: string) => part.length + 1);
    for (const key of ['startsWith', 'endsWith']) wrap(strings, key, (_self, [needle]: [string]) => needle.length + 1);
    wrap(strings, 'indexOf', (self: string, [needle, from = 0]: [string, number?], found: number) =>
      (found < 0 ? self.length : found + needle.length) - Math.min(from, self.length) + 1);
    wrap(strings, 'lastIndexOf', (self: string) => self.length + 1);
    wrap(strings, 'includes', (self: string) => self.length + 1);
    for (const key of ['trim', 'trimStart', 'trimEnd', 'toLowerCase', 'toUpperCase', 'normalize', 'split', 'padStart']) {
      wrap(strings, key, (self: string) => self.length + 1);
    }
    for (const key of ['replace', 'replaceAll']) wrap(strings, key, (self: string) => self.length + 1);
    wrap(strings, 'repeat', (_self, _args, result: string) => result.length + 1);
    wrap(strings, 'concat', (_self, _args, result: string) => result.length + 1);

    // Each regular expression method of String.prototype and RegExp.prototype runs through `exec`.
    const exec = RegExp.prototype.exec;
    restore.push(() => { RegExp.prototype.exec = exec; });
    RegExp.prototype.exec = function (this: RegExp, input: string) {
      const from = this.global || this.sticky ? this.lastIndex : 0;
      const match = exec.call(this, input);
      if (this.sticky) units += match === null ? 1 : match[0].length + 1;
      else units += (match === null ? input.length : match.index + match[0].length) - Math.min(from, input.length) + 1;
      return match;
    };

    const arrays = Array.prototype;
    wrap(arrays, 'slice', (_self, _args, part: unknown[]) => part.length + 1);
    wrap(arrays, 'splice', (self: unknown[]) => self.length + 1);
    for (const key of ['indexOf', 'lastIndexOf', 'includes', 'filter', 'map', 'flatMap', 'forEach', 'some', 'every',
      'find', 'findIndex', 'findLast', 'join', 'reverse', 'fill', 'concat', 'flat', 'reduce']) {
      wrap(arrays, key, (self: unknown[]) => length(self) + 1);
    }
    const sort = arrays.sort;
    restore.push(() => { arrays.sort = sort; });
    arrays.sort = function (this: unknown[], compare?: (a: unknown, b: unknown) => number) {
      const cost = length(this) * Math.max(1, Math.ceil(Math.log2(length(this) + 1))) + 1;
      units += cost;
      if (compare === undefined || compare !== comparator) return sort.call(this, compare);
      sorting += cost;
      return sort.call(this, (a, b) => {
        sorting += 1;
        return compare(a, b);
      });
    };
    const iterator = Object.getPrototypeOf([][Symbol.iterator]()) as object;
    wrap(iterator, 'next', () => 1);

    const result = run();
    return { units, sorting, result };
  } finally {
    for (const undo of restore.reverse()) undo();
  }
}
