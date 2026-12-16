// Records what the two oracles read for every input the oracle comparison uses, so that the tests need neither
// oracle. Run it on a machine with `cmark-gfm` 0.29.0.gfm.14 and commonmark.js 0.31.2 (`commonmark`) on the PATH:
//
//   bun scripts/record-oracles.ts
//
// It writes `test/oracle/recordings/<set>.json`, one file per input set, and `test/oracle/recordings/meta.json`.
// The gate never runs it; it reads the recordings.
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '..');
const outputDirectory = join(root, 'test/oracle/recordings');

const cmarkGfm = ['cmark-gfm', '--sourcepos', '-t', 'xml', '-e', 'table', '-e', 'strikethrough', '-e', 'autolink',
  '-e', 'tasklist', '-e', 'footnotes'];
const commonmarkJs = ['commonmark', '--sourcepos', '-t', 'xml'];

interface Input {
  id: string;
  bytes: Uint8Array;
}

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

const utf8 = new TextEncoder();
const strictDecoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function record(input: Input): Recording {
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

function suiteInputs(file: string, prefix: string): Input[] {
  const examples = JSON.parse(readFileSync(join(root, 'test/compat/data', file), 'utf8')) as
    { markdown: string; example: number }[];
  return examples.map((example) => ({ id: `${prefix}-${example.example}`, bytes: utf8.encode(example.markdown) }));
}

// The example form of the specification, §1.4: an opening fence of 3 or more backticks followed directly by
// `markanto-example`, the id line, then the source lines up to a line holding only `.`.
function specInputs(): Input[] {
  const lines = readFileSync(join(root, 'vendor/spec/spec.md'), 'utf8').split('\n');
  const inputs: Input[] = [];
  for (let index = 0; index < lines.length; index++) {
    const opening = /^(`{3,})markanto-example$/.exec(lines[index]!);
    if (opening === null) continue;
    const id = lines[index + 1]!;
    const parts: Uint8Array[] = [];
    index += 2;
    while (lines[index] !== '.') {
      parts.push(sourceLineBytes(lines[index]!));
      index++;
    }
    inputs.push({ id, bytes: Buffer.concat(parts) });
  }
  return inputs;
}

function sourceLineBytes(line: string): Uint8Array {
  if (line.startsWith('⟨')) {
    const hex = line.slice(1, -1).split(' ');
    return Uint8Array.from(hex.map((pair) => Number.parseInt(pair, 16)));
  }
  return utf8.encode(line.replaceAll('→', '\t') + '\n');
}

function corpusInputs(): Input[] {
  const directory = join(root, 'test/corpus-realistic');
  return readdirSync(directory)
    .filter((name) => name.endsWith('.md') && name !== 'README.md')
    .sort()
    .map((name) => ({ id: name, bytes: readFileSync(join(directory, name)) }));
}

const sets: Record<string, Input[]> = {
  'commonmark-0.31.2': suiteInputs('commonmark-0.31.2.json', 'cm'),
  'gfm-spec': suiteInputs('gfm-0.29.0.gfm.14-spec.json', 'gfm'),
  'gfm-extensions': suiteInputs('gfm-0.29.0.gfm.14-extensions.json', 'gfm-extensions'),
  'gfm-regression': suiteInputs('gfm-0.29.0.gfm.14-regression.json', 'gfm-regression'),
  'spec-examples': specInputs(),
  'corpus-realistic': corpusInputs(),
};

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
