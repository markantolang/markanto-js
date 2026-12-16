import assert from 'node:assert/strict';

import { parse } from '../src/index.ts';
import { loadCorpus } from '../test/helpers/corpus.ts';
import { sectionNumbers, specificationHeadings } from '../test/helpers/spec-sections.ts';

export function auditCorpus(root, expectedForms) {
  const { draft, fixtures } = loadCorpus(root, expectedForms);
  const parsed = parse(draft, { strict: true });
  assert.equal(parsed.status, 'ok', JSON.stringify(parsed.diagnostics));
  const headings = new Map();
  for (const { section, title } of specificationHeadings(draft, parsed)) {
    if (section) headings.set(section, title);
  }

  const counts = new Map();
  for (const item of fixtures.values()) {
    for (const section of sectionNumbers(item.section)) {
      assert.ok(headings.has(section), `${item.id}: unknown spec section ${section}`);
      counts.set(section, (counts.get(section) ?? 0) + 1);
    }
  }

  const lines = [`Corpus coverage: ${fixtures.size} cases; ${counts.size}/${headings.size} numbered sections have direct case references.`, ''];
  for (const [section, title] of headings) {
    const count = counts.get(section);
    if (count) lines.push(`${section.padEnd(8)} ${String(count).padStart(3)}  ${title}`);
  }
  return lines.join('\n');
}

if (import.meta.main) console.log(auditCorpus());
