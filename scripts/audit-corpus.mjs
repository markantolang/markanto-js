import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { loadCorpus } from '../test/helpers/corpus.ts';

const root = new URL('../', import.meta.url);
const specText = await readFile(new URL('vendor/spec/0.3.2/spec.md', root), 'utf8');
const { fixtures } = loadCorpus();

const headings = new Map();
for (const [index, line] of specText.split('\n').entries()) {
  // `## 7. Parser …` names section 7, `### 7.1 Line breaks` section 7.1
  const match = /^(?:#{2,6})\s+(\d+(?:\.\d+)*(?:[a-z])?)\.?\s+(.+)$/.exec(line);
  if (match) headings.set(match[1], { title: match[2], line: index + 1 });
}

const counts = new Map();
for (const item of fixtures.values()) {
  const sections = item.section.split(',').map((section) => section.trim());
  for (const section of sections) {
    assert.equal(headings.has(section), true, `${item.id}: unknown spec section ${section}`);
    counts.set(section, (counts.get(section) ?? 0) + 1);
  }
}

console.log(`Corpus coverage: ${fixtures.size} cases; ${counts.size}/${headings.size} numbered sections have direct case references.`);
console.log('');
for (const [section, meta] of headings) {
  const count = counts.get(section) ?? 0;
  if (count > 0) console.log(`${section.padEnd(8)} ${String(count).padStart(3)}  ${meta.title}`);
}
