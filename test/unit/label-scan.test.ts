import assert from 'node:assert/strict';
import test from 'node:test';

import { parse } from '../../src/index.ts';

// A search for a label's end that started over at each `[` took twice as long for each one more: forty of them in a
// document never ended. Forward-only scanning (AGENTS.md) is what makes this input cheap.
test('open brackets end at once, however many there are', () => {
  for (const text of ['['.repeat(64), '!['.repeat(64), `${'['.repeat(64)}x`, `${'[['.repeat(64)}a]`]) {
    assert.equal(parse(text).status, 'ok');
  }
});

test('a label still sees the complete links inside it, and only those', () => {
  assert.equal(parse('[a [b](u) c](v)').status, 'invalid');
  assert.match(JSON.stringify(parse('[a [b] c](v)')), /"type":"text","value":"\[a \[b\] c\]\(v\)"/);
  assert.match(JSON.stringify(parse('![^a](u)')), /"type":"imageBlock","src":"u"/);
});

test('a wrapper closing inside a destination cannot expose another label end', () => {
  const source = 'p <i>[x `![^n](a`](v)</i>) y](u) q';
  const result = parse(source);
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.document.children[0], { type: 'paragraph', children: [
    { type: 'text', value: 'p ' },
    { type: 'em', children: [
      { type: 'text', value: '[x ' }, { type: 'inlineCode', value: '![^n](a' }, { type: 'text', value: '](v)' },
    ] },
    { type: 'text', value: ') y](u) q' },
  ] });
  assert.equal(parse('x <i>[x `[y](u`</i>) z](w)').status, 'ok');
});

test('a committed destination reports the fault visible inside its wrapper', () => {
  for (const [body, fault] of [
    ['u ', 'not closed with'], ['<u', 'has no `>`'], ['u "t', 'title is not closed'],
    ['a(b', 'unbalanced parenthesis'], ['u "t" ', 'malformed title'],
  ] as const) {
    const parsed = parse('p <i>[x](' + body + '</i>)');
    assert.equal(parsed.status, 'invalid');
    assert.equal(parsed.diagnostics[0]?.category, 'syntax');
    assert.equal(parsed.diagnostics[0]?.severity, 'error');
    assert.ok(parsed.diagnostics[0]?.message?.includes(fault), body);
  }
});
