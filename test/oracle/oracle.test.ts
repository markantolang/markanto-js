// The oracle comparison of decisions 1, 2 and 5: every recorded input reads as cmark-gfm reads it, in the comparable
// form, with cmark-gfm's block ranges, except for the closed lists of test/oracle/deviations.ts and
// test/oracle/range-defects.ts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { parse, type ParseOk } from '../../src/index.ts';
import type { Position } from '../../src/source/position.ts';
import {
  type ComparableForm,
  oracleForm,
  readerForm,
  readSourcepos,
  sourceLines,
  sourceposPositions,
} from '../helpers/comparable.ts';
import { parseOracleXml } from '../helpers/oracle-xml.ts';
import { bytesOf, type Recording, readRecordings, recordingSets } from '../helpers/recordings.ts';
import { extractExamples, readTree } from '../helpers/spec-examples.ts';
import { deviations, rows } from './deviations.ts';
import { type RangeCase, rangeDefects } from './range-defects.ts';

const examples = new Map(extractExamples(readFileSync(join(import.meta.dirname, '../../vendor/spec/spec.md'), 'utf8'))
  .map((example) => [example.id, example]));
const deviationOf = new Map(deviations.map((deviation) => [deviation.id, deviation]));
const recordedIds = new Set<string>();
const usedDefects = new Set<string>();
const gfmElements = /<(?:table|strikethrough|tasklist|<unknown>)[ >]/u;

function asJson(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}

/** Why a deviation's expected tree does not hold, or undefined when it holds. */
function checkDeviation(id: string, bytes: Uint8Array, recording: Recording, result: ParseOk): string | undefined {
  const deviation = deviationOf.get(id)!;
  const { expected } = deviation;
  if (expected.by === 'commonmark.js') {
    if (gfmElements.test(recording.cmarkGfm)) return 'holds a GFM construct, so commonmark.js cannot check it';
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

/** The block range differences that no entry of range-defects.ts explains. */
function checkRanges(bytes: Uint8Array, mine: ComparableForm<import('../../src/source/position.ts').Range>,
  theirs: ComparableForm<string | undefined>): string[] {
  const failures: string[] = [];
  const lines = sourceLines(bytes);
  const textLines = new TextDecoder().decode(bytes).split(/\r\n|\r|\n/u);
  let table: RangeCase['table'];
  mine.blocks.forEach(({ node, place: range }, index) => {
    const written = theirs.blocks[index]!.place;
    const sourcepos = written === undefined ? undefined : readSourcepos(written);
    if (node.type === 'table') table = { range, sourcepos };
    else if (node.type !== 'tableRow' && node.type !== 'tableCell') table = undefined;
    const oracle = sourcepos === undefined ? { start: undefined, end: undefined } : sourceposPositions(sourcepos, lines);
    const next = mine.blocks[index + 1]?.node.type;
    const block: RangeCase = { type: node.type, range, sourcepos, oracle, lines: textLines, next, table };
    for (const part of ['start', 'end'] as const) {
      if (samePosition(oracle[part], range[part])) continue;
      const explaining = rangeDefects.filter((defect) => (defect.part === part || defect.part === 'range') && defect.applies(block));
      if (explaining.length === 1) usedDefects.add(explaining[0]!.name);
      else {
        const show = (position: Position | undefined) => (position ? `${position.line}:${position.column}` : 'none');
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
      // Block ranges, wherever the blocks pair one by one.
      const types = (form: ComparableForm<unknown>) => form.blocks.map((block) => block.node.type);
      if (isDeepStrictEqual(types(mine), types(theirs))) {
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
