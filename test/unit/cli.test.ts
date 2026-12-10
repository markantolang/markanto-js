import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import type { Container, DocumentBlock } from '../../src/ast.ts';
import { runAdopt, runCheck, runFormat } from '../../src/cli.ts';
import type { Diagnostic } from '../../src/diagnostics.ts';
import { adoptDocument, checkCanonical, parse } from '../../src/index.ts';
import { checkAdoptedSpelling, compareCanonical } from '../../src/parser/canonical.ts';
import { LineCursor } from '../../src/source/lines.ts';
import { paragraphText, withWritingFaults } from '../helpers/writer-seam.ts';

const cli = fileURLToPath(new URL('../../src/cli.ts', import.meta.url));

function runOnFile(t: TestContext, bytes: Buffer, command: readonly string[], ...flags: string[]) {
  const directory = mkdtempSync(join(tmpdir(), 'markanto-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, 'input.md');
  writeFileSync(file, bytes);
  const result = spawnSync(process.execPath, [...command, file, ...flags], { encoding: 'utf8', timeout: 30_000 });
  assert.ifError(result.error);
  assert.deepEqual(readFileSync(file), bytes);
  return { file, ...result };
}

for (const [command, flags, bytes, offset, position] of [
  ['check', [], [0x61, 0xff, 0x62, 0x0a], 1, '1:2'],
  ['check', ['--strict'], [...Buffer.from('x\r\n😀\ufffd'), 0xed, 0xa0, 0x80], 10, '2:3'],
  ['format', [], [0x61, 0xff, 0x62, 0x0a], 1, '1:2'],
  ['format', ['--stdout'], [0xc3, 0xa9, 0xe2, 0x82], 2, '1:2'],
  ['adopt', [], [0xef, 0xbb, 0xbf, 0xf0, 0x9f, 0x28], 3, '1:1'],
] as const) {
  test(`${[command, ...flags].join(' ')} reports the first malformed UTF-8 sequence and preserves the file`, t => {
    const result = runOnFile(t, Buffer.from(bytes), [cli, command], ...flags);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, `${result.file}: ${position}: error[syntax]: invalid UTF-8 at byte offset ${offset}\n`);
  });
}

for (const name of ['import', 'migrate']) {
  test(`${name} reports malformed UTF-8 before writing any output`, t => {
    const script = fileURLToPath(new URL(`../../scripts/${name}.ts`, import.meta.url));
    const text = 'Café \ufffd.\n';
    const valid = runOnFile(t, Buffer.from(text), [script]);
    assert.equal(valid.status, 0);
    assert.equal(valid.stdout, text);
    assert.equal(valid.stderr, '');

    const bytes = Buffer.concat([Buffer.from('first\r\n😀'), Buffer.from([0xff])]);
    const result = runOnFile(t, bytes, [script]);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, `${result.file}: 2:2: error[syntax]: invalid UTF-8 at byte offset 11\n`);
  });
}

test('the CLI preserves a BOM, CRLF and lone CR for the parser', t => {
  const bytes = Buffer.from('\ufeffText\ufffd.\r\n');
  assert.equal(runOnFile(t, bytes, [cli, 'check']).status, 0);
  const strict = runOnFile(t, bytes, [cli, 'check'], '--strict');
  assert.equal(strict.status, 1);
  assert.match(strict.stderr, /error\[noncanonical\]: input has a UTF-8 BOM/u);
  assert.match(strict.stderr, /error\[noncanonical\]: input uses CRLF line endings/u);

  const loneCR = runOnFile(t, Buffer.from('x\ry\n'), [cli, 'check']);
  assert.equal(loneCR.status, 1);
  assert.match(loneCR.stderr, /1:2: error\[syntax\]: lone CR/u);
});

test('check accepts a clean document', () => {
  assert.deepEqual(runCheck('# Title\n'), { output: '', exitCode: 0 });
});

test('format canonicalises while --check reports a would-be change', () => {
  const source = '##  Title\n';
  const formatted = runFormat(source);
  assert.equal(formatted.exitCode, 0);
  assert.equal(formatted.newContent, '## Title\n');
  const checked = runFormat(source, { check: true });
  assert.equal(checked.exitCode, 1);
  assert.match(checked.output, /error\[noncanonical\]/u);
  assert.equal(checked.newContent, undefined);
});

test('format reads a canonical file once and reads a rewritten one back', () => {
  // Each reading of a source opens its own physical line table.
  const advance = LineCursor.prototype.advance;
  const tables = new Set<unknown>();
  LineCursor.prototype.advance = function (this: LineCursor, ...args: Parameters<LineCursor['advance']>) {
    tables.add((this as unknown as { lines: unknown }).lines);
    return advance.apply(this, args);
  };
  const readings = (source: string): { newContent: string | undefined; readings: number } => {
    tables.clear();
    return { newContent: runFormat(source).newContent, readings: tables.size };
  };
  try {
    assert.deepEqual(readings('# Title\n\nText *a*.\n'), { newContent: '# Title\n\nText *a*.\n', readings: 1 });
    assert.deepEqual(readings('# Title\n\nText _a_.\n'), { newContent: '# Title\n\nText *a*.\n', readings: 2 });
  } finally {
    LineCursor.prototype.advance = advance;
  }
});

test('format keeps the advisories of the validator, with one reading or two', () => {
  // Only the validator resolves anchors; sparing the second reading must not spare it.
  for (const source of ['[x](#missing)\n', '[_x_](#missing)\n']) {
    const formatted = runFormat(source);
    assert.equal(formatted.exitCode, 0);
    assert.equal(formatted.output, 'warning[advisory]: link to unresolved document anchor #missing');
  }
});

test('a wide paragraph before the fault does not stop the CLI from reporting it', { timeout: 120_000 }, () => {
  // 139,999 inline nodes in one paragraph, and attributes that spell an error block after it.
  const wide = Array.from({ length: 70_000 }, () => '`c`').join(' ');
  const source = `# \n\n${wide}\n\n<m data-type=errorBlock>x</m>\n`;
  for (const result of [runCheck(source), runFormat(source)]) {
    assert.equal(result.exitCode, 1);
    assert.equal(result.output, '1:1: error[syntax]: empty heading');
  }
});

test('format and adopt report a document without a canonical spelling where its fault starts', () => {
  // No fence carries this code language. `check --strict`, `format` and `adopt` use one source-backed check.
  const fence = '~~~x`y\n~~~\n';
  for (const run of [(source: string) => runCheck(source, { strict: true }), runFormat, runAdopt,
    (source: string) => runFormat(source, { check: true }), (source: string) => runAdopt(source, { check: true })]) {
    assert.deepEqual(run('p\n\n' + fence), { output: '3:1: error[semantic]: invalid code language', exitCode: 1 });
    assert.deepEqual(run('p\n\n' + fence + '\n' + fence), { exitCode: 1,
      output: '3:1: error[semantic]: invalid code language\n6:1: error[semantic]: invalid code language' });
  }
});

test('adopt reports a failure that the added IDs bring at the document', () => {
  // The seam refuses a paragraph `q` only when it has an ID: the source has its spelling, and the adopted copy has
  // none. No rule gives an error, so the error of the failed spelling stands, and it names no block.
  const withId = (block: DocumentBlock) => paragraphText(block) === 'q' && 'id' in block ? 'refused' as const : undefined;
  // IDs go to the blocks of a container too, and to no block of a list.
  for (const source of ['p\n\nq\n', 'p\n\n:::\na\n\nq\n:::\n', '- q\n\n\nq\n']) {
    let ids = 0;
    const adopt = (check: boolean) => withWritingFaults(withId, () => runAdopt(source, { check, createId: () => `id${ids += 1}` }));
    for (const check of [false, true]) {
      assert.deepEqual(adopt(check), { output: '1:1: error[semantic]: cannot format document', exitCode: 1 }, source);
    }
    assert.equal(withWritingFaults(withId, () => runFormat(source)).exitCode, 0, source);
  }
});

test('an error of a rule for the adopted copy starts where its block stands in the source', () => {
  // The copy has no positions of its own, and its blocks stand where the blocks of the parsed tree stand. No rule
  // is known to refuse a block for an ID alone, so the code block of the copy gets a language without a spelling.
  const source = 'p\n\n:::\na\n\n~~~x\nb\n~~~\n:::\n';
  const parsed = parse(source);
  assert.equal(parsed.status, 'ok');
  let ids = 0;
  const adopted = adoptDocument(parsed.document, () => `id${ids += 1}`);
  assert.equal(adopted.addedIds, 4);
  const code = (adopted.document.children[1] as Container).children[1];
  assert.ok(code?.type === 'codeBlock');
  code.lang = 'x`y';
  const checked = checkAdoptedSpelling(adopted.document, parsed.document, parsed.annotations);
  assert.deepEqual(checked.diagnostics.map(({ message, range }) => `${range?.start.line}:${range?.start.column} ${message}`),
    ['6:1 invalid code language']);
});

/** A call of a method of the host: the value it is called on, and its arguments. */
type HostCall = (receiver: unknown, args: readonly unknown[]) => boolean;

/** While `run` executes, the host refuses once: the first call of `prototype[name]` that `refuses` accepts throws. */
function refusingOnce<Result>(prototype: object, name: string, refuses: HostCall, run: () => Result): Result {
  const methods = prototype as Record<string, (...args: unknown[]) => unknown>;
  const method = methods[name]!;
  let refused = false;
  methods[name] = function (this: unknown, ...args: unknown[]): unknown {
    if (!refused && refuses(this, args)) {
      refused = true;
      throw new RangeError('the host refuses this step');
    }
    return method.apply(this, args);
  };
  try {
    return run();
  } finally {
    methods[name] = method;
  }
}

const REFUSED = { output: 'error[resource]: the host refuses this step', exitCode: 1 };

test('a host that refuses during the byte comparison gives a resource result', () => {
  // `p` has no final newline, and only the byte comparison says so. The host refuses to keep that diagnostic.
  const keepsVerdict: HostCall = (_, [entry]) => (entry as Diagnostic | undefined)?.category === 'noncanonical';
  assert.equal(checkCanonical('p').status, 'noncanonical');
  assert.equal(refusingOnce(Array.prototype, 'push', keepsVerdict, () => checkCanonical('p')).status, 'resource');
  assert.deepEqual(refusingOnce(Array.prototype, 'push', keepsVerdict, () => runFormat('p', { check: true })), REFUSED);
  // A caller without a report of the transport has the source read for it, and the host refuses that reading.
  const readsTransport: HostCall = (_, [needle]) => needle === '\r';
  assert.equal(refusingOnce(String.prototype, 'indexOf', readsTransport, () => compareCanonical('p', 'p\n')).status, 'resource');
});

test('a host that refuses while a command joins its diagnostic lines gives a resource result', () => {
  // Each command prints the advisory of this source, and the host refuses to join the lines of its output.
  const source = '[^unused]: note\n';
  const joinsLines: HostCall = (lines, [separator]) =>
    separator === '\n' && Array.isArray(lines) && String(lines[0]).includes('warning[advisory]');
  for (const run of [runCheck, runFormat, runAdopt]) {
    assert.match(run(source).output, /warning\[advisory\]/u, run.name);
    assert.deepEqual(refusingOnce(Array.prototype, 'join', joinsLines, () => run(source)), REFUSED, run.name);
  }
});

test('a host that refuses while adoption copies the tree gives a resource result', () => {
  const copiesBlocks: HostCall = (blocks, args) =>
    args.length === 0 && Array.isArray(blocks) && (blocks[0] as DocumentBlock | undefined)?.type === 'paragraph';
  assert.deepEqual(refusingOnce(Array.prototype, 'slice', copiesBlocks, () => runAdopt('p\n')), REFUSED);
  // Only adoption copies the blocks: `format` meets no such refusal.
  assert.equal(refusingOnce(Array.prototype, 'slice', copiesBlocks, () => runFormat('p\n')).exitCode, 0);
  // An error of the caller's ID generator stays an error of the adoption.
  const createId = (): never => { throw new Error('no ID is left'); };
  assert.deepEqual(runAdopt('p\n', { createId }), { output: 'error[semantic]: no ID is left', exitCode: 1 });
});

test('invalid input reports a shared line-and-column diagnostic', () => {
  const checked = runCheck('# \n');
  assert.equal(checked.exitCode, 1);
  assert.match(checked.output, /^1:1: error\[syntax\]: empty heading$/u);
  assert.equal(runFormat('# \n').newContent, undefined);
});

test('warning-only input is visible and exits successfully', () => {
  const checked = runCheck('[^unused]: note\n');
  assert.equal(checked.exitCode, 0);
  assert.match(checked.output, /warning\[advisory\]/u);
});

test('adopt fills eligible IDs and --check never returns new content', () => {
  const ids = ['heading-id'];
  const adopted = runAdopt('# Title\n', { createId: () => ids.shift() ?? 'fallback' });
  assert.equal(adopted.exitCode, 0);
  assert.equal(adopted.newContent, '# Title {#heading-id}\n');
  const checked = runAdopt('# Title\n', { check: true, createId: () => 'heading-id' });
  assert.equal(checked.exitCode, 1);
  assert.match(checked.output, /adopt would modify/u);
  assert.equal(checked.newContent, undefined);
});

test('--check and --stdout are rejected before mutation', () => {
  assert.equal(runFormat('# Title\n', { check: true, stdout: true }).exitCode, 1);
  assert.equal(runAdopt('# Title\n', { check: true, stdout: true }).exitCode, 1);
});
