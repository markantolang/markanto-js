import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import { decodeSource } from '../../src/source/decode.ts';
import { validateRecord, type Fixture, type Supplement } from './case-schema.ts';
import { extractExamples, type Expectation, type SpecExample } from './spec-examples.ts';

export type { Fixture } from './case-schema.ts';

const repository = new URL('../../', import.meta.url);
const manifestPath = 'test/fixtures/manifest.json';

interface FamilyEntry {
  path: string;
  group: string;
  cases: number;
  inlineCases?: number;
}

interface Manifest {
  schemaVersion: number;
  files: FamilyEntry[];
  caseCount: number;
}

/** Keep the authored forms for tools that append records to a family file. */
function readFamily(entry: FamilyEntry, root: URL) {
  const family = JSON.parse(readFileSync(new URL(entry.path, root), 'utf8')) as {
    schemaVersion: number; group: string; cases: unknown[];
  };
  assert.equal(family.schemaVersion, 1, `${entry.path}: unsupported schema`);
  assert.equal(family.group, entry.group, `${entry.path}: group mismatch`);
  assert.ok(Array.isArray(family.cases), `${entry.path}: expected cases array`);
  assert.equal(family.cases.length, entry.cases, `${entry.path}: manifest count mismatch`);
  const cases = family.cases.map((record, index) => {
    validateRecord(record, `${entry.path}: cases[${index}]`);
    return record;
  });
  return { ...family, cases };
}

function outcome(example: Expectation, supplement: Supplement['expect']['normal']): Expectation {
  const { diagnostics: _required, ...result } = example;
  return { ...result, ...supplement };
}

function join(record: Fixture | Supplement, example: SpecExample | undefined): Fixture {
  if ('input' in record) {
    assert.ok(!example, `${record.id}: complete record also has a specification example`);
    return record;
  }
  assert.ok(example, `${record.id}: supplement without a specification example`);
  if (example.expect.normal.valid || example.expect.strict.valid) {
    assert.ok(record.semanticAst, `${record.id}: accepting example requires a semanticAst`);
  }
  return {
    ...record,
    input: example.input,
    expect: {
      normal: outcome(example.expect.normal, record.expect.normal),
      strict: outcome(example.expect.strict, record.expect.strict),
    },
  };
}

export function loadCorpus(root = repository) {
  const draft = decodeSource(readFileSync(new URL('prototype/spec-pilot/spec.md', root)));
  if (typeof draft !== 'string') throw new Error(draft.message);
  const examples = extractExamples(draft);
  const unmatched = new Map(examples.map(example => [example.id, example]));
  const manifest: Manifest = JSON.parse(readFileSync(new URL(manifestPath, root), 'utf8'));
  assert.equal(manifest.schemaVersion, 1, 'unsupported manifest schema');
  const directories = readdirSync(new URL('test/fixtures/', root), { withFileTypes: true })
    .filter(entry => entry.isDirectory()).map(entry => entry.name);
  assert.deepEqual(manifest.files.map(entry => entry.group).sort(), directories.sort(), 'manifest must list each family once');

  const fixtures = new Map<string, Fixture>();
  const groups = new Map<string, { cases: Fixture[]; authored: ReturnType<typeof readFamily>; entry: FamilyEntry }>();
  for (const entry of manifest.files) {
    const authored = readFamily(entry, root);
    const cases = authored.cases.map(record => {
      assert.ok(!fixtures.has(record.id), `duplicate case id ${record.id}`);
      const fixture = join(record, unmatched.get(record.id));
      fixtures.set(record.id, fixture);
      unmatched.delete(record.id);
      return fixture;
    });
    groups.set(entry.group, { cases, authored, entry });
  }
  for (const example of unmatched.values()) {
    throw new Error(`${example.id} (lines ${example.firstLine}-${example.lastLine}): specification example without a record`);
  }
  assert.equal(fixtures.size, manifest.caseCount, 'manifest caseCount mismatch');
  function family(name: string) {
    const group = groups.get(name);
    assert.ok(group, `unknown corpus family ${name}`);
    return group;
  }
  return { draft, examples, manifest, manifestPath, fixtures, family };
}
