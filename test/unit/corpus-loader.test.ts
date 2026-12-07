import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';

import schema from '../fixtures/case.schema.json' with { type: 'json' };
import { caseSchemaPath, readCaseSchema } from '../helpers/case-schema.ts';
import { loadCorpus, manifestPath } from '../helpers/corpus.ts';
import { sampleCorpus } from '../helpers/sample-corpus.ts';

const { validateRecord } = readCaseSchema(new URL('../../', import.meta.url));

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
  return loadCorpus(sampleCorpus(t, cases, specification));
}

test('the join preserves family order, exact lists, snapshots and notes', t => {
  const unpublished = { ...complete, id: 'other' };
  const corpus = readSample(t, [unpublished, supplement], draft);
  const expected = { ...complete, notes: supplement.notes, semanticAst,
    expect: { normal: { ...accepted, diagnostics: [pair, pair] }, strict: accepted } };
  assert.deepEqual(corpus.families.get('sample'), [unpublished, expected]);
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
    [null, /must have type object/u], [[], /must have type object/u],
    [{ ...complete, extra: 1 }, /extra is forbidden/u],
    [{ ...complete, id: 1 }, /sample\.id /u], [{ ...complete, id: '' }, /sample\.id /u],
    [{ ...complete, id: '.sample' }, /sample\.id /u], [{ ...complete, id: 'a b' }, /sample\.id /u],
    [{ ...complete, section: '' }, /section /u],
    [{ ...complete, section: 1 }, /section /u],
    [{ ...complete, semanticAst: [] }, /semanticAst must have type object/u],
    [{ ...complete, notes: null }, /notes must have type string/u],
  ] as const) assert.throws(() => validateRecord(record, 'sample'), error);
  for (const key of ['id', 'section', 'expect']) {
    const record = Object.fromEntries(Object.entries(complete).filter(([field]) => field !== key));
    assert.throws(() => validateRecord(record, 'sample'), new RegExp(key + ' missing', 'u'));
  }
  for (const input of [42, {}, null, [-1], [256], [0.5], ['0']]) {
    assert.throws(() => validateRecord({ ...complete, input }, 'sample'), /input must match exactly one/u);
  }
});

test('both record shapes require exactly the two mode objects', () => {
  for (const record of [complete, supplement]) {
    for (const [expect, error] of [
      [null, /expect must have type object/u],
      [{ strict: record.expect.strict }, /normal missing/u],
      [{ normal: record.expect.normal }, /strict missing/u],
      [{ ...record.expect, other: {} }, /other is forbidden/u],
      [{ ...record.expect, strict: [] }, /strict must have type object/u],
      [{ ...record.expect, normal: { ...record.expect.normal, other: true } }, /other is forbidden/u],
    ] as const) assert.throws(() => validateRecord({ ...record, expect }, 'sample'), error);
  }
});

test('only complete records carry validity and accepted output bytes', () => {
  for (const [mode, error] of [
    [{}, /valid missing/u], [{ valid: 1 }, /valid must have type boolean/u],
    [{ valid: true }, /canonical missing/u], [{ valid: true, canonical: [] }, /canonical must have type string/u],
    [{ valid: false, canonical: '\n' }, /strict matches forbidden schema .*canonical/u],
  ] as const) {
    assert.throws(() => validateRecord({ ...complete, expect: { ...complete.expect, strict: mode } }, 'sample'), error);
  }
  for (const mode of [{ valid: false }, { canonical: '\n' }]) {
    const record = { ...supplement, expect: { ...supplement.expect, normal: mode } };
    assert.throws(() => validateRecord(record, 'sample'), /normal\.(valid|canonical) is forbidden/u);
  }
});

test('diagnostics are ordered arrays of closed category and severity pairs', () => {
  for (const record of [complete, supplement]) {
    for (const [diagnostics, error] of [
      [null, /diagnostics must have type array/u], [[null], /must have type object/u],
      [[{ category: 'syntax' }], /severity missing/u], [[{ severity: 'error' }], /category missing/u],
      [[{ ...pair, category: 'other' }], /category outside enum/u], [[{ ...pair, severity: 'fatal' }], /severity outside enum/u],
      [[{ ...pair, message: 'extra' }], /message is forbidden/u],
    ] as const) {
      const strict = { ...record.expect.strict, diagnostics };
      assert.throws(() => validateRecord({ ...record, expect: { ...record.expect, strict } }, 'sample'), error);
    }
  }
});

test('the loader validates complete records before returning them', t => {
  assert.throws(() => readSample(t, [{ ...complete, notes: false }], ''), /cases\[0\]\.notes/u);
});

test('omitted supplement lists stay absent even when the example requires a pair', t => {
  const corpus = readSample(t, [{ ...supplement, expect: { normal: {}, strict: {} } }], draft);
  assert.deepEqual(corpus.fixtures.get(id)?.expect.normal, accepted);
});

test('the loader rejects ill-formed UTF-8 anywhere in the draft', t => {
  const root = sampleCorpus(t, [complete], Buffer.from([0x61, 0xff]));
  assert.throws(() => loadCorpus(root), /invalid UTF-8 at byte offset 1/u);
});

test('manifest versions, groups, directory coverage and counts must agree', t => {
  const family = 'test/fixtures/sample/cases.json';
  for (const [file, field, value, reason] of [
    [manifestPath, 'schemaVersion', 2, /unsupported manifest schema/u],
    [family, 'schemaVersion', 2, /unsupported schema/u],
    [family, 'group', 'other', /group mismatch/u],
    [family, 'cases', [], /manifest count mismatch/u],
    [manifestPath, 'caseCount', 0, /manifest caseCount mismatch/u],
  ] as const) {
    const root = sampleCorpus(t, [complete], '');
    const path = new URL(file, root);
    const original = JSON.parse(readFileSync(path, 'utf8'));
    writeFileSync(path, JSON.stringify({ ...original, [field]: value }));
    assert.throws(() => loadCorpus(root), reason);
  }
  const root = sampleCorpus(t, [complete], '');
  mkdirSync(new URL('test/fixtures/unlisted/', root));
  assert.throws(() => loadCorpus(root), /manifest must list each family once/u);
});

test('the manifest accounts for the inline math subset', t => {
  const root = sampleCorpus(t, [{ ...complete, id: 'math.inline' }], '', 'math');
  assert.throws(() => loadCorpus(root), /manifest inline math count mismatch/u);
});

test('complete and supplemented cases can carry a snapshot only if a mode accepts', t => {
  const rejects = { valid: false };
  const record = { ...complete, semanticAst, expect: { normal: rejects, strict: rejects } };
  assert.throws(() => readSample(t, [record], ''), /forbidden schema .*semanticAst/u);
  assert.throws(() => readSample(t, [supplement], draft.replace('canonical with advisory warning', 'syntax error')),
    /forbidden schema .*semanticAst/u);
  for (const expect of [{ normal: rejects, strict: accepted }, { normal: accepted, strict: rejects }]) {
    readSample(t, [{ ...record, expect }], '');
  }
});

test('section numbers use a comma and one space between citations', () => {
  validateRecord({ ...complete, section: '2.7.7a, 7.3.1, 15' }, 'sample');
  for (const section of ['2.4,10.11', '2.4,  10.11', ' 2.4', '2.4, ', '2..4', 'text', '1.5\n']) {
    assert.throws(() => validateRecord({ ...complete, section }, 'sample'), /sample\.section/u);
  }
});

test('schema edits govern types, branches, additional fields and references', t => {
  const root = sampleCorpus(t, [], '');
  const defs = schema.$defs;
  const { if: _if, then: _then, else: _else, ...unconditional } = defs.outcome;
  const changedDefinition = (name: keyof typeof defs, definition: object) =>
    ({ ...schema, $defs: { ...defs, [name]: definition } });
  const changedField = (name: keyof typeof schema.properties, field: object) =>
    ({ ...schema, properties: { ...schema.properties, [name]: field } });
  const normal = (mode: object) => ({ ...complete, expect: { ...complete.expect, normal: mode } });

  for (const [edited, record, acceptedBefore] of [
    [changedField('notes', { type: 'number' }), { ...complete, notes: 7 }, false],
    [changedField('semanticAst', { type: 'array' }), supplement, true],
    [changedField('notes', { $ref: '#/properties/id' }), { ...complete, notes: 'two words' }, true],
    [changedField('notes', { minLength: 2 }), { ...complete, notes: '😀' }, true],
    [changedDefinition('outcome', unconditional), normal({ valid: true }), false],
    [{ ...schema, additionalProperties: true }, { ...complete, extra: 1 }, false],
    [changedDefinition('supplement', { ...defs.supplement, properties: defs.complete.properties }), supplement, true],
    [{ ...schema, if: { required: ['notes'] } }, complete, true],
    [changedDefinition('outcome', { ...defs.outcome, if: { properties: { valid: { const: false } } } }), complete, true],
    [changedField('input', { oneOf: [{ type: 'string' }, {}] }), complete, true],
    [changedDefinition('byte', { ...defs.byte, maximum: 127 }), { ...complete, input: [128] }, true],
  ] as const) {
    const original = () => validateRecord(record, 'original');
    writeFileSync(new URL(caseSchemaPath, root), JSON.stringify(edited));
    const { validateRecord: changed } = readCaseSchema(root);
    const after = () => changed(record, 'edited');
    assert.doesNotThrow(acceptedBefore ? original : after);
    assert.throws(acceptedBefore ? after : original);
  }
});

test('unknown keywords and unresolved references fail even in unused definitions', t => {
  const root = sampleCorpus(t, [], '');
  for (const [unused, reason] of [
    [{ misspelled: true }, /unknown case schema keyword misspelled/u],
    [{ $ref: '#/$defs/absent' }, /unknown \$ref/u],
    [{ $ref: 'other.json' }, /local \$ref/u],
    [{ $ref: '#/$defs/unused' }, /recursive case schema reference/u],
  ] as const) {
    writeFileSync(new URL(caseSchemaPath, root), JSON.stringify({ ...schema, $defs: { ...schema.$defs, unused } }));
    assert.throws(() => loadCorpus(root), reason);
  }
});

test('the draft scanner and record validator use the schema from the corpus root', t => {
  const otherId = 'two words';
  const root = sampleCorpus(t, [{ ...supplement, id: otherId }], draft.replace(id, otherId));
  assert.throws(() => loadCorpus(root), /invalid example id/u);
  const properties = { ...schema.properties, id: { type: 'string', pattern: '^two words$' } };
  writeFileSync(new URL(caseSchemaPath, root), JSON.stringify({ ...schema, properties }));
  assert.ok(loadCorpus(root).fixtures.has(otherId));
});
