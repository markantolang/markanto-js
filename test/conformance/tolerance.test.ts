import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from '../../src/index.ts';

// Physical source ranges and annotations are outside the semantic corpus sweep.
test('nested indentation advisories project through list/quote prefixes and CRLF', () => {
  const source = '\uFEFF- 😀\r\n\r\n  >     prose\r\n';
  const parsed = parse(source);
  assert.equal(parsed.status, 'ok');
  assert.equal(parsed.diagnostics.length, 1);
  const range = parsed.diagnostics[0]?.range;
  assert.deepEqual(range, {
    start: { line: 3, column: 5, offset: 12 },
    end: { line: 3, column: 14, offset: 21 },
  });
  assert.equal(source.slice(1).slice(range!.start.offset, range!.end.offset), '    prose');
});

test('content-column aliases keep nested annotations at their physical columns', () => {
  const source = '10. A\n    - B\n      - C\n    - D\n';
  const parsed = parse(source);
  assert.equal(parsed.status, 'ok');
  if (parsed.status !== 'ok') return;
  const parent = parsed.document.children[0];
  assert.ok(parent?.type === 'list');
  const child = parent.items[0].children[1];
  assert.ok(child?.type === 'list');
  assert.equal(parsed.annotations.forNode(child.items[0])?.range.start.offset, source.indexOf('- B'));
  const nested = child.items[0].children[1];
  assert.ok(nested?.type === 'list');
  assert.equal(parsed.annotations.forNode(nested.items[0])?.range.start.offset, source.indexOf('- C'));
  assert.equal(parsed.annotations.forNode(child.items[1]!)?.range.start.offset, source.indexOf('- D'));
});
