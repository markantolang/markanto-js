// Strict mode (spec §1.2 items 6 to 8, §7.3): the reading of normal mode, and one warning more for a source that is not
// the canonical writing of its tree.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { format, parse } from '../../src/index.ts';
import { nodesOf } from '../helpers/children.ts';
import { extractExamples } from '../helpers/spec-examples.ts';

type Source = string | Uint8Array;

const bytesOf = (source: string): Uint8Array => new TextEncoder().encode(source);

/** The warnings of a source, each as its code and its range. */
function warningsOf(source: Source, strict: boolean): string[] {
  const result = parse(source, { strict });
  if (result.status !== 'ok') throw new Error(result.message);
  return result.warnings.map(({ code, range: { start, end } }) => `${code} ${start.line}:${start.column}-${end.line}:${end.column}`);
}

/** The range of `canonical/differs`, the one warning of a source that warns nothing in normal mode. */
function differsAt(source: Source): string {
  assert.deepEqual(warningsOf(source, false), []);
  const [warning, ...others] = warningsOf(source, true);
  assert.deepEqual(others, []);
  return warning!.replace(/^canonical\/differs /u, '');
}

const examples = extractExamples(readFileSync(join(import.meta.dirname, '../../vendor/spec/spec.md'), 'utf8'));

test('a canonical example of the specification warns nothing more, any other one `canonical/differs`', () => {
  const counts = { canonical: 0, written: 0 };
  for (const { id, source, outcome } of examples) {
    const isCanonical = outcome === 'canonical';
    counts[isCanonical ? 'canonical' : 'written'] += 1;
    const [normal, strict] = [parse(source), parse(source, { strict: true })];
    assert.ok(normal.status === 'ok' && strict.status === 'ok', id);
    assert.deepEqual(strict.document, normal.document, id);
    const rangesOf = ({ document, annotations }: typeof normal) => nodesOf(document).map((node) => annotations.forNode(node));
    assert.deepEqual(rangesOf(strict), rangesOf(normal), id);
    const added = strict.warnings.filter(({ code }) => code === 'canonical/differs' || code === 'writing/differs');
    assert.deepEqual(added.map(({ code }) => code), isCanonical ? [] : ['canonical/differs'], id);
    assert.deepEqual(strict.warnings.filter((warning) => !added.includes(warning)), normal.warnings, id);
  }
  assert.ok(counts.canonical > 100 && counts.written > 100, JSON.stringify(counts));
});

test('strict mode gives the canonical text, the one that `format` gives', () => {
  let count = 0;
  for (const { id, source } of [...examples, { id: 'no block', source: ' \n' }]) {
    const strict = parse(source, { strict: true });
    assert.ok(strict.status === 'ok', id);
    const written = format(strict.document);
    if (written.status !== 'ok') continue;
    assert.equal(strict.canonical, written.source, id);
    count += 1;
  }
  assert.ok(count > 300, `${count} texts`);
});

test('a reading has no field `canonical` without strict mode, nor where its tree has no writing', () => {
  const unwritten = ':::\n<!--\n';
  assert.deepEqual(warningsOf(unwritten, true).at(-1), 'writing/differs 2:1-2:5');
  for (const result of [parse('a\n'), parse('a\n', { strict: false }), parse(unwritten, { strict: true })]) {
    assert.ok(result.status === 'ok' && !Object.hasOwn(result, 'canonical'));
  }
});

test('the range is the first line that differs, up to its line ending', () => {
  assert.equal(differsAt('a\n\n*  *  *\n\n_b_\n'), '3:1-3:8');
  // The columns count characters.
  assert.equal(differsAt('😀 _a_\n'), '1:1-1:6');
});

test('a line differs by its line ending', () => {
  for (const source of ['a\r\nb\r\n', 'a\rb\n', 'a\r\rb']) assert.equal(differsAt(source), '1:1-1:2', JSON.stringify(source));
  assert.equal(differsAt('a\nb\r\n'), '2:1-2:2');
  assert.equal(differsAt('a\nb'), '2:1-2:2');
});

test('a byte order mark belongs to the first line', () => {
  assert.equal(differsAt('\ufeffa\n\nb\n'), '1:1-1:2');
  assert.equal(differsAt(bytesOf('\ufeffa\n\nb\n')), '1:1-1:2');
  assert.equal(differsAt('\ufeff'), '1:1-1:1');
});

test('the ranges that strict mode adds have offsets in the source', () => {
  const [withMark, unwritten] = ['\ufeffa\r\n', '\ufeffa\r\n\r\n:::\n<!--\n'];
  for (const [source, code, text, start] of [
    [withMark, 'canonical/differs', 'a', 1],
    [unwritten, 'writing/differs', '<!--', 10],
  ] as const) {
    // Of bytes, the offset is one in the decoded text, which has no byte order mark.
    for (const [given, decoded, before] of [[source, source, 0], [bytesOf(source), source.slice(1), 1]] as const) {
      const result = parse(given, { strict: true });
      assert.ok(result.status === 'ok');
      const range = result.warnings.find((warning) => warning.code === code)!.range;
      assert.equal(range.start.offset, start - before, code);
      assert.equal(decoded.slice(range.start.offset, range.end.offset), text, code);
    }
  }
});

test('a line with an ill-formed part differs, and one with a U+FFFD of its own does not', () => {
  const expected = ['canonical/differs 3:1-3:3', 'encoding/ill-formed 3:2-3:3'];
  assert.deepEqual(warningsOf(new Uint8Array([0x61, 10, 10, 0x62, 0xff, 10]), true), expected);
  assert.deepEqual(warningsOf('a\n\nb\ud800\n', true), expected);
  assert.deepEqual(warningsOf('a\n\nb\ufffd\n', true), []);
  assert.deepEqual(warningsOf(bytesOf('a\n\nb\ufffd\n'), true), []);
  // An earlier line that differs is the first.
  assert.deepEqual(warningsOf('_a_\n\nb\ud800\n', true), ['canonical/differs 1:1-1:4', 'encoding/ill-formed 3:2-3:3']);
});

test('a line that the writing lacks differs, and lines that the source lacks are an empty range at its end', () => {
  assert.equal(differsAt('a\n\n\n'), '2:1-2:1');
  assert.equal(differsAt('\n'), '1:1-1:1');
  assert.deepEqual(warningsOf('```\na\n', true), ['code/unclosed 1:1-1:4', 'canonical/differs 3:1-3:1']);
  // Without a line ending, the last line of the source is another one.
  assert.deepEqual(warningsOf('```\na', true), ['code/unclosed 1:1-1:4', 'canonical/differs 2:1-2:2']);
  assert.deepEqual(warningsOf('', true), []);
});

test('a tree without a writing warns `writing/differs` at the block that differs, and no `canonical/differs`', () => {
  // The closer of the container would become a line of its HTML block (§7.2).
  assert.deepEqual(warningsOf('_a_\n\n:::\n<!--\n', true), [
    'container/unclosed 3:1-3:4', 'html/unclosed 4:1-4:5', 'writing/differs 4:1-4:5',
  ]);
});

test('the warning stands among the others by where it starts, after those that start there', () => {
  assert.deepEqual(warningsOf('[a]: /u\n\n_b_\n\n{#c}\n', true),
    ['definition/unused 1:1-1:4', 'canonical/differs 3:1-3:4', 'block-id/unattached 5:1-5:5']);
  assert.deepEqual(warningsOf('{#c}\n', true), ['block-id/unattached 1:1-1:5', 'canonical/differs 1:1-1:5']);
});

test('a limit that stops the reading, the writing or its reading gives `resource`', () => {
  assert.equal(parse('> a', { strict: true, maxFrames: 2 }).status, 'resource');
  // The writing ends with a line ending, the source does not.
  assert.equal(parse('a', { strict: false, maxSourceBytes: 1 }).status, 'ok');
  assert.deepEqual(parse('a', { strict: true, maxSourceBytes: 1 }),
    { status: 'resource', message: 'the source of 2 bytes exceeds maxSourceBytes (1)' });
  assert.equal(parse('__*!*!*!*!*!*!*!*!*!*_*!****__a_**!*!*__', { strict: true }).status, 'resource');
});

test('`strict` is true, false or absent', () => {
  assert.equal(parse('a', { strict: undefined as unknown as boolean }).status, 'ok');
  assert.throws(() => parse('a', { strict: 'yes' as unknown as boolean }), new TypeError('the option strict must be true or false, not yes'));
  assert.throws(() => parse('a', { strict: null as unknown as boolean }), /not null/u);
});
