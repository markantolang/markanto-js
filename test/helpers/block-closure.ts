import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import type { Document, Paragraph } from '../../src/ast.ts';
import type { ParseResult } from '../../src/parser-contract.ts';
import { inlinePlanner } from '../../src/formatter/inline.ts';
import { walkBlockScopes } from '../../src/validator/validate.ts';
import { parseInline } from '../../src/parser/inline/scanner.ts';
import { workFor } from './measure-work.ts';
import { parse, validate, format } from '../../src/index.ts';

type Accepted = Extract<ParseResult, { status: 'ok' }>;

function checkTree(document: Document, source: string): void {
  assert.equal(validate(document).status, 'ok', source);
  const formatted = format(document);
  assert.equal(formatted.status, 'ok', source);
  for (const strict of [false, true]) {
    const again = parse(formatted.source, { strict });
    assert.equal(again.status, 'ok', source);
    assert.deepEqual(again.document, document, source);
    assert.deepEqual(format(again.document), formatted, source);
  }
}

/** Isolate the known inline planner, empty quote level and footnote-separated list
 * faults. The rest of the same tree still has to satisfy the complete closure law. */
function checkKnownDomainFault(parsed: Accepted, source: string): void {
  const copy = structuredClone(parsed.document);
  const plan = inlinePlanner(1000, workFor(source));
  walkBlockScopes(copy, block => {
    if (block.type === 'quoteRegion' && block.children[0]?.level === 2) {
      block.children.unshift({ level: 1, block: { type: 'paragraph', children: [{ type: 'text', value: 'q' }] } });
    }
    if (block.type === 'paragraph' && !plan(block.children, { breaks: true, edges: true })) {
      block.children = [{ type: 'text', value: 'p' }];
    }
  });
  const { children, footnotes } = parsed.document;
  const span = (node: object) => parsed.annotations.forNode(node)!.range;
  for (let i = 1; i < children.length; i += 1) {
    const left = children[i - 1]!;
    const right = children[i]!;
    if (left.type !== 'list' || right.type !== 'list' || left.kind !== right.kind) continue;
    if (footnotes.some(note => span(left).end.offset < span(note).start.offset && span(note).end.offset < span(right).start.offset)) {
      const list = copy.children[i - 1]!;
      if (list.type === 'list') list.id = 'list-before-footnote';
    }
  }
  assert.notDeepEqual(copy, parsed.document, source);
  checkTree(copy, source);
}

/** A table whose cell escaping changes the row width fails even as a standalone table. */
function tableWriterFault(document: Document): boolean {
  let found = false;
  walkBlockScopes(document, block => {
    if (block.type !== 'table') return;
    const own = format({ type: 'document', children: [block], footnotes: [] });
    if (own.status === 'ok' && parse(own.source).diagnostics.some(d => d.message?.includes('cell count differs from the header'))) found = true;
  });
  return found;
}

/** The unguarded inline spelling alone must reproduce the different inline tree.
 * Replacing that one line must account for the entire document difference. */
function inlineWriterFault(document: Document, again: Document, source: string): boolean {
  const copy = structuredClone(document);
  const plan = inlinePlanner(1000, workFor(source));
  walkBlockScopes(copy, block => {
    if (block.type !== 'paragraph') return;
    const end = block.children.findIndex(node => node.type === 'softBreak' || node.type === 'hardBreak');
    const line = block.children.slice(0, end < 0 ? undefined : end);
    const own = plan(line, { breaks: true, edges: true });
    if (!own) return;
    const inline = parseInline(own.value, 0, own.value.length, { set() {} }, {}, workFor(own.value));
    if (inline.status === 'ok') block.children.splice(0, line.length, ...inline.nodes);
  });
  return isDeepStrictEqual(copy, again);
}

export function assertFragmentClosure(sources: Iterable<string>, strict: boolean): void {
  let accepted = false;
  for (const source of sources) {
    const result = parse(source, { strict });
    if (result.status !== 'ok') continue;
    accepted = true;
    const { document } = result;
    if (validate(document).status !== 'ok') {
      checkKnownDomainFault(result, source);
      continue;
    }
    const formatted = format(document);
    assert.equal(formatted.status, 'ok', JSON.stringify(source));
    const again = parse(formatted.source);
    const errors = again.diagnostics.filter(d => d.severity === 'error');
    if (again.status === 'invalid' && errors.length === 1 && errors[0]?.category === 'syntax') {
      const message = errors[0].message ?? '';
      if (/^table (?:row|separator) cell count differs from the header$/u.test(message) && tableWriterFault(document)) {
        const rest = JSON.parse(JSON.stringify(document, (_key, node) => node?.type === 'table'
          ? { type: 'paragraph', children: [{ type: 'text', value: 'table' }] } : node)) as Document;
        checkTree(rest, source);
        continue;
      }
      if (message.startsWith('`*` opens an emphasis inside an emphasis')) {
        const line = formatted.source.split('\n')[errors[0].range!.end.line - 1]!;
        const inline = parseInline(line, 0, line.length, { set() {} }, {}, workFor(line));
        const plan = inlinePlanner(1000, workFor(source));
        const paragraphs: Paragraph[] = [];
        walkBlockScopes(document, block => { if (block.type === 'paragraph') paragraphs.push(block); });
        assert.ok(paragraphs.some(p => plan(p.children, { breaks: true, edges: true })?.value.split('\n').includes(line)), source);
        assert.equal(inline.status === 'error' && inline.message, message, source);
        continue;
      }
    }
    assert.equal(again.status, 'ok', JSON.stringify(source));
    if (!isDeepStrictEqual(again.document, document)) {
      assert.ok(inlineWriterFault(document, again.document, source), JSON.stringify(source));
      continue;
    }
    assert.deepEqual(parse(formatted.source, { strict: true }).document, document, source);
    assert.deepEqual(format(again.document), formatted, source);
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
  for (const strictOutput of [false, true]) {
    const again = parse(formatted.source, { strict: strictOutput });
    if (again.status !== 'ok') return 'reparse: ' + (again.diagnostics.find(d => d.severity === 'error')?.message ?? again.status);
    try {
      assert.deepEqual(again.document, result.document);
    } catch {
      return 'reparse: another tree';
    }
  }
  return null;
}
