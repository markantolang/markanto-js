import assert from 'node:assert/strict';
import test from 'node:test';
import type { Document, Inline } from '../../src/ast.ts';
import { isDeepStrictEqual } from 'node:util';
import { characterReference } from '../../src/parser/inline/entities.ts';
import { InlineWork } from '../../src/parser/inline/work.ts';
import { parseWithWork } from '../../src/parser/parse.ts';
import { format, parse, validate } from '../../src/index.ts';
import { doc, paragraph, text } from '../helpers/ast-builders.ts';
import { generateAst, mulberry32 } from '../helpers/generate-ast.ts';
import { hostileTree } from '../helpers/hostile-tree.ts';
import { hostileRuns, hostileUnits } from '../helpers/inline-pieces.ts';
import { checkWrittenEscapes, writtenEscapes } from '../helpers/needed-escapes.ts';

/**
 * Spec 10.8: "The formatter inserts escapes only where needed to preserve the semantic AST." The oracle removes each
 * escape of a written document and reads again: one parse per escape, so it runs here and not in the writer.
 */
for (const generate of [hostileRuns, hostileUnits]) for (const structured of [false, true]) {
  for (const seed of [20261130, 7, 11]) {
    test(`every escape of a written ${generate.name} document is needed or ordered, ${structured ? 'Text between structure' : 'one Text'}, seed ${seed}`, () => {
      const { written, escapes, blocks, reasons, captionedMedia } = checkWrittenEscapes(generate(700, seed, structured));
      // The generator has to reach the writer: most one-Text runs are written, and they hold escapes.
      assert.ok(written >= (structured ? 350 : 700) && escapes >= 700, `${written} trees written, ${escapes} escapes`);
      const owners = generate === hostileRuns ? ['paragraph', 'heading', 'table', 'list', 'quoteRegion'] as const
        : ['paragraph', 'table', 'container', 'quoteRegion', 'imageBlock', 'downloadBlock', 'videoBlock', 'audioBlock', 'embedBlock'] as const;
      for (const owner of owners) assert.ok((blocks.get(owner) ?? 0) > 0, owner);
      for (const reason of ['needed', 'opener'] as const) assert.ok((reasons.get(reason) ?? 0) > 0, reason);
      if (generate === hostileUnits) {
        for (const kind of ['videoBlock', 'audioBlock', 'embedBlock']) assert.ok((captionedMedia.get(kind) ?? 0) > 0, kind);
        for (const reason of ['destination', 'pipe-led line'] as const) assert.ok((reasons.get(reason) ?? 0) > 0, reason);
      }
    });
  }
}

test('escapes in the generated and hostile AST streams have a reader or canonical cause', { timeout: 120_000 }, () => {
  for (const generate of [generateAst, hostileTree]) for (const seed of [20261130, 7, 11]) {
    const random = mulberry32(seed);
    const { written, escapes } = checkWrittenEscapes(Array.from({ length: 700 }, () => generate(random)));
    assert.ok(written > 0 && escapes > 0);
  }
});

const line = (children: Inline[]): Document => doc([paragraph(children)]);

test('one escape where the reader needs one: the forms the old writer wrote with two', () => {
  for (const [children, source] of [
    [[text('$`')], '$\\`'],
    [[text('<http://x>')], '<http\\://x>'],
    [[text('[^n]^')], '[\\^n]^'],
    [[text('x [a] [b](u)')], 'x [a] [b\\](u)'],
    [[{ type: 'inlineCode', value: 'c' }, text('$')], '`c`$'],
    [[{ type: 'inlineImage', src: 'u', alt: [text('a')] }, text('![')], '![a](u)!['],
    [[text('^'), { type: 'sup', value: 's' }], '^^s^'],
    [[{ type: 'sub', value: 'x' }, text('~')], '~x~~'],
    [[text('*'), { type: 'em', children: [text('x')] }, text('*')], '\\**x**'],
    [[{ type: 'mark', children: [text('=a')] }], '===a=='],
    [[text('\\')], '\\'],
  ] satisfies [Inline[], string][]) {
    const tree = line(children);
    assert.deepEqual(format(tree), { status: 'ok', source: source + '\n', diagnostics: [] });
    const strict = parse(source + '\n', { strict: true });
    assert.equal(strict.status, 'ok', source);
    assert.deepEqual(strict.document, tree);
  }
});

test('the forms the old writer wrote are no longer canonical', () => {
  for (const source of ['\\$\\`', '\\<http\\://x>', '\\[\\^n]^', 'x \\[a] \\[b](u)', '`c`\\$', '![a](u)\\![', '\\^^s^', '~x~\\~', '\\\\']) {
    assert.equal(parse(source + '\n').status, 'ok', source);
    const strict = parse(source + '\n', { strict: true });
    assert.equal(strict.status, 'invalid', source);
    assert.equal(strict.diagnostics[0]?.category, 'noncanonical');
  }
});

test('an escape the specification orders stands although the reader reads the same without it', () => {
  // Literal openers (10.10) and pipes in a cell (12.4) have ordered spellings.
  for (const [children, source] of [
    [[text('*'), { type: 'inlineCode', value: 'c' }], '\\*`c`'],
    [[text('--'), { type: 'sup', value: 's' }], '\\--^s^'],
    [[text('~~open')], '\\~~open'],
    [[text('**open')], '\\*\\*open'],
  ] satisfies [Inline[], string][]) {
    assert.deepEqual(format(line(children)), { status: 'ok', source: source + '\n', diagnostics: [] });
  }
  const table: Document = doc([{ type: 'table', alignments: ['default'], body: [],
    head: { type: 'tableRow', cells: [{ type: 'tableCell', children: [text('a | b')] }] } }]);
  assert.deepEqual(format(table), { status: 'ok', source: '| a \\| b |\n| --- |\n', diagnostics: [] });
});

test('one closing bracket protects several openers', () => {
  const tree = line([text('[[[](')]);
  assert.deepEqual(format(tree), { status: 'ok', source: '[[[\\](\n', diagnostics: [] });
  const alternate = '\\[\\[\\[](\n';
  assert.deepEqual(parse(alternate).document, tree);
  assert.equal(parse(alternate, { strict: true }).diagnostics[0]?.category, 'noncanonical');
});

test('every one-character delimiter run uses the fewest leftmost escapes', () => {
  for (const character of ['*', '_', '-', '+', '=', '~']) {
    for (const [left, right] of [['word', 'word'], ['x ', 'word'], ['x ', ' y'], ['word', ' y']] as const) {
      for (let count = 2; count <= 7; count++) {
        const tree = line([text(left + character.repeat(count) + right)]);
        let best: string | undefined;
        // Descending masks try the earlier escape first among equal-length candidates.
        for (let mask = 2 ** count - 1; mask >= 0; mask--) {
          let candidate = left;
          for (let bit = count - 1; bit >= 0; bit--) candidate += (mask & 2 ** bit ? '\\' : '') + character;
          candidate += right + '\n';
          if (best !== undefined && candidate.length >= best.length) continue;
          let opened = false;
          const work = new InlineWork(Infinity);
          work.observeReader = () => (_, delimiter) => { if (delimiter) opened = true; };
          const read = parseWithWork(candidate, {}, work);
          if (!opened && read.status === 'ok' && isDeepStrictEqual(read.document, tree)) best = candidate;
        }
        assert.deepEqual(format(tree), { status: 'ok', source: best, diagnostics: [] });
      }
    }
  }
});

test('word neighbours select the tag carrier for emphasis and a reference for a mark', () => {
  for (const [type, source] of [['em', 'é<i>x</i>y'], ['strong', 'é<b>x</b>y'], ['mark', '&eacute;==x==&#121;']] as const) {
    const tree = line([text('é'), { type, children: [text('x')] }, text('y')]);
    assert.deepEqual(format(tree), { status: 'ok', source: source + '\n', diagnostics: [] });
    assert.deepEqual(parse(source + '\n', { strict: true }).document, tree);
  }
  assert.deepEqual(format(line([text('2 * 3')])), { status: 'ok', source: '2 * 3\n', diagnostics: [] });
});

test('references use the shortest name, last in ASCII order on a tie, then decimal', () => {
  for (const [character, spelling] of [['<', '&lt;'], ['_', '&lowbar;'], ['\u00a0', '&nbsp;'], ['a', '&#97;']] as const) {
    assert.equal(characterReference(character.codePointAt(0)!), spelling);
  }
});

test('only an ASCII blank is trivia immediately before a footnote reference', () => {
  for (const blank of [' ', '\t', '\u00a0']) {
    const tree = doc([paragraph([text('x' + blank), { type: 'footnoteReference', identifier: 'n' }, text('(u)')])],
      [{ type: 'footnoteDefinition', identifier: 'n', children: [text('note')] }]);
    const written = format(tree);
    if (blank === '\u00a0') {
      // The nonbreaking space belongs to Text. The following parenthesis must leave the reference intact.
      assert.equal(written.status, 'ok');
      assert.equal(written.source, 'x\u00a0[^n]\\(u)\n\n[^n]: note\n');
      assert.deepEqual(parse(written.source, { strict: true }).document, tree);
    } else {
      assert.equal(written.status, 'invalid');
      assert.equal(validate(tree).status, 'invalid');
    }
  }
});

test('a shared run keeps the shortest spelling beside its structural closer', () => {
  for (const [type, character, source] of [
    ['deletion', '~', '~~b~~\\~~~'], ['strong', '*', '**b**\\***'],
  ] as const) {
    const tree = line([{ type, children: [text('b')] }, text(character.repeat(3))]);
    const written = format(tree);
    assert.equal(written.status, 'ok');
    assert.equal(written.source, source + '\n');
  }
});

test('the oracle distinguishes an escape inside a cell from the same bytes in paragraph text', () => {
  const tree = line([text('| x | y')]);
  const [escape] = writtenEscapes('| x \\| y\n', tree);
  assert.equal(escape?.reason, 'unneeded');
  // Removing the pipe's escape leaves an even backslash run and splits the cell.
  for (const value of ['a|b', 'a\\|b']) {
    const table = doc([{ type: 'table', alignments: ['default'], head: {
      type: 'tableRow', cells: [{ type: 'tableCell', children: [text(value)] }],
    }, body: [] }]);
    const written = format(table);
    assert.equal(written.status, 'ok');
    const pipe = [...writtenEscapes(written.source, table)].find(e => e.spelling === '\\|');
    assert.equal(pipe?.reason, 'needed', written.source);
  }
});

test('the initial nonempty label takes its ordered escape before a colon', () => {
  const tree = line([text('[a]: b')]);
  const [escape] = writtenEscapes('[a\\]: b\n', tree);
  assert.equal(escape?.reason, 'definition-like');
});
