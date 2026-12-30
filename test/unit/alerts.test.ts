// The boundary cases of an alert (spec §3.8) that no example of the specification holds: where its marker stands, what
// its title keeps, and how the rest of the block quote reads.
import assert from 'node:assert/strict';
import test from 'node:test';

import { parse } from '../../src/index.ts';

/** The blocks of `source`; an alert must warn nothing. */
function read(source: string): unknown[] {
  const result = parse(source);
  assert.ok(result.status === 'ok');
  assert.deepEqual(result.warnings, []);
  return result.document.children;
}

const paragraph = (value: string) => ({ type: 'paragraph', children: [{ type: 'text', value }] });
const quote = (...children: object[]) => ({ type: 'blockQuote', children });
const alert = (containerType: string, title: string | null, ...children: object[]) => ({
  type: 'container', form: 'alert', containerType, ...(title === null ? {} : { title }), children,
});

test('an alert marker is one of five words in any case, followed by a space, a tab or the end of the line', () => {
  for (const word of ['note', 'tip', 'important', 'warning', 'caution']) {
    assert.deepEqual(read(`> [!${word}]\n> a`), [alert(word, null, paragraph('a'))]);
    assert.deepEqual(read(`>[!${word.toUpperCase()}]\t\n>a`), [alert(word, null, paragraph('a'))]);
  }
  for (const line of ['[!NOTES]', '[! NOTE]', '[!NOTE]a', '[!NOTE]\u00A0', '!NOTE]', '[NOTE]', '[!NOTE', 'a [!NOTE]']) {
    assert.deepEqual(read(`> ${line}`), [quote(paragraph(line))], line);
  }
});

test('only the line that a block quote begins with holds an alert marker', () => {
  assert.deepEqual(read('[!NOTE]'), [paragraph('[!NOTE]')]);
  assert.deepEqual(read('>\n> [!NOTE]'), [quote(paragraph('[!NOTE]'))]);
  assert.deepEqual(read('> a\n>\n> [!NOTE]'), [quote(paragraph('a'), paragraph('[!NOTE]'))]);
  // The innermost block quote takes the marker.
  assert.deepEqual(read('> > [!NOTE]\n> > a'), [quote(alert('note', null, paragraph('a')))]);
  assert.deepEqual(read('> [!NOTE]\n> > [!TIP]\n> > a'),
    [alert('note', null, alert('tip', null, paragraph('a')))]);
  // The first line of a heading is none of a paragraph (CommonMark §4.3).
  assert.deepEqual(read('> [!NOTE]\n> ---'),
    [quote({ type: 'heading', level: 2, children: [{ type: 'text', value: '[!NOTE]' }] })]);
});

test('the title of an alert is the rest of the marker line without spaces and tabs around it', () => {
  assert.deepEqual(read('> [!NOTE] \t a  b \t \n> c'), [alert('note', 'a  b', paragraph('c'))]);
  // A no-break space is no space of step 3, and U+2028 ends no line (CommonMark §2.1).
  assert.deepEqual(read('> [!NOTE] \u00A0a\u2028b\u00A0'), [alert('note', '\u00A0a\u2028b\u00A0')]);
  assert.deepEqual(read('> [!NOTE] \\*a&ouml;'), [alert('note', '*aö')]);
});

test('what follows the marker line reads as the start of a paragraph', () => {
  const reference = { kind: 'shortcut', label: 'a' };
  const link = { type: 'link', url: '/u', reference, children: [{ type: 'text', value: 'a' }] };
  assert.deepEqual(read('> [!NOTE]\n> [a]: /u\n> [a]'),
    [alert('note', null, { type: 'definition', label: 'a', url: '/u' }, { type: 'paragraph', children: [link] })]);
  // The lines before the header row of a table end without a line ending, and hold no definition (cmark-gfm).
  const table = { type: 'table', align: ['none'],
    head: { type: 'tableRow', children: [{ type: 'tableCell', children: [{ type: 'text', value: 'h' }] }] }, body: [] };
  assert.deepEqual(read('> [!NOTE]\n> h\n> |-|'), [alert('note', null, table)]);
  assert.deepEqual(read('> [!NOTE] 𝄞\n> h\n> |-|'), [alert('note', '𝄞', table)]);
  assert.deepEqual(read('> [!NOTE]x\n> h\n> |-|'), [quote(paragraph('[!NOTE]x'), table)]);
  assert.deepEqual(read('> [!NOTE] \\\\|\n> [r]: /u\n> h\n> |-|'), [alert('note', '|', paragraph('[r]: /u'), table)]);
  assert.deepEqual(read('> [!NOTE]\n> $$x$$'), [alert('note', null, { type: 'mathBlock', value: 'x\n' })]);
  assert.deepEqual(read('> [!NOTE]\n>\n> -- a'), [alert('note', null, paragraph('-- a'))]);
});

test('an alert starts at its `>`, and its first paragraph after the marker line', () => {
  const result = parse('- > [!NOTE] a\n  >  b\n');
  assert.ok(result.status === 'ok');
  const [list] = result.document.children;
  assert.ok(list?.type === 'list');
  const [container] = list.children[0]!.children;
  assert.ok(container?.type === 'container');
  assert.deepEqual(result.annotations.forNode(container),
    { start: { line: 1, column: 3, offset: 2 }, end: { line: 2, column: 7, offset: 20 } });
  assert.deepEqual(result.annotations.forNode(container.children[0]!),
    { start: { line: 2, column: 6, offset: 19 }, end: { line: 2, column: 7, offset: 20 } });
});
