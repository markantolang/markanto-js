import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

import { type Node, type Range, parse } from '../../src/index.ts';
import { OutsideDomain, type SourceText, sourceLines, warningLine, warningOrder } from './block-reference-source.ts';
import { generator } from './generator.ts';
import { type SpecExample, extractExamples } from './spec-examples.ts';

export function reader(source: string) {
  const result = parse(source);
  if (result.status !== 'ok') throw new Error(`the reading gives ${result.status}`);
  const lines = sourceLines(source);
  const position = (node: Node) => {
    const range = result.annotations.forNode(node);
    assert.ok(range, `missing range for ${node.type}`);
    return range;
  };
  const slice = ({ start, end }: Range): SourceText => {
    const first = lines[start.line - 1]!;
    const last = lines[end.line - 1]!;
    const offset = (text: string, column: number) => Array.from(text).slice(0, column - 1).join('').length;
    return {
      first: start.line,
      last: end.line,
      text: source.slice(first.start + offset(first.text, start.column), last.start + offset(last.text, end.column)),
    };
  };
  const warnings = (...prefixes: string[]) => result.warnings
    .filter(({ code }) => prefixes.some((prefix) => code.startsWith(prefix)))
    .map(({ code, range }) => warningLine(code, range.start.line, range.end.line)).sort(warningOrder);
  return { document: result.document, position, slice, warnings };
}

export function compare<T>(source: string, reference: T, actual: T): void {
  if (!isDeepStrictEqual(actual, reference)) assert.deepEqual(actual, reference, JSON.stringify(source));
}

export function* enumerate(forms: readonly string[], maximum: number): Iterable<string> {
  function* sequences(left: number, lines: string[]): Iterable<string> {
    if (left === 0) {
      yield lines.join('\n') + '\n';
      return;
    }
    for (const form of forms) yield* sequences(left - 1, [...lines, form]);
  }
  yield '';
  for (let length = 1; length <= maximum; length += 1) yield* sequences(length, []);
}

export function seeded(seed: number) {
  const next = generator(seed);
  const pick = <T>(forms: readonly T[]): T => forms[(next() >>> 12) % forms.length]!;
  function source(lines: readonly string[]): string {
    const endings = ['\n', '\r\n', '\r'];
    let source = '';
    for (const [index, line] of lines.entries()) {
      // An empty line after CR cannot start with LF without turning that CR into CRLF.
      const usable = line === '' && source.endsWith('\r') ? endings.slice(1) : endings;
      source += line + pick(index === lines.length - 1 ? ['', ...usable] : usable);
    }
    return source;
  }
  return {
    pick,
    count: (maximum: number) => 1 + (next() >>> 12) % maximum,
    word: () => `W${next() >>> 5}`,
    *sources(count: number, build: () => readonly string[]): Iterable<string> {
      const seen = new Set<string>();
      for (let attempt = 0; attempt < count * 4 && seen.size < count; attempt += 1) {
        const sample = source(build());
        if (seen.has(sample)) continue;
        seen.add(sample);
        yield sample;
      }
      assert.equal(seen.size, count, `distinct sources from seed ${seed}`);
    },
  };
}

export function witnesses(floors: Record<string, number>) {
  const counts = new Map<string, number>();
  return {
    met: (name: string) => counts.set(name, (counts.get(name) ?? 0) + 1),
    check() {
      assert.deepEqual([...counts.keys()].sort(), Object.keys(floors).sort());
      for (const [name, floor] of Object.entries(floors)) assert.ok((counts.get(name) ?? 0) >= floor, `${name}: ${counts.get(name)} < ${floor}`);
      if (process.env['MARKANTO_REFERENCE_COUNTS'] === '1') console.log(JSON.stringify(Object.fromEntries(counts)));
    },
  };
}

/** Every example of the section either has a reading or fails the same domain check as generated sources. */
export function examples<T>(
  section: string,
  reference: (source: string) => T,
  check: (example: SpecExample, source: string, reading: T) => void,
): string[] {
  const spec = readFileSync(new URL('../../vendor/spec/spec.md', import.meta.url), 'utf8');
  const inside: string[] = [];
  for (const example of extractExamples(spec).filter((entry) => entry.section === section)) {
    const source = new TextDecoder().decode(example.source);
    let reading: T;
    try {
      reading = reference(source);
    } catch (error) {
      if (!(error instanceof OutsideDomain)) throw error;
      continue;
    }
    check(example, source, reading);
    inside.push(example.id);
  }
  return inside;
}
