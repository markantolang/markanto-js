import assert from 'node:assert/strict';
import test from 'node:test';

import { format, parse, semanticDocumentEquals, validate } from '../../src/index.ts';
import { generateAst, mulberry32 } from '../helpers/generate-ast.ts';

test('constructively valid hand-built ASTs satisfy the canonical-closure laws (N2)', () => {
  const r = mulberry32(0x5eed_a57);
  for (let n = 0; n < 2000; n += 1) {
    const document = generateAst(r);
    assert.equal(validate(document).status, 'ok', JSON.stringify(document));

    const formatted = format(document);
    assert.equal(formatted.status, 'ok', `#${n} validate ok but format ${formatted.status}`);

    const reparsed = parse(formatted.source);
    assert.equal(reparsed.status, 'ok', `#${n} canonical does not parse: ${JSON.stringify(formatted.source)}`);

    const eq = semanticDocumentEquals(document, reparsed.document);
    assert.equal(eq.status === 'ok' && eq.equal, true, `#${n} law-2 drift: ${JSON.stringify(formatted.source)}`);

    const again = format(reparsed.document);
    assert.equal(again.status === 'ok' && again.source, formatted.source, `#${n} law-3 not idempotent`);

    const strict = parse(formatted.source, { strict: true });
    assert.equal(strict.status, 'ok', formatted.source);
    assert.deepEqual(strict.document, document);
  }
});
