#!/usr/bin/env node
/// <reference types="node" />

/**
 * The command line: `markanto check` and `markanto format`, each for one or more files.
 *
 * The exit status is 0 for files in order, 1 for a finding and 2 for a run that could not do its work. Of several
 * files, the highest counts. Each message is one line on standard error, with the position in the file. The front
 * matter of a file stays as it is. The file `-` is standard input.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { buffer } from 'node:stream/consumers';
import { parseArgs } from 'node:util';

import type { Warning, WarningCode } from './diagnostics.ts';
import { frontMatterOf } from './front-matter.ts';
import { parse, readStrictly, type StrictReading } from './parse.ts';
import type { Position } from './source/position.ts';

const CARRIAGE_RETURN = 0x0d;

/** The name of standard input among the files. A file of this name is given as `./-`. */
const STDIN = '-';

const USAGE = `usage: markanto check [--strict] <file>...
       markanto format [--check] <file>...
       markanto format --stdout <file>

check       print each warning of the files
  --strict  also say where a file is not canonical
format      write the canonical text back to each file, and print each warning
  --check   write nothing, and say where a file would change
  --stdout  write the canonical text to standard output instead

The file - is standard input: format writes its canonical text to standard output.

exit status: 0 in order, 1 a finding, 2 the command could not do its work
`;

const flag = { type: 'boolean' } as const;
const options = { help: flag, strict: flag, check: flag, stdout: flag };

type Options = { readonly [Name in keyof typeof options]?: boolean };

/** The options that each command takes besides `--help`. */
const commands: Readonly<Record<'check' | 'format', readonly string[]>> = {
  check: ['strict'],
  format: ['check', 'stdout'],
};

/** A standard stream. */
export interface Output {
  write(chunk: string | Uint8Array): unknown;
}

/** What keeps a command from doing its work. */
class Failure extends Error {}

/** Run the command that `args` name, with what standard input holds, and give its exit status. */
export function main(args: readonly string[], stdin: Uint8Array, stdout: Output, stderr: Output): number {
  return statusOf(() => run(args, stdin, stdout, stderr), stderr);
}

/** The exit status that `work` gives, or 2 when it ends with an error, which is reported. */
function statusOf(work: () => number, stderr: Output): number {
  try {
    return work();
  } catch (error) {
    // Any other error is a fault of this program: its stack says where.
    stderr.write(`markanto: ${error instanceof Failure ? error.message : (error as Error).stack}\n`);
    return 2;
  }
}

function run(args: readonly string[], stdin: Uint8Array, stdout: Output, stderr: Output): number {
  const { values, positionals: [command, ...files] } = readArguments(args);
  if (values.help) {
    stdout.write(USAGE);
    return 0;
  }
  if (command !== 'check' && command !== 'format') {
    throw wrongUsage(`expected the command check or format, not ${command ?? 'nothing'}`);
  }
  for (const name of Object.keys(values)) {
    if (!commands[command].includes(name)) throw wrongUsage(`${command} has no option --${name}`);
  }
  if (values.check && values.stdout) throw wrongUsage('--check and --stdout exclude each other');
  if (files.length === 0) throw wrongUsage('expected a file');
  if (values.stdout && files.length > 1) throw wrongUsage(`--stdout takes one file, not ${files.length}`);
  const runOn = (name: string): number => {
    const file = sourceFileOf(name, name === STDIN ? stdin : readFile(name), stderr);
    if (file === null) return 1;
    return command === 'check' ? check(file, values, stderr) : format(file, values, stdout, stderr);
  };
  // A file that the command cannot read or write keeps it from none of the others.
  let status = 0;
  for (const file of files) status = Math.max(status, statusOf(() => runOn(file), stderr));
  return status;
}

function readArguments(args: readonly string[]): { readonly values: Options; readonly positionals: readonly string[] } {
  try {
    return parseArgs({ args: [...args], options, allowPositionals: true });
  } catch (error) {
    throw wrongUsage((error as Error).message);
  }
}

function wrongUsage(message: string): Failure {
  return new Failure(`${message}\n${USAGE.trimEnd()}`);
}

/** A file as the commands see it: its front matter, and the source after it. */
interface SourceFile {
  readonly name: string;
  /** The front matter with its fence lines, or no byte. */
  readonly header: Uint8Array;
  readonly headerLines: number;
  readonly source: Uint8Array;
}

function readFile(name: string): Uint8Array {
  try {
    return readFileSync(name);
  } catch (error) {
    throw new Failure(`cannot read ${name}: ${(error as Error).message}`);
  }
}

/** The file that holds `bytes`, or null when its front matter is not closed, which is reported. */
function sourceFileOf(name: string, bytes: Uint8Array, stderr: Output): SourceFile | null {
  const frontMatter = frontMatterOf(bytes);
  if (frontMatter.kind === 'unclosed') {
    const message = 'No line `---` closes this front matter. A thematic break at the start of a file is written `***`.';
    stderr.write(messageLine(name, { line: 1, column: frontMatter.column }, 'error[frontmatter/unclosed]', message));
    return null;
  }
  const { end, lines } = frontMatter.kind === 'closed' ? frontMatter : { end: 0, lines: 0 };
  return { name, header: bytes.subarray(0, end), headerLines: lines, source: bytes.subarray(end) };
}

function messageLine(file: string, { line, column }: Omit<Position, 'offset'>, kind: string, message: string): string {
  return `${file}:${line}:${column}: ${kind}: ${message}\n`;
}

/** Print each warning about the source of `file`, with its position in the file. */
function printWarnings({ name, headerLines }: SourceFile, warnings: readonly Warning[], stderr: Output): void {
  for (const { code, message, range: { start } } of warnings) {
    const position = { line: headerLines + start.line, column: start.column };
    stderr.write(messageLine(name, position, `warning[${code}]`, message));
  }
}

/** The reading of `file` in strict mode. After front matter, the canonical text of blocks begins with an empty line. */
function readFileStrictly({ name, header, source }: SourceFile): StrictReading {
  const result = readStrictly(source, {}, emptyLineAfter(header));
  if (result.status !== 'ok') throw new Failure(`${name}: ${result.message}`);
  return result;
}

/** The empty line after a header. A line feed after a header that ends with a carriage return would end the same line. */
function emptyLineAfter(header: Uint8Array): string {
  if (header.length === 0) return '';
  return header.at(-1) === CARRIAGE_RETURN ? '\r' : '\n';
}

function check(file: SourceFile, { strict }: Options, stderr: Output): number {
  const reading = strict ? readFileStrictly(file).reading : parse(file.source);
  if (reading.status !== 'ok') throw new Failure(`${file.name}: ${reading.message}`);
  printWarnings(file, reading.warnings, stderr);
  return reading.warnings.length === 0 ? 0 : 1;
}

/**
 * What the file would lose, as the tree does not hold it: what the reading replaced by U+FFFD, most often because the
 * file is not UTF-8 at all, or the text of table cells that it dropped.
 */
function lossOf({ source }: SourceFile, warnings: readonly Warning[]): string | null {
  const warns = (wanted: WarningCode): boolean => warnings.some(({ code }) => code === wanted);
  if (warns('encoding/ill-formed')) return 'parts of it are not UTF-8';
  // ASCII text in UTF-16 is well-formed UTF-8 with a NUL beside each letter.
  if (source.includes(0)) return 'it holds NUL characters';
  return warns('table/extra-cells') ? 'it has table text without a column' : null;
}

function format(
  file: SourceFile, { check: isCheck, stdout: toStdout }: Options, stdout: Output, stderr: Output,
): number {
  const { reading: { warnings }, canonical } = readFileStrictly(file);
  // Where the file is not canonical is a finding of the check alone: otherwise the command mends it.
  printWarnings(file, isCheck ? warnings : warnings.filter(({ code }) => code !== 'canonical/differs'), stderr);
  const loss = lossOf(file, warnings);
  if (loss !== null) {
    stderr.write(`markanto: ${file.name} is not formatted, as ${loss}, which would be lost\n`);
    return 1;
  }
  if (canonical === null) return 1;
  const wouldChange = warnings.some(({ code }) => code === 'canonical/differs');
  if (isCheck) return wouldChange ? 1 : 0;
  const text = Buffer.concat([file.header, Buffer.from(canonical)]);
  if (toStdout || file.name === STDIN) stdout.write(text);
  else if (wouldChange) writeFile(file.name, text);
  return 0;
}

/** Write into the file itself, as Prettier, mdformat and Ruff do, so that its owner, its mode and its links stay. */
function writeFile(name: string, text: Uint8Array): void {
  try {
    writeFileSync(name, text);
  } catch (error) {
    throw new Failure(`cannot write ${name}: ${(error as Error).message}`);
  }
}

/** Run as a program. A standard stream that breaks, as on a full disk, says so after the command has returned. */
export async function start(
  program: Pick<NodeJS.Process, 'argv' | 'stdin' | 'stdout' | 'stderr' | 'exitCode'>,
): Promise<void> {
  program.stdout.on('error', ({ message }) => {
    program.stderr.write(`markanto: cannot write to standard output: ${message}\n`);
    program.exitCode = 2;
  });
  // Nothing is left to write a message to.
  program.stderr.on('error', () => {
    program.exitCode = 2;
  });
  const args = program.argv.slice(2);
  let stdin = new Uint8Array();
  if (args.includes(STDIN)) {
    try {
      // As a stream, as in ESLint: `readFileSync(0)` can miss a part of a pipe on Windows.
      stdin = await buffer(program.stdin);
    } catch (error) {
      program.stderr.write(`markanto: cannot read standard input: ${(error as Error).message}\n`);
      program.exitCode = 2;
      return;
    }
  }
  program.exitCode = main(args, stdin, program.stdout, program.stderr);
}

if (import.meta.main) await start(process);
