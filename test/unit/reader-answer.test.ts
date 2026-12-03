import assert from 'node:assert/strict';
import test from 'node:test';
import { WrittenRun, OWNER } from '../../src/formatter/run.ts';
import { InlineTables } from '../../src/parser/inline/boundaries.ts';
import { GrowingFill } from '../../src/parser/inline/markers.ts';
import { beginsAt, inlineStartCharacters, readToken, type Beginning, type ReaderRun, type ReaderScope } from '../../src/parser/inline/scanner.ts';
import { mayBeginInline, urlSchemes } from '../../src/parser/inline/tokens.ts';
import { InlineWork } from '../../src/parser/inline/work.ts';
import { mulberry32 } from '../helpers/generate-ast.ts';
import { hostileLine } from '../helpers/inline-pieces.ts';

const work = (): InlineWork => new InlineWork(Infinity);

/** The reader's answer at `position` of `text`, standing in the whole text with no delimiter open. */
function answer(tables: InlineTables, position: number, end: number, start = 0, sequenceStart = start): Beginning {
  const run: ReaderRun = { tables, closers: tables, underscoreEnd: 0 };
  const scope: ReaderScope = { start, end, context: {}, sequence: { start: sequenceStart, end }, frames: [{ kind: 'root', delimiter: '' }], openCounts: new Map() };
  const found = beginsAt(run, scope, position);
  return found.kind === 'token' ? readToken(run, scope, position, found.token) : found;
}

test('ordinary text stops at every supported bare URL scheme', () => {
  for (const scheme of urlSchemes) {
    const source = 'see ' + scheme + 'example.org';
    assert.ok(mayBeginInline(source, 4, source.length), scheme);
    assert.equal(answer(new InlineTables(source, 0, source.length, work()), 4, source.length).kind, 'node', scheme);
  }
  assert.equal(mayBeginInline('graph', 4, 5), false);
  assert.equal(mayBeginInline('http://x', 0, 1), false);
  assert.equal(mayBeginInline('*', 0, 0), false);
});

test('dispatch distinguishes literal text, planned structure and faults in the active scope', () => {
  function dispatch(source: string, position = 0, insideEm = false): Beginning {
    const tables = new InlineTables(source, 0, source.length, work());
    const frames: ReaderScope['frames'] = insideEm
      ? [{ kind: 'root', delimiter: '' }, { kind: 'em', delimiter: '*' }]
      : [{ kind: 'root', delimiter: '' }];
    return beginsAt({ tables, closers: tables, underscoreEnd: 0 }, {
      start: 0, end: source.length, context: {}, sequence: { start: 0, end: source.length }, frames, openCounts: new Map(insideEm ? [['*', 1]] : []),
    }, position);
  }
  assert.deepEqual(dispatch('2 * 3', 2), { kind: 'text', length: 1 });
  assert.deepEqual(dispatch('\\*'), { kind: 'spelled', end: 2, value: '*' });
  assert.deepEqual(dispatch('&amp;'), { kind: 'spelled', end: 5, value: '&' });
  assert.deepEqual(dispatch('*x'), { kind: 'open', delimiter: '*', frame: 'em' });
  assert.deepEqual(dispatch('*x*', 2, true), { kind: 'close' });
  assert.equal(dispatch('* *x', 2, true).kind, 'fault');
  assert.deepEqual(dispatch('^x^'), { kind: 'node', node: { type: 'sup', value: 'x' }, end: 3 });
  const label = dispatch('[x](u)');
  assert.equal(label.kind, 'body');
  assert.deepEqual([label.body.start, label.body.end, label.body.after, label.body.context.insideLink], [1, 2, 6, true]);
  for (const [source, token] of [['`x`', 'code'], ['$`x`$', 'math'], ['http://x', 'bare']] as const) {
    const found = dispatch(source);
    assert.equal(found.kind, 'token');
    assert.equal(found.token.kind, token);
    assert.equal(found.token.end, source.length);
  }
});

/** A body names its sequence, whose pass holds the tables of the text it was asked about: not part of the answer. */
function withoutSequence(found: Beginning): unknown {
  return found.kind === 'body' ? { ...found, body: { ...found.body, sequence: null } } : found;
}

test('at a known token boundary only delimiter flanking and a bare URL depend on the left neighbour', () => {
  // An escaped exclamation mark leaves the following link visible.
  const escapedImage = '\\![a](u)';
  const tables = new InlineTables(escapedImage, 0, escapedImage.length, work());
  assert.equal(answer(tables, 1, escapedImage.length).kind, 'text');
  assert.equal(answer(tables, 2, escapedImage.length).kind, 'body');

  // The writer has already planned the brackets. Hold their prefix state fixed at each sampled boundary
  // while varying the left neighbour the reader sees for delimiter flanking and bare URL recognition.
  const random = mulberry32(20261201);
  let compared = 0;
  for (let draw = 0; draw < 4000; draw += 1) {
    const line = 'x' + hostileLine(random, 6);
    for (let position = 1; position < line.length; position += 1) {
      if (!inlineStartCharacters.includes(line[position]!)) continue;
      const found = answer(new InlineTables(line, 0, line.length, work()), position, line.length, 0, position);
      for (const before of ['a', ' ', '.', '*', '-', '_', '\\', '[', '!']) {
        const other = line.slice(0, position - 1) + before + line.slice(position);
        const again = answer(new InlineTables(other, 0, other.length, work()), position, other.length, 0, position);
        const flanked = (kind: Beginning): boolean => kind.kind === 'open' || kind.kind === 'close' ||
          kind.kind === 'node' && kind.node.type === 'autolink' && kind.node.kind === 'url' && line[position] === 'h';
        if (flanked(found) || flanked(again) || '*_~+-=h'.includes(line[position]!)) continue;
        compared += 1;
        assert.deepEqual(withoutSequence(again), withoutSequence(found), `${JSON.stringify(line)} at ${position}, after ${JSON.stringify(before)}`);
      }
    }
  }
  assert.ok(compared > 20_000, `${compared} answers compared`);
});

test('a run written from its end gives the reader the answers its string gives', () => {
  const random = mulberry32(7);
  let asked = 0;
  for (let draw = 0; draw < 1500; draw += 1) {
    const line = hostileLine(random, 8);
    // The text at the end of a larger buffer, written in pieces, some of them taken back and written again.
    const capacity = line.length + 5 + Math.floor(random() * 40);
    const offset = capacity - line.length;
    const run = new WrittenRun(capacity);
    const fill = new GrowingFill(run, capacity, work());
    const growing = new InlineTables(run, 0, capacity, work(), { growing: fill });
    let written = line.length;
    while (written > 0) {
      const from = Math.max(0, written - 1 - Math.floor(random() * 4));
      run.prepend(line.slice(from, written), OWNER.text, false);
      written = from;
      // What is written so far, as a source of its own: a line that begins here.
      const source = '\n' + line.slice(written);
      const eager = new InlineTables(source, 1, source.length, work());
      run.preview('\n');
      for (let position = written; position < line.length; position += 1) {
        asked += 1;
        const expected = answer(eager, position - written + 1, source.length, 1);
        const found = answer(growing, position + offset, capacity, written + offset);
        assert.deepEqual(shifted(found, 1 - written - offset), shifted(expected, 0), `${JSON.stringify(line)} at ${position}, written from ${written}`);
      }
      if (random() < 0.3 && written < line.length) {
        // Take back a few units, as the writer does when it tries another spelling.
        const back = Math.min(line.length, written + 1 + Math.floor(random() * 3));
        fill.forget(back + offset);
        run.rewind(back + offset);
        written = back;
      }
    }
  }
  assert.ok(asked > 50_000, `${asked} answers compared`);
});

/** What an answer says, with its positions moved by `by`: the scope's owner is compared by its kind. */
function shifted(found: Beginning, by: number): unknown {
  switch (found.kind) {
    case 'spelled': case 'node': return { ...found, end: found.end + by };
    case 'fault': {
      const { fault } = found;
      if (fault.status === 'cut') return { ...found, fault: { ...fault, start: fault.start + by, end: fault.end + by } };
      return fault.unfinished === undefined ? found : { ...found, fault: { ...fault, unfinished: fault.unfinished + by } };
    }
    case 'body': {
      const { from, start, end, after, owner, context } = found.body;
      return { kind: 'body', from: from + by, start: start + by, end: end + by, after: after + by, owner: owner?.kind, context };
    }
    default: return found;
  }
}
