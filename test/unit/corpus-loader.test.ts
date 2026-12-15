import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';

import schema from '../fixtures/case.schema.json' with { type: 'json' };
import { caseSchemaPath, readCaseSchema, resolveReference } from '../helpers/case-schema.ts';
import { loadCorpus, manifestPath } from '../helpers/corpus.ts';
import { sampleCorpus } from '../helpers/sample-corpus.ts';

const { validateRecord } = readCaseSchema(new URL('../../', import.meta.url));

const id = 'text.sample';
const section = '1.5';
const pair = { category: 'advisory', severity: 'warning' };
const semanticAst = { type: 'document', children: [], footnotes: [] };
const supplement = { id, section, semanticAst, notes: 'Two advisories in normal mode.',
  expect: { normal: { diagnostics: [pair, pair] }, strict: {} } };
const marker = { step: 'inline', fails: ['normal: parse status'] };
const accepted = { valid: true, canonical: '\n' };
const complete = { id, section, input: '\n', expect: { normal: accepted, strict: accepted } };
const draft = ['```markanto-example', id, '', '.', 'canonical with advisory warning', '```', ''].join('\n');
const repair = { line: 1, from: 'a', to: 'b' };
const rejected = { valid: false };
const repaired = (value: unknown) => ({ ...complete, expect: { normal: rejected, strict: rejected }, repair: value });
const position = { line: 1, column: 1 };
const range = { start: position, end: position };
const fault = { category: 'syntax', severity: 'error', start: position };
const rejectingDraft = draft.replace('canonical with advisory warning', 'syntax error');
const rejecting = { id, section, repair, expect: { normal: { diagnostics: [fault] }, strict: { diagnostics: [fault] } } };

function readSample(t: TestContext, cases: unknown[], specification: string, expectedForms: string[] = []) {
  return loadCorpus(sampleCorpus(t, cases, specification), expectedForms);
}

test('the join preserves family order, exact lists, snapshots and notes', t => {
  const unpublished = { ...complete, id: 'other' };
  const corpus = readSample(t, [unpublished, supplement], draft);
  const expected = { ...complete, notes: supplement.notes, semanticAst,
    expect: { normal: { ...accepted, diagnostics: [pair, pair] }, strict: accepted } };
  assert.deepEqual(corpus.families.get('sample'), [unpublished, expected]);
  assert.deepEqual([...corpus.fixtures.values()], [unpublished, expected]);
});

test('a pending supplement may omit its snapshot or repair and still needs both outcomes and its identity', t => {
  const { semanticAst: _tree, ...accepting } = supplement;
  const { repair: _repair, ...invalid } = rejecting;
  assert.deepEqual(readSample(t, [{ ...accepting, pending: marker }], draft).fixtures.get(id)?.pending, marker);
  assert.deepEqual(readSample(t, [{ ...invalid, pending: marker }], rejectingDraft).fixtures.get(id)?.pending, marker);
  assert.throws(() => validateRecord({ ...accepting, pending: { fails: marker.fails } }, 'sample'), /step missing/u);
  const pending = { ...accepting, pending: marker };
  for (const key of ['id', 'section', 'expect']) {
    const record = Object.fromEntries(Object.entries(pending).filter(([name]) => name !== key));
    assert.throws(() => validateRecord(record, 'sample'), { message: new RegExp(key + ' missing', 'u') });
  }
  for (const mode of ['normal', 'strict']) {
    const expect = Object.fromEntries(Object.entries(pending.expect).filter(([name]) => name !== mode));
    assert.throws(() => validateRecord({ ...pending, expect }, 'sample'), { message: new RegExp(mode + ' missing', 'u') });
  }
  assert.throws(() => readSample(t, [{ ...invalid, expect: { normal: {}, strict: {} }, pending: marker }], rejectingDraft),
    /requires the start/u);
});

test('the joined outcome forbids a repair on a pending acceptance and a snapshot on a pending rejection', t => {
  assert.throws(() => readSample(t, [{ ...supplement, pending: marker, repair }], draft), /forbidden schema .*repair/u);
  assert.throws(() => readSample(t, [{ ...rejecting, pending: marker, semanticAst }], rejectingDraft), /forbidden schema .*semanticAst/u);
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
  assert.throws(() => readSample(t, [withoutTree], draft), /pending missing/u);
});

test('a rejecting published example requires a repair, and no other record takes one', t => {
  const { repair: _, ...withoutRepair } = rejecting;
  assert.throws(() => readSample(t, [withoutRepair], rejectingDraft), /pending missing/u);
  assert.deepEqual(readSample(t, [rejecting], rejectingDraft).fixtures.get(id)?.repair, repair);
  assert.throws(() => readSample(t, [{ ...supplement, repair }], draft), /forbidden schema .*repair/u);
  assert.throws(() => readSample(t, [repaired(repair)], ''), /text.sample: only a specification example takes a repair/u);
});

test('a rejecting published example states where its error starts in each mode', t => {
  const { start: _, ...pairOnly } = fault;
  for (const mode of ['normal', 'strict'] as const) {
    for (const stated of [[], [pairOnly], [{ ...fault, category: 'semantic' }], [{ category: 'advisory', severity: 'warning' }]]) {
      const expect = { ...rejecting.expect, [mode]: { diagnostics: stated } };
      assert.throws(() => readSample(t, [{ ...rejecting, expect }], rejectingDraft),
        { message: `text.sample: rejecting example requires the start of its syntax error in ${mode} mode` });
    }
  }
  assert.deepEqual(readSample(t, [rejecting], rejectingDraft).fixtures.get(id)?.expect.strict, { valid: false, diagnostics: [fault] });
});

test('a stated error start lies in the input', t => {
  const read = (start: unknown, input: string | number[] = 'ab\r\nc') => readSample(t, [{ ...complete, input,
    expect: { normal: rejected, strict: { valid: false, diagnostics: [{ ...fault, start }] } } }], '');
  for (const start of [{ line: 1, column: 3 }, { line: 2, column: 1 }, { line: 2, column: 2 }]) read(start);
  for (const [line, column] of [[1, 4], [2, 3], [3, 1]]) {
    assert.throws(() => read({ line, column }),
      { message: `text.sample: the start of the syntax error in strict mode lies outside the input at ${line}:${column}` });
  }
  // A byte order mark is no part of the input's lines, and an ill-formed byte takes one column.
  read({ line: 1, column: 2 }, '\uFEFFa');
  assert.throws(() => read({ line: 1, column: 3 }, '\uFEFFa'), /lies outside the input at 1:3/u);
  read({ line: 2, column: 3 }, [0x61, 0x0d, 0x62, 0xff]);
  assert.throws(() => read({ line: 2, column: 4 }, [0x61, 0x0d, 0x62, 0xff]), /lies outside the input at 2:4/u);
});

test('a stated range names a block of the snapshot, lies in the input and does not end before it starts', t => {
  const text = { type: 'text', value: 'q' };
  const paragraph = { type: 'paragraph', children: [text] };
  const tree = { type: 'document', children: [{ type: 'quoteRegion', children: [{ level: 1, block: paragraph }] }], footnotes: [] };
  const read = (ranges: unknown, snapshot: object = { semanticAst: tree }) => readSample(t, [{ ...complete, input: '> q\n', ...snapshot, ranges,
    expect: { normal: { valid: true, canonical: '> q\n' }, strict: { valid: true, canonical: '> q\n' } } }], '');
  const whole = { start: position, end: { line: 2, column: 1 } };
  const block = { start: { line: 1, column: 3 }, end: { line: 1, column: 4 } };
  const region = { start: position, end: block.end };
  read({ '': whole, '/children/0': region, '/children/0/children/0': block, '/children/0/children/0/block': block });

  // The text of the paragraph is inline content, and the other pointers name no node.
  for (const pointer of ['/children/0/children/0/block/children/0', '/children', '/children/1', '/children/00', '/footnotes/0',
    'children/0', '/children/0/', '/type']) {
    assert.throws(() => read({ [pointer]: block }),
      { message: `text.sample: the range of ${JSON.stringify(pointer)} names no block of the semanticAst` });
  }
  assert.throws(() => read({ '': whole }, {}), { message: 'text.sample: the range of "" names no block of the semanticAst' });

  for (const [outside, at] of [[{ start: position, end: { line: 3, column: 1 } }, '3:1'],
    [{ start: position, end: { line: 1, column: 5 } }, '1:5'], [{ start: { line: 2, column: 2 }, end: { line: 2, column: 2 } }, '2:2']] as const) {
    assert.throws(() => read({ '': outside }), { message: `text.sample: the range of "" lies outside the input at ${at}` });
  }
  assert.throws(() => read({ '/children/0': { start: block.end, end: block.start } }),
    { message: 'text.sample: the range of "/children/0" ends before it starts' });
  assert.throws(() => read({ '/children/0': { start: { line: 2, column: 1 }, end: { line: 1, column: 4 } } }), /ends before it starts/u);
});

test('a repair is text without a lone surrogate, and only an example given as bytes takes bytes', t => {
  const example = (input: string) => ['```markanto-example', id, input, '.', 'syntax error', '```', ''].join('\n');
  const read = (value: unknown, input = '') => readSample(t, [{ ...rejecting, repair: value }], example(input));
  for (const lone of ['\uD800', 'a\uDC00', '\uDC00\uD800']) {
    assert.throws(() => read({ ...repair, to: lone }), /text.sample: a repair fragment holds a lone surrogate/u);
    assert.throws(() => read({ ...repair, from: lone }), /text.sample: a repair fragment holds a lone surrogate/u);
  }
  assert.throws(() => read({ ...repair, from: [97] }), /text.sample: only an example given as bytes takes a byte fragment/u);
  assert.throws(() => read({ ...repair, to: [98] }), /text.sample: only an example given as bytes takes a byte fragment/u);
  read({ ...repair, to: '\u{1F600}' });
  read({ line: 1, from: [0xed, 0xa0, 0x80], to: '\uFFFD' }, '⟨ED A0 80 0A⟩');
  read({ line: 1, from: [0xed, 0xa0, 0x80], to: [0x61] }, '⟨ED A0 80 0A⟩');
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
    repaired(repair), repaired({ line: 2, from: [237, 160, 128], to: '' }), { ...supplement, repair },
    { ...supplement, ranges: {} }, { ...complete, semanticAst, ranges: { '': range, '/children/0': range } }, rejecting,
    { ...complete, expect: { normal: rejected, strict: { valid: false, diagnostics: [{ ...fault, category: 'semantic' }, pair] } } },
  ]) validateRecord(record, 'sample');
});

test('only a syntax or semantic error states where it starts', () => {
  for (const [category, severity] of [['noncanonical', 'error'], ['resource', 'error'], ['advisory', 'warning'], ['syntax', 'warning']]) {
    const expect = { normal: rejected, strict: { valid: false, diagnostics: [{ category, severity, start: position }] } };
    assert.throws(() => validateRecord({ ...complete, expect }, 'sample'), /sample\.expect\.strict\.diagnostics\[0\] matches forbidden schema/u);
  }
});

// Follow the schema from the record root. Applicators route the value to assertions.
// An if predicate only selects a branch. A not rejects when its entire operand succeeds.
function rejectingKeywords(root: unknown): Set<string> {
  const constraints = new Set<string>();
  const visited = new Set<string>();
  function walk(node: unknown, path: string) {
    if (visited.has(path)) return;
    visited.add(path);
    if (node === false) constraints.add(path);
    if (typeof node === 'boolean') return;
    assert.ok(typeof node === 'object' && node !== null);
    for (const [key, operand] of Object.entries(node)) {
      const at = path + '/' + key;
      switch (key) {
        case '$schema': case 'title': case 'description': case '$defs': case 'if': break;
        case '$ref': walk(resolveReference(root, operand), operand); break;
        case 'properties':
          for (const [name, field] of Object.entries(operand)) {
            walk(field, at + '/' + name.replaceAll('~', '~0').replaceAll('/', '~1'));
          }
          break;
        case 'then': case 'else': case 'items': case 'additionalProperties': walk(operand, at); break;
        case 'oneOf':
          for (const [i, child] of operand.entries()) walk(child, at + '/' + i);
          constraints.add(at);
          break;
        case 'type': case 'required': case 'minLength': case 'pattern': case 'minimum': case 'maximum':
        case 'minItems': case 'uniqueItems': case 'const': case 'enum': case 'not': constraints.add(at); break;
        default: throw new Error('unclassified schema keyword ' + at);
      }
    }
  }
  walk(root, '#');
  return constraints;
}

test('every rejecting keyword in the case schema has a record failing at that keyword', () => {
  const mode = (normal: unknown) => ({ ...complete, expect: { normal, strict: accepted } });
  const diagnostics = (values: unknown) => mode({ ...accepted, diagnostics: values });
  const ranged = (value: unknown) => ({ ...complete, semanticAst, ranges: { '': value } });
  const located = (start: unknown) => mode({ valid: false, diagnostics: [{ ...fault, start }] });
  const witnesses: Record<string, unknown> = {
    '#/type': null,
    '#/additionalProperties': { ...complete, unexpected: 1 },
    '#/required': { section, expect: complete.expect },
    '#/properties/pending/type': { ...supplement, pending: 'later' },
    '#/properties/pending/required': { ...supplement, pending: { step: 'blocks' } },
    '#/properties/pending/additionalProperties': { ...supplement, pending: { ...marker, other: 1 } },
    '#/properties/pending/properties/step/enum': { ...supplement, pending: { ...marker, step: 'later' } },
    '#/properties/pending/properties/fails/type': { ...supplement, pending: { ...marker, fails: 'all' } },
    '#/properties/pending/properties/fails/minItems': { ...supplement, pending: { ...marker, fails: [] } },
    '#/properties/pending/properties/fails/uniqueItems': { ...supplement, pending: { ...marker, fails: ['a', 'a'] } },
    '#/properties/pending/properties/fails/items/type': { ...supplement, pending: { ...marker, fails: [1] } },
    '#/else/then/required': { id, section, expect: supplement.expect },
    '#/then/properties/pending': { ...complete, pending: marker },
    '#/properties/id/type': { ...complete, id: 1 },
    '#/properties/id/pattern': { ...complete, id: '.sample' },
    '#/properties/section/type': { ...complete, section: 1 },
    '#/properties/section/minLength': { ...complete, section: '' },
    '#/properties/section/pattern': { ...complete, section: 'two' },
    '#/properties/rules/type': { ...complete, rules: '4.1/mOpen' },
    '#/properties/rules/minItems': { ...supplement, rules: [] },
    '#/properties/rules/uniqueItems': { ...complete, rules: ['4.1/mOpen', '4.1/mOpen'] },
    '#/properties/rules/items/type': { ...supplement, rules: [42] },
    '#/properties/rules/items/pattern': { ...complete, rules: ['4.1'] },
    '#/properties/input/oneOf': { ...complete, input: false },
    '#/properties/input/oneOf/0/type': { ...complete, input: 42 },
    '#/properties/input/oneOf/1/type': { ...complete, input: {} },
    '#/$defs/byte/type': { ...complete, input: [0.5] },
    '#/$defs/byte/minimum': { ...complete, input: [-1] },
    '#/$defs/byte/maximum': { ...complete, input: [256] },
    '#/properties/semanticAst/type': { ...complete, semanticAst: [] },
    '#/properties/ranges/type': { ...complete, semanticAst, ranges: [range] },
    '#/$defs/range/type': ranged([position, position]),
    '#/$defs/range/additionalProperties': ranged({ ...range, offset: 0 }),
    '#/$defs/range/required': ranged({ start: position }),
    '#/$defs/position/type': ranged({ ...range, end: '1:1' }),
    '#/$defs/position/additionalProperties': ranged({ ...range, end: { ...position, offset: 0 } }),
    '#/$defs/position/required': ranged({ ...range, end: { line: 1 } }),
    '#/$defs/position/properties/line/type': ranged({ ...range, end: { line: 1.5, column: 1 } }),
    '#/$defs/position/properties/line/minimum': ranged({ ...range, end: { line: 0, column: 1 } }),
    '#/$defs/position/properties/column/type': located({ line: 1, column: '1' }),
    '#/$defs/position/properties/column/minimum': located({ line: 1, column: 0 }),
    '#/properties/repair/type': repaired([]),
    '#/properties/repair/additionalProperties': repaired({ ...repair, column: 1 }),
    '#/properties/repair/required': repaired({ line: 1, from: 'a' }),
    '#/properties/repair/properties/line/type': repaired({ ...repair, line: 1.5 }),
    '#/properties/repair/properties/line/minimum': repaired({ ...repair, line: 0 }),
    '#/properties/repair/properties/from/minLength': repaired({ ...repair, from: '' }),
    '#/properties/repair/properties/from/minItems': repaired({ ...repair, from: [] }),
    '#/$defs/fragment/oneOf': repaired({ ...repair, to: false }),
    '#/$defs/fragment/oneOf/0/type': repaired({ ...repair, to: 42 }),
    '#/$defs/fragment/oneOf/0/pattern': repaired({ ...repair, to: 'a\nb' }),
    '#/$defs/fragment/oneOf/1/type': repaired({ ...repair, to: {} }),
    '#/$defs/fragment/oneOf/1/items/not': repaired({ ...repair, to: [10] }),
    '#/properties/notes/type': { ...complete, notes: false },
    '#/then/then/not': { ...complete, semanticAst, expect: { normal: rejected, strict: rejected } },
    '#/then/else/not': { ...complete, repair },
    '#/$defs/complete/type': { ...complete, expect: null },
    '#/$defs/complete/additionalProperties': { ...complete, expect: { ...complete.expect, other: {} } },
    '#/$defs/complete/required': { ...complete, expect: { strict: accepted } },
    '#/$defs/supplement/type': { ...supplement, expect: null },
    '#/$defs/supplement/additionalProperties': { ...supplement, expect: { ...supplement.expect, other: {} } },
    '#/$defs/supplement/required': { ...supplement, expect: { normal: {} } },
    '#/$defs/outcome/type': mode([]),
    '#/$defs/outcome/additionalProperties': mode({ ...accepted, other: true }),
    '#/$defs/outcome/required': mode({}),
    '#/$defs/outcome/properties/valid/type': mode({ valid: 1 }),
    '#/$defs/outcome/properties/canonical/type': mode({ valid: true, canonical: [] }),
    '#/$defs/outcome/then/required': mode({ valid: true }),
    '#/$defs/outcome/else/not': mode({ valid: false, canonical: '\n' }),
    '#/$defs/exactDiagnostics/type': { ...supplement, expect: { normal: null, strict: {} } },
    '#/$defs/exactDiagnostics/additionalProperties': { ...supplement, expect: { normal: { valid: true }, strict: {} } },
    '#/$defs/diagnostics/type': diagnostics(null),
    '#/$defs/diagnostic/type': diagnostics([null]),
    '#/$defs/diagnostic/required': diagnostics([{ severity: 'error' }]),
    '#/$defs/diagnostic/additionalProperties': diagnostics([{ ...pair, message: 'extra' }]),
    '#/$defs/diagnostic/properties/category/enum': diagnostics([{ ...pair, category: 'other' }]),
    '#/$defs/diagnostic/properties/severity/enum': diagnostics([{ ...pair, severity: 'fatal' }]),
    '#/$defs/diagnostic/else/not': diagnostics([{ ...pair, start: position }]),
  };
  assert.deepEqual(new Set(Object.keys(witnesses)), rejectingKeywords(schema));
  for (const [pointer, record] of Object.entries(witnesses)) {
    assert.throws(() => validateRecord(record, 'sample'),
      (err: Error) => err.message.includes('[' + pointer + ']'), pointer);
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
  const record = { ...complete, semanticAst, expect: { normal: rejected, strict: rejected } };
  assert.throws(() => readSample(t, [record], ''), /forbidden schema .*semanticAst/u);
  assert.throws(() => readSample(t, [{ ...rejecting, semanticAst }], rejectingDraft), /forbidden schema .*semanticAst/u);
  for (const expect of [{ normal: rejected, strict: accepted }, { normal: accepted, strict: rejected }]) {
    readSample(t, [{ ...record, expect }], '');
  }
});

test('section numbers use a comma and one space between citations', () => {
  validateRecord({ ...complete, section: '2.7.7a, 7.3.1, 15' }, 'sample');
  for (const section of ['2.4,10.11', '2.4,  10.11', ' 2.4', '2.4, ', '2..4', 'text', '1.5\n']) {
    assert.throws(() => validateRecord({ ...complete, section }, 'sample'), /sample\.section/u);
  }
});

test('schema edits exercise reference targets, Unicode length, branch selection and overlapping alternatives', t => {
  const root = sampleCorpus(t, [], '');
  const defs = schema.$defs;
  const changedDefinition = (name: keyof typeof defs, definition: object) =>
    ({ ...schema, $defs: { ...defs, [name]: definition } });
  const changedField = (name: keyof typeof schema.properties, field: object) =>
    ({ ...schema, properties: { ...schema.properties, [name]: field } });

  for (const [edited, record, acceptedBefore] of [
    [changedField('notes', { $ref: '#/properties/id' }), { ...complete, notes: 'two words' }, true],
    [changedField('notes', { minLength: 2 }), { ...complete, notes: '😀' }, true],
    [{ ...schema, if: { required: ['notes'] } }, complete, true],
    [changedDefinition('outcome', { ...defs.outcome, if: { properties: { valid: { const: false } } } }), complete, true],
    [changedField('input', { oneOf: [{ type: 'string' }, {}] }), complete, true],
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
  assert.ok(loadCorpus(root, []).fixtures.has(otherId));
});

test('both record forms retain their rule citations and swapping procedure steps breaks rule coverage', t => {
  const section = '12.3.1';
  const first = `${section}/step-1/read-the-first-line`;
  const second = `${section}/step-2/check-the-next-line`;
  const forms = ['12.3.1/list'];
  const header = '#### 12.3.1 Recognition and extent\n\n';
  const procedure = '1. Read the first line.\n2. Check the next line.\n';
  const records = [{ ...complete, id: 'other', section, rules: [first] }, { ...supplement, section, rules: [second] }];
  const source = header + procedure + '\n' + draft;
  const { fixtures } = readSample(t, records, source, forms);
  assert.deepEqual(fixtures.get('other')?.rules, [first]);
  assert.deepEqual(fixtures.get(id)?.rules, [second]);

  const swapped = '1. Check the next line.\n2. Read the first line.\n';
  assert.throws(() => readSample(t, records, source.replace(procedure, swapped), forms),
    { message: 'other: unknown specification rule ' + first });
  assert.throws(() => readSample(t, [records[0], { ...supplement, section }], source, forms),
    { message: `${second}: no citing case` });
});

test('a numeric table row binds its description to the case and its section', t => {
  const section = '10.12';
  const rule = '10.12/no.-1/overlapping-tokens';
  const forms = ['10.12/table No.'];
  const record = { ...complete, section, rules: [rule] };
  const source = '### 10.12 Errors\n\n| No. | Example | Description |\n| --- | --- | --- |\n| 10.2 | A sample | Overlapping tokens |\n';
  readSample(t, [record], source, forms);
  assert.throws(() => readSample(t, [record], source.replace('Overlapping tokens', 'Empty table cells'), forms),
    { message: `${id}: unknown specification rule ${rule}` });
  assert.throws(() => readSample(t, [{ ...record, section: '10' }], source, forms),
    { message: `${id}: cited rule ${rule} requires section ${section}` });
});
