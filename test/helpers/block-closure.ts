import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import type { Document } from '../../src/ast.ts';
import type { CanonicalFormatResult } from '../../src/parser-contract.ts';
import { inlinePlanner } from '../../src/formatter/inline.ts';
import { walkBlockScopes } from '../../src/validator/validate.ts';
import { checkBracketSpelling } from './bracket-spelling.ts';
import { workFor } from './measure-work.ts';
import { parse, validate, format } from '../../src/index.ts';

/** Check both readings and byte stability for a spelling the writer accepted. */
export function writtenClosureFault(document: Document, formatted: Extract<CanonicalFormatResult, { status: 'ok' }>): string | null {
  for (const strict of [false, true]) {
    const read = parse(formatted.source, { strict });
    if (read.status !== 'ok') return 'cannot parse the written source, strict=' + strict;
    if (!isDeepStrictEqual(read.document, document)) return 'the written source changes the tree';
    if (!strict) checkBracketSpelling(formatted.source, read);
    const again = format(read.document);
    if (again.status !== 'ok' || again.source !== formatted.source) return 'the second writing changes the bytes';
  }
  return null;
}

/** Isolate paragraphs the inline planner cannot spell. The rest of the tree must still round-trip. */
function checkKnownDomainFault(document: Document, source: string): void {
  const copy = structuredClone(document);
  const plan = inlinePlanner(workFor(source));
  walkBlockScopes(copy, block => {
    if (block.type === 'paragraph' && !plan(block.children, { breaks: true, edges: true })) {
      block.children = [{ type: 'text', value: 'p' }];
    }
  });
  assert.notDeepEqual(copy, document, source);
  const written = format(copy);
  assert.equal(written.status, 'ok', source);
  assert.equal(validate(copy).status, 'ok', source);
  assert.equal(writtenClosureFault(copy, written), null, source);
}

export function assertFragmentClosure(sources: Iterable<string>, strict: boolean): void {
  let accepted = false;
  for (const source of sources) {
    const result = parse(source, { strict });
    if (result.status !== 'ok') continue;
    accepted = true;
    const { document } = result;
    const formatted = format(document);
    assert.equal(validate(document).status, formatted.status, source);
    if (formatted.status === 'ok') {
      assert.equal(writtenClosureFault(document, formatted), null, source);
    } else {
      assert.equal(formatted.status, 'invalid', source);
      assert.equal(parse(source, { strict, readBack: true }).status, 'invalid', source);
      if (!formatted.diagnostics.some(d => d.message?.startsWith('the written source '))) checkKnownDomainFault(document, source);
    }
  }
  assert.ok(accepted, 'the fragment stream must exercise closure on an accepted input');
}

/**
 * Where the closure law fails for one source, or null: an `ok` tree validates, formats, and the formatted source
 * parses back to the same tree in normal and strict mode. The fault names the step and its first message.
 */
export function closureFault(source: string, strict: boolean): string | null {
  const result = parse(source, { strict });
  if (result.status !== 'ok') return null;
  const validated = validate(result.document);
  if (validated.status !== 'ok') return 'validate: ' + (validated.diagnostics.find(d => d.severity === 'error')?.message ?? validated.status);
  const formatted = format(result.document);
  if (formatted.status !== 'ok') return 'format: ' + formatted.status;
  return writtenClosureFault(result.document, formatted);
}
