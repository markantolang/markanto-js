import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';

import { validateRecord } from '../helpers/case-schema.ts';
import { loadCorpus } from '../helpers/corpus.ts';

const id = 'text.sample';
const section = '1.5';
const pair = { category: 'advisory', severity: 'warning' };
const semanticAst = { type: 'document', children: [], footnotes: [] };
const supplement = { id, section, semanticAst, notes: 'Two advisories in normal mode.',
  expect: { normal: { diagnostics: [pair, pair] }, strict: {} } };
const accepted = { valid: true, canonical: '\n' };
const complete = { id, section, input: '\n', expect: { normal: accepted, strict: accepted } };
const draft = ['```markanto-example', id, '', '.', 'canonical with advisory warning', '```', ''].join('\n');

function readSample(t: TestContext, cases: unknown[], specification: string) {
  const directory = mkdtempSync(join(tmpdir(), 'markanto-corpus-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const root = pathToFileURL(directory + '/');
  const path = 'test/fixtures/sample/cases.json';
  mkdirSync(new URL('test/fixtures/sample/', root), { recursive: true });
  mkdirSync(new URL('prototype/spec-pilot/', root), { recursive: true });
  writeFileSync(new URL('prototype/spec-pilot/spec.md', root), specification);
  writeFileSync(new URL(path, root), JSON.stringify({ schemaVersion: 1, group: 'sample', cases }));
  writeFileSync(new URL('test/fixtures/manifest.json', root), JSON.stringify({
    schemaVersion: 1, files: [{ path, group: 'sample', cases: cases.length }], caseCount: cases.length,
  }));
  return loadCorpus(root);
}

test('the join preserves family order, exact lists, snapshots and notes', t => {
  const unpublished = { ...complete, id: 'other' };
  const corpus = readSample(t, [unpublished, supplement], draft);
  const expected = { ...complete, notes: supplement.notes, semanticAst,
    expect: { normal: { ...accepted, diagnostics: [pair, pair] }, strict: accepted } };
  assert.deepEqual(corpus.family('sample').cases, [unpublished, expected]);
  assert.deepEqual([...corpus.fixtures.values()], [unpublished, expected]);
});

test('a complete record cannot also have a published example', t => {
  assert.throws(() => readSample(t, [complete], draft), /text.sample: complete record also has a specification example/u);
});

test('a supplement requires a published example', t => {
  assert.throws(() => readSample(t, [supplement], ''), /text.sample: supplement without a specification example/u);
});

test('every published example requires a record', t => {
  assert.throws(() => readSample(t, [], draft), /text.sample \(lines 1-6\): specification example without a record/u);
});

test('an accepting published example requires a semantic snapshot', t => {
  const { semanticAst: _, ...withoutTree } = supplement;
  assert.throws(() => readSample(t, [withoutTree], draft), /text.sample: accepting example requires a semanticAst/u);
});

test('a family file cannot repeat a case id', t => {
  assert.throws(() => readSample(t, [complete, complete], ''), /duplicate case id text.sample/u);
});

test('the schema accepts both record shapes and the transport input channels', () => {
  for (const record of [
    complete, supplement,
    { ...complete, input: '\uD800' },
    { ...complete, input: [0, 255], expect: { normal: { valid: false }, strict: { valid: false, diagnostics: [] } } },
    { ...supplement, expect: { normal: {}, strict: {} } },
  ]) validateRecord(record, 'sample');
});

test('case fields have declared names, types and bounds', () => {
  for (const [record, error] of [
    [null, /must be an object/u], [[], /must be an object/u],
    [{ ...complete, extra: 1 }, /extra unexpected/u],
    [{ ...complete, id: 1 }, /invalid case id/u], [{ ...complete, id: '' }, /invalid case id/u],
    [{ ...complete, id: '.sample' }, /invalid case id/u], [{ ...complete, id: 'a b' }, /invalid case id/u],
    [{ ...complete, section: '' }, /section must be nonempty text/u],
    [{ ...complete, section: 1 }, /section must be nonempty text/u],
    [{ ...complete, semanticAst: [] }, /semanticAst must be an object/u],
    [{ ...complete, notes: null }, /notes must be text/u],
  ] as const) assert.throws(() => validateRecord(record, 'sample'), error);
  for (const key of ['id', 'section', 'expect']) {
    const record = Object.fromEntries(Object.entries(complete).filter(([field]) => field !== key));
    assert.throws(() => validateRecord(record, 'sample'), new RegExp(key + ' missing', 'u'));
  }
  for (const input of [42, {}, null, [-1], [256], [0.5], ['0']]) {
    assert.throws(() => validateRecord({ ...complete, input }, 'sample'), /input must be a string or byte array/u);
  }
});

test('both record shapes require exactly the two mode objects', () => {
  for (const record of [complete, supplement]) {
    for (const [expect, error] of [
      [null, /expect must be an object/u],
      [{ strict: record.expect.strict }, /normal missing/u],
      [{ normal: record.expect.normal }, /strict missing/u],
      [{ ...record.expect, other: {} }, /other unexpected/u],
      [{ ...record.expect, strict: [] }, /strict must be an object/u],
      [{ ...record.expect, normal: { ...record.expect.normal, other: true } }, /other unexpected/u],
    ] as const) assert.throws(() => validateRecord({ ...record, expect }, 'sample'), error);
  }
});

test('only complete records carry validity and accepted output bytes', () => {
  for (const [mode, error] of [
    [{}, /valid missing/u], [{ valid: 1 }, /valid must be boolean/u],
    [{ valid: true }, /canonical must be text/u], [{ valid: true, canonical: [] }, /canonical must be text/u],
    [{ valid: false, canonical: '\n' }, /canonical unexpected/u],
  ] as const) {
    assert.throws(() => validateRecord({ ...complete, expect: { ...complete.expect, strict: mode } }, 'sample'), error);
  }
  for (const mode of [{ valid: false }, { canonical: '\n' }]) {
    const record = { ...supplement, expect: { ...supplement.expect, normal: mode } };
    assert.throws(() => validateRecord(record, 'sample'), /normal\.(valid|canonical) unexpected/u);
  }
});

test('diagnostics are ordered arrays of closed category and severity pairs', () => {
  for (const record of [complete, supplement]) {
    for (const [diagnostics, error] of [
      [null, /diagnostics must be an array/u], [[null], /must be an object/u],
      [[{ category: 'syntax' }], /severity missing/u], [[{ severity: 'error' }], /category missing/u],
      [[{ ...pair, category: 'other' }], /category unknown/u], [[{ ...pair, severity: 'fatal' }], /severity unknown/u],
      [[{ ...pair, message: 'extra' }], /message unexpected/u],
    ] as const) {
      const strict = { ...record.expect.strict, diagnostics };
      assert.throws(() => validateRecord({ ...record, expect: { ...record.expect, strict } }, 'sample'), error);
    }
  }
});
