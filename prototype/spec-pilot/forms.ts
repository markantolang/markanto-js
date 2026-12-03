/**
 * The comparison of the two example forms: the draft's section 10.5.1 in the JSON form, the raw size of what stands
 * at the place of that section's table in each form, and how much of the conformance corpus the dot form states.
 * FORMS.md holds the two tables, and the test compares them with what is measured here.
 */
import { exampleFences } from './examples.ts';
import { extractDotExamples, writeDotExample } from './dot-form.ts';
import { writeJsonExample } from './json-form.ts';
import type { JsonLayout } from './json-form.ts';
import type { Fixture } from './run-examples.ts';

/** The section whose table the pilot converts, and the head of that table in the released specification. */
const SECTION = '10.5.1';
const TABLE_HEAD = '| Source | Reading | Rule |';

/**
 * The section of the draft with every example fence replaced by the fixture record of its id: the same prose around
 * the same examples, in the other form.
 */
export function sectionInJsonForm(draft: string, fixtures: ReadonlyMap<string, Fixture>): string {
  const lines = draft.split('\n');
  const examples = extractDotExamples(draft).filter((example) => example.section === SECTION);
  const first = lines.findIndex((line) => /^#{1,6} /.test(line) && line.split(' ')[1] === SECTION);
  if (first < 0 || examples.length === 0) throw new Error(`no section ${SECTION} with examples in the draft`);
  const level = lines[first]!.indexOf(' ');
  const next = lines.findIndex((line, index) => index > first && /^#{1,6} /.test(line) && line.indexOf(' ') <= level);
  const written: string[] = [];
  let lineIndex = first;
  for (const example of examples) {
    const fixture = fixtures.get(example.id);
    if (fixture === undefined) throw new Error(`no fixture ${example.id}`);
    written.push(...lines.slice(lineIndex, example.firstLine - 1), ...fenceLines(writeJsonExample(fixture, 'keys')));
    lineIndex = example.lastLine;
  }
  written.push(...lines.slice(lineIndex, next < 0 ? lines.length : next));
  return written.join('\n');
}

export interface FormSize {
  readonly what: string;
  readonly bytes: number;
  readonly lines: number;
}

/**
 * What stands at the place of the table of 10.5.1, measured as UTF-8 bytes and lines: the table of the released
 * specification, the fences of each form alone (one blank line between two), and the whole passage of the draft and
 * of its JSON counterpart, with the reading before each example. The JSON record is measured in each layout.
 */
export function measureForms(released: string, draft: string, jsonSection: string, fixtures: ReadonlyMap<string, Fixture>): FormSize[] {
  const releasedLines = released.split('\n');
  const tableStart = releasedLines.indexOf(TABLE_HEAD);
  const tableEnd = releasedLines.indexOf('', tableStart);
  if (tableStart < 0) throw new Error('the released specification holds no Source / Reading / Rule table');
  // The paragraphs around the table stand unchanged around what replaces it.
  const before = releasedLines[tableStart - 2]!;
  const after = releasedLines[tableEnd + 1]!;
  const passage = (text: string): string[] => {
    const lines = text.split('\n');
    const from = lines.indexOf(before);
    const to = lines.indexOf(after);
    if (from < 0 || to < from) throw new Error(`the paragraphs around the table of ${SECTION} are not in the text`);
    return lines.slice(from + 2, to - 1);
  };
  const records = extractDotExamples(draft)
    .filter((example) => example.section === SECTION)
    .map((example) => fixtures.get(example.id) ?? missingFixture(example.id));
  const withoutTree = records.map((record) => Object.fromEntries(Object.entries(record).filter(([key]) => key !== 'semanticAst')));
  const draftLines = draft.split('\n');
  const dotFences = exampleFences(draft)
    .filter((fence) => fence.section === SECTION)
    .map((fence) => draftLines.slice(fence.firstLine - 1, fence.lastLine));
  const jsonFences = (layout: JsonLayout, written: readonly object[]): string[] => separated(written.map((record) => fenceLines(writeJsonExample(record, layout))));
  return [
    size('0.3.2: the table', releasedLines.slice(tableStart, tableEnd)),
    size('dot form: the fences alone', separated(dotFences)),
    size('dot form: the passage of the draft, a reading before each fence', passage(draft)),
    size('JSON form: the fences alone, a key on each line', jsonFences('keys', records)),
    size('JSON form: the passage of the counterpart, a reading before each fence', passage(jsonSection)),
    size('JSON form: the fences alone, the record on one line', jsonFences('line', records)),
    size('JSON form: the fences alone, the record pretty-printed', jsonFences('pretty', records)),
    size('JSON form: the fences alone, a key on each line, without `semanticAst`', jsonFences('keys', withoutTree)),
  ];
}

/** The sizes as the table FORMS.md holds. */
export function sizeTable(sizes: readonly FormSize[]): string {
  const rows = sizes.map(({ what, bytes, lines }) => `| ${what} | ${bytes.toLocaleString('en-US')} | ${lines.toLocaleString('en-US')} |`);
  return ['| At the place of the table | Bytes | Lines |', '| --- | ---: | ---: |', ...rows].join('\n');
}

/**
 * How many cases of the conformance corpus the dot form states as it is built, and why it cannot state the others,
 * as the table FORMS.md holds. The JSON form states every case: the corpus is written in it.
 */
export function dotFormReach(fixtures: ReadonlyMap<string, Fixture>): string {
  const reasons = new Map<string, number>();
  let stated = 0;
  let unseen = 0;
  for (const fixture of fixtures.values()) {
    const written = writeDotExample(fixture);
    if ('reason' in written) {
      reasons.set(written.reason, (reasons.get(written.reason) ?? 0) + 1);
      continue;
    }
    stated += 1;
    // A tab, a space before a line end, a BOM, or an empty last line: the bytes stand, and the raw text does not show them.
    if (/\t| \n|\uFEFF|\n\n`+\n$|\n\n\.\n/.test(written.fence)) unseen += 1;
  }
  const rows = [
    `| the dot form states | ${stated} |`,
    `| of these, with bytes the raw text does not show: a tab, a space before a line end, a BOM, an empty last line | ${unseen} |`,
    ...[...reasons].map(([reason, cases]) => `| it cannot state: ${reason} | ${cases} |`),
  ];
  return [`| Of the ${fixtures.size} cases of the conformance corpus | Cases |`, '| --- | ---: |', ...rows].join('\n');
}

function size(what: string, lines: readonly string[]): FormSize {
  return { what, bytes: new TextEncoder().encode(lines.map((line) => `${line}\n`).join('')).length, lines: lines.length };
}

function separated(blocks: readonly (readonly string[])[]): string[] {
  return blocks.flatMap((block, index) => (index === 0 ? block : ['', ...block]));
}

function fenceLines(fence: string): string[] {
  return fence.slice(0, -1).split('\n');
}

function missingFixture(id: string): never {
  throw new Error(`no fixture ${id}`);
}
