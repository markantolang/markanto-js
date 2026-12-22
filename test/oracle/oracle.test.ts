// The oracle comparison of decisions 1 and 5: every recorded input reads as cmark-gfm reads it, in the comparable
// form, except for the closed list of test/oracle/deviations.ts, whose entries each say how their expected tree is
// checked, and for the corpus files of test/oracle/corpus-own-blocks.ts, which read with Markanto's own constructs and
// leave the comparison; some come back without their heading IDs, as inputs of their own.
// Ranges are checked by test/spec/range-properties.test.ts, not against the oracles' sourcepos.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { type Node, parse, type ParseOk } from '../../src/index.ts';
import { oracleForm, readerForm, withImageBlocks } from '../helpers/comparable.ts';
import { parseOracleXml } from '../helpers/oracle-xml.ts';
import {
  bytesOf,
  comrakInputs,
  fitsComrakProfile,
  type Recording,
  readComrakRecordings,
  readRecordings,
  recordedInputs,
  recordingSets,
} from '../helpers/recordings.ts';
import { extractExamples, readTree } from '../helpers/spec-examples.ts';
import { corpusOwnBlocks, headingIdsOnly, withoutHeadingIds } from './corpus-own-blocks.ts';
import { deviations, rows } from './deviations.ts';

const examples = new Map(extractExamples(readFileSync(join(import.meta.dirname, '../../vendor/spec/spec.md'), 'utf8'))
  .map((example) => [example.id, example]));
const deviationOf = new Map(deviations.map((deviation) => [deviation.id, deviation]));
const recordedIds = new Set<string>();

function asJson(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}

// The nodes of Markanto's own constructs of spec chapters 3 to 5, and the fields they give the blocks of the baseline
// (§7.1).
const ownTypes = new Set(['container', 'definitionList', 'definitionItem', 'definitionDetails', 'mathBlock',
  'imageBlock', 'videoBlock', 'audioBlock', 'embedBlock', 'downloadBlock', 'mark', 'insert', 'superscript', 'subscript',
  'inlineMath', 'metadataSpan']);
const ownFields = ['id', 'attribution'];

/** Whether a tree holds a node or a field of Markanto's own constructs, found through every field of every node. */
function holdsOwnConstruct(document: Node): boolean {
  const pending: unknown[] = [document];
  while (pending.length > 0) {
    const value = pending.pop();
    if (Array.isArray(value)) pending.push(...value);
    else if (typeof value === 'object' && value !== null) {
      const node = value as Record<string, unknown>;
      if (ownTypes.has(node['type'] as string) || ownFields.some((field) => node[field] !== undefined)) return true;
      pending.push(...Object.values(node));
    }
  }
  return false;
}

/** Why a corpus file that leaves the comparison does not read as its entry says, or undefined. */
function checkOwnConstructs(id: string, result: ParseOk, differs: boolean): string | undefined {
  if (!differs) return 'reads as cmark-gfm; remove it from test/oracle/corpus-own-blocks.ts';
  if (!holdsOwnConstruct(result.document)) return 'differs from cmark-gfm without an own construct';
  const warnings = result.warnings.map((warning) => `${warning.code} ${warning.range.start.line}`);
  return isDeepStrictEqual(warnings, corpusOwnBlocks[id]) ? undefined :
    `reads with the warnings ${JSON.stringify(warnings)}, not ${JSON.stringify(corpusOwnBlocks[id])}`;
}

/** Why a deviation's expected tree does not hold, or undefined when it holds. */
function checkDeviation(id: string, bytes: Uint8Array, recording: Recording, result: ParseOk): string | undefined {
  const deviation = deviationOf.get(id)!;
  const { expected } = deviation;
  if (expected.by === 'commonmark.js') {
    const mine = readerForm(result.document, result.annotations, { encodeUrls: true });
    const theirs = oracleForm(parseOracleXml(recording.commonmarkJs));
    return isDeepStrictEqual(mine, theirs) ? undefined :
      `differs from commonmark.js\n  reader        ${JSON.stringify(mine)}\n  commonmark.js ${JSON.stringify(theirs)}`;
  }
  if (expected.by === 'cmark-gfm-with-image-blocks') {
    const mine = readerForm(result.document, result.annotations, { encodeUrls: false });
    const theirs = withImageBlocks(oracleForm(parseOracleXml(recording.cmarkGfm)));
    return isDeepStrictEqual(mine, theirs) ? undefined : `differs from cmark-gfm by more than its image blocks\n` +
      `  reader    ${JSON.stringify(mine)}\n  cmark-gfm ${JSON.stringify(theirs)}`;
  }
  if (expected.by === 'spec-example') {
    const example = examples.get(expected.example);
    if (example === undefined) return `names the unknown spec example ${expected.example}`;
    if (Buffer.compare(Buffer.from(example.source), Buffer.from(bytes)) !== 0) return 'the spec example has another source';
    return isDeepStrictEqual(asJson(result.document), example.tree) ? undefined :
      `differs from the spec example's tree\n  expected ${JSON.stringify(example.tree)}\n  actual   ${JSON.stringify(result.document)}`;
  }
  const stated = readTree(expected.tree);
  return isDeepStrictEqual(asJson(result.document), stated) ? undefined :
    `differs from the stated tree\n  expected ${JSON.stringify(stated)}\n  actual   ${JSON.stringify(result.document)}`;
}

for (const set of recordingSets) {
  test(`${set}: every input reads as cmark-gfm reads it, or as its deviation says`, () => {
    const entries = readRecordings(set);
    assert.ok(entries.length > 0);
    const failures: string[] = [];
    for (const recording of entries) {
      recordedIds.add(recording.id);
      const bytes = bytesOf(recording);
      const result = parse(bytes);
      if (result.status !== 'ok') {
        failures.push(`${recording.id}: ${result.status}`);
        continue;
      }
      const mine = readerForm(result.document, result.annotations, { encodeUrls: false });
      const theirs = oracleForm(parseOracleXml(recording.cmarkGfm));
      const differs = !isDeepStrictEqual(mine, theirs);
      if (set === 'corpus-realistic' && Object.hasOwn(corpusOwnBlocks, recording.id)) {
        const problem = checkOwnConstructs(recording.id, result, differs);
        if (problem !== undefined) failures.push(`${recording.id}: ${problem}`);
      } else if (deviationOf.has(recording.id)) {
        if (!differs) failures.push(`${recording.id}: reads as cmark-gfm; remove its deviation entry`);
        const problem = checkDeviation(recording.id, bytes, recording, result);
        if (problem !== undefined) failures.push(`${recording.id}: ${problem}`);
      } else if (differs) {
        failures.push(`${recording.id}: differs from cmark-gfm\n  reader    ${JSON.stringify(mine)}\n` +
          `  cmark-gfm ${JSON.stringify(theirs)}`);
      }
    }
    assert.equal(failures.length, 0, failures.join('\n'));
  });
}

test('every deviation entry names a recorded input and a row in scope', () => {
  assert.deepEqual(deviations.filter((deviation) => !recordedIds.has(deviation.id)).map((d) => d.id), []);
  assert.deepEqual(deviations.filter((deviation) => !(deviation.row in rows)).map((d) => d.id), []);
  assert.equal(deviationOf.size, deviations.length, 'an input has two deviation entries');
});

test('every corpus file that leaves the comparison is a recorded one', () => {
  const recorded = new Set(readRecordings('corpus-realistic').map((recording) => recording.id));
  assert.deepEqual(Object.keys(corpusOwnBlocks).filter((id) => !recorded.has(id)), []);
});

test('a corpus file that comes back without heading IDs leaves the comparison, and loses an ID', () => {
  const directory = join(import.meta.dirname, '../corpus-realistic');
  for (const name of headingIdsOnly) {
    assert.ok(Object.hasOwn(corpusOwnBlocks, name), `${name} is not in test/oracle/corpus-own-blocks.ts`);
    const source = readFileSync(join(directory, name), 'utf8');
    assert.notEqual(withoutHeadingIds(source), source, `${name} has no heading ID to take`);
  }
});

test('each recorded set holds the inputs of the files it comes from, in their order', () => {
  const asText = (input: { id: string; bytes: Uint8Array }) => `${input.id} ${Buffer.from(input.bytes).toString('base64')}`;
  for (const set of recordingSets) {
    const recorded = readRecordings(set).map((recording) => asText({ id: recording.id, bytes: bytesOf(recording) }));
    assert.deepEqual(recorded, recordedInputs(set).map(asText), `the recordings of ${set}`);
  }
});

// comrak's readings are compared with the delimiter reference, and the reference with the reader, in
// test/unit/delimiter-reference.test.ts; this keeps the recordings true to their inputs.
test('the comrak recordings hold the inputs of comrakInputs, in their order, each inside its profile', () => {
  const inputs = comrakInputs();
  const recorded = readComrakRecordings().map(({ id, profile, source }) => ({ id, profile, source }));
  assert.deepEqual(recorded, inputs);
  assert.deepEqual(inputs.filter((input) => !fitsComrakProfile(input.source, input.profile)).map((input) => input.id), []);
});

test('a source outside its comrak profile is told apart', () => {
  assert.equal(fitsComrakProfile('a ~b~ c\n', 'highlight'), false);
  assert.equal(fitsComrakProfile('a ~~b~~ c\n', 'highlight'), true);
  assert.equal(fitsComrakProfile('a ==b== c\n', 'cjk'), false);
  assert.equal(fitsComrakProfile('a **本** c\n', 'cjk'), true);
  assert.equal(fitsComrakProfile('a **本** c\n', 'highlight'), false);
});
