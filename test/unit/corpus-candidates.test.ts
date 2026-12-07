import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadCorpus, manifestPath, readManifest } from '../helpers/corpus.ts';
import { sampleCorpus } from '../helpers/sample-corpus.ts';

const repo = new URL('../../', import.meta.url);

test('authored candidates and triage records carry section and input', () => {
  const directory = new URL('test/corpus-candidates/', repo);
  for (const name of readdirSync(directory).filter(name => name.endsWith('.json'))) {
    const file = JSON.parse(readFileSync(new URL(name, directory), 'utf8'));
    for (const candidate of name === 'triage-report.json' ? file : file.candidates) {
      assert.equal(typeof candidate.section, 'string', candidate.id);
      assert.equal(typeof candidate.input, 'string', candidate.id);
      assert.ok(!('spec' in candidate || 'source' in candidate), candidate.id);
    }
  }
});

test('triage and promotion carry the same section and input into the family', t => {
  const root = sampleCorpus(t, [], '', 'math');
  const manifest = readManifest(root);
  manifest.files[0]!.inlineCases = 0;
  writeFileSync(new URL(manifestPath, root), JSON.stringify(manifest));
  const directory = new URL('test/corpus-candidates/', root);
  mkdirSync(directory);
  // Triage writes beside its own source tree. Run it on a disposable candidate pool.
  mkdirSync(new URL('scripts/', root));
  const triage = 'scripts/triage-candidates.ts';
  copyFileSync(new URL(triage, repo), new URL(triage, root));
  for (const path of ['src/', 'data/']) cpSync(new URL(path, repo), new URL(path, root), { recursive: true });

  const areas = ['inline', 'block', 'boundary'];
  const candidates = Array.from({ length: 20 }, (_, i) => ({
    id: `cand.math.${areas[i % areas.length]}.case-${i}`, section: '1.5', input: `Text ${i}.\n`, intent: 'canonical',
  }));
  writeFileSync(new URL('math.json', directory), JSON.stringify({ family: 'math', candidates }));
  const options = { cwd: root, timeout: 30_000 };
  execFileSync(process.execPath, [fileURLToPath(new URL(triage, root))], options);
  execFileSync(process.execPath, [fileURLToPath(new URL('scripts/promote-candidates.ts', repo)), 'math'], options);

  const { fixtures } = loadCorpus(root);
  for (const { id, section, input } of candidates) {
    const promoted = fixtures.get(id.slice('cand.'.length));
    assert.ok(promoted, id);
    assert.equal(promoted.section, section);
    assert.equal(promoted.input, input);
  }
});
