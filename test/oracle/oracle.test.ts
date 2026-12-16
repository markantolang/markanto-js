// The oracle comparison of decisions 1, 2 and 5: every recorded input reads as cmark-gfm reads it, in the comparable
// form, with cmark-gfm's block ranges, except for the closed lists of test/oracle/deviations.ts and
// test/oracle/range-defects.ts. Where commonmark.js decides the tree, the block ranges are commonmark.js's.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { parse, type ParseOk } from '../../src/index.ts';
import type { Position } from '../../src/source/position.ts';
import {
  codeUnitSourceposPositions,
  type ComparableForm,
  oracleForm,
  readerForm,
  readSourcepos,
  sourceLines,
  sourceposPositions,
} from '../helpers/comparable.ts';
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
import { type RangeCase, rangeDefects } from './range-defects.ts';

const examples = new Map(extractExamples(readFileSync(join(import.meta.dirname, '../../vendor/spec/spec.md'), 'utf8'))
  .map((example) => [example.id, example]));
const deviationOf = new Map(deviations.map((deviation) => [deviation.id, deviation]));
const recordedIds = new Set<string>();
const usedDefects = new Set<string>();

function asJson(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}

/** Why a deviation's expected tree does not hold, or undefined when it holds. */
function checkDeviation(id: string, bytes: Uint8Array, recording: Recording, result: ParseOk): string | undefined {
  const deviation = deviationOf.get(id)!;
  const { expected } = deviation;
  if (expected.by === 'commonmark.js') {
    if (holdsGfmConstruct(recording)) return 'holds a GFM construct, so commonmark.js cannot check it';
    const mine = readerForm(result.document, result.annotations, { encodeUrls: true }).tree;
    const theirs = oracleForm(parseOracleXml(recording.commonmarkJs)).tree;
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

function samePosition(a: Position | undefined, b: Position): boolean {
  return a !== undefined && a.line === b.line && a.column === b.column;
}

const show = (position: Position | undefined) => (position ? `${position.line}:${position.column}` : 'none');
const blockTypes = (form: ComparableForm<unknown>) => form.blocks.map((block) => block.node.type);

/** Where commonmark.js decides the tree: the block ranges that differ from its sourcepos. */
function checkCommonmarkJsRanges(bytes: Uint8Array, recording: Recording,
  mine: ComparableForm<import('../../src/source/position.ts').Range>): string[] {
  const theirs = oracleForm(parseOracleXml(recording.commonmarkJs));
  if (!isDeepStrictEqual(blockTypes(mine), blockTypes(theirs))) return ['the blocks do not pair with commonmark.js\'s'];
  const textLines = new TextDecoder().decode(bytes).split(/\r\n|\r|\n/u);
  return mine.blocks.flatMap(({ node, place: range }, index) => {
    const written = theirs.blocks[index]!.place;
    const oracle = written === undefined ? { start: undefined, end: undefined } :
      codeUnitSourceposPositions(readSourcepos(written), textLines);
    return (['start', 'end'] as const).filter((part) => !samePosition(oracle[part], range[part])).map((part) =>
      `${node.type} #${index}: ${part} ${show(range[part])}, commonmark.js ${show(oracle[part])} (sourcepos ${written ?? 'none'})`);
  });
}

/** The block range differences that no entry of range-defects.ts explains. */
function checkRanges(bytes: Uint8Array, mine: ComparableForm<import('../../src/source/position.ts').Range>,
  theirs: ComparableForm<string | undefined>): string[] {
  const failures: string[] = [];
  const lines = sourceLines(bytes);
  const textLines = new TextDecoder().decode(bytes).split(/\r\n|\r|\n/u);
  let table: RangeCase['table'];
  const sourceposAt = (index: number) => {
    const written = theirs.blocks[index]?.place;
    return written === undefined ? undefined : readSourcepos(written);
  };
  const oracleAt = (index: number) => {
    const sourcepos = sourceposAt(index);
    return sourcepos === undefined ? { start: undefined, end: undefined } : sourceposPositions(sourcepos, lines);
  };
  mine.blocks.forEach(({ node, place: range, definitionsBefore = [] }, index) => {
    const written = theirs.blocks[index]!.place;
    const sourcepos = sourceposAt(index);
    if (node.type === 'table') table = { range, sourcepos };
    else if (node.type !== 'tableRow' && node.type !== 'tableCell') table = undefined;
    const oracle = oracleAt(index);
    const before = mine.blocks[index - 1];
    const after = mine.blocks[index + 1];
    const block: RangeCase = {
      type: node.type, range, sourcepos, oracle, lines: textLines, definitionsBefore, table,
      previous: before && { type: before.node.type, range: before.place },
      next: after && { type: after.node.type, range: after.place, oracle: oracleAt(index + 1) },
    };
    for (const part of ['start', 'end'] as const) {
      if (samePosition(oracle[part], range[part])) continue;
      const explaining = rangeDefects.filter((defect) => (defect.part === part || defect.part === 'range') && defect.applies(block));
      if (explaining.length === 1) usedDefects.add(explaining[0]!.name);
      else {
        failures.push(`${node.type} #${index}: ${part} ${show(range[part])}, cmark-gfm ${show(oracle[part])} ` +
          `(sourcepos ${written ?? 'none'}); explained by ${explaining.length} entries of range-defects.ts`);
      }
    }
  });
  return failures;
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
      const differs = !isDeepStrictEqual(mine.tree, theirs.tree);
      if (deviationOf.has(recording.id)) {
        if (!differs) failures.push(`${recording.id}: reads as cmark-gfm; remove its deviation entry`);
        const problem = checkDeviation(recording.id, bytes, recording, result);
        if (problem !== undefined) failures.push(`${recording.id}: ${problem}`);
      } else if (differs) {
        failures.push(`${recording.id}: differs from cmark-gfm\n  reader    ${JSON.stringify(mine.tree)}\n` +
          `  cmark-gfm ${JSON.stringify(theirs.tree)}`);
        continue;
      }
      // Block ranges: commonmark.js's where it decides the tree, else cmark-gfm's wherever the blocks pair one by one.
      if (deviationOf.get(recording.id)?.expected.by === 'commonmark.js') {
        failures.push(...checkCommonmarkJsRanges(bytes, recording, mine).map((failure) => `${recording.id}: ${failure}`));
      } else if (isDeepStrictEqual(blockTypes(mine), blockTypes(theirs))) {
        failures.push(...checkRanges(bytes, mine, theirs).map((failure) => `${recording.id}: ${failure}`));
      } else if (!deviationOf.has(recording.id)) {
        failures.push(`${recording.id}: the blocks do not pair with cmark-gfm's`);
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

test('every entry of range-defects.ts explains a difference of the recordings', () => {
  assert.deepEqual(rangeDefects.map((defect) => defect.name).filter((name) => !usedDefects.has(name)), []);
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
