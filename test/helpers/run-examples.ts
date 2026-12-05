import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

import { decodeSource } from '../../src/source/decode.ts';
import { format, parse, semanticDocumentEquals } from '../../src/index.ts';
import type { Diagnostic, Document, ParseResult } from '../../src/index.ts';
import type { DiagnosticKind, SpecExample } from './spec-examples.ts';

export const specification = new URL('../../prototype/spec-pilot/spec.md', import.meta.url);

export interface Fixture extends Pick<SpecExample, 'id' | 'source' | 'expect'> {
  spec: string;
  semanticAst?: Document;
}

export function loadFixtures(): Map<string, Fixture> {
  const root = new URL('../../', import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL('test/fixtures/manifest.json', root), 'utf8')) as { files: { path: string }[] };
  const fixtures = new Map<string, Fixture>();
  for (const file of manifest.files) {
    const group = JSON.parse(readFileSync(new URL(file.path, root), 'utf8')) as { cases: Fixture[] };
    for (const fixture of group.cases) fixtures.set(fixture.id, fixture);
  }
  return fixtures;
}

export function parseSource(source: Fixture['source'], strict: boolean, read = parse):
  ParseResult | { status: 'invalid'; diagnostics: Diagnostic[] } {
  const text = typeof source === 'string' ? source : decodeSource(Buffer.from(source));
  if (typeof text === 'string') return read(text, { strict });
  return { status: 'invalid', diagnostics: [text] };
}

/** Check the fixture and the implementation independently, including the laws of §7.2 on every accepted surface. */
export function runExample(example: SpecExample, fixtures: ReadonlyMap<string, Fixture>, section: string, read = parse): string[] {
  const failures: string[] = [];
  const compare = (mode: string, check: string, expected: unknown, actual: unknown): void => {
    if (!isDeepStrictEqual(expected, actual)) {
      failures.push(`${example.id} (section ${section}, lines ${example.firstLine}-${example.lastLine}), ${mode}: ${check}\n` +
        `  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
    }
  };

  const fixture = fixtures.get(example.id);
  compare('both modes', 'fixture id', example.id, fixture?.id ?? null);
  if (!fixture) return failures;
  compare('both modes', 'fixture source', example.source, fixture.source);
  const tree = fixture.semanticAst;
  if (tree === undefined && example.expect.normal.valid) compare('normal', 'fixture semantic AST', 'document', null);
  const checkTree = (mode: string, what: string, expected: Document, actual: Document): void => {
    const equality = semanticDocumentEquals(actual, expected);
    if (equality.status !== 'ok') compare(mode, what, 'ok', equality.status);
    else if (!equality.equal) compare(mode, what, expected, actual);
  };

  const checkAccepted = (mode: string, check: string, diagnostics: readonly DiagnosticKind[]): void => {
    compare(mode, check, [], diagnostics.filter(d => d.severity === 'error'));
  };
  for (const mode of ['normal', 'strict'] as const) {
    const { diagnostics: required = [], ...expected } = example.expect[mode];
    const recorded = fixture.expect?.[mode];
    if (recorded) {
      const { diagnostics: _, ...outcome } = recorded;
      compare(mode, 'fixture expectation', expected, outcome);
    } else compare(mode, 'fixture expectation', expected, null);
    const result = parseSource(example.source, mode === 'strict', read);
    compare(mode, 'parse status', expected.valid ? 'ok' : 'invalid', result.status);
    const diagnostics = result.diagnostics.map(({ category, severity }) => ({ category, severity }));
    for (const pair of required) {
      const matches = (d: DiagnosticKind) => d.category === pair.category && d.severity === pair.severity;
      if (!diagnostics.some(matches)) compare(mode, 'required parse diagnostic', pair, diagnostics);
    }
    if (!expected.valid || result.status !== 'ok') continue;

    checkAccepted(mode, 'errors on accepted input', diagnostics);
    if (tree !== undefined) checkTree(mode, 'source AST', tree, result.document);
    const formatted = format(result.document);
    compare(mode, 'formatter status', 'ok', formatted.status);
    if (formatted.status !== 'ok') continue;
    compare(mode, 'canonical bytes', expected.canonical, formatted.source);

    const reparsed = read(formatted.source, { strict: true });
    compare(mode, 'strict reparse', 'ok', reparsed.status);
    if (reparsed.status !== 'ok') continue;
    checkAccepted(mode, 'errors on strict reparse', reparsed.diagnostics);
    checkTree(mode, 'canonical AST', result.document, reparsed.document);
    const again = format(reparsed.document);
    compare(mode, 'byte stability', formatted.source, again.status === 'ok' ? again.source : again.status);
  }
  return failures;
}
