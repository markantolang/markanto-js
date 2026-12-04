import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

import { decodeSource } from '../../src/cli.ts';
import { format, parse, semanticDocumentEquals } from '../../src/index.ts';
import type { Document } from '../../src/index.ts';
import type { Expectation, Fixture, SpecExample } from './spec-examples.ts';

export const specification = new URL('../../prototype/spec-pilot/spec.md', import.meta.url);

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

export function withDiagnostics(mode: Expectation): Expectation {
  return { ...mode, diagnostics: mode.diagnostics ?? [] };
}

/** Check the fixture and the implementation independently, including the laws of §7.2 on every accepted surface. */
export function runExample(example: SpecExample, fixtures: ReadonlyMap<string, Fixture>): string[] {
  const failures: string[] = [];
  const compare = (mode: string, check: string, expected: unknown, actual: unknown): void => {
    if (!isDeepStrictEqual(expected, actual)) {
      failures.push(`${example.id} (section ${example.section}, lines ${example.firstLine}-${example.lastLine}), ${mode}: ${check}\n` +
        `  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
    }
  };

  const fixture = fixtures.get(example.id);
  compare('both modes', 'fixture id', example.id, fixture?.id ?? null);
  if (!fixture) return failures;
  compare('both modes', 'fixture source', example.source, fixture.source);
  const tree = fixture.semanticAst;
  if (tree === undefined && example.expect.normal.valid) compare('normal', 'fixture semantic AST', 'document', null);
  const checkTree = (mode: string, what: string, actual: Document): void => {
    if (tree === undefined) return;
    const equality = semanticDocumentEquals(actual, tree);
    if (equality.status !== 'ok') compare(mode, what, 'ok', equality.status);
    else if (!equality.equal) compare(mode, what, tree, actual);
  };

  const source = typeof example.source === 'string' ? example.source : decodeSource(Buffer.from(example.source));
  for (const mode of ['normal', 'strict'] as const) {
    const expected = example.expect[mode];
    compare(mode, 'fixture expectation', withDiagnostics(expected), withDiagnostics(fixture.expect[mode]));
    const result = typeof source === 'string' ? parse(source, { strict: mode === 'strict' }) : { status: 'invalid' as const, diagnostics: [source] };
    compare(mode, 'parse status', expected.valid ? 'ok' : 'invalid', result.status);
    compare(mode, 'diagnostics', expected.diagnostics ?? [], result.diagnostics.map(({ category, severity }) => ({ category, severity })));
    if (!expected.valid || result.status !== 'ok') continue;

    checkTree(mode, 'source AST', result.document);
    const formatted = format(result.document);
    compare(mode, 'formatter status', 'ok', formatted.status);
    if (formatted.status !== 'ok') continue;
    compare(mode, 'canonical bytes', expected.canonical, formatted.source);

    const reparsed = parse(formatted.source, { strict: true });
    compare(mode, 'strict reparse', 'ok', reparsed.status);
    if (reparsed.status !== 'ok') continue;
    checkTree(mode, 'canonical AST', reparsed.document);
    const again = format(reparsed.document);
    compare(mode, 'byte stability', formatted.source, again.status === 'ok' ? again.source : again.status);
  }
  return failures;
}
