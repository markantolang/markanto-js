// The commands `check` and `format`, run in this process on files of a temporary directory: what each prints and
// writes, and its exit status. test/package-smoke.ts runs them as an installed program.
import assert from 'node:assert/strict';
import {
  chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { finished } from 'node:stream/promises';
import test from 'node:test';

import { main, type Output, start } from '../../src/cli.ts';

/** Run `body` with the path of a file in a directory of its own. The path holds a space. */
function withFile(content: string | Uint8Array, body: (file: string, directory: string) => void): void {
  const directory = mkdtempSync(join(tmpdir(), 'markanto cli-'));
  try {
    const file = join(directory, 'a file.md');
    writeFileSync(file, content);
    body(file, directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/** An output that keeps what is written to it, and calls `onWrite` each time. */
function recorder(onWrite = (): void => {}): Output & { text(): string } {
  const chunks: Uint8Array[] = [];
  return {
    write(chunk) {
      chunks.push(Buffer.from(chunk as string));
      onWrite();
    },
    text: () => Buffer.concat(chunks).toString(),
  };
}

function run(args: readonly string[], stderr = recorder()): { status: number; stdout: string; stderr: string } {
  const stdout = recorder();
  const status = main(args, stdout, stderr);
  return { status, stdout: stdout.text(), stderr: stderr.text() };
}

/** What a command does for one file. */
interface Outcome {
  readonly status: number;
  /** Each line of standard error, from the position on and without the message of its code. */
  readonly found?: readonly string[];
  readonly stdout?: string;
  /** The file afterwards, when the command writes it. */
  readonly written?: string;
}

function assertOutcome(args: readonly string[], content: string | Uint8Array, expected: Outcome): void {
  withFile(content, (file, directory) => {
    const before = statSync(file, { bigint: true });
    const label = `${args.join(' ')} ${JSON.stringify(Buffer.from(content as string).toString())}`;
    const { status, stdout, stderr } = run([...args, file]);
    const lines = stderr === '' ? [] : stderr.replace(/\n$/u, '').split('\n');
    const found = lines.map((line) => {
      assert.ok(line.startsWith(`${file}:`), line);
      const match = /^(\d+:\d+: (?:warning|error)\[[a-z/-]+\]): \S.*$/u.exec(line.slice(file.length + 1));
      return match?.[1] ?? line;
    });
    assert.deepEqual([status, found, stdout], [expected.status, expected.found ?? [], expected.stdout ?? ''], label);
    assert.deepEqual(readFileSync(file), Buffer.from(expected.written ?? content as string), label);
    // A file that would not change is not written, not even with the same text.
    const after = statSync(file, { bigint: true });
    if (expected.written === undefined) {
      assert.deepEqual([after.ino, after.mtimeNs], [before.ino, before.mtimeNs], label);
    }
    assert.deepEqual(readdirSync(directory), ['a file.md'], label);
  });
}

const differs = (position: string): string => `${position}: warning[canonical/differs]`;
const unclosed = (position: string): string => `${position}: warning[container/unclosed]`;
const unused = (position: string): string => `${position}: warning[footnote/unused]`;

test('check prints each warning, and exits 1 when there is one', () => {
  assertOutcome(['check'], '# Title\n', { status: 0 });
  assertOutcome(['check'], '*  *  *', { status: 0 });
  assertOutcome(['check'], '_a_\n\n[^a]: b\n\n[^b]: c\n', { status: 1, found: [unused('3:1'), unused('5:1')] });
});

test('check --strict also says where the file is not canonical', () => {
  assertOutcome(['check', '--strict'], '# Title\n', { status: 0 });
  assertOutcome(['check', '--strict'], 'a\n\n*  *  *', { status: 1, found: [differs('3:1')] });
  assertOutcome(['check', '--strict'], '[^b]: c\n\n_a_\n', { status: 1, found: [unused('1:1'), differs('3:1')] });
  assertOutcome(['check', '--strict'], ':::\n<!--', {
    status: 1, found: [unclosed('1:1'), '2:1: warning[writing/differs]'],
  });
});

test('format writes the canonical text to the file, and prints the warnings of the reading', () => {
  assertOutcome(['format'], 'Title\n===\n* a', { status: 0, written: '# Title\n\n- a\n' });
  assertOutcome(['format'], '_a_\n\n[^b]: c', { status: 0, found: [unused('3:1')], written: '*a*\n\n[^b]: c\n' });
  assertOutcome(['format'], Uint8Array.of(0xef, 0xbb, 0xbf, 0x61, 0xff, 10), {
    status: 0, found: ['1:2: warning[encoding/ill-formed]'], written: 'a\ufffd\n',
  });
  assertOutcome(['format'], ' \n', { status: 0, written: '' });
});

test('format leaves a canonical file alone', () => {
  assertOutcome(['format'], '# Title\n', { status: 0 });
  assertOutcome(['format'], '[^b]: c\n', { status: 0, found: [unused('1:1')] });
  assertOutcome(['format'], '', { status: 0 });
});

test('format --check writes nothing, and exits 1 when the file would change', () => {
  assertOutcome(['format', '--check'], '# Title\n', { status: 0 });
  assertOutcome(['format', '--check'], '[^b]: c\n', { status: 0, found: [unused('1:1')] });
  assertOutcome(['format', '--check'], '[^b]: c\n\n_a_\n', { status: 1, found: [unused('1:1'), differs('3:1')] });
});

test('format --stdout writes the canonical text to standard output, whether it differs or not', () => {
  assertOutcome(['format', '--stdout'], '_a_', { status: 0, stdout: '*a*\n' });
  assertOutcome(['format', '--stdout'], '[^b]: c\n', { status: 0, found: [unused('1:1')], stdout: '[^b]: c\n' });
});

test('format writes nothing for a tree that has no writing', () => {
  const found = [unclosed('3:1'), '4:1: warning[writing/differs]'];
  for (const options of [[], ['--check'], ['--stdout']]) {
    assertOutcome(['format', ...options], '_a_\n\n:::\n<!--', { status: 1, found });
  }
});

test('the front matter stays byte for byte, and one empty line stands after it', () => {
  const header = '\ufeff---\r\ntitle:  a\r\n--- \r\n';
  for (const rest of ['_a_\n', '\n_a_\n', '\n\n\n_a_\n', ' \r\n_a_']) {
    assertOutcome(['format'], header + rest, { status: 0, written: `${header}\n*a*\n` });
    assertOutcome(['format', '--stdout'], header + rest, { status: 0, stdout: `${header}\n*a*\n` });
  }
  assertOutcome(['format'], `${header}\n*a*\n`, { status: 0 });
  // Bytes that are no UTF-8 stay too.
  withFile(Buffer.from('---\n\xff\n---\n_a_\n', 'latin1'), (file) => {
    assert.deepEqual(run(['format', file]), { status: 0, stdout: '', stderr: '' });
    assert.equal(readFileSync(file, 'latin1'), '---\n\xff\n---\n\n*a*\n');
  });
});

test('front matter without a block after it stands alone', () => {
  for (const header of ['---\na\n---\n', '---\na\n---', '\ufeff---\r\n---\r\n']) {
    assertOutcome(['format'], header, { status: 0 });
    assertOutcome(['check', '--strict'], header, { status: 0 });
  }
  assertOutcome(['format'], '---\na\n---\n\n \n', { status: 0, written: '---\na\n---\n' });
  assertOutcome(['format', '--check'], '---\na\n---\n\n', { status: 1, found: [differs('4:1')] });
});

test('a position after front matter is that of the file', () => {
  const header = '\ufeff---\r\na\r---\n';
  assertOutcome(['check'], `${header}\nä {#a b}\n\n[^b]: c\n`, {
    status: 1, found: ['5:3: warning[block-id/malformed]', unused('7:1')],
  });
  for (const args of [['check', '--strict'], ['format', '--check']]) {
    assertOutcome(args, `${header}\na\n`, { status: 0 });
    // Without an empty line the first line after the header differs, and with two the second empty one.
    assertOutcome(args, `${header}a\n`, { status: 1, found: [differs('4:1')] });
    assertOutcome(args, `${header}\n\na\n`, { status: 1, found: [differs('5:1')] });
    assertOutcome(args, `${header}\na\n\n_b_\n`, { status: 1, found: [differs('7:1')] });
  }
});

test('front matter that no line closes is an error, and nothing is written', () => {
  for (const args of [['check'], ['check', '--strict'], ['format'], ['format', '--check'], ['format', '--stdout']]) {
    assertOutcome(args, '---\n_a_\n', { status: 1, found: ['1:1: error[frontmatter/unclosed]'] });
    assertOutcome(args, '\ufeff---', { status: 1, found: ['1:2: error[frontmatter/unclosed]'] });
  }
});

test('a symlink stays one, and the file it names keeps its permission bits', { skip: process.platform === 'win32' }, () => {
  withFile('_a_', (file, directory) => {
    chmodSync(file, 0o666); // More than the usual umask leaves to a new file.
    const link = join(directory, 'link.md');
    symlinkSync('a file.md', link);
    assert.deepEqual(run(['format', link]), { status: 0, stdout: '', stderr: '' });
    assert.equal(lstatSync(link).isSymbolicLink(), true);
    assert.equal(readFileSync(file, 'utf8'), '*a*\n');
    assert.equal(statSync(file).mode & 0o777, 0o666);
  });
});

test('a file that cannot be read exits 2', () => {
  withFile('', (file, directory) => {
    for (const command of ['check', 'format']) {
      for (const path of [directory, `${file}.md`]) {
        const { status, stderr } = run([command, path]);
        assert.equal(status, 2);
        assert.ok(stderr.startsWith(`markanto: cannot read ${path}: E`), stderr);
      }
    }
  });
});

test('a file that cannot be written exits 2, and leaves nothing behind', () => {
  // The one warning is printed between the reading and the writing. The file is gone then, or a directory in its place.
  for (const left of [[], ['a file.md']]) {
    withFile('_a_\n\n[^b]: c', (file, directory) => {
      let printed = 0;
      const stderr = recorder(() => {
        printed += 1;
        if (printed > 1) return;
        unlinkSync(file);
        if (left.length > 0) mkdirSync(join(file, 'a'), { recursive: true });
      });
      const result = run(['format', file], stderr);
      assert.equal(result.status, 2);
      assert.ok(result.stderr.includes(`\nmarkanto: cannot write ${file}: E`), result.stderr);
      assert.deepEqual(readdirSync(directory), left);
    });
  }
});

test('a write-protected file is not replaced', { skip: process.getuid?.() === 0 }, () => {
  withFile('_a_', (file) => {
    chmodSync(file, 0o444);
    const { status, stderr } = run(['format', file]);
    chmodSync(file, 0o644);
    assert.equal(status, 2);
    assert.ok(stderr.startsWith(`markanto: cannot write ${file}: E`), stderr);
    assert.equal(readFileSync(file, 'utf8'), '_a_');
  });
});

test('a resource limit exits 2', () => {
  for (const args of [['check'], ['check', '--strict'], ['format']]) {
    withFile('>'.repeat(100_000), (file) => {
      const { status, stderr } = run([...args, file]);
      assert.equal(status, 2);
      assert.match(stderr.slice(`markanto: ${file}: `.length), /^the open blocks nest deeper than maxFrames \(\d+\)\n$/u);
    });
  }
});

test('wrong usage exits 2 and names the fault before the usage', () => {
  const faults: [string[], string][] = [
    [[], 'expected the command check or format, not nothing'],
    [['adopt', 'a.md'], 'expected the command check or format, not adopt'],
    [['--strict', 'check', 'a.md'], 'expected the command check or format, not --strict'],
    [['check'], 'expected one file, not 0'],
    [['format', 'a.md', 'b.md'], 'expected one file, not 2'],
    [['format', '--check', '--stdout', 'a.md'], '--check and --stdout exclude each other'],
    [['check', '--check', 'a.md'], "Unknown option '--check'"],
    [['check', '--stdout', 'a.md'], "Unknown option '--stdout'"],
    [['format', '--strict', 'a.md'], "Unknown option '--strict'"],
    [['check', '--strict=yes', 'a.md'], "Option '--strict' does not take an argument"],
  ];
  for (const [args, fault] of faults) {
    const { status, stdout, stderr } = run(args);
    assert.deepEqual([status, stdout], [2, ''], args.join(' '));
    assert.ok(stderr.startsWith(`markanto: ${fault}`) && stderr.includes('\nusage: markanto check'), stderr);
  }
});

test('--help prints the usage', () => {
  for (const args of [['--help'], ['check', '--help'], ['format', '--check', '--help', 'a.md']]) {
    const { status, stdout, stderr } = run(args);
    assert.deepEqual([status, stderr], [0, '']);
    assert.ok(stdout.startsWith('usage: markanto check'), stdout);
  }
});

test('the program exits with the status of its command, and with 2 when standard output breaks', async () => {
  const runProgram = async (args: readonly string[], fault: Error | null): Promise<[unknown, string]> => {
    const stderr = recorder();
    const stdout = new Writable({ write: (_chunk, _encoding, done) => done(fault) });
    const program = { argv: ['node', 'cli.js', ...args], stdout, stderr, exitCode: undefined };
    start(program as unknown as NodeJS.Process);
    stdout.end();
    await finished(stdout).catch(() => {});
    return [program.exitCode, stderr.text()];
  };
  assert.deepEqual(await runProgram(['--help'], null), [0, '']);
  assert.equal((await runProgram(['check'], null))[0], 2);
  const broken = 'markanto: cannot write to standard output: no space\n';
  assert.deepEqual(await runProgram(['--help'], new Error('no space')), [2, broken]);
});

test('a fault of the program exits 2 with its stack', () => {
  const stderr = recorder();
  const broken: Output = { write() { throw new TypeError('broken'); } };
  assert.equal(main(['--help'], broken, stderr), 2);
  assert.match(stderr.text(), /^markanto: TypeError: broken\n +at /u);
});
