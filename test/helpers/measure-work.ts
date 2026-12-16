/**
 * Counted work, never time: while `run` runs, every string, regular expression and array operation that scans counts
 * the characters or elements it visits, so that a test can show that the work of a reading grows linearly with its
 * source.
 *
 * - A character access counts 1; a slice, a search or a comparison counts the characters it visits.
 * - A regular expression counts what it covers: a sticky match its length, or 1 when it fails at its position; a
 *   search from `lastIndex` (global) or from the start the distance to the end of its match, or to the end of the
 *   string when it finds none. A sticky regular expression that fails after looking far ahead counts too little;
 *   the reader's regular expressions are RE2-compatible and look ahead a bounded distance (AGENTS.md).
 * - An array operation that visits the elements counts them, and so does iteration.
 *
 * The hooks last for one synchronous run and are restored even if it throws.
 */

type AnyFunction = (this: unknown, ...args: never[]) => unknown;

export function measureWork<T>(run: () => T): { units: number; result: T } {
  let units = 0;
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
    wrap(arrays, 'sort', (self: unknown[]) => length(self) * Math.max(1, Math.ceil(Math.log2(length(self) + 1))) + 1);
    const iterator = Object.getPrototypeOf([][Symbol.iterator]()) as object;
    wrap(iterator, 'next', () => 1);

    const result = run();
    return { units, result };
  } finally {
    for (const undo of restore.reverse()) undo();
  }
}
