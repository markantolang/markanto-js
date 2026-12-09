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

import type { DocumentBlock } from '../../src/ast.ts';
import * as api from '../../src/index.ts';
import { checkCanonical, parse } from '../../src/index.ts';
import type { Diagnostic } from '../../src/index.ts';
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
      // A rule that explains a fault also explains the failed spelling, so only its fault is reported.
      check(`${kind} before a fence`, [intro, seam, definition, fence], [3]);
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
