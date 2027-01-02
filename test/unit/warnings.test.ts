// The warning codes, each with the range of spec §7.3, driven through the step that decides it.
import assert from 'node:assert/strict';
import test from 'node:test';

import { parse } from '../../src/index.ts';
import { showRange } from '../helpers/outline.ts';

function warningsOf(source: string | Uint8Array): string[] {
  const result = parse(source);
  if (result.status !== 'ok') throw new Error(`the reading gives ${result.status}`);
  for (const warning of result.warnings) assert.notEqual(warning.message, '');
  return result.warnings.map((warning) => `${warning.code} ${showRange(warning.range)}`);
}

test('encoding/ill-formed covers each run of U+FFFD that decoding inserts', () => {
  assert.deepEqual(warningsOf(new Uint8Array([0x61, 0xff, 0x62, 0x0a])), ['encoding/ill-formed 1:2-1:3']);
  // ED A0 80 is three maximal subparts, one run of three U+FFFD.
  assert.deepEqual(warningsOf(new Uint8Array([0x61, 0xed, 0xa0, 0x80, 0x62])), ['encoding/ill-formed 1:2-1:5']);
  assert.deepEqual(warningsOf(new Uint8Array([0xff, 0x61, 0x0a, 0xe2, 0x82])), [
    'encoding/ill-formed 1:1-1:2',
    'encoding/ill-formed 2:1-2:2',
  ]);
  // A U+FFFD of the source is no warning.
  assert.deepEqual(warningsOf(new Uint8Array([0xef, 0xbf, 0xbd])), []);
  assert.deepEqual(warningsOf('�'), []);
});

test('encoding/ill-formed covers the unpaired surrogates of a UTF-16 source', () => {
  assert.deepEqual(warningsOf('a\uD800b\uDC00\uD800\n😀\uDFFF'), [
    'encoding/ill-formed 1:2-1:3',
    'encoding/ill-formed 1:4-1:6',
    'encoding/ill-formed 2:2-2:3',
  ]);
});

test('definition/duplicate and definition/unused cover the label from `[` to `]`', () => {
  assert.deepEqual(warningsOf('[a]: /1\n[A]: /2\n  [b]: /3\n\n[a]\n'), [
    'definition/duplicate 2:1-2:4',
    'definition/unused 3:3-3:6',
  ]);
  assert.deepEqual(warningsOf('> [x\n> y]:\n> /u\n'), ['definition/unused 1:3-2:5']);
  // A definition in a later container that starts first binds.
  assert.deepEqual(warningsOf('- [k]: /1\n\n[k]: /2\n\n[k]\n'), ['definition/duplicate 3:1-3:4']);
});

test('footnote/duplicate and footnote/unused cover the label from `[` to `]`', () => {
  assert.deepEqual(warningsOf('[^a]: x\n[^A]: y\n> [^b]: z\n\nz[^a]\n'), [
    'footnote/duplicate 2:1-2:5',
    'footnote/unused 3:3-3:7',
  ]);
  // The label's characters count as scalars.
  assert.deepEqual(warningsOf('[^😀é]: x\n'), ['footnote/unused 1:1-1:6']);
});

test('a warning about a definition says which kind it is', () => {
  const messagesOf = (source: string): string[] => {
    const result = parse(source);
    assert.ok(result.status === 'ok');
    return result.warnings.map(({ message }) => message);
  };
  assert.match(messagesOf('[^a]: x\n').join(), /footnote/);
  assert.match(messagesOf('[a]: /u\n').join(), /link reference/);
});

test('footnote/undefined covers the reference from `[` or `![` to `]` (§3.4)', () => {
  assert.deepEqual(warningsOf('a[^1] *b[^1]*\n'), ['footnote/undefined 1:2-1:6', 'footnote/undefined 1:9-1:13']);
  // `![^` opens no image, so that the `!` before the reference is text; before an escaped `^` it belongs to it.
  assert.deepEqual(warningsOf('![^😀] ![\\^a]\n'), ['footnote/undefined 1:2-1:6', 'footnote/undefined 1:7-1:13']);
  // Wherever inlines stand.
  assert.deepEqual(warningsOf('> # [^a]\n\n| ![[^b]](c) |\n| - |\n| [\\^d] |\n'), [
    'footnote/undefined 1:5-1:9', 'footnote/undefined 3:5-3:9', 'footnote/undefined 5:3-5:8',
  ]);
  // Of nested brackets, the inner ones are the reference. A link reference definition is no footnote definition.
  assert.deepEqual(warningsOf('[^a[^b]]\n'), ['footnote/undefined 1:4-1:8']);
  assert.deepEqual(warningsOf('[^1] [1]\n\n[1]: /u\n'), ['footnote/undefined 1:1-1:5']);
});

test('a footnote reference that binds and brackets that are text warn nothing (§3.4)', () => {
  assert.deepEqual(warningsOf('[^A]\n\n[^a]: x\n'), []);
  assert.deepEqual(warningsOf('\\[^1] [^1\\] `[^1]` [^] [1]\n'), []);
});

test('table/extra-cells covers the dropped cells of a body row, from the first to the last (§3.9)', () => {
  assert.deepEqual(warningsOf('| a |\n| - |\n| b | c |\n'), ['table/extra-cells 3:6-3:9']);
  // Blank cells before, between and after the text are among them; a cell ends before its `|` or at the end of its line.
  assert.deepEqual(warningsOf('a |\n-|\nb || c | | d |\t|\n'), ['table/extra-cells 3:4-3:16']);
  assert.deepEqual(warningsOf('a |\n-|\nb | c | d \n'), ['table/extra-cells 3:4-3:11']);
  // One warning for a row. A `|` in code ends a cell.
  assert.deepEqual(warningsOf('> | a | b |\n> | - | - |\n> | `c|d` | 😀 |\n> | e | f |\n> | `g||h` |\n'), [
    'table/extra-cells 3:12-3:15', 'table/extra-cells 5:9-5:12',
  ]);
  // A no-break space is no whitespace of §7.3.
  assert.deepEqual(warningsOf('| a |\n| - |\n| b |\u00a0|\n'), ['table/extra-cells 3:6-3:7']);
});

test('a row whose dropped cells hold only whitespace, and a row without one, warn nothing (§3.9)', () => {
  // Whitespace here is a space, a tab, U+000B or U+000C (§7.3).
  assert.deepEqual(warningsOf('| a |\n| - |\n| b | |\n| b || \t|\v|\f |\n| b |  \n'), []);
  assert.deepEqual(warningsOf('| a | b |\n| - | - |\n| `c\\|d` | e |\n| f |\n'), []);
});

test('a reference inside brackets that make no footnote reference uses its definition (§3.4)', () => {
  assert.deepEqual(warningsOf('[^outer[^inner]]\n\n[^outer]: x\n[^inner]: y\n'), ['footnote/unused 3:1-3:9']);
  assert.deepEqual(warningsOf('[^x![y][z]]\n\n[z]: /u\n'), []);
});

test('the warnings are in source order', () => {
  assert.deepEqual(warningsOf(new Uint8Array([...new TextEncoder().encode('[^n]: x\n\n[a]: /u\n'), 0xff])), [
    'footnote/unused 1:1-1:5',
    'definition/unused 3:1-3:4',
    'encoding/ill-formed 4:1-4:2',
  ]);
});

test('an identifier takes each ASCII letter and digit, `_` and `-` (§3.1)', () => {
  for (const identifier of ['a', 'z', 'A', 'Z', '0', '9', '_', '-']) {
    assert.deepEqual(warningsOf(`x {#${identifier}}\n`), [], identifier);
  }
  for (const other of ['`', '{', '@', '[', '/', ':', '.']) {
    assert.deepEqual(warningsOf(`x {#${other}}\n`), ['block-id/malformed 1:3-1:7'], other);
  }
});

test('block-id/malformed covers the ID brace (§3.1 steps 8 and 16)', () => {
  // 8. A line-end ID of a paragraph and of a heading.
  assert.deepEqual(warningsOf('a {#b c}\n'), ['block-id/malformed 1:3-1:9']);
  assert.deepEqual(warningsOf('# A {#}\n'), ['block-id/malformed 1:5-1:8']);
  // 16. A block-ID line after a block that the table names, without its spaces or tabs.
  assert.deepEqual(warningsOf('---\n{#a.b}  \n'), ['block-id/malformed 2:1-2:7']);
  assert.deepEqual(warningsOf('# A\n {#a b}\n'), ['block-id/malformed 2:2-2:8']);
  // An unclosed brace is no ID brace.
  assert.deepEqual(warningsOf('{#a\n'), []);
  assert.deepEqual(warningsOf('a\n{#b\n'), []);
});

test('block-id/unattached covers the ID brace of the block-ID line (§3.1 steps 6 and 17)', () => {
  // 6. A paragraph of one block-ID line: at the start, after a blank line, and after a paragraph's definitions.
  assert.deepEqual(warningsOf('{#a}\n'), ['block-id/unattached 1:1-1:5']);
  assert.deepEqual(warningsOf('# A\n\n{#a}\n'), ['block-id/unattached 3:1-3:5']);
  assert.deepEqual(warningsOf('- a\n\n  {#b}\n'), ['block-id/unattached 3:3-3:7']);
  assert.deepEqual(warningsOf('[a]: /u\n{#b}\n\n[a]\n'), ['block-id/unattached 2:1-2:5']);
  // 17. After a block that has an id, and as the first block of its container.
  assert.deepEqual(warningsOf('# A {#a}\n{#b}\n'), ['block-id/unattached 2:1-2:5']);
  assert.deepEqual(warningsOf('# A\n> {#a}\n'), ['block-id/unattached 2:3-2:7']);
});

test('a `}` at the end of a line that holds no `{#` is no ID brace (§3.1)', () => {
  assert.deepEqual(warningsOf('##}\n'), []);
  assert.deepEqual(warningsOf('{a}\n'), []);
});

test('block-id/extra covers the ID brace that gives no id (§3.1 step 11, §3.6 step 4)', () => {
  // 11. The later brace gives the id: of two line-end IDs, and of a block-ID line after a line-end ID.
  assert.deepEqual(warningsOf('a {#b} {#c}\n'), ['block-id/extra 1:3-1:7']);
  assert.deepEqual(warningsOf('a {#b}\n{#c}\n'), ['block-id/extra 1:3-1:7']);
  // 4. A credit paragraph and its block quote both have an id: the credit's brace.
  assert.deepEqual(warningsOf('> a\n>\n> -- b {#c}\n{#d}\n'), ['block-id/extra 3:8-3:12']);
});

test('block-id/duplicate covers the later brace or `#` field that gives an id again (§3.1 steps 18 and 19)', () => {
  assert.deepEqual(warningsOf('a {#x}\n\n# b {#x}\n\n***\n{#x}\n'), [
    'block-id/duplicate 3:5-3:9', 'block-id/duplicate 6:1-6:5',
  ]);
  // Of a brace group, the `#` field alone.
  assert.deepEqual(warningsOf('::: a {#x}\n:::\n\n::: b {k=1 #x l=2}\n:::\n'), ['block-id/duplicate 4:12-4:14']);
  assert.deepEqual(warningsOf('a {#x}\n\nNote {#x}\n___\n\nb\n\n___\n'), ['block-id/duplicate 3:7-3:9']);
  // Source order decides, not the order in which the reader finds the ids: a container's line stands before its
  // blocks, and the line that names a block quote or a list stands after them.
  assert.deepEqual(warningsOf('::: {#x}\na {#x}\n:::\n'), ['block-id/duplicate 2:3-2:7']);
  assert.deepEqual(warningsOf('> a {#x}\n{#x}\n'), ['block-id/duplicate 2:1-2:5']);
  assert.deepEqual(warningsOf('***\n{#x}\n\na {#x}\n\n- b {#x}\n{#x}\n'), [
    'block-id/duplicate 4:3-4:7', 'block-id/duplicate 6:5-6:9', 'block-id/duplicate 7:1-7:5',
  ]);
  // The heading is found first, then the first line of the breaks, which takes its place, then the second.
  assert.deepEqual(warningsOf('***\n{#x}\n***\n{#x}\n# T {#x}\n'), [
    'block-id/duplicate 4:1-4:5', 'block-id/duplicate 5:5-5:9',
  ]);
  // An id that moves from a paragraph to the block made of it counts once: attribution, formula, image, term.
  assert.deepEqual(warningsOf('> a\n>\n> -- b {#w}\n\n$$x$$ {#x}\n\n![a](b) {#y}\n\nt {#z}\n: d\n'), []);
  assert.deepEqual(warningsOf('> a\n>\n> -- b {#x}\n\nc {#x}\n'), ['block-id/duplicate 5:3-5:7']);
  assert.deepEqual(warningsOf('$$x$$ {#x}\n\nt {#x}\n: d\n'), ['block-id/duplicate 3:3-3:7']);
  // A brace that gives no id is none: a second one, a malformed one and one that names no block.
  assert.deepEqual(warningsOf('a {#x} {#y}\n\nb {#x}\n'), ['block-id/extra 1:3-1:7']);
  assert.deepEqual(warningsOf('{#x}\n\nb {#x}\n'), ['block-id/unattached 1:1-1:5']);
  assert.deepEqual(warningsOf('a {#x.}\n\nb {#x.}\n'), ['block-id/malformed 1:3-1:8', 'block-id/malformed 3:3-3:8']);
  assert.deepEqual(warningsOf('::: n {#x bad}\n:::\n\nb {#x}\n'), ['container/attributes 1:7-1:15']);
  // The case of a letter counts, and an identifier may be a name that every object has.
  assert.deepEqual(warningsOf('a {#x}\n\nb {#X}\n\nc {#constructor}\n\nd {#__proto__}\n'), []);
});

test('code/unclosed covers the opening fence of a code block that no fence closes (§3.10)', () => {
  assert.deepEqual(warningsOf('a\n\n  ````js x\nb\n```\n'), ['code/unclosed 3:3-3:7']);
  assert.deepEqual(warningsOf('~~~\n```'), ['code/unclosed 1:1-1:4']);
  assert.deepEqual(warningsOf('```math\nx\n'), ['code/unclosed 1:1-1:4']);
  // The end of a block quote or a list item ends the code block; the fence after it opens another.
  assert.deepEqual(warningsOf('> ```\n> a\n\nb\n'), ['code/unclosed 1:3-1:6']);
  assert.deepEqual(warningsOf('- a\n  ```\n  b\n```\n'), ['code/unclosed 2:3-2:6', 'code/unclosed 4:1-4:4']);
  // A closing fence may be longer, stand at the end of the source and close an empty block.
  assert.deepEqual(warningsOf('```\na\n`````\n\n~~~\n~~~\n\n> ```\n> ```'), []);
  assert.deepEqual(warningsOf('    ```\n    a\n'), []);
  // A tab after a footnote's label counts characters: `𝒳` is one, so that the tab ends at column 8.
  assert.deepEqual(warningsOf('[^𝒳é]\n\n[^𝒳é]:-\t~~~\n      ~~~\n'), []);
});

test('html/unclosed covers the first line of an HTML block whose end condition no line meets (§3.10)', () => {
  assert.deepEqual(warningsOf('a\n\n  <!-- 😀\r\nb\r\n'), ['html/unclosed 3:3-3:9']);
  assert.deepEqual(warningsOf('> <!-- a\n\nb -->\n'), ['html/unclosed 1:3-1:9']);
  // Each start condition that has an end condition (CommonMark §4.6).
  for (const [start, end] of [['<pre>', '</pre>'], ['<!--', '-->'], ['<?a', '?>'], ['<!A', '>'], ['<![CDATA[', ']]>']]) {
    assert.deepEqual(warningsOf(`${start}\n\nb\n`), [`html/unclosed 1:1-1:${start!.length + 1}`]);
    assert.deepEqual(warningsOf(`${start}\n\nb${end}\n`), []);
    assert.deepEqual(warningsOf(`${start} ${end}`), []);
  }
  // The start conditions 6 and 7 end at a blank line, and a comment in a line of text is no block.
  assert.deepEqual(warningsOf('<div>\n\n<a>\n\nb <!-- c\n'), []);
});

test('container/attributes covers the brace group (§3.2 header step 5)', () => {
  // Two `#` fields, an invalid identifier, a field without a space before it, a key twice, the key `id`.
  assert.deepEqual(warningsOf('::: note {#a #b}\nx\n:::\n'), ['container/attributes 1:10-1:17']);
  assert.deepEqual(warningsOf('::: note {#a.b}\n:::\n'), ['container/attributes 1:10-1:16']);
  assert.deepEqual(warningsOf('::: note {#a k=v}\n:::\n'), []);
  assert.deepEqual(warningsOf('::: note {k="v"#a}\n:::\n'), ['container/attributes 1:10-1:19']);
  assert.deepEqual(warningsOf('::: note {k=1 k=2}\n:::\n'), ['container/attributes 1:10-1:19']);
  assert.deepEqual(warningsOf('::: note {id=1}\n:::\n'), ['container/attributes 1:10-1:16']);
  // A quoted value with an escape other than `\"` and `\\`, and one without its closing `"`.
  assert.deepEqual(warningsOf('::: note {k="a\\x"}\n:::\n'), ['container/attributes 1:10-1:19']);
  assert.deepEqual(warningsOf('::: note {k="a}\n:::\n'), ['container/attributes 1:10-1:16']);
  // In a lined container's header, when the container closes (§3.3 step 5).
  assert.deepEqual(warningsOf('Note {.a}\n___\n___\n'), ['container/attributes 1:6-1:10']);
});

test('a field without quotes holds no quote, but any other punctuation than `=` and a brace (§3.2)', () => {
  assert.deepEqual(warningsOf('::: a {k=b(c&*}\n:::\n'), []);
  for (const value of ["b'c", 'b"c']) assert.deepEqual(warningsOf(`::: a {k=${value}}\n:::\n`), ['container/attributes 1:7-1:14']);
});

test('container/unclosed covers the colon fence, or the header line and fence (§3.2 step 5, §3.3 step 9)', () => {
  // 5. At the end of the document, and where the owner closes. The range starts at the fence's first `:`, after the
  // indentation (§7.3).
  assert.deepEqual(warningsOf('::: note\nx'), ['container/unclosed 1:1-1:9']);
  assert.deepEqual(warningsOf('  ::: a\nx'), ['container/unclosed 1:3-1:8']);
  assert.deepEqual(warningsOf('> ::: a\n> x\n\nb'), ['container/unclosed 1:3-1:8']);
  // A longer bare fence closes the innermost container it reaches; the outer one stays open.
  assert.deepEqual(warningsOf('::::\n:::\nx\n::::'), ['container/unclosed 1:1-1:5']);
  // 9. A lined container, and one that a fenced container inside it keeps open. The range starts at the header
  // line's first character other than a space or a tab (§7.3).
  assert.deepEqual(warningsOf('  Ab\n___\nx'), ['container/unclosed 1:3-2:4']);
  assert.deepEqual(warningsOf('Ab\n___\n::: x\ny\n___'), [
    'container/unclosed 1:1-2:4',
    'container/unclosed 3:1-3:6',
  ]);
});

test('metadata/unpaired covers the tag: an opener, a closer and a `/>` tag (§5.2)', () => {
  assert.deepEqual(warningsOf('a <m lang=b> c\n'), ['metadata/unpaired 1:3-1:13']);
  assert.deepEqual(warningsOf('é😀 b</m > c\n'), ['metadata/unpaired 1:5-1:10']);
  assert.deepEqual(warningsOf('a\n> b <m /> c\n'), ['metadata/unpaired 2:5-2:10']);
  // A tag may span lines, whose container prefixes its range holds.
  assert.deepEqual(warningsOf('> a <m\n> lang=b> c\n'), ['metadata/unpaired 1:5-2:10']);
});

test('metadata/attributes and resource/content cover the opener, with the closer on a later line (§5.2, §5.3)', () => {
  assert.deepEqual(warningsOf('a <m lnag=b>c\nd</m> e\n'), ['metadata/attributes 1:3-1:13']);
  assert.deepEqual(warningsOf('> a <m\n> lnag=b>c\n> d</m>\n'), ['metadata/attributes 1:5-2:10']);
  assert.deepEqual(warningsOf('a <m video>[b](c)\nd</m>\n'), ['resource/content 1:3-1:12']);
  assert.deepEqual(warningsOf('<m download>b\n*c*</m>\n'), ['resource/content 1:1-1:13']);
});
