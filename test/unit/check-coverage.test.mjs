// The coverage gate of scripts/check-coverage.mjs, on small repositories in a temporary directory.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { coverageFailures } from '../../scripts/check-coverage.mjs';

/** The gate's failures for a repository of `files` and the report `lcov`. */
function failuresOf(files, lcov) {
  const root = mkdtempSync(join(tmpdir(), 'coverage-gate-'));
  try {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    return coverageFailures(root, lcov).failures;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const record = (path, body) => `TN:\nSF:${path}\n${body}end_of_record\n`;
const covered = (path) => record(path, 'FNF:1\nFNH:1\nDA:1,1\nLF:1\nLH:1\n');
const base = {
  'src/a.ts': 'export const a = 1;\n',
  'src/types.ts': 'export interface T { readonly a: number }\n',
};

test('a covered tree passes; a file of only types needs no record', () => {
  assert.deepEqual(failuresOf(base, covered('src/a.ts')), []);
});

test('a source that no test loads fails', () => {
  assert.deepEqual(failuresOf(base, ''), ['src/a.ts: no test loads it']);
});

test('a file of src/ that is not a .ts file fails, whether a test loads it or not', () => {
  const files = { ...base, 'src/extra.mts': 'export const extra = 1;\n' };
  const expected = ['src/extra.mts: not a .ts file, which the build compiles and this gate reads'];
  assert.deepEqual(failuresOf(files, covered('src/a.ts')), expected);
  assert.deepEqual(failuresOf(files, covered('src/a.ts') + covered('src/extra.mts')), expected);
});

test('a line or a function never run fails on its own, whatever the totals say', () => {
  assert.deepEqual(failuresOf(base, record('src/a.ts', 'DA:1,1\nDA:65,0\n')), ['src/a.ts: lines never run: 65']);
  assert.deepEqual(failuresOf(base, record('src/a.ts', 'DA:1,1\nLF:2\nLH:1\n')), ['src/a.ts: 1 of 2 lines never run']);
  assert.deepEqual(failuresOf(base, record('src/a.ts', 'DA:1,1\nDA:2,0\nLF:2\nLH:1\n')), [
    'src/a.ts: 1 of 2 lines never run: 2',
  ]);
  assert.deepEqual(failuresOf(base, record('src/a.ts', 'FN:1,f\nFNDA:0,f\nDA:1,1\n')), ['src/a.ts: functions never run: f']);
  assert.deepEqual(failuresOf(base, record('src/a.ts', 'FNF:2\nFNH:1\nDA:1,1\n')), ['src/a.ts: 1 of 2 functions never run']);
});
