import assert from 'node:assert/strict';
import test from 'node:test';

import { format, parse, semanticDocumentEquals } from '../../src/index.ts';
import { blockTree, blocks, endOfInput, insideInput, lineColumns, lineLengths, rangeLawFault, type Range } from '../helpers/block-ranges.ts';
import { loadCorpus, type Fixture } from '../helpers/corpus.ts';
import { parseInput, rangesAt } from '../helpers/run-examples.ts';

/**
 * Checks validity, the ordered diagnostics and each stated error start for every fixture and mode,
 * then the four §7.2 laws, the stated block ranges and the range laws of §7.9 for each accepted surface.
 * Every syntax and semantic error starts in the input, and a rejected text keeps the range laws in its
 * recovery tree.
 *
 *  1. canonical form parses back to the same semantic AST (normal and strict);
 *  2. `format` is byte-idempotent;
 *  3. tolerated surface and canonical form converge;
 *  4. canonical output is valid strict input.
 */

const { families, fixtures } = loadCorpus();
assert.ok(fixtures.size > 300, `expected the full corpus, found ${fixtures.size}`);

function checkFixture(fixture: Fixture, group: string): void {
  for (const mode of ['normal', 'strict'] as const) {
    const expected = fixture.expect[mode];
    if (typeof fixture.input !== 'string') assert.equal(expected.valid, false, 'byte array must be rejected');
    const first = parseInput(fixture.input, mode === 'strict');
    assert.equal(first.status, expected.valid ? 'ok' : 'invalid', `${mode} parse: ${describe(first)}`);
    const stated = expected.diagnostics ?? [];
    const reported = first.diagnostics.map(({ category, severity, range }, index) =>
      stated[index]?.start ? { category, severity, start: lineColumns(range)?.start } : { category, severity });
    assert.deepEqual(reported, stated, `${mode} diagnostics: ${first.diagnostics.map((diagnostic) => diagnostic.message).join(' | ')}`);
    for (const { category, severity, range } of first.diagnostics) {
      if (severity !== 'error' || (category !== 'syntax' && category !== 'semantic')) continue;
      const start = lineColumns(range)?.start;
      assert.ok(start && insideInput(start, lineLengths(fixture.input)), `${mode} ${category} error without a start in the input`);
    }
    if (typeof fixture.input === 'string' && !expected.valid) {
      const recovered = parse(fixture.input, { strict: mode === 'strict', errorRecovery: true });
      if (recovered.status === 'invalid' && recovered.recovery) {
        const rangeOf = (node: object) => lineColumns(recovered.annotations.forNode(node)?.range);
        assert.equal(rangeLawFault(blockTree(recovered.recovery), rangeOf, endOfInput(fixture.input)), null, `${mode} recovery range law`);
      }
    }
    if (!expected.valid || first.status !== 'ok') continue;
    assert.equal(rangeLawFault(blockTree(first.document), node => lineColumns(first.annotations.forNode(node)?.range),
      endOfInput(fixture.input)), null, `${mode} range law`);
    assert.deepEqual(rangesAt(first, Object.keys(fixture.ranges ?? {})), fixture.ranges ?? {}, `${mode} stated ranges`);

    const formatted = format(first.document);
    assert.equal(formatted.status, 'ok', `${mode} format: ${describe(formatted)}`);
    assert.equal(formatted.source, expected.canonical, `${mode} canonical output`);

    // Law 4.
    const strict = parse(formatted.source, { strict: true });
    assert.equal(strict.status, 'ok', `${mode} LAW4 canonical not valid strict input: ${describe(strict)}`);

    // Law 2.
    const again = format(strict.document);
    assert.deepEqual(again, formatted, `${mode} LAW2 idempotence`);

    // Law 1.
    const eq = semanticDocumentEquals(first.document, strict.document);
    assert.deepEqual(eq, { status: 'ok', equal: true }, `${mode} LAW1 closure`);

    // Tolerance records pin the exact tree of every accepted input.
    if (fixture.semanticAst !== undefined || group === 'tolerance') {
      assert.deepEqual(first.document, fixture.semanticAst, `${mode} stored semanticAst mismatch`);
    }
  }
}

for (const [group, cases] of families) {
  for (const fixture of cases) test(`corpus law sweep: ${fixture.id}`, () => checkFixture(fixture, group));
}

test('the sweep catches a record missing a diagnostic required by a specification example', () => {
  for (const [id, mode] of [['inline.tag-like.warns', 'normal'], ['inline.link.committed-space', 'strict']] as const) {
    const fixture = fixtures.get(id)!;
    const expect = { ...fixture.expect, [mode]: { ...fixture.expect[mode], diagnostics: [] } };
    assert.throws(() => checkFixture({ ...fixture, expect }, 'inline'), { message: new RegExp(`^${mode} diagnostics:`, 'u') });
  }
});

test('the sweep catches a stated range and a stated error start that the parser does not give', () => {
  const ranged = fixtures.get('position.block.id-suffix')!;
  checkFixture(ranged, 'positions');
  const shorter = { ...ranged.ranges, '/children/0': { start: { line: 1, column: 1 }, end: { line: 1, column: 11 } } };
  assert.throws(() => checkFixture({ ...ranged, ranges: shorter }, 'positions'), { message: /^normal stated ranges/u });

  const rejected = fixtures.get('position.error.quote-line')!;
  checkFixture(rejected, 'positions');
  const elsewhere = { valid: false as const, diagnostics: [{ category: 'syntax' as const, severity: 'error' as const, start: { line: 1, column: 1 } }] };
  for (const mode of ['normal', 'strict'] as const) {
    assert.throws(() => checkFixture({ ...rejected, expect: { ...rejected.expect, [mode]: elsewhere } }, 'positions'),
      { message: new RegExp(`^${mode} diagnostics:`, 'u') });
  }
});

test('the range laws hold for footnote definitions out of source order and name each kind of breach', () => {
  // The second definition is referenced first, so the tree lists it first (§11.7).
  const source = 'A[^b] and[^a]\n\n- B\n- C\n\n[^a]: One\n[^b]: Two\n\nD\n';
  const result = parse(source);
  assert.equal(result.status, 'ok');
  const tree = blockTree(result.document);
  const at = (l1: number, c1: number, l2: number, c2: number): Range => ({ start: { line: l1, column: c1 }, end: { line: l2, column: c2 } });
  const fault = (changes: Record<string, Range | undefined> = {}, end = endOfInput(source)) => {
    const moved = new Map(blocks(tree).filter(place => place.pointer in changes).map(place => [place.node, changes[place.pointer]]));
    return rangeLawFault(tree, node => moved.has(node) ? moved.get(node) : lineColumns(result.annotations.forNode(node)?.range), end);
  };
  assert.equal(fault(), null);
  assert.deepEqual(blocks(tree).filter(place => place.type === 'footnoteDefinition').map(place => result.annotations.forNode(place.node)!.range.start.line), [7, 6]);

  assert.equal(fault({ '/children/1/items/0': undefined }), 'listItem at "/children/1/items/0" has no range');
  assert.equal(fault({ '/children/2': at(9, 2, 9, 1) }), 'paragraph at "/children/2" 9:2-9:1 ends before it starts');
  assert.equal(fault({}, { line: 10, column: 2 }), 'document at "" 1:1-10:1 does not cover the input 1:1-10:2');
  assert.equal(fault({ '': at(1, 2, 10, 1) }), 'document at "" 1:2-10:1 does not cover the input 1:1-10:1');
  assert.equal(fault({ '/children/1/items/1': at(4, 1, 5, 1) }),
    'listItem at "/children/1/items/1" 4:1-5:1 outside list at "/children/1" 3:1-4:4');
  assert.equal(fault({ '/children/1/items/0/children/0': at(2, 1, 3, 4) }),
    'paragraph at "/children/1/items/0/children/0" 2:1-3:4 outside listItem at "/children/1/items/0" 3:1-3:4');
  assert.equal(fault({ '/children/1/items/0': at(3, 1, 4, 2) }),
    'listItem at "/children/1/items/1" 4:1-4:4 starts before the end of listItem at "/children/1/items/0" 3:1-4:2');
  assert.equal(fault({ '/children/0': at(9, 1, 9, 2), '/children/2': at(1, 1, 1, 14) }),
    'list at "/children/1" 3:1-4:4 starts before the end of paragraph at "/children/0" 9:1-9:2');
  assert.equal(fault({ '/footnotes/1': at(4, 3, 6, 10) }),
    'footnoteDefinition at "/footnotes/1" 4:3-6:10 overlaps list at "/children/1" 3:1-4:4');
  assert.equal(fault({ '/footnotes/0': at(6, 5, 7, 10) }),
    'footnoteDefinition at "/footnotes/0" 6:5-7:10 overlaps footnoteDefinition at "/footnotes/1" 6:1-6:10');
});

test('in a recovery tree an error block may stand out of source order, and may not overlap', () => {
  // The error block of the second definition follows the paragraph that stands after it in the source.
  const source = 'Text.[^x]\n\n[^x]: First.\n[^x]: Second.\n\nLater.\n';
  const result = parse(source, { errorRecovery: true });
  assert.ok(result.status === 'invalid' && result.recovery);
  const tree = blockTree(result.recovery);
  const [, later, error] = tree.lists[0]!.parts;
  assert.deepEqual([later?.type, error?.type], ['paragraph', 'errorBlock']);
  const rangeOf = (node: object) => lineColumns(result.annotations.forNode(node)?.range);
  assert.deepEqual(rangeOf(error!.node), { start: { line: 4, column: 1 }, end: { line: 4, column: 14 } });
  assert.equal(rangeLawFault(tree, rangeOf, endOfInput(source)), null);
  const overlapping = (node: object) => node === error!.node ? { start: { line: 4, column: 1 }, end: { line: 6, column: 2 } } : rangeOf(node);
  assert.equal(rangeLawFault(tree, overlapping, endOfInput(source)),
    'paragraph at "/children/1" 6:1-6:7 overlaps errorBlock at "/children/2" 4:1-6:2');
});

test('every accepting tolerance case supplies an exact snapshot', () => {
  const { semanticAst: _, ...fixture } = families.get('tolerance')!.find(item => item.expect.normal.valid)!;
  assert.throws(() => checkFixture(fixture, 'tolerance'), /normal stored semanticAst mismatch/u);
});

test('a byte array cannot describe an accepting transport case', () => {
  const fixture = fixtures.get('transport.final-lf.single-canonical')!;
  assert.ok(typeof fixture.input === 'string');
  const input = Array.from(Buffer.from(fixture.input));
  assert.throws(() => checkFixture({ ...fixture, input }, 'transport'), /byte array must be rejected/u);
});

function describe(result: { status: string; diagnostics?: readonly { message?: string; category?: string }[] }): string {
  const first = result.diagnostics?.[0];
  return first === undefined ? result.status : `${result.status} ${first.category ?? ''} ${first.message ?? ''}`.trim();
}
