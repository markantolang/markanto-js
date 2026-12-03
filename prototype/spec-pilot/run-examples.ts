/**
 * Runs the examples an extractor has read through the parser, in normal and in strict mode, and reports every
 * difference instead of stopping at the first, as the runner of CommonMark's `spec.txt` does.
 *
 * Each example is first compared with the conformance fixture of its id, which holds its semantic AST: the
 * specification and the corpus state the same source and the same outcome, and a difference is a failure of its own,
 * settled by neither side. Then, per mode:
 *
 *   accepted   the diagnostics are those stated (none unless stated), the formatter writes the stated canonical
 *              bytes, those bytes are valid strict input and byte-stable, and the document read from the source and
 *              the one read back from the canonical bytes both equal the fixture's tree;
 *   rejected   the diagnostics have the stated categories and severities.
 */
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

import { format, parse, semanticDocumentEquals } from '../../src/index.ts';
import type { DiagnosticKind, ModeExpectation, SpecExample } from './examples.ts';

export interface Fixture {
  readonly id: string;
  /** The sections the case belongs to, separated by commas. */
  readonly spec: string;
  readonly source: string;
  readonly expect: { readonly normal: ModeExpectation; readonly strict: ModeExpectation };
  readonly semanticAst?: unknown;
}

export interface Failure {
  readonly example: SpecExample;
  /** `both` where the difference is not one mode's, as a different source. */
  readonly mode: 'normal' | 'strict' | 'both';
  readonly check: string;
  /** What the example is compared with: the parser's result, or the fixture of its id. */
  readonly against: 'parser' | 'fixture';
  /** What the example states, and what the parser does or the fixture states. */
  readonly expected: string;
  readonly actual: string;
}

const repositoryRoot = new URL('../../', import.meta.url);

/** Every case of the conformance corpus by id, from the files the manifest lists. */
export function loadFixtures(): Map<string, Fixture> {
  const manifest = readJson('test/fixtures/manifest.json') as { readonly files: readonly { readonly path: string }[] };
  const fixtures = new Map<string, Fixture>();
  for (const file of manifest.files) {
    for (const fixture of (readJson(file.path) as { readonly cases: readonly Fixture[] }).cases) fixtures.set(fixture.id, fixture);
  }
  return fixtures;
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(new URL(path, repositoryRoot), 'utf8'));
}

export function runExamples(examples: readonly SpecExample[], fixtures: ReadonlyMap<string, Fixture>): Failure[] {
  return examples.flatMap((example) => runExample(example, fixtures.get(example.id)));
}

export function runExample(example: SpecExample, fixture: Fixture | undefined): Failure[] {
  const failures: Failure[] = [];
  const compare = (against: Failure['against'], mode: Failure['mode'], check: string, expected: unknown, actual: unknown): void => {
    if (!isDeepStrictEqual(expected, actual)) {
      failures.push({ example, mode, check, against, expected: JSON.stringify(expected), actual: JSON.stringify(actual) });
    }
  };

  if (fixture === undefined) {
    compare('fixture', 'both', 'fixture of this id', example.id, null);
    return failures;
  }
  compare('fixture', 'both', 'source', example.source, fixture.source);
  compare('fixture', 'normal', 'expectation', example.expect.normal, fixture.expect.normal);
  compare('fixture', 'strict', 'expectation', example.expect.strict, fixture.expect.strict);
  if (example.semanticAst !== undefined) compare('fixture', 'both', 'semantic AST', example.semanticAst, fixture.semanticAst);

  for (const mode of ['normal', 'strict'] as const) {
    const expected: ModeExpectation = example.expect[mode];
    const result = parse(example.source, mode === 'strict' ? { strict: true } : {});
    compare('parser', mode, 'validity', expected.valid, result.status === 'ok');
    compare('parser', mode, 'diagnostics', expected.diagnostics ?? [], result.diagnostics.map(kindOf));
    if (!expected.valid || result.status !== 'ok') continue;

    const formatted = format(result.document);
    const canonical = formatted.status === 'ok' ? formatted.source : formatted.status;
    compare('parser', mode, 'canonical bytes', expected.canonical, canonical);
    compare('parser', mode, 'semantic AST of the source', true, equalsFixtureTree(result.document, fixture));

    const reparsed = parse(canonical, { strict: true });
    compare('parser', mode, 'strict reparse of the canonical bytes', 'ok', reparsed.status);
    if (reparsed.status !== 'ok') continue;
    compare('parser', mode, 'semantic AST of the canonical bytes', true, equalsFixtureTree(reparsed.document, fixture));
    const again = format(reparsed.document);
    compare('parser', mode, 'byte stability', canonical, again.status === 'ok' ? again.source : again.status);
  }
  return failures;
}

function kindOf(diagnostic: DiagnosticKind): DiagnosticKind {
  return { category: diagnostic.category, severity: diagnostic.severity };
}

/** `true`, or what the comparison answered instead: a fixture without a tree is no silent pass. */
function equalsFixtureTree(document: Parameters<typeof semanticDocumentEquals>[0], fixture: Fixture): unknown {
  if (fixture.semanticAst === undefined) return 'the fixture holds no semanticAst';
  const equality = semanticDocumentEquals(document, fixture.semanticAst as never);
  return equality.status === 'ok' ? equality.equal : equality;
}

/** One failure as text: example id, section, source lines, mode, and expected against actual. */
export function describeFailure(failure: Failure): string {
  const { example } = failure;
  const mode = failure.mode === 'both' ? 'both modes' : `${failure.mode} mode`;
  // Against the parser the example is the expectation. Against its fixture neither side is: both are named.
  const [expected, actual] = failure.against === 'parser' ? ['expected', 'actual  '] : ['example ', 'fixture '];
  return [
    `${example.id} (section ${example.section}, lines ${example.firstLine}-${example.lastLine}), ${mode}: ${failure.check}, against the ${failure.against}`,
    `  ${expected} ${failure.expected}`,
    `  ${actual} ${failure.actual}`,
  ].join('\n');
}
