import { isDeepStrictEqual } from 'node:util';

import { decodeSource } from '../../src/source/decode.ts';
import { format, parse, semanticDocumentEquals } from '../../src/index.ts';
import type { Diagnostic, Document, ParseResult } from '../../src/index.ts';
import { blockTree, blocks, lineColumns, type Range } from './block-ranges.ts';
import type { Repair } from './case-schema.ts';
import type { Fixture } from './corpus.ts';
import type { DiagnosticKind, SpecExample } from './spec-examples.ts';

export function parseInput(input: Fixture['input'], strict: boolean, read = parse):
  ParseResult | { status: 'invalid'; diagnostics: Diagnostic[] } {
  const text = typeof input === 'string' ? input : decodeSource(Buffer.from(input));
  if (typeof text === 'string') return read(text, { strict });
  return { status: 'invalid', diagnostics: [text] };
}

/** The range the parser gives each named block (§7.9), under the JSON Pointer that names it in the document. */
export function rangesAt({ document, annotations }: Extract<ParseResult, { status: 'ok' }>, pointers: readonly string[]):
  Record<string, Range | undefined> {
  const nodes = new Map(blocks(blockTree(document)).map(place => [place.pointer, place.node]));
  return Object.fromEntries(pointers.map(pointer => {
    const node = nodes.get(pointer);
    return [pointer, node && lineColumns(annotations.forNode(node)?.range)];
  }));
}

/** Where each reported diagnostic of a category and severity starts. */
function startsOf(diagnostics: readonly Diagnostic[], { category, severity }: DiagnosticKind) {
  return diagnostics.filter(item => item.category === category && item.severity === severity)
    .map(item => lineColumns(item.range)?.start);
}

/**
 * Latin-1 gives each byte one character, so one replacement serves text and ill-formed UTF-8 alike. Text stands for
 * its UTF-8 bytes, which is exact because the corpus loader admits no lone surrogate in a repair.
 */
function byteString(value: string | readonly number[]): string {
  return (typeof value === 'string' ? Buffer.from(value) : Buffer.from(value)).toString('latin1');
}

/** The input after its one replacement, which names one place in one line and leaves that line with content. */
export function repairInput(input: Fixture['input'], { line, from, to }: Repair): number[] {
  const lines = byteString(input).split('\n');
  const text = lines[line - 1];
  const old = byteString(from);
  const at = text?.indexOf(old) ?? -1;
  if (text === undefined || at < 0 || at !== text.lastIndexOf(old)) {
    throw new Error(`repair: ${JSON.stringify(from)} must occur exactly once in line ${line}`);
  }
  const repaired = text.slice(0, at) + byteString(to) + text.slice(at + old.length);
  if (/^[ \t\r]*$/u.test(repaired)) throw new Error(`repair: line ${line} must keep content`);
  lines[line - 1] = repaired;
  return Array.from(Buffer.from(lines.join('\n'), 'latin1'));
}

/**
 * Check §1.5 against the implementation and the supplement: the snapshot and the stated ranges, with §7.2 on each
 * accepted surface, and the stated start of the error and the repair of an example that rejects.
 */
export function runExample(example: SpecExample,
  { semanticAst: tree, ranges = {}, repair, expect, pending }: Partial<Pick<Fixture, 'semanticAst' | 'ranges' | 'repair' | 'expect' | 'pending'>>,
  section: string, read = parse): string[] {
  const failures: string[] = [];
  const failedChecks = new Set<string>();
  const location = `${example.id} (section ${section}, lines ${example.firstLine}-${example.lastLine})`;
  let publishedFailure = false;
  type Origin = 'example' | 'supplement';
  const compare = (mode: string, check: string, expected: unknown, actual: unknown, origin: Origin = 'example'): void => {
    if (!isDeepStrictEqual(expected, actual)) {
      failedChecks.add(`${mode}: ${check}`);
      if (origin === 'example') publishedFailure = true;
      failures.push(`${location}, ${mode}: ${check}\n` +
        `  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
    }
  };

  const checkTree = (mode: string, what: string, expected: Document, actual: Document, origin: Origin): void => {
    const equality = semanticDocumentEquals(actual, expected);
    if (equality.status !== 'ok') compare(mode, what, 'ok', equality.status, origin);
    else if (!equality.equal) compare(mode, what, expected, actual, origin);
  };

  const checkAccepted = (mode: string, check: string, diagnostics: readonly DiagnosticKind[], origin: Origin = 'example'): void => {
    compare(mode, check, [], diagnostics.filter(d => d.severity === 'error'), origin);
  };
  for (const mode of ['normal', 'strict'] as const) {
    const { diagnostics: required = [], ...expected } = example.expect[mode];
    const result = parseInput(example.input, mode === 'strict', read);
    compare(mode, 'parse status', expected.valid ? 'ok' : 'invalid', result.status);
    const diagnostics = result.diagnostics.map(({ category, severity }) => ({ category, severity }));
    if (pending) {
      const pairs = expect?.[mode].diagnostics?.map(({ category, severity }) => ({ category, severity })) ?? [];
      compare(mode, 'supplement diagnostics', pairs, diagnostics, 'supplement');
    }
    for (const pair of required) {
      const matches = (d: DiagnosticKind) => d.category === pair.category && d.severity === pair.severity;
      if (!diagnostics.some(matches)) compare(mode, 'required parse diagnostic', pair, diagnostics);
    }
    for (const stated of expect?.[mode].diagnostics ?? []) {
      const starts = startsOf(result.diagnostics, stated);
      if (stated.start && !starts.some(start => isDeepStrictEqual(start, stated.start))) {
        compare(mode, `start of the ${stated.category} ${stated.severity}`, stated.start, starts, 'supplement');
      }
    }
    if (!expected.valid || result.status !== 'ok') continue;

    checkAccepted(mode, 'errors on accepted input', diagnostics);
    if (tree) checkTree(mode, 'source AST', tree, result.document, 'supplement');
    compare(mode, 'block ranges', ranges, rangesAt(result, Object.keys(ranges)), 'supplement');
    const formatted = format(result.document);
    compare(mode, 'formatter status', 'ok', formatted.status);
    if (formatted.status !== 'ok') continue;
    compare(mode, 'canonical bytes', expected.canonical, formatted.source);

    const reparsed = read(formatted.source, { strict: true });
    compare(mode, 'strict reparse', 'ok', reparsed.status);
    if (reparsed.status !== 'ok') continue;
    checkAccepted(mode, 'errors on strict reparse', reparsed.diagnostics);
    checkTree(mode, 'canonical AST', result.document, reparsed.document, 'example');
    const again = format(reparsed.document);
    compare(mode, 'byte stability', formatted.source, again.status === 'ok' ? again.source : again.status);
  }
  if (repair) {
    const repaired = parseInput(repairInput(example.input, repair), false, read);
    compare('normal', 'repaired parse status', 'ok', repaired.status, 'supplement');
    checkAccepted('normal', 'errors on repaired input', repaired.diagnostics, 'supplement');
  }
  if (!pending) return failures;
  if (!publishedFailure) {
    return [`${location}: published outcome passes; remove the pending ${pending.step} marker`, ...failures];
  }
  if (isDeepStrictEqual(failedChecks, new Set(pending.fails))) return [];
  return [`${location}: pending ${pending.step} checks changed\n  expected ${JSON.stringify(pending.fails)}\n` +
    `  actual   ${JSON.stringify([...failedChecks])}`, ...failures];
}
