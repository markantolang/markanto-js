/**
 * Checks that the specification and the guide in `vendor/spec/` and the named character references in `data/` are what
 * the specification repository holds at the tag of the vendored version. It reads a local clone of
 * https://github.com/markantolang/spec, never the network:
 *
 *   bun scripts/check-spec-sync.ts [--checkout <dir>]   # default: ../spec
 *
 * Exit 0 = in sync · 1 = a difference · 2 = setup error.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const repo = join(import.meta.dirname, '..');
const { values: { checkout } } = parseArgs({ options: { checkout: { type: 'string', default: '../spec' } } });
const vendored = {
  'vendor/spec/spec.md': 'spec.md',
  'vendor/spec/guide.md': 'guide.md',
  'data/html-named-character-references-v0.1.0.json': 'data/html-named-character-references-v0.1.0.json',
  'data/html-named-character-references-v0.1.0.meta.json': 'data/html-named-character-references-v0.1.0.meta.json',
};

const version = /^> \*\*Version (\d+\.\d+\.\d+)\*\*/m.exec(readFileSync(join(repo, 'vendor/spec/spec.md'), 'utf8'))?.[1];
for (const [copy, original] of Object.entries(vendored)) {
  const blob = `refs/tags/v${version}:${original}`;
  const { status, stdout, stderr } = spawnSync('git', ['-C', resolve(checkout), 'cat-file', 'blob', blob],
    { maxBuffer: 64 * 1024 * 1024 });
  if (status !== 0) {
    console.error(`check-spec-sync: no ${blob} in ${checkout}: ${stderr?.toString().trim()}`);
    process.exit(2);
  }
  if (stdout.equals(readFileSync(join(repo, copy)))) continue;
  console.error(`check-spec-sync: ${copy} differs from ${original} at the tag v${version}`);
  process.exitCode = 1;
}
