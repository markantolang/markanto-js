/**
 * Where the source-backed check reports a document without a canonical spelling: at the block that holds the fault
 * by §7.9 "Where an error starts" (docs/PARSER_CONTRACT.md, "`readBack` and the formatter domain").
 *
 * A generator builds each source from parts and counts lines, columns and offsets as it joins them. It knows where
 * it placed each fault, so no expected start comes from the parser. Real faults are used where the language has
 * them. The seam of the writer (`test/helpers/writer-seam.ts`) reaches the three ways in which a spelling fails
 * without a rule that explains it: refused, written as text that does not parse, written as another tree. The error
 * of such a failure names no block and starts at the document.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { Container, Document, DocumentBlock, Grid, GridCell, Inline, List, ListItem, Paragraph, QuoteRegion, Table, TableRow } from '../../src/ast.ts';
import { runAdopt, runFormat } from '../../src/cli.ts';
import * as api from '../../src/index.ts';
import { checkCanonical, parse, validate } from '../../src/index.ts';
import type { Diagnostic } from '../../src/index.ts';
import { checkParsedSpelling } from '../../src/parser/canonical.ts';
import { InlineWork } from '../../src/parser/inline/work.ts';
import { domainDiagnostics } from '../../src/validator/validate.ts';
import { assertParseGrowth, measuredReading } from '../helpers/inline-scaling.ts';
import { paragraphText, withWritingFaults, type WritingFault } from '../helpers/writer-seam.ts';

// --- Faults ---------------------------------------------------------------------------------------------------

/** A code language with a backtick: normal mode reads it, and no fence can carry it. */
const FENCE = ['~~~x`y', '~~~'];
/** Raw HTML after a Sup that ends in the same carrier: normal mode reads it, and the writer has no spelling. */
const COLLISION = '*^</i>^*<i>x</i>';

/** A paragraph with one of these words is written through the seam. */
const PARAGRAPH_SEAM = new Map<string, WritingFault>([
  ['refused', 'refused'],
  // A footnote reference without a definition: the candidate does not parse.
  ['unreadable', { written: 'x[^seam]' }],
  ['another', { written: 'another text' }],
]);
/** A table whose body cell is one of these words is written through the seam, with the fault inside the table. */
const TABLE_SEAM = new Map<string, WritingFault>([
  ['refused', 'refused'],
  ['unreadable', { written: '| h |\n| --- |\n| x[^seam] |' }],
  ['another', { written: '| h |\n| --- |\n| another text |' }],
]);
const SEAM_KINDS = [...PARAGRAPH_SEAM.keys()];

function seamFault(block: DocumentBlock): WritingFault | undefined {
  if (block.type !== 'table') return PARAGRAPH_SEAM.get(paragraphText(block) ?? '');
  const cell = block.body[0]?.cells[0]?.children[0];
  return cell?.type === 'text' ? TABLE_SEAM.get(cell.value) : undefined;
}

// --- Placements -----------------------------------------------------------------------------------------------

/**
 * One block of the document with its lines. `owner` is the line of it on which the owner of a fault in the inner
 * block starts, after `indent` spaces.
 */
interface Part {
  readonly lines: readonly string[];
  readonly owner?: number;
  readonly indent?: number;
}

const indented = (inner: readonly string[], marker: string): string[] =>
  inner.map((line, index) => (index === 0 ? marker : ' '.repeat(marker.length)) + line);
const quoted = (inner: readonly string[]): string[] => inner.map(line => '> ' + line);

/** Every place for a block, by name. The inner block may begin an item only when it is a paragraph. */
const PLACEMENTS: Record<string, (inner: readonly string[]) => Part> = {
  'in the document': inner => ({ lines: inner, owner: 0 }),
  // A block starts at its first character that is no space (§7.9, "Block start").
  'after three spaces in the document': inner => ({ lines: inner.map(line => '   ' + line), owner: 0, indent: 3 }),
  'first in a list item': inner => ({ lines: ['- a', ...indented(inner, '- ')], owner: 0 }),
  'later in a list item': inner => ({ lines: ['- a', '', ...indented(inner, '  ')], owner: 0 }),
  'in a nested list': inner => ({ lines: ['- a', ...indented(inner, '  - ')], owner: 0 }),
  'in a quote region': inner => ({ lines: ['> a', '>', ...quoted(inner)], owner: 0 }),
  'in a list in a quote region': inner => ({ lines: ['> - a', ...quoted(indented(inner, '- '))], owner: 0 }),
  'in a lined container': inner => ({ lines: ['note T', '___', '', 'a', '', ...inner, '___'], owner: 5 }),
  'in a fenced container': inner => ({ lines: [':::', 'a', '', ...inner, ':::'], owner: 3 }),
  'in a Grid cell': inner => ({ lines: [':::', 'a', '--', 'b', '', ...inner, ':::'], owner: 5 }),
  'in a list in a Grid cell': inner => ({ lines: [':::', 'a', '--', '- b', ...indented(inner, '- '), ':::'], owner: 3 }),
  // The table is the block that the seam writes, and the fault lies in its cell or its rows.
  'in a table cell': inner => ({ lines: ['| h |', '| --- |', `| ${inner[0]} |`], owner: 0 }),
};
/** The places that take a paragraph only: the first block of a list item, and a table cell. */
const PARAGRAPH_ONLY = ['first in a list item', 'in a nested list', 'in a list in a quote region', 'in a list in a Grid cell', 'in a table cell'];

// --- Sources --------------------------------------------------------------------------------------------------

/** How a source is dressed. Each dressing moves the offsets of the starts and none of their lines or columns. */
interface Dressing {
  readonly name: string;
  readonly bom: boolean;
  readonly newline: '\n' | '\r\n';
  /** The first paragraph of every source. It refers to the footnote of sources that define one. */
  readonly intro: string;
}
const DRESSINGS: readonly Dressing[] = [
  { name: 'plain', bom: false, newline: '\n', intro: 'intro' },
  { name: 'BOM and CRLF', bom: true, newline: '\r\n', intro: 'intro' },
  // Two UTF-16 units each, one column each.
  { name: 'supplementary characters', bom: false, newline: '\n', intro: '\u{1F600}\u{1D4B3} intro' },
];

interface Start { readonly line: number; readonly column: number; readonly offset: number }
const DOCUMENT_START: Start = { line: 1, column: 1, offset: 0 };

interface Placed {
  readonly source: string;
  /** The start of each part's owner, by the index of the part. */
  readonly owners: readonly (Start | undefined)[];
  /** The length of the source in UTF-16 units, without a BOM. */
  readonly length: number;
}

/** Join parts with one blank line between them, and count where each mark of a part starts. A BOM has no offset (§7.9). */
function place(parts: readonly Part[], { bom, newline }: Dressing): Placed {
  const lines: string[] = [];
  const owners: (Start | undefined)[] = [];
  let offset = 0;
  const add = (line: string): Start => {
    const start = { line: lines.length + 1, column: 1, offset };
    lines.push(line);
    offset += line.length + newline.length;
    return start;
  };
  for (const [index, part] of parts.entries()) {
    if (index > 0) add('');
    const starts = part.lines.map(add);
    const indent = part.indent ?? 0;
    const owner = part.owner === undefined ? undefined : starts[part.owner]!;
    owners.push(owner && { line: owner.line, column: 1 + indent, offset: owner.offset + indent });
  }
  return { source: (bom ? '\uFEFF' : '') + lines.map(line => line + newline).join(''), owners, length: offset };
}

// --- Assertions -----------------------------------------------------------------------------------------------

type Reported = readonly [category: string, severity: string, line: number | undefined, column: number | undefined, offset: number | undefined];
const reported = (diagnostics: readonly Diagnostic[]): Reported[] => diagnostics.map(({ category, severity, range }) =>
  [category, severity, range?.start.line, range?.start.column, range?.start.offset]);
const semanticErrors = (starts: readonly Start[]): Reported[] => starts.map(({ line, column, offset }) =>
  ['semantic', 'error', line, column, offset]);

/**
 * Normal mode accepts the source. The three source-backed checks refuse it, each error where `starts` says, in
 * that order: every error in strict mode and through `checkCanonical`, and the first with `readBack`. Only
 * `readBack` with recovery returns a recovery, and one error block owns the document in it.
 */
function assertFaults(name: string, { source, length }: Placed, starts: readonly Start[]): void {
  assert.ok(starts.length > 0, name);
  const all = semanticErrors(starts);
  const first = all.slice(0, 1);
  withWritingFaults(seamFault, () => {
    for (const errorRecovery of [false, true]) {
      const strict = parse(source, { strict: true, errorRecovery });
      assert.equal(strict.status, 'invalid', name);
      assert.deepEqual(reported(strict.diagnostics), all, name + ', strict mode');
      assert.equal(strict.recovery, undefined, name + ', strict mode');
    }

    const read = parse(source, { readBack: true });
    assert.equal(read.status, 'invalid', name);
    assert.deepEqual(reported(read.diagnostics), first, name + ', readBack');
    assert.equal(read.recovery, undefined, name + ', readBack');

    const recovered = parse(source, { readBack: true, errorRecovery: true });
    assert.equal(recovered.status, 'invalid', name);
    assert.deepEqual(reported(recovered.diagnostics), first, name + ', readBack with recovery');
    assert.ok(recovered.status === 'invalid' && recovered.recovery, name + ', readBack with recovery');
    const { children, footnotes } = recovered.recovery;
    assert.deepEqual([children.map(child => child.type), footnotes], [['errorBlock'], []], name);
    const whole = recovered.annotations.forNode(children[0]!)?.range;
    assert.deepEqual([whole?.start, whole?.end.offset], [DOCUMENT_START, length], name);

    const checked = checkCanonical(source);
    assert.equal(checked.status, 'invalid', name);
    assert.deepEqual(reported(checked.diagnostics), all, name + ', checkCanonical');
  });
  // Normal mode does not ask for a spelling, so it accepts each of these sources.
  assert.equal(parse(source).status, 'ok', name);
}

const END: Part = { lines: ['end'] };

// --- Generated cases ------------------------------------------------------------------------------------------

test('the seam is no part of the package and no option of parse', () => {
  assert.ok(!('blockWriter' in api));
  // An option that the parser does not know changes nothing: the source has its spelling.
  const options = { strict: true, blockWriter: { expand: () => { throw new Error('seam'); } } };
  assert.equal(parse('refused\n', options).status, 'ok');
});

test('the seam reaches each way in which a spelling fails without a rule that explains it', () => {
  const messages = new Map<string, string>();
  for (const kind of SEAM_KINDS) {
    const { source } = place([{ lines: [kind] }], DRESSINGS[0]!);
    const strict = withWritingFaults(seamFault, () => parse(source, { strict: true }));
    messages.set(kind, strict.diagnostics[0]?.message ?? '');
  }
  assert.deepEqual([...messages], [
    ['refused', 'cannot format document'],
    ['unreadable', 'the written source fails to parse: footnote reference [^seam] has no definition'],
    ['another', 'the written source reads back as another tree'],
  ]);
});

for (const dressing of DRESSINGS) {
  test(`a fault starts at its owner in every place, ${dressing.name}`, () => {
    let cases = 0;
    for (const [where, placement] of Object.entries(PLACEMENTS)) {
      const run = (fault: string, inner: readonly string[], at: 'owner' | 'document'): void => {
        const placed = place([{ lines: [dressing.intro] }, placement(inner), END], dressing);
        assertFaults(`${fault} ${where}`, placed, [at === 'owner' ? placed.owners[1]! : DOCUMENT_START]);
        cases += 1;
      };
      // No rule gives an error for a block that the seam writes: the error of the failed spelling names no block.
      for (const kind of SEAM_KINDS) run(kind, [kind], 'document');
      run('a carrier collision', [COLLISION], 'owner');
      if (!PARAGRAPH_ONLY.includes(where)) run('a fence language', FENCE, 'owner');
    }
    assert.equal(cases, 12 * 4 + 7);
  });

  test(`a fault starts at its owner after a prefix that changes how it is written, ${dressing.name}`, () => {
    const prefixes: Record<string, Part[]> = {
      // Written first, this container would start the document with U+FEFF and have no spelling.
      'a container whose TYPE starts with U+FEFF': [{ lines: ['\uFEFFnote', '___', '', 'x', '___'] }],
      'a footnote definition that moves to the end': [{ lines: ['q[^n]'] }, { lines: ['[^n]: note'] }],
    };
    for (const [name, prefix] of Object.entries(prefixes)) {
      for (const where of ['in the document', 'later in a list item', 'in a Grid cell']) {
        const parts: Part[] = [{ lines: [dressing.intro] }, ...prefix, PLACEMENTS[where]!(FENCE), END];
        const placed = place(parts, dressing);
        assertFaults(`a fence language ${where} after ${name}`, placed, [placed.owners[parts.length - 2]!]);
      }
    }
  });

  test(`two faults are reported in source order, around a footnote definition that moves, ${dressing.name}`, () => {
    const plain: Part = { lines: [dressing.intro] };
    const intro: Part = { lines: [dressing.intro + '[^n]'] };
    const definition: Part = { lines: ['[^n]: note'] };
    const fence = PLACEMENTS['in a fenced container']!(FENCE);
    const collision = PLACEMENTS['in a table cell']!([COLLISION]);
    /** The parts at `faults` hold a fault each, in this order. An error that names no block starts at the document. */
    const check = (name: string, parts: readonly Part[], faults: readonly (number | 'document')[]): void => {
      const placed = place(parts, dressing);
      assertFaults(name, placed, faults.map(index => index === 'document' ? DOCUMENT_START : placed.owners[index]!));
    };

    // A rule explains each of these faults, and each gives its own error.
    check('two fences', [plain, fence, END, { lines: FENCE, owner: 0 }], [1, 3]);
    check('a fence before the definition', [intro, fence, definition, END], [1]);
    check('a fence after the definition', [intro, definition, fence], [2]);
    check('a collision and a fence around the definition', [intro, collision, definition, fence], [1, 3]);
    // A footnote definition is the owner of the faults of its content.
    const faulty: Part = { lines: ['[^n]: ' + COLLISION], owner: 0 };
    check('a fault in the definition', [intro, faulty, END], [1]);
    check('faults around and in the definition', [intro, fence, faulty, collision], [1, 2, 3]);

    // The writer, the reader and the comparison each stop at the first failure, so two such blocks give one error.
    for (const kind of SEAM_KINDS) {
      const seam = PLACEMENTS['in a quote region']!([kind]);
      const later = PLACEMENTS['in a lined container']!([kind]);
      check(`${kind} twice`, [intro, seam, definition, later], ['document']);
      // A rule gives an error for the fence, so the error of the failed spelling does not stand beside it.
      check(`${kind} before a fence`, [intro, seam, definition, fence], [3]);
      check(`${kind} after a fence`, [intro, fence, definition, later], [1]);
    }
  });

}

// --- Regressions ----------------------------------------------------------------------------------------------
// Four inputs on which the check once wrote each block again on its own to find the fault. Their starts are
// counted by hand.

const FENCE_SOURCE = '~~~x`y\n~~~\n';
const SOURCE_CHECKS: Record<string, (source: string) => { readonly status: string; readonly diagnostics: readonly Diagnostic[] }> = {
  'strict mode': source => parse(source, { strict: true }),
  readBack: source => parse(source, { readBack: true }),
  checkCanonical,
};
const starts = (diagnostics: readonly Diagnostic[]): string[] => diagnostics.map(({ category, severity, range }) =>
  `${category} ${severity} ${range?.start.line}:${range?.start.column}`);

test('a block that has a spelling only after the blocks before it does not take the fault of a later block', () => {
  // Written alone, the container would start a document with U+FEFF. It stands after a paragraph, and the fence
  // in line 9 holds the only fault.
  const source = 'p\n\n\uFEFFnote\n___\n\nx\n___\n\n' + FENCE_SOURCE;
  for (const [name, check] of Object.entries(SOURCE_CHECKS)) {
    assert.deepEqual(starts(check(source).diagnostics), ['semantic error 9:1'], name);
  }
});

test('each of two faults is reported where it stands', () => {
  const source = 'prefix\n\n' + FENCE_SOURCE + '\n' + FENCE_SOURCE;
  const both = ['semantic error 3:1', 'semantic error 6:1'];
  assert.deepEqual(starts(SOURCE_CHECKS['strict mode']!(source).diagnostics), both);
  assert.deepEqual(starts(SOURCE_CHECKS['checkCanonical']!(source).diagnostics), both);
  assert.deepEqual(starts(SOURCE_CHECKS['readBack']!(source).diagnostics), both.slice(0, 1));
});

test('the check does linear work when every block refers to one long footnote definition', { timeout: 120_000 }, () => {
  // `n` paragraphs refer to one definition of 12n characters, and one fence has no spelling. A check that writes
  // each block again with the definitions it refers to does quadratic work here.
  const family = (n: number): string => 'p[^n]\n\n'.repeat(n) + FENCE_SOURCE + '\n[^n]: ' + 'x'.repeat(12 * n) + '\n';
  for (const [name, check] of Object.entries(SOURCE_CHECKS)) {
    const samples = [32, 64, 128, 256].map(n => {
      const source = family(n);
      const sample = measuredReading(source, () => check(source));
      assert.deepEqual(starts(sample.result.diagnostics), [`semantic error ${2 * n + 1}:1`], name);
      return { length: source.length, units: sample.units };
    });
    assertParseGrowth(samples, name);
  }
});

test('finding where a fault starts adds no resource result to the verdict', () => {
  // The source fills its byte budget, and its canonical spelling is longer. The verdict needs no spelling.
  const source = FENCE_SOURCE + '\n[^n]: ' + 'http://x '.repeat(6) + 'z\n';
  const resourceBudget = { maxSourceBytes: 74 };
  assert.equal(new TextEncoder().encode(source).length, 74);
  assert.equal(parse(source, { resourceBudget }).status, 'ok');
  const errors = (diagnostics: readonly Diagnostic[]) => diagnostics.filter(entry => entry.severity === 'error')
    .map(({ category, message, range }) => [category, message, range?.start.line, range?.start.column]);

  const strict = parse(source, { strict: true, resourceBudget });
  assert.deepEqual([strict.status, errors(strict.diagnostics)], ['invalid', [['semantic', 'invalid code language', 1, 1]]]);
  const checked = checkCanonical(source);
  assert.deepEqual([checked.status, errors(checked.diagnostics)], ['invalid', [['semantic', 'invalid code language', 1, 1]]]);

  const read = parse(source, { readBack: true, errorRecovery: true, resourceBudget });
  assert.deepEqual([read.status, errors(read.diagnostics)],
    ['invalid', [['semantic', 'source has no canonical form: invalid code language', 1, 1]]]);
  assert.ok(read.status === 'invalid' && read.recovery);
  assert.deepEqual(read.recovery.children.map(child => child.type), ['errorBlock']);
});

// --- Order, the safety net and the search for a start ---------------------------------------------------------

/** `line:column message` of each error that each operation with the source-backed check reports for a source. */
function fiveOperations(source: string): Record<string, string[]> {
  const told = (diagnostics: readonly Diagnostic[]): string[] => diagnostics.filter(entry => entry.severity === 'error')
    .map(({ message, range }) => `${range?.start.line}:${range?.start.column} ${message}`);
  const printed = (output: string): string[] => output.split('\n').map(line => line.replace(': error[semantic]:', ''));
  return {
    'strict mode': told(parse(source, { strict: true }).diagnostics),
    readBack: told(parse(source, { readBack: true }).diagnostics),
    checkCanonical: told(checkCanonical(source).diagnostics),
    'markanto format': printed(runFormat(source).output),
    'markanto adopt': printed(runAdopt(source).output),
  };
}

const NO_FORM = 'source has no canonical form: ';

/** Every operation reports `errors` in this order. `readBack` reports the first of them, as its one error. */
function assertFive(source: string, errors: readonly string[]): void {
  const first = errors[0]!.replace(' ', ' ' + NO_FORM);
  for (const [operation, told] of Object.entries(fiveOperations(source))) {
    assert.deepEqual(told, operation === 'readBack' ? [first] : errors, `${operation} of ${JSON.stringify(source)}`);
  }
}

const SEAM_MESSAGES = {
  refused: 'cannot format document',
  unreadable: 'the written source fails to parse: footnote reference [^seam] has no definition',
  another: 'the written source reads back as another tree',
};

test('the rules visit the blocks of a sequence in source order', () => {
  // Without a source no start orders the errors: they come as the walk of the rules meets the blocks.
  const fence = FENCE.join('\n');
  const inline = 'invalid inline sequence';
  const language = 'invalid code language';
  for (const [source, order] of [
    // No order reads the same backwards.
    [`${COLLISION}\n\n${fence}\n\n${fence}\n`, [inline, language, language]],
    [`- ${COLLISION}\n\n  ${FENCE[0]}\n  ${FENCE[1]}\n- a\n\n  ${FENCE[0]}\n  ${FENCE[1]}\n`, [inline, language, language]],
    [`> ${COLLISION}\n>\n> ${FENCE[0]}\n> ${FENCE[1]}\n`, [inline, language]],
    [`:::\n${COLLISION}\n\n${fence}\n:::\n`, [inline, language]],
    [`note T\n___\n\n${COLLISION}\n\n${fence}\n___\n`, [inline, language]],
    // A Grid: the cells of the header before the cells of the row.
    [`:::\n${COLLISION}\n--\n${fence}\n::\n${fence}\n--\n${COLLISION}\n:::\n`, [inline, language, language, inline]],
  ] as const) {
    const read = parse(source);
    assert.equal(read.status, 'ok', source);
    assert.deepEqual(validate(read.document).diagnostics.map(entry => entry.message), order, source);
  }
});

test('errors that share an owner come in the order of their faults', () => {
  const inList = (first: string): string => `- ${first}\n\n  ${FENCE[0]}\n  ${FENCE[1]}\n`;
  const inQuote = (first: string): string => `> ${first}\n>\n> ${FENCE[0]}\n> ${FENCE[1]}\n`;
  for (const around of [inList, inQuote]) {
    // A rule names each block. The list or the quote region owns both, so both errors start there.
    assertFive(around(COLLISION), ['1:1 invalid inline sequence', '1:1 invalid code language']);
    // The writer gives up at the first block, and a rule refuses the fence after it: the rule's error stands alone.
    withWritingFaults(seamFault, () => assertFive(around('refused'), ['1:1 invalid code language']));
  }
  // The rule of the quote region refuses the attribution, which stands after the code block of the region. The
  // rules meet the region before its blocks.
  assertFive(`> ${FENCE[0]}\n> ${FENCE[1]}\n-- ${COLLISION}\n`, ['1:1 invalid code language', '1:1 invalid quote attribution']);
});

test('the error of a failed spelling stands only when no rule gives an error', () => {
  const language = 'invalid code language';
  withWritingFaults(seamFault, () => {
    // No rule refuses a value: the failure of each step gives its error. It names no block and starts at the
    // document.
    for (const [kind, message] of Object.entries(SEAM_MESSAGES)) assertFive(`p\n\n${kind}\n`, [`1:1 ${message}`]);
    // A rule refuses the fence. Its error is the only one, whether the writer gave up before the fence or at it.
    assertFive('refused\n\n' + FENCE_SOURCE, [`3:1 ${language}`]);
    assertFive(FENCE_SOURCE + '\nrefused\n', [`1:1 ${language}`]);
  });
  // A candidate is read only when the writer gives up nowhere, so the seam writes the fence as a paragraph here.
  // The rule still refuses its language, and neither the failed reading nor the other tree adds an error.
  const fenceWritten = (block: DocumentBlock): WritingFault | undefined => block.type === 'codeBlock' ? { written: 'fence' } : seamFault(block);
  withWritingFaults(fenceWritten, () => {
    for (const kind of Object.keys(SEAM_MESSAGES)) {
      assertFive(`${kind}\n\n` + FENCE_SOURCE, [`3:1 ${language}`]);
      assertFive(FENCE_SOURCE + `\n${kind}\n`, [`1:1 ${language}`]);
    }
  });

  // Trees that no parser makes. In each, the step that fails does so at another block than the one a rule names.
  const paragraph = (value: string): Paragraph => ({ type: 'paragraph', children: [{ type: 'text', value }] });
  const list = (first: Paragraph): List => ({ type: 'list', kind: 'unordered', items: [{ type: 'listItem', children: [first] }] });
  const errors = (tree: Document): (string | undefined)[] =>
    validate(tree).diagnostics.filter(entry => entry.severity === 'error').map(entry => entry.message);
  // The two lists would join, and the definition is written as a paragraph: the candidate reads as another tree.
  assert.deepEqual(errors({ type: 'document', children: [list(paragraph('a')), list(paragraph('b'))],
    footnotes: [{ type: 'footnoteDefinition', identifier: '', children: [{ type: 'text', value: 'd' }] }] }),
  ['unrepresentable document boundary', 'invalid footnote definition']);
  // The rule refuses the item for its task label, and the writer gives up at the paragraph of the item.
  const label: Paragraph = { type: 'paragraph', children: [{ type: 'link', href: 'u', children: [{ type: 'text', value: 'x' }] }] };
  assert.deepEqual(errors({ type: 'document', children: [list(label)], footnotes: [] }), ['invalid list item, number or boundary']);
  // A relation of the document explains a failed spelling too: the candidate of this tree does not parse.
  const reference: Paragraph = { type: 'paragraph', children: [{ type: 'text', value: 'a' }, { type: 'footnoteReference', identifier: 'n' }] };
  assert.deepEqual(errors({ type: 'document', children: [reference], footnotes: [] }), ['footnote reference [^n] has no definition']);
});

test('a rule that refuses a part of a block names the part as the node of its fault', () => {
  const paragraph = (value: string): Paragraph => ({ type: 'paragraph', children: [{ type: 'text', value }] });
  const list = (...items: ListItem[]): List => ({ type: 'list', kind: 'unordered', items: items as List['items'] });
  const item = (value: string): ListItem => ({ type: 'listItem', children: [paragraph(value)] });
  const row = (...values: string[]): TableRow => ({ type: 'tableRow', cells: values.map(value => ({ type: 'tableCell', children: [{ type: 'text', value }] })) });
  /** The one refusal of a document with this block has this message and names this very node. */
  const assertNamed = (block: DocumentBlock, message: string, node: object | undefined): void => {
    assert.ok(node, message);
    const faults = new Map<Diagnostic, object>();
    const refusals = domainDiagnostics({ type: 'document', children: [block], footnotes: [] }, new InlineWork(Infinity), faults);
    assert.deepEqual(refusals.map(refusal => refusal.message), [message]);
    assert.equal(faults.get(refusals[0]!), node, message);
  };
  const parsed = (source: string): DocumentBlock => {
    const read = parse(source);
    assert.equal(read.status, 'ok', source);
    return read.document.children[0]!;
  };

  // A list item: the second item states the number that it has anyway.
  const numbered: List = { ...list(item('a'), { ...item('b'), value: 2 }), kind: 'ordered' };
  assertNamed(numbered, 'invalid list item, number or boundary', numbered.items[1]);
  // A value of the list itself is no part: the list starts at the number that it has anyway.
  const started: List = { ...list(item('a')), kind: 'ordered', start: 1 };
  assertNamed(started, 'invalid list item, number or boundary', started);

  // A quote record: its level, and a list that would join the list of the record before it.
  const deep: QuoteRegion = { type: 'quoteRegion', children: [{ level: 1, block: paragraph('a') }, { level: 3, block: paragraph('b') }] };
  assertNamed(deep, 'invalid quote level', deep.children[1]);
  const below: QuoteRegion = { type: 'quoteRegion', children: [{ level: 2, block: paragraph('a') }] };
  assertNamed(below, 'invalid quote region', below.children[0]);
  const joining: QuoteRegion = { type: 'quoteRegion', children: [{ level: 1, block: list(item('a')) }, { level: 1, block: list(item('b')) }] };
  assertNamed(joining, 'adjacent lists in quote', joining.children[1]);

  // An attribution: its first node, and the region when it has none.
  const attributed = parsed(`> a\n-- b ${COLLISION}\n`) as QuoteRegion;
  assertNamed(attributed, 'invalid quote attribution', attributed.attribution![0]);
  const empty = { ...below, children: deep.children.slice(0, 1), attribution: [] } as unknown as QuoteRegion;
  assertNamed(empty, 'invalid quote attribution', empty);

  // A table row of another width, and a cell that has no spelling.
  const wide: Table = { type: 'table', alignments: ['default'], head: row('h'), body: [row('a'), row('b', 'c')] };
  assertNamed(wide, 'table width mismatch', wide.body[1]);
  const table = parsed(`| h | i |\n| --- | --- |\n| a | b |\n| c | ${COLLISION} |\n`) as Table;
  assertNamed(table, 'invalid table cell', table.body[1]!.cells[1]);

  // A Grid cell whose lists would join.
  const grid = parsed(':::\na\n--\n- a\n- b\n:::\n') as Container;
  const joined = splitList(grid);
  assertNamed(grid, 'adjacent lists in grid cell', joined);

  // The geometry of a Grid of two rows and two columns: `broken` changes it and gives the part that breaks it.
  const assertGeometry = (broken: (grid: Grid, container: Container) => object): void => {
    const container = parsed(':::\na\n--\nb\n==\nc\n--\nd\n:::\n') as Container;
    assertNamed(container, 'invalid grid geometry or placement', broken(container.children[0] as Grid, container));
  };
  // A cell: a span of one column, which no cell states, and a cell without content.
  assertGeometry(({ rows }) => Object.assign(rows[0]!.cells[1]!, { colSpan: 1 }));
  assertGeometry(({ rows }) => Object.assign(rows[1]!.cells[0]!, { children: [] }));
  // A row: no cell covers its second slot.
  assertGeometry(({ rows }) => {
    rows[1]!.cells.pop();
    return rows[1]!;
  });
  // The Grid: a fault of the whole, and a place beside another block.
  assertGeometry(whole => Object.assign(whole, { columns: 0 }));
  assertGeometry((whole, container) => {
    container.children.push(paragraph('e'));
    return whole;
  });
});

/** Split the list of two items in the second cell of a Grid into two lists, which no parsed cell holds. */
function splitList(container: Container): GridCell {
  const cell = (container.children[0] as Grid).rows[0]!.cells[1]!;
  const [first, second] = (cell.children[0] as List).items;
  cell.children = [{ type: 'list', kind: 'unordered', items: [first] }, { type: 'list', kind: 'unordered', items: [second!] }];
  return cell;
}

/** `line:column message` of each diagnostic of the source-backed check, for the tree of `source` after `change`. */
function toldAfter(source: string, change: (document: Document) => void): string[] {
  const read = parse(source);
  assert.equal(read.status, 'ok', source);
  change(read.document);
  return checkParsedSpelling(source, read.document, read.annotations).diagnostics
    .map(({ message, range }) => `${range?.start.line}:${range?.start.column} ${message}`);
}

test('the fault of a part stands where the part starts, and its error where the owner starts', () => {
  const language = 'invalid code language';
  const told = (source: string, change: (blocks: DocumentBlock[]) => void): string[] =>
    toldAfter(source, document => change(document.children));
  // No parsed list has an item that a rule refuses, so the second item gets a number here. The code block of the
  // first item stands before it, and the list owns both faults.
  assert.deepEqual(told(`- a\n\n  ${FENCE[0]}\n  ${FENCE[1]}\n- b\n`, ([list]) => { (list as List).items[1]!.value = 2; }),
    [`1:1 ${language}`, '1:1 invalid list item, number or boundary']);
  // No parsed Grid cell has two lists that would join, so the list of the second cell is split here. The code
  // block of the first cell owns its fault, and the container owns the fault of its cell.
  assert.deepEqual(told(`:::\n${FENCE[0]}\n${FENCE[1]}\n--\n- a\n- b\n:::\n`, ([container]) => { splitList(container as Container); }),
    [`2:1 ${language}`, '1:1 adjacent lists in grid cell']);
  // No parsed Grid has a cell that breaks its geometry, so the second cell gets a span of one column here, or
  // loses its content. The code block of the first cell stands before it.
  for (const change of [{ colSpan: 1 }, { children: [] }]) {
    assert.deepEqual(told(`:::\n${FENCE[0]}\n${FENCE[1]}\n--\nb\n:::\n`, ([container]) => {
      Object.assign(((container as Container).children[0] as Grid).rows[0]!.cells[1]!, change);
    }), [`2:1 ${language}`, '1:1 invalid grid geometry or placement'], JSON.stringify(change));
  }
});

test('an inline problem of one block hides no error of another block', () => {
  // Which problem of a block its error names is not promised (`docs/PARSER_CONTRACT.md`). Every block here has a
  // problem of another rule beside its inline problem, and the messages pin the behaviour of today: the error
  // names the inline problem, and of two the first in the source.
  const noSpelling = (kind: string): string => `a ${kind} containing an unpaired bracket has no spelling in a link label or image alt`;
  const sub: Inline = { type: 'sub', value: '[' };
  const sup: Inline = { type: 'sup', value: ']' };
  const video = (...label: Inline[]): DocumentBlock => ({ type: 'videoBlock', src: 'https://example.com/a', label });
  const fence: DocumentBlock = { type: 'codeBlock', value: 'a', lang: 'x`y' };
  const errors = (...children: DocumentBlock[]): (string | undefined)[] => {
    const tree: Document = { type: 'document', children, footnotes: [] };
    const told = validate(tree).diagnostics.map(entry => entry.message);
    assert.deepEqual(api.format(tree).diagnostics.map(entry => entry.message), told);
    return told;
  };
  // Each block gives its error when it stands alone, and both give theirs in the order of the rule walk.
  assert.deepEqual(errors(video(sub)), [noSpelling('subscript')]);
  assert.deepEqual(errors(video(sup)), [noSpelling('superscript')]);
  assert.deepEqual(errors(video({ ...sub }), video({ ...sup })), [noSpelling('subscript'), noSpelling('superscript')]);
  assert.deepEqual(errors(video({ ...sup }), video({ ...sub })), [noSpelling('superscript'), noSpelling('subscript')]);
  // The problem of another rule stands beside it, before it or after it.
  assert.deepEqual(errors({ ...fence }, video({ ...sub })), ['invalid code language', noSpelling('subscript')]);
  assert.deepEqual(errors(video({ ...sub }), { ...fence }), [noSpelling('subscript'), 'invalid code language']);
  // One block gives one error. Today it names the first inline problem, also where a rule refuses the `attrs`.
  assert.deepEqual(errors(video({ ...sub }, { type: 'text', value: ' ' }, { ...sup })), [noSpelling('subscript')]);
  assert.deepEqual(errors({ ...video({ ...sup }, { ...sub }), attrs: {} } as DocumentBlock), [noSpelling('superscript')]);

  // With a source the errors stand in its order, each at its owner. The rules meet the footnote definition first,
  // and it stands last. No parsed label holds such a value, so both labels get theirs here.
  const source = '- a\n\n  <m video>[b](https://example.com/b)</m>\n\nc[^n]\n\n[^n]: [d](u)\n';
  assert.deepEqual(toldAfter(source, ({ children, footnotes }) => {
    Object.assign((children[0] as List).items[0]!.children[1]!, { label: [{ ...sub }] });
    Object.assign(footnotes[0]!.children[0]!, { children: [{ ...sup }] });
  }), [`1:1 ${noSpelling('subscript')}`, `7:1 ${noSpelling('superscript')}`]);
  // The fault stands where the inline value stands: in an attribution, after the code block of the region.
  assert.deepEqual(toldAfter(`> ${FENCE[0]}\n> ${FENCE[1]}\n-- [d](u)\n`, ({ children }) => {
    Object.assign((children[0] as QuoteRegion).attribution![0]!, { children: [{ ...sup }] });
  }), ['1:1 invalid code language', `1:1 ${noSpelling('superscript')}`]);
});

/**
 * The search for a start counts its work on a counter without a limit, and no other step of a check has one. While
 * `run` executes, `onSteps` sees each count of such a counter.
 */
function watchingSearch<T>(onSteps: (count: number) => void, run: () => T): T {
  const step = InlineWork.prototype.step;
  InlineWork.prototype.step = function (this: InlineWork, count = 1): void {
    if (this.limit === Infinity) onSteps(count);
    step.call(this, count);
  };
  try {
    return run();
  } finally {
    InlineWork.prototype.step = step;
  }
}

test('a host that refuses during the search for a start gives a resource result in every operation', () => {
  const source = 'p\n\n' + FENCE_SOURCE;
  assertFive(source, ['3:1 invalid code language']);
  const refuse = (): never => { throw new RangeError('the host refuses this step'); };
  // Nothing is thrown: each operation returns.
  const refused = watchingSearch(refuse, () => ({
    'strict mode': parse(source, { strict: true }).status,
    readBack: parse(source, { readBack: true }).status,
    'readBack with recovery': parse(source, { readBack: true, errorRecovery: true }).status,
    checkCanonical: checkCanonical(source).status,
    'markanto format': runFormat(source),
    'markanto adopt': runAdopt(source),
  }));
  const printed = { output: 'error[resource]: the host refuses this step', exitCode: 1 };
  assert.deepEqual(refused, {
    'strict mode': 'resource', readBack: 'resource', 'readBack with recovery': 'resource', checkCanonical: 'resource',
    'markanto format': printed, 'markanto adopt': printed,
  });
});

/** The counts of the search for a start while `checkCanonical` reads `source`, and the errors of that check. */
function searchCounts(source: string): { readonly counts: number[]; readonly told: string[] } {
  const counts: number[] = [];
  const checked = watchingSearch((count) => { counts.push(count); }, () => checkCanonical(source));
  return { counts, told: starts(checked.diagnostics) };
}

test('the search for a start counts each entry that it inspects, and the pass that builds the index of the source', () => {
  // `n` paragraphs stand before one fence without a spelling. The search inspects each block of the document before
  // it takes the fence, one step for each. Its first range builds the line index in one pass over the source.
  const samples = [16, 128, 1024].map((n) => {
    const source = 'p\n\n'.repeat(n) + FENCE_SOURCE;
    const { counts, told } = searchCounts(source);
    assert.deepEqual(told, [`semantic error ${2 * n + 1}:1`]);
    // One error needs no ordering, so the one count above a single step is that of the index.
    assert.deepEqual(counts.filter(count => count !== 1), [source.length + 1], `${n} paragraphs`);
    return { n, entries: counts.filter(count => count === 1).length };
  });
  // Each paragraph before the fault is one more entry: beside the paragraphs the search inspects the same few.
  const beside = samples.map(({ n, entries }) => entries - n);
  assert.ok(beside[0]! > 0 && beside.every(count => count === beside[0]), JSON.stringify(samples));
});

test('the search for a start counts each pass of its ordering', () => {
  // `n` fences without a spelling stand at starts that need two bytes, so the ordering takes two passes over the
  // errors. Each pass counts its entries and its 256 buckets at once. The other counts are the single steps of the
  // owner search and the pass that builds the index of the source.
  const n = 512;
  const source = (FENCE_SOURCE + '\n').repeat(n);
  assert.ok(source.length > 256 && source.length <= 65_536);
  const { counts, told } = searchCounts(source);
  assert.deepEqual(told, Array.from({ length: n }, (_, index) => `semantic error ${3 * index + 1}:1`));
  assert.deepEqual(counts.filter(count => count !== 1 && count !== source.length + 1), [n + 256, n + 256]);
});

test('the check does linear work when many footnote definitions hold a fault each', { timeout: 120_000 }, () => {
  // `n` definitions stand in another order than their references, and the tree lists them by reference (§11.7). Each
  // holds a carrier collision, so the check finds the faults in an order that is not the order of the source.
  const identifier = (index: number): string => String(100_000 + index);
  const family = (n: number): string => {
    const references = Array.from({ length: n }, (_, index) => `[^${identifier(index)}]`).join('');
    // 7919 is prime, and `n` is a power of two: every definition stands once.
    const definitions = Array.from({ length: n }, (_, place) => `[^${identifier(place * 7919 % n)}]: ${COLLISION}\n`).join('');
    return `p${references}\n\n${definitions}`;
  };
  for (const [name, check] of Object.entries(SOURCE_CHECKS)) {
    const samples = [128, 256, 512, 1024].map(n => {
      const source = family(n);
      const comparisons = countComparisons(() => {
        const sample = measuredReading(source, () => check(source));
        const told = starts(sample.result.diagnostics);
        // The definitions start on the lines 3 to n + 2, and `readBack` reports the first of them.
        const expected = Array.from({ length: name === 'readBack' ? 1 : n }, (_, place) => `semantic error ${place + 3}:1`);
        assert.deepEqual(told, expected, `${name}, ${n}`);
        return { length: source.length, units: sample.units };
      });
      // The errors are put in order by their starts, without a comparison of two of them.
      assert.equal(comparisons.count, 0, `${name}, ${n}`);
      return comparisons.result;
    });
    assertParseGrowth(samples, name);
  }
});

/** The calls of a comparison function by `Array.prototype.sort` while `run` executes, and the result of `run`. */
function countComparisons<T>(run: () => T): { readonly result: T; readonly count: number } {
  const sort = Array.prototype.sort;
  let count = 0;
  Array.prototype.sort = function <Entry>(this: Entry[], compare?: (first: Entry, second: Entry) => number): Entry[] {
    return sort.call(this, compare && ((first: Entry, second: Entry): number => {
      count += 1;
      return compare(first, second);
    })) as Entry[];
  };
  try {
    const result = run();
    return { result, count };
  } finally {
    Array.prototype.sort = sort;
  }
}
