import assert from 'node:assert/strict';
import test from 'node:test';

import { checkCanonical, validate, format, parse, semanticDocumentEquals } from '../../src/index.ts';
import { blockFragments } from '../helpers/block-fragments.ts';
import { checkBracketSpelling } from '../helpers/bracket-spelling.ts';
import { checkBracketWalk } from '../helpers/bracket-walk.ts';
import { hostileLine } from '../helpers/inline-pieces.ts';
import { measuredParse, measuredScan } from '../helpers/inline-scaling.ts';
import { generateSource, mulberry32 } from '../helpers/generate-source.ts';

test('every opener in generated inline sequences agrees with the recursive reference walk', () => {
  const random = mulberry32(23);
  let openers = 0;
  for (const source of ['[a [b] c](u)', '[x^[n]^](u)', '[x^2](a),[x^3](b)', '[a <i>b](u) c</i>',
    '[<m data-type=text data-value="]">a</m>](u)', '[a [\\^n] c](u)']) {
    openers += checkBracketWalk(source);
  }
  for (let i = 0; i < 1500; i++) {
    const opener = random() < 0.5 ? '[' : '![';
    const source = opener + '<i>' + hostileLine(random, 3) + '</i>](u) ' + hostileLine(random, 2) + '](v)';
    openers += checkBracketWalk(source);
    const read = parse(source);
    if (read.status !== 'ok') continue;
    assert.equal(validate(read.document).status, 'ok', source);
    const written = format(read.document);
    assert.equal(written.status, 'ok', source);
    const strict = parse(written.source, { strict: true });
    assert.equal(strict.status, 'ok', source);
    checkBracketSpelling(written.source, strict);
    assert.deepEqual(strict.document, read.document, source);
    assert.deepEqual(format(strict.document!), written);
  }
  for (const fragment of blockFragments(256, 23)) {
    for (const line of fragment.split('\n')) openers += checkBracketWalk(line);
  }
  assert.ok(openers > 1500);
});

/**
 * Deterministic multi-phase closure check. A seeded generator composes
 * documents from Phase 2–7 surface constructs (inline emphasis / code / links /
 * images / footnote references / math, lists, quotes, lined + fenced
 * containers, Grids, tables, block resources) and asserts the four laws of
 * spec §7.2 for each generated document:
 *
 *  1. `parse` of the canonical form reproduces the same semantic AST;
 *  2. `format` is byte-idempotent;
 *  3. the tolerated surface and its canonical form converge;
 *  4. canonical output is valid strict input.
 *
 * `test/unit/parser-roundtrip.test.ts` is the narrower Phase-1 version. The
 * seed is fixed so any failure reproduces exactly.
 */

test('multi-phase generated documents satisfy the four canonical laws', { timeout: 120_000 }, () => {
  const r = mulberry32(0x5eed_1234);
  let checked = 0;
  for (let n = 0; n < 1500; n += 1) {
    const source = generateSource(r);
    for (const line of source.split('\n')) checkBracketWalk(line);

    const first = measuredParse(source).result;
    if (first.status !== 'ok') continue; // tolerated-surface generator may still emit an invalid combination
    checked += 1;

    assert.equal(measuredScan(() => validate(first.document)).result.status, 'ok');
    measuredScan(() => checkCanonical(source));
    const formatted = measuredScan(() => format(first.document)).result;
    assert.equal(formatted.status, 'ok', `#${n} format failed for ${JSON.stringify(source)}`);
    if (formatted.status !== 'ok') continue;

    const strict = parse(formatted.source, { strict: true });
    assert.equal(
      strict.status, 'ok',
      `#${n} LAW4 strict rejects canonical ${JSON.stringify(formatted.source)}: ${
        strict.status === 'invalid' ? strict.diagnostics[0]?.message : strict.status}`,
    );
    if (strict.status !== 'ok') continue;
    checkBracketSpelling(formatted.source, strict);

    const eq = semanticDocumentEquals(first.document, strict.document);
    assert.equal(eq.status === 'ok' && eq.equal, true, `#${n} LAW1 semantic drift for ${JSON.stringify(source)} -> ${JSON.stringify(formatted.source)}`);

    const again = format(strict.document);
    assert.equal(again.status === 'ok' && again.source, formatted.source, `#${n} LAW2 not idempotent for ${JSON.stringify(formatted.source)}`);

    const reNormal = parse(formatted.source);
    assert.equal(reNormal.status, 'ok', `#${n} LAW3 canonical fails normal parse`);
    if (reNormal.status === 'ok') {
      const eq2 = semanticDocumentEquals(strict.document, reNormal.document);
      assert.equal(eq2.status === 'ok' && eq2.equal, true, `#${n} LAW3 normal/strict AST diverge on canonical`);
    }
  }
  // The tolerated-surface generator can emit invalid combinations; a large
  // majority must still parse or the harness is not exercising the pipeline.
  assert.ok(checked >= 800, `only ${checked} / 1500 generated documents parsed; generator too lossy`);
});
