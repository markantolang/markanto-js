/**
 * Writes section-10.5.1.json-form.md, the draft's section 10.5.1 with its examples in the JSON form, and prints
 * the two tables FORMS.md holds: the sizes, and how much of the corpus the dot form states. The test compares all
 * three with what this script produces and writes nothing.
 *
 *   bun prototype/spec-pilot/write-forms.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';

import { dotFormReach, measureForms, sectionInJsonForm, sizeTable } from './forms.ts';
import { loadFixtures } from './run-examples.ts';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const fixtures = loadFixtures();
const draft = read('spec.md');
const jsonSection = sectionInJsonForm(draft, fixtures);
writeFileSync(new URL('section-10.5.1.json-form.md', import.meta.url), jsonSection);
console.log(sizeTable(measureForms(read('../../vendor/spec/0.3.2/spec.md'), draft, jsonSection, fixtures)));
console.log(`\n${dotFormReach(fixtures)}`);
