import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import { decodeSource } from '../../src/source/decode.ts';
import { firstLoneSurrogate } from '../../src/source/transport.ts';
import { blockTree, blocks, comparePositions, insideInput, lineLengths, type Position } from './block-ranges.ts';
import { readCaseSchema, type Fixture, type Repair, type Supplement } from './case-schema.ts';
import { extractExamples, type Expectation, type SpecExample } from './spec-examples.ts';
import { readSpecRules } from './spec-rules.ts';
import { sectionNumbers } from './spec-sections.ts';

export type { Fixture } from './case-schema.ts';

const repository = new URL('../../', import.meta.url);
export const manifestPath = 'test/fixtures/manifest.json';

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

export function readManifest(root: URL): Manifest {
  const manifest: Manifest = JSON.parse(readFileSync(new URL(manifestPath, root), 'utf8'));
  assert.equal(manifest.schemaVersion, 1, 'unsupported manifest schema');
  const directories = readdirSync(new URL('test/fixtures/', root), { withFileTypes: true })
    .filter(entry => entry.isDirectory()).map(entry => entry.name);
  assert.deepEqual(manifest.files.map(entry => entry.group).sort(), directories.sort(), 'manifest must list each family once');
  return manifest;
}

/** Keep the authored forms for tools that append records to a family file. */
export function readFamily(entry: FamilyEntry, root: URL) {
  const family = JSON.parse(readFileSync(new URL(entry.path, root), 'utf8')) as {
    schemaVersion: number; group: string; cases: unknown[];
  };
  assert.equal(family.schemaVersion, 1, `${entry.path}: unsupported schema`);
  assert.equal(family.group, entry.group, `${entry.path}: group mismatch`);
  assert.ok(Array.isArray(family.cases), `${entry.path}: expected cases array`);
  assert.equal(family.cases.length, entry.cases, `${entry.path}: manifest count mismatch`);
  return family;
}

function outcome(example: Expectation, supplement: Supplement['expect']['normal']): Fixture['expect']['normal'] {
  const { diagnostics: _required, ...result } = example;
  return { ...result, ...supplement };
}

/** A repair is applied as it is written: its text is well-formed, and only an input given as bytes takes bytes. */
function checkFragments(id: string, { from, to }: Repair, input: SpecExample['input']): void {
  for (const fragment of [from, to]) {
    if (typeof fragment === 'string') assert.ok(firstLoneSurrogate(fragment) < 0, `${id}: a repair fragment holds a lone surrogate`);
    else assert.ok(typeof input !== 'string', `${id}: only an example given as bytes takes a byte fragment`);
  }
}

/** The one error of a rejecting example has one start (§7.9), which its record states for each mode. */
function checkErrorStarts(record: Supplement, example: SpecExample): void {
  for (const mode of ['normal', 'strict'] as const) {
    for (const { category, severity } of example.expect[mode].diagnostics ?? []) {
      const stated = record.expect[mode].diagnostics?.some(item => item.category === category && item.severity === severity && item.start);
      assert.ok(stated, `${record.id}: rejecting example requires the start of its ${category} ${severity} in ${mode} mode`);
    }
  }
}

/**
 * A stated position lies in the input. A stated range belongs to a block of the snapshot and does not end before
 * it starts.
 */
function checkPositions({ id, input, semanticAst, ranges = {}, expect }: Fixture): void {
  const lengths = lineLengths(input);
  const checkInside = (position: Position, what: string): void => {
    assert.ok(insideInput(position, lengths), `${id}: ${what} lies outside the input at ${position.line}:${position.column}`);
  };
  const named = new Set(semanticAst ? blocks(blockTree(semanticAst)).map(place => place.pointer) : []);
  for (const [pointer, { start, end }] of Object.entries(ranges)) {
    const range = `the range of ${JSON.stringify(pointer)}`;
    assert.ok(named.has(pointer), `${id}: ${range} names no block of the semanticAst`);
    checkInside(start, range);
    checkInside(end, range);
    assert.ok(comparePositions(start, end) <= 0, `${id}: ${range} ends before it starts`);
  }
  for (const mode of ['normal', 'strict'] as const) {
    for (const { category, start } of expect[mode].diagnostics ?? []) {
      if (start) checkInside(start, `the start of the ${category} error in ${mode} mode`);
    }
  }
}

function join(record: Fixture | Supplement, example: SpecExample | undefined): Fixture {
  if ('input' in record) {
    assert.ok(!example, `${record.id}: complete record also has a specification example`);
    assert.ok(!record.repair, `${record.id}: only a specification example takes a repair`);
    return record;
  }
  assert.ok(example, `${record.id}: supplement without a specification example`);
  if (example.expect.normal.valid || example.expect.strict.valid) {
    assert.ok(record.semanticAst || record.pending, `${record.id}: accepting example requires a semanticAst`);
  } else {
    assert.ok(record.repair || record.pending, `${record.id}: rejecting example requires a repair`);
    if (record.repair) checkFragments(record.id, record.repair, example.input);
    checkErrorStarts(record, example);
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

export function countInlineMath(cases: readonly Fixture[]): number {
  return cases.filter(record => record.id.startsWith('math.inline')).length;
}

export function loadCorpus(root = repository, expectedForms?: readonly string[]) {
  const draft = decodeSource(readFileSync(new URL('prototype/spec-pilot/spec.md', root)));
  if (typeof draft !== 'string') throw new Error(draft.message);
  const { validateRecord, validId } = readCaseSchema(root);
  const examples = extractExamples(draft, validId);
  const unmatched = new Map(examples.map(example => [example.id, example]));
  const manifest = readManifest(root);
  const fixtures = new Map<string, Fixture>();
  const families = new Map<string, Fixture[]>();
  for (const entry of manifest.files) {
    const family = readFamily(entry, root);
    const cases = family.cases.map((value, index) => {
      const path = `${entry.path}: cases[${index}]`;
      const record = validateRecord(value, path);
      assert.ok(!fixtures.has(record.id), `duplicate case id ${record.id}`);
      const fixture = join(record, unmatched.get(record.id));
      // A supplement's outcomes are known only after the join.
      if (!('input' in record)) {
        const { pending: _step, ...complete } = fixture;
        validateRecord(complete, record.id);
      }
      checkPositions(fixture);
      fixtures.set(record.id, fixture);
      unmatched.delete(record.id);
      return fixture;
    });
    if (entry.group === 'math') {
      assert.equal(countInlineMath(cases), entry.inlineCases, 'manifest inline math count mismatch');
    }
    families.set(entry.group, cases);
  }
  for (const example of unmatched.values()) {
    throw new Error(`${example.id} (lines ${example.firstLine}-${example.lastLine}): specification example without a record`);
  }
  assert.equal(fixtures.size, manifest.caseCount, 'manifest caseCount mismatch');
  const { rules } = readSpecRules(draft, expectedForms);
  const covered = new Set<string>();
  for (const fixture of fixtures.values()) {
    for (const rule of fixture.rules ?? []) {
      assert.ok(rules.has(rule), `${fixture.id}: unknown specification rule ${rule}`);
      const section = rule.split('/', 1)[0]!;
      assert.ok(sectionNumbers(fixture.section).includes(section), `${fixture.id}: cited rule ${rule} requires section ${section}`);
      covered.add(rule);
    }
  }
  for (const rule of rules) {
    assert.ok(covered.has(rule), `${rule}: no citing case`);
  }
  return { draft, examples, rules, fixtures, families };
}
