import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { checkCanonical, format, parse } from '../../src/index.ts';

test('accepts canonical source', () => {
  assert.deepEqual(checkCanonical('# Title\n'), { status: 'canonical', diagnostics: [] });
});

test('returns the canonical target for a tolerated surface', () => {
  const result = checkCanonical('## Title ##\n');
  assert.equal(result.status, 'noncanonical');
  if (result.status !== 'noncanonical') return;
  assert.equal(result.canonical, '## Title\n');
  assert.equal(result.diagnostics[0]?.message, 'surface differs from the canonical form');
});

for (const [name, source, message] of [
  ['BOM', '\ufeff# Title\n', 'input has a UTF-8 BOM'],
  ['CRLF', '# Title\r\n', 'input uses CRLF line endings'],
  ['missing final LF', '# Title', 'input does not end with exactly one newline'],
] as const) {
  test(`reports ${name}`, () => {
    const result = checkCanonical(source);
    assert.equal(result.status, 'noncanonical');
    assert.equal(result.diagnostics.some((entry) => entry.message === message), true);
  });
}

test('lone CR remains invalid Markanto transport', () => {
  const result = checkCanonical('# Title\r');
  assert.equal(result.status, 'invalid');
  assert.equal(result.diagnostics.some((entry) => entry.message?.includes('lone CR') === true), true);
});

test('semantic syntax errors remain invalid rather than noncanonical', () => {
  assert.equal(checkCanonical('##\n').status, 'invalid');
});

test('strict parsing uses the same specific canonicality diagnostics', () => {
  const result = parse('# Title\r\n', { strict: true });
  assert.equal(result.status, 'invalid');
  assert.equal(result.diagnostics[0]?.message, 'input uses CRLF line endings');
});

interface FixtureCase {
  readonly id: string;
  readonly source: string;
  readonly expect: {
    readonly normal: { readonly valid: boolean; readonly canonical?: string };
    readonly strict: { readonly valid: boolean; readonly canonical?: string };
  };
}

test('all canonical corpus targets are classified canonical', () => {
  const fixturesDir = new URL('../fixtures/', import.meta.url);
  let checked = 0;
  for (const entry of readdirSync(fixturesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const cases = (JSON.parse(readFileSync(new URL(`${entry.name}/cases.json`, fixturesDir), 'utf8')) as { cases: FixtureCase[] }).cases;
    for (const fixture of cases) {
      if (!fixture.expect.normal.valid) continue;
      let canonical = fixture.expect.normal.canonical;
      if (canonical === undefined) {
        const parsed = parse(fixture.source);
        assert.equal(parsed.status, 'ok', fixture.id);
        if (parsed.status !== 'ok') continue;
        const formatted = format(parsed.document);
        assert.equal(formatted.status, 'ok', fixture.id);
        if (formatted.status !== 'ok') continue;
        canonical = formatted.source;
      }
      assert.equal(checkCanonical(canonical).status, 'canonical', fixture.id);
      checked += 1;
    }
  }
  assert.ok(checked > 250, `expected all normally valid corpus cases, got ${checked}`);
});

test('canonical checking reports the same failed reading as formatting', () => {
  for (const [source, reason] of [
    ['x&#32;[^n]\n\n[^n]: y\n', /invalid inline sequence/u],
  ] as const) {
    const read = parse(source);
    assert.equal(read.status, 'ok');
    const written = format(read.document);
    assert.equal(written.status, 'invalid');
    assert.match(written.diagnostics.find(d => d.severity === 'error')!.message!, reason);
    const checked = parse(source, { readBack: true, errorRecovery: true });
    assert.equal(checked.status, 'invalid');
    const error = checked.recovery?.children[0];
    assert.ok(error?.type === 'errorBlock');
    assert.match(error.reason, /source has no canonical form/u);
    assert.match(error.reason, reason);
    assert.equal(error.rawContent, source);
    assert.equal(checked.annotations?.forNode(error)?.range.end.offset, source.length);
    assert.deepEqual(checkCanonical(source), written);
    assert.deepEqual(parse(source, { strict: true }).diagnostics, written.diagnostics);
  }
});

test('readBack accepts a tolerated spelling with its original annotations and advisories', () => {
  const source = '\ufeff>p\r\nq\r\n';
  const normal = parse(source);
  const checked = parse(source, { readBack: true });
  assert.equal(normal.status, 'ok');
  assert.equal(checked.status, 'ok');
  assert.deepEqual(checked.document, normal.document);
  assert.deepEqual(checked.diagnostics, normal.diagnostics);
  for (const [i, block] of checked.document.children.entries()) {
    assert.deepEqual(checked.annotations.forNode(block), normal.annotations.forNode(normal.document.children[i]!));
  }
  const written = format(checked.document);
  assert.equal(written.status, 'ok');
  assert.deepEqual(parse(written.source, { strict: true, readBack: true }).document, checked.document);
  assert.deepEqual(parse(source, { strict: true, readBack: true }).diagnostics, parse(source, { strict: true }).diagnostics);
});

test('readBack applies the source budget to the canonical spelling', () => {
  const resourceBudget = { maxSourceBytes: 1 };
  assert.equal(parse('a', { resourceBudget }).status, 'ok');
  const checked = parse('a', { resourceBudget, readBack: true, errorRecovery: true });
  assert.equal(checked.status, 'resource');
  assert.equal(checked.diagnostics[0]?.category, 'resource');
  assert.equal(checked.recovery, undefined);
});
