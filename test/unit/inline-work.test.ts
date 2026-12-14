import assert from 'node:assert/strict';
import test from 'node:test';
import { LineFacts } from '../../src/parser/line-facts.ts';

import { inlineFamilies, nestedAngles } from '../helpers/inline-families.ts';
import { checkCanonical, format, parse, validate } from '../../src/index.ts';
import { workFor, measureInlineWork } from '../helpers/measure-work.ts';
import { InlineWork } from '../../src/parser/inline/work.ts';
import { parseWithWork } from '../../src/parser/parse.ts';
import { createSourceAnnotationBuilder } from '../../src/parser-contract.ts';
import { parseInline } from '../../src/parser/inline/scanner.ts';
import { parseTypeTitle } from '../../src/parser/containers.ts';
import { rowCells } from '../../src/parser/tables.ts';
import { LineMap, openSource } from '../../src/source/index.ts';

// Count source probes and charge a slice its whole length, even on runtimes that share its storage.
// Each reader gets its own counter. Stop at the bound so a regression also costs bounded work in the gate.
function countedText(value: string): string {
  let remaining = 40 * value.length;
  function charge(units: number): void {
    remaining -= units;
    if (remaining < 0) assert.fail(`scanner exceeded 40 units of work per source unit (${value.length} units)`);
  }
  class CountedText extends String {
    override charCodeAt(index: number): number { charge(1); return value.charCodeAt(index); }
    override codePointAt(index: number): number | undefined { charge(1); return value.codePointAt(index); }
    override slice(start?: number, end?: number): string {
      const part = value.slice(start, end);
      charge(part.length);
      return part;
    }
  }
  // The scanner only uses the string interface. Keep the instrumentation local to this input.
  return new CountedText(value) as unknown as string;
}

test('a wholly ordinary inline run spends one step per source unit', () => {
  const value = 'ordinary prose';
  const work = new InlineWork(value.length);
  const result = parseInline(value, 0, value.length, { set() {} }, {}, work);
  assert.deepEqual(result, { status: 'ok', nodes: [{ type: 'text', value }], nodeCount: 1 });
  assert.equal(work.steps, value.length);
});

test('checking a container TYPE charges the source and each normalized spelling it scans', () => {
  for (const raw of ['T', '𝔘'.repeat(16), 'e\u0301'.repeat(16)]) {
    const type = raw.normalize('NFC');
    const work = new InlineWork(Infinity);
    assert.deepEqual(parseTypeTitle(raw, 0, raw.length, work), { kind: 'typed', type, title: null });
    assert.equal(work.steps, raw.length + (type === raw ? 0 : type.length));
  }
});

test('expiry charges each frame from the oldest line-local opener to the top', () => {
  function workAtBreak(openers: string): number {
    const source = openers + 'x\nz\n';
    const work = new InlineWork(Infinity);
    const samples: number[] = [];
    work.observeReader = () => cursor => {
      if (cursor === openers.length || cursor === openers.length + 1) samples.push(work.steps);
    };
    assert.equal(parseWithWork(source, {}, work).status, 'ok');
    assert.equal(samples.length, 2);
    return samples[1]! - samples[0]!;
  }
  const plain = workAtBreak('*');
  for (const [openers, visited] of [['==', 0], ['++', 1], ['*--', 1], ['++==', 2], ['==*++**', 2], ['--*++**', 4]] as const) {
    assert.equal(workAtBreak(openers) - plain, visited, openers);
  }
});

test('inline readers bound the work spent finding token boundaries', () => {
  const nested = 128;
  const cases = [
    '['.repeat(4096), '!['.repeat(4096), '[^'.repeat(4096), '<'.repeat(4096),
    '['.repeat(4096) + 'label]', '<'.repeat(4096) + 'end>', '_'.repeat(4096),
    'https://example.org/(unit)' + ')'.repeat(4096), '[^note] '.repeat(512),
    '`code` '.repeat(512), 'a '.repeat(4096),
    '!['.repeat(nested) + 'image' + '](url)'.repeat(nested),
    '<i><b>'.repeat(nested) + 'text' + '</b></i>'.repeat(nested),
  ];
  const incomplete = [
    '`'.repeat(4096), '$`math '.repeat(512), '<m lang=en>'.repeat(512),
    '<i>'.repeat(512), '<b>'.repeat(512), '[label](url'.repeat(512),
  ];
  for (const [bodies, status] of [[cases, 'ok'], [incomplete, 'error']] as const) {
    for (const body of bodies) {
      const value = body + ' |tail';
      const annotations = createSourceAnnotationBuilder(openSource(value));
      assert.equal(parseInline(countedText(value), 0, value.length, annotations, {}, workFor(value)).status, status);
      assert.deepEqual(rowCells(new LineFacts(countedText(value), 0, value.length, workFor(value)))?.spans.at(-1),
        { start: body.length + 2, end: value.length, opener: body.length + 1, closer: undefined });
    }
  }
});

test('recover delimiter frames in source order and coalesce their text once', () => {
  const value = '*a **b '.repeat(512) + '`code`';
  const annotations = createSourceAnnotationBuilder(openSource(value));
  const result = parseInline(countedText(value), 0, value.length, annotations, {}, workFor(value));
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') return;
  assert.deepEqual(result.nodes, [
    { type: 'text', value: value.slice(0, -6) },
    { type: 'inlineCode', value: 'code' },
  ]);
  assert.equal(result.nodeCount, 2);
  assert.equal(annotations.forNode(result.nodes[0]!)?.range.end.offset, value.length - 6);
});

test('a metadata body constructs each image label once', () => {
  let body = 'diagram';
  for (let depth = 1; depth <= 1024; depth += 1) {
    body = `<m lang=en>![${body}](figure) caption</m>`;
    if (![1, 2, 4, 32, 256, 1024].includes(depth)) continue;
    const annotations = createSourceAnnotationBuilder(openSource(body));
    const record = annotations.set.bind(annotations);
    let labels = 0;
    annotations.set = (node, start, end) => {
      if ('type' in node && node.type === 'text' && node.value === 'diagram') labels += 1;
      record(node, start, end);
    };
    assert.equal(parseInline(countedText(body), 0, body.length, annotations, {}, workFor(body)).status, 'ok');
    assert.equal(labels, 1);
  }
});

test('diagnostic spans have bounded lookup work in either source order', () => {
  const line = 'a😀b '.repeat(256);
  const text = line + '\r\n' + line;
  const map = new LineMap(countedText(text));
  for (let i = 255; i >= 0; i -= 1) {
    const offset = i * 5;
    const start = map.pointAt(offset);
    const end = map.pointAt(text.length - offset);
    assert.deepEqual(start, { line: 1, column: i * 4 + 1, offset });
    assert.deepEqual(end, { line: 2, column: (256 - i) * 4 + 1, offset: text.length - offset });
  }

  const tag = '🦉 <sample> ';
  const paragraph = tag.repeat(256);
  const positions = new LineMap(countedText(paragraph));
  let warnings = 0;
  const result = parseInline(paragraph, 0, paragraph.length, createSourceAnnotationBuilder(openSource(paragraph)), {
    onAdvisory: (_message, from, to) => {
      const span = positions.spanAt(from, to);
      const column = warnings * 11 + 3;
      assert.equal(span.start.column, column);
      assert.equal(span.end.column, column + '<sample>'.length);
      warnings += 1;
    },
  }, workFor(paragraph));
  assert.equal(result.status, 'ok');
  assert.equal(warnings, 256);
});

for (const [name, family, status] of inlineFamilies) {
  test(name + ' takes linear inline work', () => {
    const source = family(384);
    const { result, units } = measureInlineWork(() => parse(source));
    assert.equal(result.status, status);
    assert.ok(units < 48 * source.length, String(units / source.length));
  });
}

test('checking canonical nested image alts takes linear inline work', () => {
  const source = nestedAngles(384) + '\n';
  const { result, units } = measureInlineWork(() => checkCanonical(source));
  assert.equal(result.status, 'canonical');
  assert.ok(units < 48 * source.length, String(units / source.length));
});

test('exhausting inline work anywhere in a document reports resource', () => {
  const source = '| [x](url) |\n| --- |\n\n# `code`\n\np <i>word</i>\n';
  for (const strict of [false, true]) {
    const work = new InlineWork(Infinity);
    const expected = parseWithWork(source, { strict }, work);
    assert.ok(work.steps > 0);
    for (const errorRecovery of [false, true]) {
      const options = { strict, errorRecovery, resourceBudget: { maxNodes: 1000 } };
      assert.equal(parseWithWork(source, options, new InlineWork(work.steps)).status, expected.status);
      const stopped = parseWithWork(source, options, new InlineWork(work.steps - 1));
      assert.equal(stopped.status, 'resource');
      assert.deepEqual(stopped.diagnostics, [{ category: 'resource', severity: 'error', message: 'inline work budget exceeded' }]);
    }
  }
});

test('one reader advances through nested labels, wrappers and recovered delimiters', () => {
  const work = new InlineWork(Infinity);
  let readers = 0;
  work.observeReader = () => {
    readers += 1;
    let previous = -1;
    return cursor => {
      assert.ok(cursor >= previous, `reader moved from ${previous} to ${cursor}`);
      previous = cursor;
    };
  };
  const value = 'p [![<i><m lang=en>**word</m></i>](img)](url) <b>x</b>';
  const result = parseInline(value, 0, value.length, createSourceAnnotationBuilder(openSource(value)), {}, work);
  assert.equal(result.status, 'ok');
  assert.equal(readers, 1);
});

test('a plain closing bracket answers one nested image or link opener', () => {
  for (const source of ['[a ![bc] d](u)', '[a ![b] d](u)', '[a [b] c](u)']) {
    const doc = parse(source).document;
    assert.deepEqual(doc?.children, [{ type: 'paragraph', children: [{ type: 'link', href: 'u', children: [{ type: 'text', value: source.slice(1, -4) }] }] }]);
  }
  assert.equal(parse('x <i>a `</i>` b</i>').status, 'invalid');
});

test('public AST operations report exhausted inline work as resource', () => {
  const doc = parse('p [x](u)\n').document!;
  const step = InlineWork.prototype.step;
  try {
    InlineWork.prototype.step = function () {
      assert.ok(Number.isFinite(this.limit));
      step.call(this, this.limit + 1);
    };
    for (const operation of [format, validate]) {
      const result = operation(doc);
      assert.equal(result.status, 'resource');
      assert.deepEqual(result.diagnostics, [{ category: 'resource', severity: 'error', message: 'inline work budget exceeded' }]);
    }
  } finally {
    InlineWork.prototype.step = step;
  }
});
