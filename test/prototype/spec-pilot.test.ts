import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { format, parse } from '../../src/index.ts';
import { extractDotExamples, writeDotExample } from '../../prototype/spec-pilot/dot-form.ts';
import { EXAMPLE_INFO_TOKEN, exampleFences } from '../../prototype/spec-pilot/examples.ts';
import type { SpecExample } from '../../prototype/spec-pilot/examples.ts';
import { dotFormReach, measureForms, sectionInJsonForm, sizeTable } from '../../prototype/spec-pilot/forms.ts';
import { extractJsonExamples } from '../../prototype/spec-pilot/json-form.ts';
import { describeFailure, loadFixtures, runExample, runExamples } from '../../prototype/spec-pilot/run-examples.ts';

// The pilot of the specification's revision (prototype/spec-pilot/): a draft of the 0.3.2 specification with one
// precedence table and with the 18 rows of 10.5.1's table as executable examples, in the dot form in the draft and in
// the JSON form in a counterpart of that section. The test lives here because the gate runs test files only below
// test/; everything it tests is in the prototype's directory.

const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const released = read('vendor/spec/0.3.2/spec.md');
const draft = read('prototype/spec-pilot/spec.md');
const jsonSection = read('prototype/spec-pilot/section-10.5.1.json-form.md');
const comparison = read('prototype/spec-pilot/FORMS.md');
const fixtures = loadFixtures();

const forms = [
  { form: 'dot', name: 'prototype/spec-pilot/spec.md', text: draft, extract: extractDotExamples },
  { form: 'JSON', name: 'prototype/spec-pilot/section-10.5.1.json-form.md', text: jsonSection, extract: extractJsonExamples },
];

// The rows of the released table, cut as the table is written: no cell of it holds a ` | `.
const releasedLines = released.split('\n');
const tableStart = releasedLines.indexOf('| Source | Reading | Rule |');
const tableRows = releasedLines.slice(tableStart + 2, releasedLines.indexOf('', tableStart)).map((row) => row.slice(2, -2).split(' | '));

for (const { form, name, text, extract } of forms) {
  // What the dogfood test requires of every vendored specification.
  test(`${name} is written in canonical Markanto (strict-valid, byte-stable)`, () => {
    assert.equal(parse(text, { strict: true }).status, 'ok');
    const parsed = parse(text);
    assert.equal(parsed.status, 'ok');
    if (parsed.status !== 'ok') return;
    const formatted = format(parsed.document);
    assert.equal(formatted.status, 'ok');
    if (formatted.status === 'ok') assert.equal(formatted.source, text);
  });

  // The extractor finds fences by lines and the parser by its grammar: both must see the same example blocks.
  test(`${name}: the line scan finds the example blocks the parser reads`, () => {
    const parsed = parse(text);
    assert.equal(parsed.status, 'ok');
    if (parsed.status !== 'ok') return;
    const blocks = parsed.document.children.filter((block) => block.type === 'codeBlock' && block.lang === EXAMPLE_INFO_TOKEN);
    assert.deepEqual(exampleFences(text).map((fence) => fence.body.join('\n')), blocks.map((block) => 'value' in block && block.value));
  });

  test(`${form} form: the examples are the 18 rows of the table of 10.5.1, each with the fixture of its id`, () => {
    const examples = extract(text);
    assert.equal(tableRows.length, 18);
    assert.deepEqual(examples.map((example) => example.section), tableRows.map(() => '10.5.1'));
    assert.deepEqual(examples.map((example) => example.source), tableRows.map(([source]) => `${codeSpanValue(source!)}\n`));
    assert.deepEqual(examples.map((example) => fixtures.get(example.id)?.source), examples.map((example) => example.source));
    // Ten rows are canonical, five are read by normal mode only, three are errors.
    const strictValid = examples.filter((example) => example.expect.strict.valid).length;
    const normalValid = examples.filter((example) => example.expect.normal.valid).length;
    assert.deepEqual([strictValid, normalValid - strictValid, examples.length - normalValid], [10, 5, 3]);
  });

  for (const example of extract(text)) {
    test(`${form} form: ${example.id} holds in normal and strict mode`, () => {
      assert.deepEqual(runExample(example, fixtures.get(example.id)).map(describeFailure), []);
    });
  }
}

test('both forms hold the same examples in the same order', () => {
  const stated = ({ id, section, source, expect }: SpecExample): unknown => ({ id, section, source, expect });
  assert.deepEqual(extractJsonExamples(jsonSection).map(stated), extractDotExamples(draft).map(stated));
});

test('the draft keeps the reading of each row of the table, with its rule', () => {
  const rules: Record<string, string> = {
    '1': 'rule 1', '3, 4': 'rules 3 and 4', '4': 'rule 4', '5': 'rule 5', '5, 2': 'rules 5 and 2', '6': 'rule 6', wrapper: "a wrapper's content",
  };
  const draftLines = draft.split('\n');
  const readings = extractDotExamples(draft).map((example) => draftLines[example.firstLine - 3]);
  assert.deepEqual(readings, tableRows.map(([, reading, rule]) => `${reading![0]!.toUpperCase()}${reading!.slice(1)} (${rules[rule!]}):`));
});

// The precedence table is a lookup: what it and the sections around it point to has to exist.

test('the precedence table names sections of the draft, and 10.4 and 15.1 point back to it', () => {
  const draftLines = draft.split('\n');
  const headings = new Map<string, number>();
  for (const [index, line] of draftLines.entries()) {
    const number = /^#{2,6} (\d+(?:\.\d+)*[a-z]?)\.?\s/.exec(line)?.[1];
    if (number !== undefined) headings.set(number, index);
  }
  const start = headings.get('7.3.1');
  assert.ok(start !== undefined, 'the draft holds section 7.3.1');
  const rows = draftLines.slice(start, headings.get('7.4')).filter((line) => line.startsWith('| ')).slice(2);
  assert.ok(rows.length >= 10, 'the table has its rows');
  for (const row of rows) {
    const cells = row.slice(2, -2).split(' | ');
    assert.equal(cells.length, 4, row);
    const named = cells[3]!.match(/\d+(?:\.\d+)+/g) ?? [];
    // A row either names its section or states the order of two steps of 7.3.
    assert.ok(named.length > 0 || /^steps? \d/.test(cells[3]!), `the row names no rule: ${row}`);
    for (const section of named) assert.ok(headings.has(section), `the table names ${section}, which is no section`);
  }
  for (const section of ['10.4', '15.1']) {
    const from = headings.get(section)!;
    const to = draftLines.findIndex((line, index) => index > from && /^#{2,6} /.test(line));
    assert.ok(draftLines.slice(from, to).join('\n').includes('7.3.1'), `${section} points to 7.3.1`);
  }
});

// A change by hand of one example's expectation fails that example, and the report says where and what.

test('dot form: an outcome changed by hand fails its example with id, section, lines, mode, expected and actual', () => {
  const example = dotExample('inline.label.code-close');
  const changed = changeLine(draft, example, 'canonical', 'syntax error');
  const failures = runExamples(extractDotExamples(changed), fixtures);
  assert.deepEqual([...new Set(failures.map((failure) => failure.example.id))], ['inline.label.code-close']);
  const lines = `lines ${example.firstLine}-${example.lastLine}`;
  assert.deepEqual(draft.split('\n').slice(example.firstLine - 1, example.lastLine), [
    '```markanto-example', 'inline.label.code-close', '[a `]` b](u)', '.', 'canonical', '```',
  ]);
  assert.deepEqual(failures.map(describeFailure), [
    `inline.label.code-close (section 10.5.1, ${lines}), normal mode: expectation, against the fixture
  example  {"valid":false,"diagnostics":[{"category":"syntax","severity":"error"}]}
  fixture  {"valid":true,"canonical":"[a \`]\` b](u)\\n"}`,
    `inline.label.code-close (section 10.5.1, ${lines}), strict mode: expectation, against the fixture
  example  {"valid":false,"diagnostics":[{"category":"syntax","severity":"error"}]}
  fixture  {"valid":true,"canonical":"[a \`]\` b](u)\\n"}`,
    `inline.label.code-close (section 10.5.1, ${lines}), normal mode: validity, against the parser
  expected false
  actual   true`,
    `inline.label.code-close (section 10.5.1, ${lines}), normal mode: diagnostics, against the parser
  expected [{"category":"syntax","severity":"error"}]
  actual   []`,
    `inline.label.code-close (section 10.5.1, ${lines}), strict mode: validity, against the parser
  expected false
  actual   true`,
    `inline.label.code-close (section 10.5.1, ${lines}), strict mode: diagnostics, against the parser
  expected [{"category":"syntax","severity":"error"}]
  actual   []`,
  ]);
});

test('dot form: written bytes changed by hand fail against the parser and against the fixture', () => {
  const example = dotExample('inline.label.wrapper-hides-close');
  const changed = changeLine(draft, example, '[a *b\\] c* d](u)', '[a *b] c* d](u)');
  const failures = runExamples(extractDotExamples(changed), fixtures);
  assert.deepEqual(failures.map(({ example: failed, mode, check, against, expected, actual }) => ({ id: failed.id, mode, check, against, expected, actual })), [
    {
      id: 'inline.label.wrapper-hides-close', mode: 'normal', check: 'expectation', against: 'fixture',
      expected: '{"valid":true,"canonical":"[a *b] c* d](u)\\n"}', actual: '{"valid":true,"canonical":"[a *b\\\\] c* d](u)\\n"}',
    },
    {
      id: 'inline.label.wrapper-hides-close', mode: 'normal', check: 'canonical bytes', against: 'parser',
      expected: '"[a *b] c* d](u)\\n"', actual: '"[a *b\\\\] c* d](u)\\n"',
    },
  ]);
});

test('dot form: a source changed by hand is reported against the fixture, which is not taken for right', () => {
  const example = dotExample('inline.label.plain-bracket-pair');
  const changed = changeLine(draft, example, '[a [b] c](u)', '[a [b] d](u)');
  const failures = runExamples(extractDotExamples(changed), fixtures);
  assert.equal(describeFailure(failures[0]!), `inline.label.plain-bracket-pair (section 10.5.1, lines ${example.firstLine}-${example.lastLine}), both modes: source, against the fixture
  example  "[a [b] d](u)\\n"
  fixture  "[a [b] c](u)\\n"`);
  // The changed source is canonical too, so the parser agrees with the example; only its tree is another.
  assert.deepEqual(failures.filter((failure) => failure.against === 'parser').map((failure) => failure.check), [
    'semantic AST of the source', 'semantic AST of the canonical bytes', 'semantic AST of the source', 'semantic AST of the canonical bytes',
  ]);
});

test('JSON form: a diagnostic changed by hand fails its example with id, section, lines, mode, expected and actual', () => {
  const example = jsonExample('inline.label.wrapper-crossing');
  const changed = changeLine(jsonSection, example,
    '    "strict": {"valid":false,"diagnostics":[{"category":"syntax","severity":"error"}]}',
    '    "strict": {"valid":false,"diagnostics":[{"category":"semantic","severity":"error"}]}');
  const failures = runExamples(extractJsonExamples(changed), fixtures);
  const place = `inline.label.wrapper-crossing (section 10.5.1, lines ${example.firstLine}-${example.lastLine}), strict mode`;
  assert.deepEqual(failures.map(describeFailure), [
    `${place}: expectation, against the fixture
  example  {"valid":false,"diagnostics":[{"category":"semantic","severity":"error"}]}
  fixture  {"valid":false,"diagnostics":[{"category":"syntax","severity":"error"}]}`,
    `${place}: diagnostics, against the parser
  expected [{"category":"semantic","severity":"error"}]
  actual   [{"category":"syntax","severity":"error"}]`,
  ]);
});

test('JSON form: canonical bytes and a tree changed by hand fail their example', () => {
  const example = jsonExample('inline.label.bare-url-stop');
  const lines = jsonSection.split('\n').slice(example.firstLine, example.lastLine - 1);
  const tree = lines.find((line) => line.startsWith('  "semanticAst": '))!;
  const withBytes = changeLine(jsonSection, example,
    '    "normal": {"valid":true,"canonical":"[see <https://x.org/a>]\\n"},',
    '    "normal": {"valid":true,"canonical":"[see https://x.org/a]\\n"},');
  const changed = changeLine(withBytes, example, tree, tree.replace('"kind":"url"', '"kind":"email"'));
  const failures = runExamples(extractJsonExamples(changed), fixtures);
  assert.deepEqual(failures.map(({ example: failed, mode, check, against }) => `${failed.id}, ${mode}: ${check}, against the ${against}`), [
    'inline.label.bare-url-stop, normal: expectation, against the fixture',
    'inline.label.bare-url-stop, both: semantic AST, against the fixture',
    'inline.label.bare-url-stop, normal: canonical bytes, against the parser',
  ]);
});

test('an example without a fixture of its id fails', () => {
  const example = dotExample('inline.label.code-close');
  const failures = runExamples(extractDotExamples(changeLine(draft, example, 'inline.label.code-close', 'inline.label.no-such-case')), fixtures);
  assert.deepEqual(failures.map(({ example: failed, check, against }) => [failed.id, check, against]), [['inline.label.no-such-case', 'fixture of this id', 'fixture']]);
});

// A malformed example stops the extraction with its place; nothing is guessed.

const dotFence = (...body: string[]): string => ['#### 10.5.1 Direct link and image domain', '', '```markanto-example', ...body, '```', ''].join('\n');

test('dot form: a malformed example stops with its section and lines', () => {
  const malformedBodies: [body: string[], message: string][] = [
    [['an id', 'a', '.', 'canonical'], 'the first line is the example id, one word'],
    [['id', 'a', 'canonical'], 'one line with `.` separates source and outcome, found 0'],
    [['id', 'a', '.', '.', 'canonical'], 'one line with `.` separates source and outcome, found 2'],
    [['id', '.', 'canonical'], 'no source line before the `.`'],
    [['id', 'a', '.'], 'no outcome line after the `.`'],
    [['id', 'a', '.', 'valid'], 'unknown outcome `valid`'],
    [['id', 'a', '.', 'syntax warning'], 'unknown outcome `syntax warning`'],
    [['id', 'a', '.', 'canonical', 'a'], 'only `normal mode only, written:` is followed by lines'],
    [['id', 'a', '.', 'normal mode only, written:'], 'no written line after `normal mode only, written:`'],
  ];
  for (const [body, message] of malformedBodies) {
    // The fence opens on line 3 of the text `dotFence` writes and closes after its body.
    assert.throws(() => extractDotExamples(dotFence(...body)), { message: `example in section 10.5.1, lines 3-${body.length + 4}: ${message}` });
  }
});

test('dot form: a source of several lines is read with one LF after each', () => {
  const [example] = extractDotExamples(dotFence('id', 'a', '', 'b', '.', 'normal mode only, written:', 'a', '', 'b'));
  assert.equal(example?.source, 'a\n\nb\n');
  assert.deepEqual(example?.expect.normal, { valid: true, canonical: 'a\n\nb\n' });
  assert.deepEqual(example?.expect.strict, { valid: false, diagnostics: [{ category: 'noncanonical', severity: 'error' }] });
});

test('JSON form: a malformed record stops with its section and lines', () => {
  const record = { id: 'id', spec: '10.5.1', source: 'a\n', expect: { normal: { valid: true, canonical: 'a\n' }, strict: { valid: true, canonical: 'a\n' } } };
  const fenced = (value: unknown): string => dotFence(typeof value === 'string' ? value : JSON.stringify(value));
  const place = 'example in section 10.5.1, lines 3-5: ';
  assert.equal(extractJsonExamples(fenced(record)).length, 1);
  assert.throws(() => extractJsonExamples(fenced('{"id":')), (error: Error) => error.message.startsWith(`${place}the body is not JSON: `));
  assert.throws(() => extractJsonExamples(fenced([])), { message: `${place}the body is not a JSON object` });
  assert.throws(() => extractJsonExamples(fenced({ ...record, mode: 'normal' })), { message: `${place}unknown keys: mode` });
  assert.throws(() => extractJsonExamples(fenced({ ...record, spec: '10.5' })), { message: `${place}\`spec\` names the section the example stands in, found "10.5"` });
  assert.throws(() => extractJsonExamples(fenced({ ...record, expect: { normal: { valid: true }, strict: record.expect.strict } })),
    { message: `${place}\`expect.normal.canonical\` states the bytes of a valid source` });
  assert.throws(() => extractJsonExamples(fenced({ ...record, expect: { normal: record.expect.normal, strict: { valid: false } } })),
    { message: `${place}\`expect.strict.diagnostics\` states why the source is invalid` });
  assert.throws(() => extractJsonExamples(fenced({ ...record, expect: { normal: record.expect.normal, strict: { valid: false, diagnostics: [{ category: 'syntax' }] } } })),
    { message: `${place}a diagnostic of \`expect.strict\` has a category and a severity` });
});

test('the scan stops on what it cannot place: an id twice, an indented example, an open fence', () => {
  assert.throws(() => extractDotExamples(dotFence('id', 'a', '.', 'canonical') + dotFence('id', 'b', '.', 'canonical')),
    { message: 'example id id stands twice: lines 3 and 11' });
  assert.throws(() => exampleFences('- item\n\n  ```markanto-example\n  id\n  ```\n'), { message: 'line 3: a markanto-example fence starts at column 0' });
  assert.throws(() => exampleFences('```markanto-example\nid\n'), { message: 'line 1: the fence is not closed' });
});

test('the scan skips an example that another fence shows, and names the section by its heading', () => {
  const shown = ['## Reserved wrapper tags', '', '````text', '```markanto-example', 'shown', '```', '````', '', '### 13.2a Syntax (bare)', '', '```markanto-example', 'id', '```', ''];
  assert.deepEqual(exampleFences(shown.join('\n')), [{ section: '13.2a', firstLine: 11, lastLine: 13, body: ['id'] }]);
  assert.equal(exampleFences(shown.slice(0, 2).concat(shown.slice(10)).join('\n'))[0]?.section, 'Reserved wrapper tags');
});

// The comparison of the forms: what FORMS.md states is what the scripts produce.

test('section-10.5.1.json-form.md is the section of the draft in the JSON form', () => {
  assert.equal(jsonSection, sectionInJsonForm(draft, fixtures), 'run bun prototype/spec-pilot/write-forms.ts');
});

test('FORMS.md states the measured sizes, and how much of the corpus the dot form states', () => {
  for (const table of [sizeTable(measureForms(released, draft, jsonSection, fixtures)), dotFormReach(fixtures)]) {
    assert.ok(comparison.includes(`\n${table}\n`), `FORMS.md holds this table (bun prototype/spec-pilot/write-forms.ts prints it):\n${table}`);
  }
});

test('dot form: every corpus case it can state reads back as the fixture states it', () => {
  let stated = 0;
  for (const fixture of fixtures.values()) {
    const written = writeDotExample(fixture);
    if ('reason' in written) continue;
    const [example] = extractDotExamples(`## 1. Core principles\n\n${written.fence}`);
    assert.equal(example?.id, fixture.id);
    assert.equal(example.source, fixture.source, fixture.id);
    for (const mode of ['normal', 'strict'] as const) {
      // A fixture may state an empty list of warnings; the dot form states none by saying nothing.
      const { diagnostics, ...expected } = fixture.expect[mode];
      assert.deepEqual(example.expect[mode], diagnostics === undefined || diagnostics.length === 0 ? expected : { ...expected, diagnostics }, fixture.id);
    }
    stated += 1;
  }
  assert.ok(stated > 700, `the dot form states most of the corpus, found ${stated}`);
});

test('FORMS.md shows examples as they stand in the draft and in its JSON counterpart', () => {
  const shown = comparison.split('\n````text\n').slice(1).map((rest) => rest.slice(0, rest.indexOf('\n````\n') + 1));
  const examples = shown.filter((block) => block.includes(`\`\`\`${EXAMPLE_INFO_TOKEN}\n`));
  const inDraft = examples.filter((block) => draft.includes(`\n${block}`));
  const inJsonSection = examples.filter((block) => jsonSection.includes(`\n${block}`));
  assert.equal(inDraft.length + inJsonSection.length, examples.length, 'an example FORMS.md shows stands in neither file');
  assert.ok(inDraft.length >= 5 && inJsonSection.length === inDraft.length, 'at least five rows, each in both forms');
});

function dotExample(id: string): SpecExample {
  const example = extractDotExamples(draft).find((candidate) => candidate.id === id);
  assert.ok(example, `the draft holds ${id}`);
  return example;
}

function jsonExample(id: string): SpecExample {
  const example = extractJsonExamples(jsonSection).find((candidate) => candidate.id === id);
  assert.ok(example, `the JSON counterpart holds ${id}`);
  return example;
}

/** The specification with one line of one example changed by hand. */
function changeLine(text: string, example: SpecExample, from: string, to: string): string {
  const lines = text.split('\n');
  const index = lines.indexOf(from, example.firstLine);
  assert.ok(index >= example.firstLine && index < example.lastLine - 1, `${example.id} holds the line ${from}`);
  lines[index] = to;
  return lines.join('\n');
}

/** The value of a code span as the table writes it: the delimiters, and one space where the value begins or ends with a backtick (10.9). */
function codeSpanValue(cell: string): string {
  const parsed = parse(`${cell}\n`);
  assert.equal(parsed.status, 'ok');
  const span = parsed.status === 'ok' && parsed.document.children[0]?.type === 'paragraph' ? parsed.document.children[0].children[0] : undefined;
  assert.ok(span?.type === 'inlineCode', `${cell} is one code span`);
  return span.value;
}
