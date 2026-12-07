import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';

import { caseSchemaPath } from './case-schema.ts';
import { manifestPath } from './corpus.ts';

export function temporaryCorpusRoot(t: TestContext): URL {
  const directory = mkdtempSync(join(tmpdir(), 'markanto-corpus-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return pathToFileURL(directory + '/');
}

export function sampleCorpus(t: TestContext, cases: unknown[], draft: string | Buffer, group = 'sample'): URL {
  const root = temporaryCorpusRoot(t);
  const path = `test/fixtures/${group}/cases.json`;
  mkdirSync(new URL(`test/fixtures/${group}/`, root), { recursive: true });
  mkdirSync(new URL('prototype/spec-pilot/', root), { recursive: true });
  copyFileSync(new URL('../../' + caseSchemaPath, import.meta.url), new URL(caseSchemaPath, root));
  writeFileSync(new URL('prototype/spec-pilot/spec.md', root), draft);
  writeFileSync(new URL(path, root), JSON.stringify({ schemaVersion: 1, group, cases }));
  writeFileSync(new URL(manifestPath, root), JSON.stringify({
    schemaVersion: 1, files: [{ path, group, cases: cases.length }], caseCount: cases.length,
  }));
  return root;
}
