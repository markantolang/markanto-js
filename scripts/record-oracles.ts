// Records what the two oracles read for every input the oracle comparison uses, so that the tests need neither
// oracle. Run it on a machine with `cmark-gfm` 0.29.0.gfm.14 and commonmark.js 0.31.2 (`commonmark`) on the PATH:
//
//   bun scripts/record-oracles.ts
//
// It writes `test/oracle/recordings/<set>.json`, one file per input set, and `test/oracle/recordings/meta.json`.
// The inputs of each set come from `recordedInputs` (test/helpers/recordings.ts), which the gate checks the recordings
// against. The gate never runs this script; it reads the recordings.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { type RecordedInput, recordedInputs, recordingSets } from '../test/helpers/recordings.ts';

const root = join(import.meta.dir, '..');
const outputDirectory = join(root, 'test/oracle/recordings');

const cmarkGfm = ['cmark-gfm', '--sourcepos', '-t', 'xml', '-e', 'table', '-e', 'strikethrough', '-e', 'autolink',
  '-e', 'tasklist', '-e', 'footnotes'];
const commonmarkJs = ['commonmark', '--sourcepos', '-t', 'xml'];

interface Recording {
  id: string;
  source?: string;
  sourceBase64?: string;
  cmarkGfm: string;
  commonmarkJs: string;
}

function run(command: string[], input: Uint8Array): string {
  const result = Bun.spawnSync(command, { stdin: input, stdout: 'pipe', stderr: 'pipe' });
  if (result.exitCode !== 0) {
    throw new Error(`${command[0]} exited with ${result.exitCode}: ${result.stderr.toString()}`);
  }
  return result.stdout.toString();
}

function version(command: string): string {
  return run([command, '--version'], new Uint8Array()).split('\n')[0]!.trim();
}

const strictDecoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function record(input: RecordedInput): Recording {
  const recording: Recording = {
    id: input.id,
    cmarkGfm: run(cmarkGfm, input.bytes),
    commonmarkJs: run(commonmarkJs, input.bytes),
  };
  try {
    recording.source = strictDecoder.decode(input.bytes);
  } catch {
    recording.sourceBase64 = Buffer.from(input.bytes).toString('base64');
  }
  return recording;
}

const sets = Object.fromEntries(recordingSets.map((set) => [set, recordedInputs(set)]));

mkdirSync(outputDirectory, { recursive: true });
for (const [name, inputs] of Object.entries(sets)) {
  const recordings = inputs.map(record);
  writeFileSync(join(outputDirectory, `${name}.json`), JSON.stringify(recordings, null, 2) + '\n');
  console.log(`${name}: ${recordings.length}`);
}
writeFileSync(join(outputDirectory, 'meta.json'), JSON.stringify({
  cmarkGfm: { version: version('cmark-gfm'), arguments: cmarkGfm.slice(1) },
  commonmarkJs: { version: version('commonmark'), arguments: commonmarkJs.slice(1) },
}, null, 2) + '\n');
