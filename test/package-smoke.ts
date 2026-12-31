/**
 * The package smoke test: builds `dist/` (the build the gate needs), packs the package, installs it in a consumer
 * project, reads a document through its API and runs its commands on a file, under the Node on the PATH and under Bun.
 * A plain script, so that no probe can be skipped: every step runs, and any failure throws and exits non-zero.
 *
 *   node test/package-smoke.ts
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { tarEntries } from './helpers/tar-entries.ts';

const CHILD_TIMEOUT_MS = 2 * 60 * 1000;
const windows = process.platform === 'win32';
const bun = windows ? 'bun.exe' : 'bun';
const tar = windows ? 'tar.exe' : 'tar';

interface CommandOutput {
  readonly status: number | null;
  readonly error: Error | undefined;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * `process.env` minus the npm lifecycle / config variables an outer `npm`
 * invocation exports. Without this, running the suite from inside
 * `npm publish --dry-run` leaks `npm_config_dry_run=true` into the child
 * `npm install` here and it becomes a silent no-op.
 * npm reads the `npm_config_` prefix case-insensitively.
 */
const hermeticEnv: NodeJS.ProcessEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !/^npm_(config|lifecycle|package)_/iu.test(key)),
);

function run(command: string, args: readonly string[], cwd: string, input = ''): CommandOutput {
  const result = spawnSync(command, args,
    { cwd, input, env: hermeticEnv, encoding: 'utf8', timeout: CHILD_TIMEOUT_MS });
  return { status: result.status, error: result.error, stdout: result.stdout, stderr: result.stderr };
}

// Node requires cmd.exe to run a Windows .cmd shim. Keep the launcher and its arguments fixed,
// with relative paths, so cmd.exe never interprets text derived from a filesystem path.
function runLauncher(launcher: string, args: readonly string[], cwd: string, input = ''): CommandOutput {
  return windows
    ? run('cmd.exe', ['/d', '/c', `${launcher}.cmd`, ...args], cwd, input) : run(launcher, args, cwd, input);
}

function explain(label: string, result: CommandOutput): string {
  const error = result.error === undefined ? '' : ` (${result.error.message})`;
  return `${label}: status ${result.status}${error}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`;
}

/** The runtimes the packed package is run on: the Node on the PATH, which the gate and CI choose, and Bun. */
const runtimes = [['node', process.execPath], ['bun', bun]] as const;

const repository = resolve(import.meta.dirname, '..');
const temporary = mkdtempSync(join(tmpdir(), 'markanto-package-'));
try {
  // The package's build, the gate's one build; --ignore-scripts runs no lifecycle hook (a `prebuild`) with it.
  const build = runLauncher('npm', ['--ignore-scripts', 'run', 'build'], repository);
  assert.equal(build.status, 0, explain('build', build));

  const project = join(temporary, 'project');
  mkdirSync(project);
  const archive = 'parser.tgz';
  const packed = run(bun, ['pm', 'pack', '--filename', join(project, archive), '--ignore-scripts'], repository);
  assert.equal(packed.status, 0, explain('pack', packed));

  // A relative filename also keeps a Windows drive letter out of GNU tar's host:archive syntax.
  const listed = run(tar, ['-tzf', archive], project);
  assert.equal(listed.status, 0, explain('tar list', listed));
  const entries = tarEntries(listed.stdout);
  for (const required of [
    'package/package.json', 'package/README.md', 'package/LICENSE', 'package/CHANGELOG.md',
    'package/THIRD_PARTY_NOTICES.md', 'package/dist/index.js', 'package/dist/index.d.ts', 'package/dist/cli.js',
    'package/data/html-named-character-references-v0.1.0.json', 'package/data/unicode-18.0.0-tables.json',
  ]) {
    assert.ok(entries.includes(required), `missing ${required}`);
  }
  for (const entry of entries.map((name) => name.replace(/\/$/u, ''))) {
    assert.match(
      entry,
      /^package\/(?:package\.json|README\.md|LICENSE|CHANGELOG\.md|THIRD_PARTY_NOTICES\.md|(?:dist|data)(?:\/.+)?)$/u,
      `unexpected tar entry ${entry}`,
    );
    assert.equal(/(?:^|\/)(?:src|test|tools)(?:\/|$)/u.test(entry), false, `source/tooling leak ${entry}`);
    assert.equal(entry.endsWith('.map'), false, `source map leak ${entry}`);
    assert.equal(entry.includes('.test.'), false, `test leak ${entry}`);
  }

  writeFileSync(join(project, 'package.json'), JSON.stringify({ name: 'smoke', private: true, type: 'module' }));
  const installed = runLauncher('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--cache', 'npm-cache', archive], project);
  assert.equal(installed.status, 0, explain('install', installed));

  // A reading and a writing through the package's one entry: the tree, a range beside it, a warning, a resource limit,
  // the canonical text of the tree, the condition that a broken tree does not meet, the definition of a label, the
  // fields that hold nodes or a destination, the ranges of a destination and an attribute, and the canonical text of a
  // strict reading.
  writeFileSync(join(project, 'probe.mjs'), `
    import { definitions, format, nodeFields, parse, urlFields, validate } from '@markantolang/parser';
    const read = parse('# Title\\n\\n| a |\\n| - |\\n| b |\\n');
    if (read.status !== 'ok') throw new Error('parse ' + read.status);
    const [heading, table] = read.document.children;
    if (heading.type !== 'heading' || table.type !== 'table' || table.body.length !== 1) throw new Error('tree');
    const range = read.annotations.forNode(heading);
    if (range.start.line !== 1 || range.start.column !== 1 || range.end.column !== 8 || range.end.offset !== 7) throw new Error('range');
    const bytes = parse(new Uint8Array([0x61, 0xff]));
    if (bytes.status !== 'ok' || bytes.warnings[0]?.code !== 'encoding/ill-formed') throw new Error('warning');
    if (parse('> > a', { maxFrames: 2 }).status !== 'resource') throw new Error('resource');
    const written = format(parse('Title\\n===\\n* a').document);
    if (written.source !== '# Title\\n\\n- a\\n') throw new Error('writing ' + written.status);
    const checked = validate({ type: 'document', children: [{ type: 'paragraph', children: [] }] });
    if (checked.status !== 'invalid' || checked.problems[0].condition !== 2) throw new Error('validation ' + checked.status);
    const linked = parse('[A]\\n\\n[a]: /u').document;
    if (definitions(linked).link('A') !== linked.children[1]) throw new Error('definitions');
    if (nodeFields.table.join() !== 'head,body') throw new Error('nodeFields');
    if (urlFields.link.join() !== 'url' || urlFields.table.length !== 0) throw new Error('urlFields');
    const source = '<m video preview=a.jpg>[a](<b c>)</m>\\n';
    const { document, annotations, canonical } = parse(source, { strict: true });
    const [video] = document.children;
    const textOf = ({ start, end }) => source.slice(start.offset, end.offset);
    if (textOf(annotations.forUrl(video)) !== 'b c') throw new Error('forUrl');
    if (textOf(annotations.forAttribute(video, 'preview')) !== 'a.jpg') throw new Error('forAttribute');
    if (canonical !== source) throw new Error('canonical');
    process.exit(42);
  `);
  for (const [runtime, executable] of runtimes) {
    const api = run(executable, ['probe.mjs'], project);
    assert.equal(api.status, 42, explain(`${runtime} API`, api));
  }

  // The commands, through the launcher that the installation makes (which runs Node) and as a program of each runtime,
  // on a file whose path holds a space.
  const file = join('some notes', 'a file.md');
  mkdirSync(join(project, 'some notes'));
  const program = join('node_modules', '@markantolang', 'parser', 'dist', 'cli.js');
  const markanto = [
    ['launcher', (args: readonly string[], input?: string) =>
      runLauncher(join('node_modules', '.bin', 'markanto'), args, project, input)],
    ...runtimes.map(([runtime, executable]) =>
      [runtime, (args: readonly string[], input?: string) =>
        run(executable, [program, ...args], project, input)] as const),
  ] as const;
  for (const [name, command] of markanto) {
    writeFileSync(join(project, file), '---\ntitle: a\n---\n\n_a_\n');
    const expectRun = (args: readonly string[], status: number, stdout: string, stderr: string): void => {
      const result = command([...args, file]);
      const label = explain(`${name} ${args.join(' ')}`, result);
      assert.deepEqual([result.status, result.stdout], [status, stdout], label);
      assert.ok(stderr === '' ? result.stderr === '' : result.stderr.startsWith(stderr), label);
    };
    const written = '---\ntitle: a\n---\n\n*a*\n';
    expectRun(['check'], 0, '', '');
    expectRun(['check', '--strict'], 1, '', `${file}:5:1: warning[canonical/differs]: `);
    expectRun(['format', '--stdout'], 0, written, '');
    expectRun(['format'], 0, '', '');
    assert.equal(readFileSync(join(project, file), 'utf8'), written);
    expectRun(['check', '--strict'], 0, '', '');
    expectRun(['check', '--stdout'], 2, '', 'markanto: ');
    // More than a pipe holds at once.
    const fromInput = command(['format', '-'], '_a_\n\n'.repeat(40_000));
    assert.deepEqual([fromInput.status, fromInput.stderr], [0, ''], `${name} format -`);
    assert.equal(fromInput.stdout, '*a*\n\n'.repeat(40_000).slice(0, -1), `${name} format -`);
  }

  console.log(`package-smoke: the packed package works under ${runtimes.map(([name]) => name).join(' and ')}`);
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
