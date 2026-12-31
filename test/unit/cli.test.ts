// The commands `check` and `format`, run in this process on files of a temporary directory: what each prints and
// writes, and its exit status. test/package-smoke.ts runs them as an installed program.
import assert from 'node:assert/strict';
import {
  chmodSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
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

function run(
  args: readonly string[], stderr = recorder(), stdin: string | Uint8Array = '',
): { status: number; stdout: string; stderr: string } {
  const stdout = recorder();
  const status = main(args, Buffer.from(stdin as string), stdout, stderr);
  return { status, stdout: stdout.text(), stderr: stderr.text() };
}

/** What a command does for one file. */
interface Outcome {
  readonly status: number;
  /** Each line of standard error: from the position on without the message of its code, or without the name of the file. */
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
      if (line.startsWith(`markanto: ${file} `)) return line.replace(`${file} `, '');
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
    status: 1, found: [unclosed('1:1'), '2:1: warning[html/unclosed]', '2:1: warning[writing/differs]'],
  });
});

test('format writes the canonical text to the file, and prints the warnings of the reading', () => {
  assertOutcome(['format'], 'Title\n===\n* a', { status: 0, written: '# Title\n\n- a\n' });
  assertOutcome(['format'], '_a_\n\n[^b]: c', { status: 0, found: [unused('3:1')], written: '*a*\n\n[^b]: c\n' });
  assertOutcome(['format'], '\ufeffa\n', { status: 0, written: 'a\n' });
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
  const found = [unclosed('3:1'), '4:1: warning[html/unclosed]', '4:1: warning[writing/differs]'];
  for (const options of [[], ['--check'], ['--stdout']]) {
    assertOutcome(['format', ...options], '_a_\n\n:::\n<!--', { status: 1, found });
  }
});

test('format writes nothing for a file that is not UTF-8, and says why', () => {
  const illFormed = (position: string): string => `${position}: warning[encoding/ill-formed]`;
  const reason = 'markanto: is not formatted, as parts of it are not UTF-8, which would be lost';
  const files: [Uint8Array, string[]][] = [
    [Buffer.from('Gr\xfc\xdfe', 'latin1'), [illFormed('1:3')]],
    [Buffer.from('\ufeffGr\u00fc\u00dfe\n', 'utf16le'), [illFormed('1:1'), illFormed('1:7'), illFormed('1:9')]],
  ];
  for (const [content, found] of files) {
    assertOutcome(['check'], content, { status: 1, found });
    assertOutcome(['format'], content, { status: 1, found: [...found, reason] });
    assertOutcome(['format', '--stdout'], content, { status: 1, found: [...found, reason] });
    withFile(content, (file) => {
      const { status, stderr } = run(['format', '--check', file]);
      assert.equal(status, 1);
      assert.ok(stderr.endsWith(`\n${reason.replace(': ', `: ${file} `)}\n`), stderr);
    });
  }
  // UTF-16 without a byte order mark, which is UTF-8 with NUL characters.
  const withNul = Buffer.from('# a\n\n_b_\n', 'utf16le');
  const nulReason = 'is not formatted, as it holds NUL characters, which would be lost';
  assertOutcome(['format'], withNul, { status: 1, found: [`markanto: ${nulReason}`] });
  assertOutcome(['format', '--stdout'], withNul, { status: 1, found: [`markanto: ${nulReason}`] });
  assertOutcome(['format', '--check'], withNul, { status: 1, found: [differs('1:1'), `markanto: ${nulReason}`] });
  // A tree that has no writing either.
  assertOutcome(['format'], Buffer.from(':::\n<!-- \xff', 'latin1'), {
    status: 1,
    found: [unclosed('1:1'), '2:1: warning[html/unclosed]', '2:1: warning[writing/differs]', illFormed('2:6'), reason],
  });
  // What a file holds itself is not lost.
  assertOutcome(['format'], '_\ufffd_\n', { status: 0, written: '*\ufffd*\n' });
});

test('format writes nothing for a file with a table row that has text beyond the header, and says why', () => {
  const extraCells = (position: string): string => `${position}: warning[table/extra-cells]`;
  const reason = 'markanto: is not formatted, as it has table text without a column, which would be lost';
  const table = '_a_\n\n| b |\n| --- |\n| `c|d` |\n';
  assertOutcome(['check'], table, { status: 1, found: [extraCells('5:6')] });
  assertOutcome(['format'], table, { status: 1, found: [extraCells('5:6'), reason] });
  assertOutcome(['format', '--stdout'], table, { status: 1, found: [extraCells('5:6'), reason] });
  assertOutcome(['format', '--check'], table, { status: 1, found: [differs('1:1'), extraCells('5:6'), reason] });
  // Cells of whitespace hold nothing that would be lost, and neither does a reference that the writing escapes.
  assertOutcome(['format'], '| b |\n| --- |\n| c | | |\n', { status: 0, written: '| b |\n| --- |\n| c |\n' });
  assertOutcome(['format'], '[^1]\n', { status: 0, found: ['1:1: warning[footnote/undefined]'], written: '\\[^1]\n' });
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

test('the empty line after a header that ends with a carriage return is one too', () => {
  const header = '---\ra\r---\r';
  const written = `${header}\r*a*\n`;
  for (const rest of ['_a_', '\r_a_\r', '\r\n_a_\n', '\r\r*a*\n']) assertOutcome(['format'], header + rest, { status: 0, written });
  assertOutcome(['format'], written, { status: 0 });
  assertOutcome(['check', '--strict'], written, { status: 0 });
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

test('the file stays the same one, with its links and its mode', { skip: process.platform === 'win32' }, () => {
  withFile('_a_', (file, directory) => {
    chmodSync(file, 0o666); // More than the usual umask leaves to a new file.
    const [symlink, hardLink] = [join(directory, 'symlink.md'), join(directory, 'hard link.md')];
    symlinkSync('a file.md', symlink);
    linkSync(file, hardLink);
    const { ino } = statSync(file);
    assert.deepEqual(run(['format', symlink]), { status: 0, stdout: '', stderr: '' });
    assert.equal(readFileSync(hardLink, 'utf8'), '*a*\n');
    const after = statSync(file);
    assert.deepEqual([after.ino, after.mode & 0o777], [ino, 0o666]);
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

test('a file that cannot be written exits 2', () => {
  // The one warning is printed between the reading and the writing. A directory is in the place of the file then.
  withFile('_a_\n\n[^b]: c', (file) => {
    let printed = 0;
    const stderr = recorder(() => {
      printed += 1;
      if (printed > 1) return;
      unlinkSync(file);
      mkdirSync(file);
    });
    const result = run(['format', file], stderr);
    assert.equal(result.status, 2);
    assert.ok(result.stderr.includes(`\nmarkanto: cannot write ${file}: E`), result.stderr);
  });
});

test('a write-protected file stays as it is', { skip: process.getuid?.() === 0 }, () => {
  withFile('_a_', (file) => {
    chmodSync(file, 0o444);
    const { status, stderr } = run(['format', file]);
    chmodSync(file, 0o644);
    assert.equal(status, 2);
    assert.ok(stderr.startsWith(`markanto: cannot write ${file}: E`), stderr);
    assert.equal(readFileSync(file, 'utf8'), '_a_');
  });
});

test('of several files each is done, also after one that cannot be read, and the highest status counts', () => {
  withFile('_a_\n', (first, directory) => {
    const last = join(directory, 'last.md');
    const missing = join(directory, 'missing.md');
    writeFileSync(last, '[^a]\n\n[^a]: b\n\n[c]: d\n');
    assert.deepEqual(run(['format', '--check', first]).status, 1);
    const checked = run(['check', first, last]);
    assert.equal(checked.status, 1);
    assert.match(checked.stderr, /^[^\n]*last\.md:5:1: warning\[definition\/unused\]: [^\n]*\n$/u);
    writeFileSync(last, '_b_\n');
    const formatted = run(['format', first, missing, last]);
    assert.equal(formatted.status, 2);
    assert.match(formatted.stderr, /^markanto: cannot read [^\n]*missing\.md: [^\n]*\n$/u);
    assert.deepEqual([first, last].map((file) => readFileSync(file, 'utf8')), ['*a*\n', '*b*\n']);
    assert.deepEqual(run(['format', '--check', first, last]), { status: 0, stdout: '', stderr: '' });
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
    [['--strict', 'a.md'], 'expected the command check or format, not a.md'],
    [['check'], 'expected a file'],
    [['format', '--stdout', 'a.md', 'b.md'], '--stdout takes one file, not 2'],
    [['format', '--check', '--stdout', 'a.md'], '--check and --stdout exclude each other'],
    [['check', '--check', 'a.md'], 'check has no option --check'],
    [['check', '--stdout', 'a.md'], 'check has no option --stdout'],
    [['format', '--strict', 'a.md'], 'format has no option --strict'],
    [['format', '--write', 'a.md'], "Unknown option '--write'"],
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
  // After `--` it is the name of a file.
  const { status, stdout, stderr } = run(['format', '--check', '--', '--help']);
  assert.deepEqual([status, stdout], [2, '']);
  assert.ok(stderr.startsWith('markanto: cannot read --help: ENOENT'), stderr);
});

test('the file `-` is standard input, whose canonical text goes to standard output', () => {
  const runOn = (stdin: string | Uint8Array, ...args: readonly string[]): readonly [number, string, string] => {
    const { status, stdout, stderr } = run(args, recorder(), stdin);
    return [status, stdout, stderr.replace(/\]: .*$/gmu, ']')];
  };
  assert.deepEqual(runOn('# a\n', 'check', '-'), [0, '', '']);
  assert.deepEqual(runOn('---\nt: a\n---\n\n[^b]: c\n', 'check', '-'), [1, '', '-:5:1: warning[footnote/unused]\n']);
  for (const options of [[], ['--stdout']]) {
    assert.deepEqual(runOn('---\nt: a\n---\n\n_a_\n', 'format', ...options, '-'), [0, '---\nt: a\n---\n\n*a*\n', '']);
    // A text that is canonical is written too, as it takes the place of what a caller gave.
    assert.deepEqual(runOn('*a*\n', 'format', ...options, '-'), [0, '*a*\n', '']);
  }
  assert.deepEqual(runOn('_a_\n', 'format', '--check', '-'), [1, '', '-:1:1: warning[canonical/differs]\n']);
  assert.deepEqual(runOn('a\0', 'format', '-'),
    [1, '', 'markanto: - is not formatted, as it holds NUL characters, which would be lost\n']);
  assert.deepEqual(runOn('---\nt: a\n', 'format', '-'), [1, '', '-:1:1: error[frontmatter/unclosed]\n']);
  // Beside it, a file is written as ever.
  withFile('_b_\n', (file) => {
    assert.deepEqual(runOn('_a_\n', 'format', '-', file), [0, '*a*\n', '']);
    assert.equal(readFileSync(file, 'utf8'), '*b*\n');
  });
});

/** A standard stream that fails with `fault` at each writing, or keeps the text. */
function standardStream(fault: Error | null): { readonly stream: Writable; text(): string } {
  const chunks: Buffer[] = [];
  const write = (chunk: Buffer, _encoding: unknown, done: (error?: Error | null) => void): void => {
    if (fault === null) chunks.push(chunk);
    done(fault);
  };
  return { stream: new Writable({ write }), text: () => Buffer.concat(chunks).toString() };
}

/** Run the program with these standard streams, and give its exit status and what it writes. */
async function runProgram(
  args: readonly string[], faults: { stdout?: Error; stderr?: Error } = {}, stdin = Readable.from([]),
): Promise<{ status: unknown; stdout: string; stderr: string }> {
  const [stdout, stderr] = [standardStream(faults.stdout ?? null), standardStream(faults.stderr ?? null)];
  const program = {
    argv: ['node', 'cli.js', ...args], stdin, stdout: stdout.stream, stderr: stderr.stream, exitCode: undefined,
  };
  await start(program as unknown as NodeJS.Process);
  // Standard error stays open until the message about standard output is written.
  for (const { stream } of [stdout, stderr]) {
    stream.end();
    await finished(stream).catch(() => {});
  }
  return { status: program.exitCode, stdout: stdout.text(), stderr: stderr.text() };
}

test('the program reads standard input to its end when `-` is among the files, and only then', async () => {
  // The two bytes of `é` come in two parts.
  const parts = (): Readable =>
    Readable.from(['_a', '_\n\n_\xc3', '\xa9_'].map((part) => Buffer.from(part, 'latin1')));
  for (const args of [['format', '-'], ['format', '--stdout', '-'], ['format', '--', '-']]) {
    assert.deepEqual(await runProgram(args, {}, parts()), { status: 0, stdout: '*a*\n\n*é*\n', stderr: '' });
  }
  const illFormed = await runProgram(['format', '-'], {}, Readable.from([Buffer.of(0x61, 0xff)]));
  assert.deepEqual([illFormed.status, illFormed.stdout], [1, '']);
  assert.ok(illFormed.stderr.startsWith('-:1:2: warning[encoding/ill-formed]: '), illFormed.stderr);
  const unread = parts();
  assert.equal((await runProgram(['--help'], {}, unread)).status, 0);
  assert.equal(unread.readableDidRead, false);
});

test('standard input that cannot be read keeps the command from none of the files', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'markanto cli-'));
  try {
    const file = join(directory, 'a.md');
    writeFileSync(file, '_b_\n');
    const broken = new Readable({ read() { this.destroy(new Error('no input')); } });
    assert.deepEqual(await runProgram(['format', '-', file], {}, broken),
      { status: 2, stdout: '', stderr: 'markanto: cannot read -: no input\n' });
    assert.equal(readFileSync(file, 'utf8'), '*b*\n');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('the program exits with the status of its command, and with 2 when a standard stream breaks', async () => {
  const fault = new Error('no space');
  assert.equal((await runProgram(['--help'])).status, 0);
  assert.equal((await runProgram(['check'])).status, 2);
  assert.deepEqual(await runProgram(['--help'], { stdout: fault }),
    { status: 2, stdout: '', stderr: 'markanto: cannot write to standard output: no space\n' });
  assert.deepEqual(await runProgram(['--help'], { stdout: fault, stderr: fault }),
    { status: 2, stdout: '', stderr: '' });
  // A warning that nobody could read is no finding.
  let status: unknown;
  const file = join(mkdtempSync(join(tmpdir(), 'markanto cli-')), 'a.md');
  try {
    writeFileSync(file, '[^b]: c\n');
    ({ status } = await runProgram(['check', file], { stderr: fault }));
  } finally {
    rmSync(join(file, '..'), { recursive: true, force: true });
  }
  assert.equal(status, 2);
});

test('a fault of the program exits 2 with its stack', () => {
  const stderr = recorder();
  const broken: Output = { write() { throw new TypeError('broken'); } };
  assert.equal(main(['--help'], Buffer.of(), broken, stderr), 2);
  assert.match(stderr.text(), /^markanto: TypeError: broken\n +at /u);
});
