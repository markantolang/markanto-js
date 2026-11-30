import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '../src/parser');
for (const path of readdirSync(root, { recursive: true })) {
  if (!path.endsWith('.ts')) continue;
  const code = readFileSync(join(root, path), 'utf8');
  assert.doesNotMatch(code, /\btext\s*\.\s*(?:lastIndexOf|indexOf|includes|search|match|matchAll)\s*\(/u,
    `${path} searches document text without a slice boundary`);
  for (const factory of ['openSource', 'createSourceAnnotationBuilder']) {
    const calls = code.match(new RegExp(`\\b${factory}\\s*\\(`, 'gu'));
    assert.equal(calls?.length ?? 0, path === 'parse.ts' ? 1 : 0, `${path} must share the parse's source and annotations`);
  }
  assert.doesNotMatch(code, /\bnew\s+(?:LineReader|LineMap|SourceAnnotationBuilder)\s*\(/u,
    `${path} builds a second source or annotation table`);
}
