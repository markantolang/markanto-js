import { WrittenRun } from '../../src/formatter/run.ts';
import { InlineWork, inlineWorkLimit } from '../../src/parser/inline/work.ts';
import { LineCursor } from '../../src/source/lines.ts';

export function workFor(source: string): InlineWork {
  return new InlineWork(inlineWorkLimit(source.length));
}

/** Observe native string operations too: a cursor count alone misses a search to EOF inside one step.
 * The hooks last for one synchronous parse and are restored even if the parser throws. */
export function measureWork<T>(run: (work: { steps: number }) => T): { units: number; result: T } {
  const work = { steps: 0 };
  const restore: (() => void)[] = [];
  function wrap<T, K extends keyof T>(object: T, key: K, replacement: (fn: T[K]) => T[K]): void {
    const fn = object[key];
    restore.push(() => { object[key] = fn; });
    object[key] = replacement(fn);
  }
  const strings = String.prototype;
  const char = strings.charCodeAt;
  function matchUnits(value: string, needle: string, start: number): number {
    if (start < 0 || start + needle.length > value.length) return 1;
    for (let i = 0; i < needle.length; i += 1) {
      if (char.call(value, start + i) !== char.call(needle, i)) return i + 1;
    }
    return needle.length;
  }
  try {
    for (const key of ['charCodeAt', 'codePointAt'] as const) {
      wrap(strings, key, fn => function (this: string, offset: number) {
        work.steps += 1;
        return fn.call(this, offset);
      });
    }
    const buffer = WrittenRun.prototype;
    const unitAt = buffer.charCodeAt;
    wrap(buffer, 'startsWith', fn => function (this: WrittenRun, needle, position = 0) {
      let probes = 1;
      if (position >= 0 && position + needle.length <= this.length) {
        probes = 0;
        while (probes < needle.length) {
          const index = probes++;
          if (unitAt.call(this, position + index) !== char.call(needle, index)) break;
        }
      }
      work.steps += probes;
      return fn.call(this, needle, position);
    });
    for (const key of ['charCodeAt', 'codePointAt'] as const) {
      wrap(buffer, key, fn => function (this: WrittenRun, offset) {
        work.steps++;
        return fn.call(this, offset);
      });
    }
    wrap(buffer, 'slice', fn => function (this: WrittenRun, start = 0, end = this.length) {
      work.steps += end - start;
      return fn.call(this, start, end);
    });
    wrap(strings, 'slice', fn => function (this: string, start, end) {
      const part = fn.call(this, start, end);
      work.steps += part.length;
      return part;
    });
    wrap(strings, 'startsWith', fn => function (this: string, needle, start = 0) {
      work.steps += matchUnits(this, needle, start);
      return fn.call(this, needle, start);
    });
    wrap(strings, 'endsWith', fn => function (this: string, needle, end = this.length) {
      work.steps += matchUnits(this, needle, end - needle.length);
      return fn.call(this, needle, end);
    });
    wrap(strings, 'indexOf', fn => function (this: string, needle, start = 0) {
      const found = fn.call(this, needle, start);
      work.steps += Math.max(0, (found < 0 ? this.length : found + needle.length) - start);
      return found;
    });
    wrap(strings, 'lastIndexOf', fn => function (this: string, needle, end = this.length) {
      const found = fn.call(this, needle, end);
      work.steps += Math.max(0, end - Math.max(0, found) + needle.length);
      return found;
    });
    // Array spread consumes its source iterator. Count the elements actually
    // visited, including when a loop terminates early.
    const iterator: ArrayIterator<unknown> = Object.getPrototypeOf([][Symbol.iterator]());
    wrap(iterator, 'next', fn => function (this: ArrayIterator<unknown>) {
      const next = fn.call(this);
      if (!next.done) work.steps++;
      return next;
    });
    wrap(Array.prototype, 'slice', fn => function (this: unknown[], start?: number, end?: number) {
      const part = fn.call(this, start, end);
      work.steps += part.length;
      return part;
    });
    // Bulk selection over the anchors is just as much work as visiting their rows individually.
    wrap(Array.prototype, 'filter', fn => function (this: unknown[],
      predicate: (entry: unknown, index: number, array: unknown[]) => unknown, thisArg?: unknown) {
      work.steps += this.length;
      return fn.call(this, predicate, thisArg);
    });
    const current = Object.getOwnPropertyDescriptor(LineCursor.prototype, 'current')!;
    Object.defineProperty(LineCursor.prototype, 'current', {
      ...current,
      get(this: LineCursor) {
        work.steps += 1;
        return current.get!.call(this);
      },
    });
    restore.push(() => Object.defineProperty(LineCursor.prototype, 'current', current));
    for (const key of ['peek', 'advance', 'region', 'strip', 'lineAt'] as const) {
      const descriptor = Object.getOwnPropertyDescriptor(LineCursor.prototype, key)!;
      Object.defineProperty(LineCursor.prototype, key, {
        ...descriptor,
        value(this: LineCursor, ...args: unknown[]) {
          work.steps += 1;
          return Reflect.apply(descriptor.value, this, args);
        },
      });
      restore.push(() => Object.defineProperty(LineCursor.prototype, key, descriptor));
    }
    const result = run(work);
    return { result, units: work.steps };
  } finally {
    for (const undo of restore) undo();
  }
}

/** Collect scanner steps through the public operations, including their nested readers. */
export function measureInlineWork<T>(run: () => T): { result: T; units: number } {
  const step = InlineWork.prototype.step;
  let units = 0;
  InlineWork.prototype.step = function (count = 1) {
    units += count;
    step.call(this, count);
  };
  try {
    const result = run();
    return { result, units };
  } finally {
    InlineWork.prototype.step = step;
  }
}
