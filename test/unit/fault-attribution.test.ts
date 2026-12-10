/**
 * Where the source-backed check reports a document without a canonical spelling: at the block that holds the fault
 * by §7.9 "Where an error starts" (docs/PARSER_CONTRACT.md, "`readBack` and the formatter domain").
 *
 * A generator builds each source from parts and counts lines, columns and offsets as it joins them. It knows where
 * it placed each fault, so no expected start comes from the parser. Real faults are used where the language has
 * them. The seam of the writer (`test/helpers/writer-seam.ts`) reaches the three ways in which a spelling fails
 * without a rule that explains it: refused, written as text that does not parse, written as another tree.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { Container, Document, DocumentBlock, Grid, GridCell, List, ListItem, Paragraph, QuoteRegion, Table, TableRow } from '../../src/ast.ts';
import { runAdopt, runFormat } from '../../src/cli.ts';
import * as api from '../../src/index.ts';
import { checkCanonical, parse, validate } from '../../src/index.ts';
import type { Diagnostic, SourceAnnotations } from '../../src/index.ts';
import { checkParsedSpelling } from '../../src/parser/canonical.ts';
import { InlineWork } from '../../src/parser/inline/work.ts';
import { PART_FIELDS } from '../../src/shared/tree-pairs.ts';
import { domainDiagnostics } from '../../src/validator/validate.ts';
import { loadCorpus } from '../helpers/corpus.ts';
import { withRefusedFinding } from '../helpers/finding-seam.ts';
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
  // Two paragraphs where one stood: the sequence around the block has another length.
  ['longer', { written: 'one\n\ntwo' }],
]);
/** A table whose body cell is one of these words is written through the seam, with the fault inside the table. */
const TABLE_SEAM = new Map<string, WritingFault>([
  ['refused', 'refused'],
  ['unreadable', { written: '| h |\n| --- |\n| x[^seam] |' }],
  ['another', { written: '| h |\n| --- |\n| another text |' }],
  ['longer', { written: '| h |\n| --- |\n| one |\n| two |' }],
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
 * block starts, after `indent` spaces. `holder` is that line for the owner of the sequence around the inner block,
 * and `document` when the document holds that sequence. A holder starts in column 1.
 */
interface Part {
  readonly lines: readonly string[];
  readonly owner?: number;
  readonly indent?: number;
  readonly holder?: number | 'document';
}

const indented = (inner: readonly string[], marker: string): string[] =>
  inner.map((line, index) => (index === 0 ? marker : ' '.repeat(marker.length)) + line);
const quoted = (inner: readonly string[]): string[] => inner.map(line => '> ' + line);

/** Every place for a block, by name. The inner block may begin an item only when it is a paragraph. */
const PLACEMENTS: Record<string, (inner: readonly string[]) => Part> = {
  'in the document': inner => ({ lines: inner, owner: 0, holder: 'document' }),
  // A block starts at its first character that is no space (§7.9, "Block start").
  'after three spaces in the document': inner => ({ lines: inner.map(line => '   ' + line), owner: 0, indent: 3, holder: 'document' }),
  'first in a list item': inner => ({ lines: ['- a', ...indented(inner, '- ')], owner: 0, holder: 0 }),
  'later in a list item': inner => ({ lines: ['- a', '', ...indented(inner, '  ')], owner: 0, holder: 0 }),
  'in a nested list': inner => ({ lines: ['- a', ...indented(inner, '  - ')], owner: 0, holder: 0 }),
  'in a quote region': inner => ({ lines: ['> a', '>', ...quoted(inner)], owner: 0, holder: 0 }),
  'in a list in a quote region': inner => ({ lines: ['> - a', ...quoted(indented(inner, '- '))], owner: 0, holder: 0 }),
  'in a lined container': inner => ({ lines: ['note T', '___', '', 'a', '', ...inner, '___'], owner: 5, holder: 0 }),
  'in a fenced container': inner => ({ lines: [':::', 'a', '', ...inner, ':::'], owner: 3, holder: 0 }),
  'in a Grid cell': inner => ({ lines: [':::', 'a', '--', 'b', '', ...inner, ':::'], owner: 5, holder: 0 }),
  'in a list in a Grid cell': inner => ({ lines: [':::', 'a', '--', '- b', ...indented(inner, '- '), ':::'], owner: 3, holder: 3 }),
  // The table is the block that the seam writes, and the fault lies in its cell or its rows.
  'in a table cell': inner => ({ lines: ['| h |', '| --- |', `| ${inner[0]} |`], owner: 0, holder: 0 }),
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
  /** The start of each part's owner and holder, by the index of the part. */
  readonly owners: readonly (Start | undefined)[];
  readonly holders: readonly (Start | undefined)[];
  /** The length of the source in UTF-16 units, without a BOM. */
  readonly length: number;
}

/** Join parts with one blank line between them, and count where each mark of a part starts. A BOM has no offset (§7.9). */
function place(parts: readonly Part[], { bom, newline }: Dressing): Placed {
  const lines: string[] = [];
  const owners: (Start | undefined)[] = [];
  const holders: (Start | undefined)[] = [];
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
    holders.push(part.holder === 'document' ? DOCUMENT_START : part.holder === undefined ? undefined : starts[part.holder]!);
  }
  return { source: (bom ? '\uFEFF' : '') + lines.map(line => line + newline).join(''), owners, holders, length: offset };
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
    ['longer', 'the written source reads back as another tree'],
  ]);
});

for (const dressing of DRESSINGS) {
  test(`a fault starts at its owner in every place, ${dressing.name}`, () => {
    let cases = 0;
    for (const [where, placement] of Object.entries(PLACEMENTS)) {
      const run = (fault: string, inner: readonly string[], mark: 'owners' | 'holders'): void => {
        const placed = place([{ lines: [dressing.intro] }, placement(inner), END], dressing);
        assertFaults(`${fault} ${where}`, placed, [placed[mark][1]!]);
        cases += 1;
      };
      // A sequence of another length is a fault of what holds the sequence. Any other fault is the block's.
      for (const kind of SEAM_KINDS) run(kind, [kind], kind === 'longer' ? 'holders' : 'owners');
      run('a carrier collision', [COLLISION], 'owners');
      if (!PARAGRAPH_ONLY.includes(where)) run('a fence language', FENCE, 'owners');
    }
    assert.equal(cases, 12 * 5 + 7);
  });

  test(`a fault starts at its owner after a prefix that changes how it is written, ${dressing.name}`, () => {
    const prefixes: Record<string, Part[]> = {
      // Written first, this container would start the document with U+FEFF and have no spelling.
      'a container whose TYPE starts with U+FEFF': [{ lines: ['\uFEFFnote', '___', '', 'x', '___'] }],
      // The sublist makes the writer replace the line that it has written for the item. A paragraph keeps the
      // list apart from a list that follows.
      'a list whose header line is replaced': [{ lines: ['- a \\|', '  - |'] }, { lines: ['between'] }],
      'a footnote definition that moves to the end': [{ lines: ['q[^n]'] }, { lines: ['[^n]: note'] }],
    };
    for (const [name, prefix] of Object.entries(prefixes)) {
      for (const where of ['in the document', 'later in a list item', 'in a Grid cell']) {
        const parts = (inner: readonly string[]): Part[] => [{ lines: [dressing.intro] }, ...prefix, PLACEMENTS[where]!(inner), END];
        for (const [fault, inner] of [...SEAM_KINDS.map(kind => [kind, [kind]] as const), ['a fence language', FENCE] as const]) {
          const placed = place(parts(inner), dressing);
          const mark = fault === 'longer' ? placed.holders : placed.owners;
          assertFaults(`${fault} ${where} after ${name}`, placed, [mark[parts(inner).length - 2]!]);
        }
      }
    }
  });

  test(`two faults are reported in source order, around a footnote definition that moves, ${dressing.name}`, () => {
    const plain: Part = { lines: [dressing.intro] };
    const intro: Part = { lines: [dressing.intro + '[^n]'] };
    const definition: Part = { lines: ['[^n]: note'] };
    const fence = PLACEMENTS['in a fenced container']!(FENCE);
    const collision = PLACEMENTS['in a table cell']!([COLLISION]);
    /** The parts at `faults` hold a fault each, in this order. */
    const check = (name: string, parts: readonly Part[], faults: readonly number[], mark: 'owners' | 'holders' = 'owners'): void => {
      const placed = place(parts, dressing);
      assertFaults(name, placed, faults.map(index => placed[mark][index]!));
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

    // The writer, the reader and the comparison each stop at the first failure, so one error names the first block.
    for (const kind of SEAM_KINDS) {
      const mark = kind === 'longer' ? 'holders' : 'owners';
      const seam = PLACEMENTS['in a quote region']!([kind]);
      const later = PLACEMENTS['in a lined container']!([kind]);
      check(`${kind} twice`, [intro, seam, definition, later], [1], mark);
      check(`${kind} before the definition`, [intro, seam, definition, END], [1], mark);
      check(`${kind} after the definition`, [intro, definition, later], [2], mark);
      // A rule gives an error for the fence, so the error of the failed spelling does not stand beside it.
      check(`${kind} before a fence`, [intro, seam, definition, fence], [3]);
      check(`${kind} after a fence`, [intro, fence, definition, later], [1]);
    }
  });

  test(`a failure that the candidate shows outside the faulty block starts at the node that wrote that place, ${dressing.name}`, () => {
    const intro: Part = { lines: [dressing.intro + '[^n]'] };
    const definition: Part = { lines: ['[^n]: note'], owner: 0 };
    const seam: Part = { lines: ['seam'] };
    const container: Part = { lines: [':::', 'a', '', 'seam', ':::'], owner: 0 };
    for (const [written, message, parts, owner] of [
      // The seam writes a second definition of [^n]. The reader refuses the later one, which the writer has moved
      // to the end of the candidate. Its place in the source is that of the definition, before or after the block.
      ['x\n\n[^n]: again', 'duplicate footnote definition [^n]', [intro, definition, seam, END], definition],
      ['x\n\n[^n]: again', 'duplicate footnote definition [^n]', [intro, seam, END, definition], definition],
      // The seam writes a closing fence. The reader then finds the fence that the container wrote unclosed.
      [':::', 'unclosed fenced container', [intro, container, definition], container],
    ] as const) {
      const placed = place(parts, dressing);
      const start = placed.owners[parts.indexOf(owner)]!;
      withWritingFaults(block => paragraphText(block) === 'seam' ? { written } : undefined, () => {
        const strict = parse(placed.source, { strict: true });
        assert.deepEqual(strict.diagnostics.map(entry => entry.message), ['the written source fails to parse: ' + message]);
        for (const result of [strict, parse(placed.source, { readBack: true }), checkCanonical(placed.source)]) {
          assert.deepEqual(reported(result.diagnostics), semanticErrors([start]), message);
        }
      });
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

// --- Order, explanation and the search for a start ------------------------------------------------------------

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
    // No rule refuses a value: the failure of each step gives its error, at the owner of its block.
    for (const [kind, message] of Object.entries(SEAM_MESSAGES)) assertFive(`p\n\n${kind}\n`, [`3:1 ${message}`]);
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
  // The two lists would join, and the definition is written as a paragraph: the candidate has as many blocks as
  // the tree, and its first difference lies in the first list.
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
});

/** Split the list of two items in the second cell of a Grid into two lists, which no parsed cell holds. */
function splitList(container: Container): GridCell {
  const cell = (container.children[0] as Grid).rows[0]!.cells[1]!;
  const [first, second] = (cell.children[0] as List).items;
  cell.children = [{ type: 'list', kind: 'unordered', items: [first] }, { type: 'list', kind: 'unordered', items: [second!] }];
  return cell;
}

test('the fault of a part stands where the part starts, and its error where the owner starts', () => {
  const language = 'invalid code language';
  const told = (source: string, change: (blocks: DocumentBlock[]) => void): string[] => {
    const read = parse(source);
    assert.equal(read.status, 'ok', source);
    change(read.document.children);
    return checkParsedSpelling(source, read.document, read.annotations).diagnostics
      .map(({ message, range }) => `${range?.start.line}:${range?.start.column} ${message}`);
  };
  // No parsed list has an item that a rule refuses, so the second item gets a number here. The code block of the
  // first item stands before it, and the list owns both faults.
  assert.deepEqual(told(`- a\n\n  ${FENCE[0]}\n  ${FENCE[1]}\n- b\n`, ([list]) => { (list as List).items[1]!.value = 2; }),
    [`1:1 ${language}`, '1:1 invalid list item, number or boundary']);
  // No parsed Grid cell has two lists that would join, so the list of the second cell is split here. The code
  // block of the first cell owns its fault, and the container owns the fault of its cell.
  assert.deepEqual(told(`:::\n${FENCE[0]}\n${FENCE[1]}\n--\n- a\n- b\n:::\n`, ([container]) => { splitList(container as Container); }),
    [`2:1 ${language}`, '1:1 adjacent lists in grid cell']);
});

test('the check writes a document once, and each step names its node from that writing', () => {
  // This host refuses to expand a block a second time. No check asks for it: the first writing keeps the node at
  // which the writer gave up, and the record of its lines.
  const once = (fault: WritingFault) => {
    const expanded = new Set<DocumentBlock>();
    return (block: DocumentBlock): WritingFault | undefined => {
      if (expanded.has(block)) throw new RangeError('the host refuses a second writing');
      expanded.add(block);
      return paragraphText(block) === 'q' ? fault : undefined;
    };
  };
  withWritingFaults(once('refused'), () => assertFive('p\n\nq\n', [`3:1 ${SEAM_MESSAGES.refused}`]));
  withWritingFaults(once({ written: 'x[^seam]' }), () => assertFive('p\n\nq\n', [`3:1 ${SEAM_MESSAGES.unreadable}`]));
});

test('a host that refuses a step of the search for a start changes no verdict', () => {
  const language = 'invalid code language';
  for (const [source, errors] of [
    ['p\n\n' + FENCE_SOURCE, [`3:1 ${language}`]],
    ['p\n\n' + FENCE_SOURCE + '\n' + FENCE_SOURCE, [`3:1 ${language}`, `6:1 ${language}`]],
    ['p\n\nrefused\n', [`3:1 ${SEAM_MESSAGES.refused}`]],
    ['p\n\nrefused\n\n' + FENCE_SOURCE, [`5:1 ${language}`]],
    ['p\n\nunreadable\n', [`3:1 ${SEAM_MESSAGES.unreadable}`]],
    ['p\n\n- a\n- another\n', [`3:1 ${SEAM_MESSAGES.another}`]],
  ] as const) {
    const run = () => withWritingFaults(seamFault, () => ({
      told: fiveOperations(source),
      statuses: [parse(source, { strict: true }).status, parse(source, { readBack: true }).status, checkCanonical(source).status],
      recovered: parse(source, { readBack: true, errorRecovery: true }),
    }));
    withWritingFaults(seamFault, () => assertFive(source, errors));
    /** The start and the message of an error that an operation told. */
    const split = (error: string): [start: string, message: string] =>
      [error.slice(0, error.indexOf(' ')), error.slice(error.indexOf(' ') + 1).replace(NO_FORM, '')];
    const known = errors.map(split);

    let refusals = 0;
    for (let refused = 1; ; refused += 1) {
      // No error is thrown: each operation returns.
      const { result, steps } = withRefusedFinding(refused, run);
      if (steps < refused) break;
      refusals += 1;
      const name = `step ${refused} of ${JSON.stringify(source)}`;
      assert.deepEqual(result.statuses, ['invalid', 'invalid', 'invalid'], name);
      assert.ok(result.recovered.status === 'invalid' && result.recovered.recovery, name);
      for (const [operation, told] of Object.entries(result.told)) {
        // The same errors, of which `readBack` names one. Each starts where its owner starts, or at the document
        // when the host refused the search.
        const found = told.map(split);
        if (operation === 'readBack') assert.equal(found.length, 1, `${operation}, ${name}`);
        else assert.deepEqual(found.map(([, message]) => message).sort(), known.map(([, message]) => message).sort(), `${operation}, ${name}`);
        for (const [start, message] of found) {
          assert.ok(known.some(([own, text]) => text === message && (start === own || start === '1:1')), `${operation}, ${name}: ${start} ${message}`);
        }
      }
    }
    assert.ok(refusals > 0, `the search for a start of ${JSON.stringify(source)} takes steps`);
  }
});

test('a host that refuses every range leaves the errors of the verdict as the check made them', () => {
  const source = 'p\n\n' + FENCE_SOURCE;
  const read = parse(source);
  assert.equal(read.status, 'ok');
  const refuse = (): never => { throw new RangeError('the host refuses this range'); };
  // Without the lookup that finds the owners, each error starts at the document.
  const noOwners: SourceAnnotations = { offsetUnit: read.annotations.offsetUnit, has: refuse, forNode: node => read.annotations.forNode(node) };
  assert.deepEqual(reported(checkParsedSpelling(source, read.document, noOwners).diagnostics), semanticErrors([DOCUMENT_START]));
  // Without any range, no error has a start, and the verdict stands.
  const noRanges: SourceAnnotations = { offsetUnit: read.annotations.offsetUnit, has: refuse, forNode: refuse };
  const checked = checkParsedSpelling(source, read.document, noRanges);
  assert.deepEqual([checked.status, checked.diagnostics.map(entry => [entry.category, entry.message, entry.range])],
    ['invalid', [['semantic', 'invalid code language', undefined]]]);
});

test('the first difference follows the source, whatever the order of the properties of a node', () => {
  // The seam writes the paragraph of the header and that of the row as another text: the header comes first.
  const source = 'p\n\n:::\nhead\n::\nbody\n:::\n';
  const other = (block: DocumentBlock): WritingFault | undefined =>
    ['head', 'body'].includes(paragraphText(block) ?? '') ? { written: 'other' } : undefined;
  for (const order of [['header', 'rows'], ['rows', 'header']] as const) {
    const read = parse(source);
    assert.equal(read.status, 'ok');
    const grid = (read.document.children[1] as Container).children[0] as Grid;
    const parts = { header: grid.header, rows: grid.rows };
    delete (grid as Partial<Grid>).header;
    delete (grid as Partial<Grid>).rows;
    for (const field of order) Object.assign(grid, { [field]: parts[field] });
    assert.deepEqual(Object.keys(grid).filter(field => field === 'header' || field === 'rows'), order);
    const checked = withWritingFaults(other, () => checkParsedSpelling(source, read.document, read.annotations));
    assert.deepEqual(starts(checked.diagnostics), ['semantic error 4:1'], order.join(' before '));
  }
});

test('every field that holds the parts of a node has its place in the source order', () => {
  // The search for the first difference visits the fields of `PART_FIELDS` in their order, after every other field.
  const unplaced = new Set<string>();
  const { fixtures } = loadCorpus();
  const isNode = (value: unknown): boolean => typeof value === 'object' && value !== null && typeof (value as { type?: unknown }).type === 'string';
  for (const fixture of fixtures.values()) {
    const read = typeof fixture.input === 'string' ? parse(fixture.input) : undefined;
    const pending: unknown[] = [fixture.semanticAst, read?.status === 'ok' ? read.document : undefined];
    while (pending.length > 0) {
      const value = pending.pop();
      if (typeof value !== 'object' || value === null) continue;
      for (const [field, part] of Object.entries(value)) {
        // Attributes hold the author's strings: `<m data-type=x>` is no node.
        if (field === 'attrs') continue;
        if (!Array.isArray(value) && (isNode(part) || Array.isArray(part) && part.some(isNode)) && !PART_FIELDS.includes(field)) unplaced.add(field);
        pending.push(part);
      }
    }
  }
  assert.deepEqual([...unplaced], []);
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
