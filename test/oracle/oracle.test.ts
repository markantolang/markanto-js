// The oracle comparison of decisions 1 and 5: every recorded input reads as cmark-gfm reads it, in the comparable
// form, except for the closed list of test/oracle/deviations.ts. Ranges are checked by
// test/spec/range-properties.test.ts, not against the oracles' sourcepos.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { parse, type ParseOk } from '../../src/index.ts';
import { oracleForm, readerForm } from '../helpers/comparable.ts';
import { parseOracleXml } from '../helpers/oracle-xml.ts';
import {
  bytesOf,
  holdsGfmConstruct,
  type Recording,
  readRecordings,
  recordedInputs,
  recordingSets,
} from '../helpers/recordings.ts';
import { extractExamples, readTree } from '../helpers/spec-examples.ts';
import { deviations, rows } from './deviations.ts';

const examples = new Map(extractExamples(readFileSync(join(import.meta.dirname, '../../vendor/spec/spec.md'), 'utf8'))
  .map((example) => [example.id, example]));
const deviationOf = new Map(deviations.map((deviation) => [deviation.id, deviation]));
const recordedIds = new Set<string>();

function asJson(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}

/** Why a deviation's expected tree does not hold, or undefined when it holds. */
function checkDeviation(id: string, bytes: Uint8Array, recording: Recording, result: ParseOk): string | undefined {
  const deviation = deviationOf.get(id)!;
  const { expected } = deviation;
  if (expected.by === 'commonmark.js') {
    if (holdsGfmConstruct(recording)) return 'holds a GFM construct, so commonmark.js cannot check it';
    const mine = readerForm(result.document, result.annotations, { encodeUrls: true });
    const theirs = oracleForm(parseOracleXml(recording.commonmarkJs));
    return isDeepStrictEqual(mine, theirs) ? undefined :
      `differs from commonmark.js\n  reader        ${JSON.stringify(mine)}\n  commonmark.js ${JSON.stringify(theirs)}`;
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
      if (deviationOf.has(recording.id)) {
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

test('each recorded set holds the inputs of the files it comes from, in their order', () => {
  const asText = (input: { id: string; bytes: Uint8Array }) => `${input.id} ${Buffer.from(input.bytes).toString('base64')}`;
  for (const set of recordingSets) {
    const recorded = readRecordings(set).map((recording) => asText({ id: recording.id, bytes: bytesOf(recording) }));
    assert.deepEqual(recorded, recordedInputs(set).map(asText), `the recordings of ${set}`);
  }
});

test('an extended autolink is a GFM construct that commonmark.js cannot check', () => {
  const paragraph = (inline: string) => `<document><paragraph>${inline}</paragraph></document>`;
  const link = '<link destination="http://www.x.com" title=""><text>www.x.com</text></link>';
  const recording = (cmarkGfm: string, commonmarkJs: string) => ({ id: 'case', source: '', cmarkGfm, commonmarkJs });
  assert.equal(holdsGfmConstruct(recording(paragraph(link), paragraph('<text>www.x.com</text>'))), true);
  assert.equal(holdsGfmConstruct(recording(paragraph(link), paragraph(link))), false);
  assert.equal(holdsGfmConstruct(recording('<document><table>', '<document>')), true);
});
