// Ranges of spec §7.3: a node's range runs from its first character to the position after its last, counted in
// Unicode scalars (§2.2). These cases state ranges that the properties of test/spec/range-properties.test.ts leave
// open: the ranges of inlines and of blocks, and the empty ranges of §7.3. Beside the ranges, the reader keeps the
// source of each stretch of a text, for the e-mail links that split it.
import assert from 'node:assert/strict';
import test from 'node:test';

import { type Node, parse } from '../../src/index.ts';
import { BlockParser } from '../../src/reader/blocks.ts';
import { syntax } from '../../src/reader/extensions.ts';
import { Reading } from '../../src/reader/reading.ts';
import { limitsOf } from '../../src/shared/resource.ts';
import { decodeSource } from '../../src/source/decode.ts';
import { nodesOf } from '../helpers/children.ts';
import { outline } from '../helpers/outline.ts';
import { recordedInputs, recordingSets } from '../helpers/recordings.ts';

function assertOutline(source: string | Uint8Array, expected: string): void {
  assert.deepEqual(outline(source), expected.trim().split('\n').map((line) => line.replace(/^ {4}/, '')));
}

test('a document that holds no block has the position 1:1 (§7.3 rule 1)', () => {
  for (const source of ['', '\n', '\r\n', '\n\n', '   ', ' \n\t\n']) assertOutline(source, 'document 1:1-1:1');
});

test('an added cell sits at the end of its row, an empty cell after the first `|`, a cell of spaces spans them (§7.3 rules 2 and 3)', () => {
  assertOutline('| a | b |\n|:-|-:|\n| | x \\| y |\n| z\n', `
    document 1:1-4:4
      table 1:1-4:4
        tableRow 1:1-1:10
          tableCell 1:2-1:5
            text "a" 1:3-1:4
          tableCell 1:6-1:9
            text "b" 1:7-1:8
        tableRow 3:1-3:13
          tableCell 3:2-3:3
          tableCell 3:4-3:12
            text "x | y" 3:5-3:11
        tableRow 4:1-4:4
          tableCell 4:2-4:4
            text "z" 4:3-4:4
          tableCell 4:4-4:4
  `);
  assertOutline('| a ||\n|-|-|\n', `
    document 1:1-2:6
      table 1:1-2:6
        tableRow 1:1-1:7
          tableCell 1:2-1:5
            text "a" 1:3-1:4
          tableCell 1:6-1:6
  `);
  // Without a line ending, the row's line ends at the end of the source.
  assertOutline('a|b\n-|-\nc', `
    document 1:1-3:2
      table 1:1-3:2
        tableRow 1:1-1:4
          tableCell 1:1-1:2
            text "a" 1:1-1:2
          tableCell 1:3-1:4
            text "b" 1:3-1:4
        tableRow 3:1-3:2
          tableCell 3:1-3:2
            text "c" 3:1-3:2
          tableCell 3:2-3:2
  `);
});

test('inline ranges cover their delimiters', () => {
  assertOutline('a *b* **c** `d` [e](f) ![g](h "t")\n', `
    document 1:1-1:35
      paragraph 1:1-1:35
        text "a " 1:1-1:3
        emphasis 1:3-1:6
          text "b" 1:4-1:5
        text " " 1:6-1:7
        strong 1:7-1:12
          text "c" 1:9-1:10
        text " " 1:12-1:13
        codeSpan "d" 1:13-1:16
        text " " 1:16-1:17
        link f 1:17-1:23
          text "e" 1:18-1:19
        text " " 1:23-1:24
        image h 1:24-1:35
          text "g" 1:26-1:27
  `);
  assertOutline('x ![a *b*](u) <a@b.cd> &#97;@b.cd\n', `
    document 1:1-1:34
      paragraph 1:1-1:34
        text "x " 1:1-1:3
        image u 1:3-1:14
          text "a " 1:5-1:7
          emphasis 1:7-1:10
            text "b" 1:8-1:9
        text " " 1:14-1:15
        link mailto:a@b.cd 1:15-1:23
          text "a@b.cd" 1:16-1:22
        text " " 1:23-1:24
        link mailto:a@b.cd 1:24-1:34
          text "a@b.cd" 1:24-1:34
  `);
  assertOutline('x\\\ny <b>c</b> <http://a.b> &amp;\n', `
    document 1:1-2:30
      paragraph 1:1-2:30
        text "x" 1:1-1:2
        hardBreak 1:2-2:1
        text "y " 2:1-2:3
        htmlInline "<b>" 2:3-2:6
        text "c" 2:6-2:7
        htmlInline "</b>" 2:7-2:11
        text " " 2:11-2:12
        link http://a.b 2:12-2:24
          text "http://a.b" 2:13-2:23
        text " &" 2:24-2:30
  `);
});

test('reference links and footnote references cover their brackets', () => {
  assertOutline('[^1] [x][y] [y][] [y]\n\n[y]: /u\n[^1]: n\n', `
    document 1:1-4:8
      paragraph 1:1-1:22
        footnoteReference 1:1-1:5
        text " " 1:5-1:6
        link /u 1:6-1:12
          text "x" 1:7-1:8
        text " " 1:12-1:13
        link /u 1:13-1:18
          text "y" 1:14-1:15
        text " " 1:18-1:19
        link /u 1:19-1:22
          text "y" 1:20-1:21
      definition /u 3:1-3:8
      footnoteDefinition 4:1-4:8
        paragraph 4:7-4:8
          text "n" 4:7-4:8
  `);
  assertOutline('[a\nb]: /u\n\n[a b]\n', `
    document 1:1-4:6
      definition /u 1:1-2:7
      paragraph 4:1-4:6
        link /u 4:1-4:6
          text "a b" 4:2-4:5
  `);
});

test('a cell of whitespace between `|` spans it, and a last one without a closing `|` sits at its row\'s end (§7.3 rules 2 and 3)', () => {
  // Whitespace here is a space, a tab, U+000B or U+000C.
  assertOutline('|a|b|\n|-|-|\n|\v|\f |\n|x| \v', `
    document 1:1-4:6
      table 1:1-4:6
        tableRow 1:1-1:6
          tableCell 1:2-1:3
            text "a" 1:2-1:3
          tableCell 1:4-1:5
            text "b" 1:4-1:5
        tableRow 3:1-3:7
          tableCell 3:2-3:3
          tableCell 3:4-3:6
        tableRow 4:1-4:6
          tableCell 4:2-4:3
            text "x" 4:2-4:3
          tableCell 4:6-4:6
  `);
});

test('a block starts after its container prefixes and indentation, an HTML block too; indented code after four columns', () => {
  assertOutline('  <div>\n\n> \t<p>\n\n \t  code', `
    document 1:1-5:9
      htmlBlock "  <div>\\n" 1:3-1:8
      blockQuote 3:1-3:7
        htmlBlock "\\t<p>\\n" 3:4-3:7
      codeBlock "  code\\n" 5:3-5:9
  `);
});

test('the text of a footnote reference without a definition, and each node made of it, spans the whole reference', () => {
  assertOutline('[^a@b.co]\n', `
    document 1:1-1:10
      paragraph 1:1-1:10
        text "[^" 1:1-1:10
        link mailto:a@b.co 1:1-1:10
          text "a@b.co" 1:1-1:10
        text "]" 1:1-1:10
  `);
  // From the `!` of a `![`, which the text leaves out.
  assertOutline('*x*![\\^a]\n', `
    document 1:1-1:10
      paragraph 1:1-1:10
        emphasis 1:1-1:4
          text "x" 1:2-1:3
        text "[^a]" 1:4-1:10
  `);
});

/** Each text that a reading of `source` keeps the stretches of, with the lengths of its stretches. */
function stretchLengths(source: string | Uint8Array): [string, number[]][] {
  const reading = new Reading(decodeSource(source).text, limitsOf());
  const document = new BlockParser(syntax, reading).parse();
  for (const step of syntax.postprocessing) step(document, reading);
  return [...reading.textSegments].map(([text, segments]) => [text.value, segments.map((segment) => segment.length)]);
}

test('each part that an e-mail link splits from a text has stretches of its own length', () => {
  // The text of the footnote reference has a stretch for each bracket and those of its label.
  assert.deepEqual(stretchLengths('[^a@b.co]\n'), [['[^', [1, 1]], ['a@b.co', [6]], [']', [1]]]);
  const mismatched = recordingSets.flatMap((set) => recordedInputs(set)).flatMap(({ id, bytes }) => stretchLengths(bytes)
    .filter(([value, lengths]) => lengths.reduce((sum, length) => sum + length, 0) !== value.length)
    .map(([value, lengths]) => `${id}: ${JSON.stringify(value)} ${lengths.join(' ')}`));
  assert.deepEqual(mismatched, []);
});

test('the `|` of an escaped pipe in a table cell covers its backslash', () => {
  assertOutline('|a|\n|-|\n|\\||\nx\\|a@b.co|\n', `
    document 1:1-4:11
      table 1:1-4:11
        tableRow 1:1-1:4
          tableCell 1:2-1:3
            text "a" 1:2-1:3
        tableRow 3:1-3:5
          tableCell 3:2-3:4
            text "|" 3:2-3:4
        tableRow 4:1-4:11
          tableCell 4:1-4:10
            text "x|" 4:1-4:4
            link mailto:a@b.co 4:4-4:10
              text "a@b.co" 4:4-4:10
  `);
});

test('the `@` of an escape covers its backslash, also directly before an e-mail link', () => {
  assertOutline('a\\@b@c.de\n', `
    document 1:1-1:10
      paragraph 1:1-1:10
        text "a@" 1:1-1:4
        link mailto:b@c.de 1:4-1:10
          text "b@c.de" 1:4-1:10
  `);
});

test('extended autolinks cover their text only', () => {
  assertOutline('www.a.com, http://b.c/d) e@f.gh.\n', `
    document 1:1-1:33
      paragraph 1:1-1:33
        link http://www.a.com 1:1-1:10
          text "www.a.com" 1:1-1:10
        text ", " 1:10-1:12
        link http://b.c/d 1:12-1:24
          text "http://b.c/d" 1:12-1:24
        text ") " 1:24-1:26
        link mailto:e@f.gh 1:26-1:32
          text "e@f.gh" 1:26-1:32
        text "." 1:32-1:33
  `);
});

test('columns count Unicode scalars, not code units', () => {
  assertOutline('😀*a* é ~~s~~\n', `
    document 1:1-1:13
      paragraph 1:1-1:13
        text "😀" 1:1-1:2
        emphasis 1:2-1:5
          text "a" 1:3-1:4
        text " é " 1:5-1:8
        strikethrough 1:8-1:13
          text "s" 1:10-1:11
  `);
});

test('a surrogate pair of each corner of the range is one column', () => {
  for (const character of ['\u{10000}', '\u{103ff}', '\u{10fc00}', '\u{10ffff}']) {
    assertOutline(`${character}*a*\n`, `
    document 1:1-1:5
      paragraph 1:1-1:5
        text ${JSON.stringify(character)} 1:1-1:2
        emphasis 1:2-1:5
          text "a" 1:3-1:4
    `);
  }
});

test('a line break spans the line ending, and the spaces of a hard break', () => {
  assertOutline('x  \ny\n', `
    document 1:1-2:2
      paragraph 1:1-2:2
        text "x" 1:1-1:2
        hardBreak 1:2-2:1
        text "y" 2:1-2:2
  `);
  assertOutline(new Uint8Array([0x61, 0x0d, 0x0a, 0x62, 0x0d, 0x0a]), `
    document 1:1-2:2
      paragraph 1:1-2:2
        text "a" 1:1-1:2
        softBreak 1:2-2:1
        text "b" 2:1-2:2
  `);
  // A space that a character reference gives stays in the text, and the break starts after the reference.
  assertOutline('a&#32;\nb\n', `
    document 1:1-2:2
      paragraph 1:1-2:2
        text "a " 1:1-1:7
        softBreak 1:7-2:1
        text "b" 2:1-2:2
  `);
});

test('the offsets of a range cut its text out of the source', () => {
  /** The text of each node of the type `type` in `source`, cut out of `text`. */
  const cutsOf = (type: Node['type'], source: string | Uint8Array, text: string): string[] => {
    const result = parse(source);
    assert.ok(result.status === 'ok');
    return nodesOf(result.document).filter((node) => node.type === type).map((node) => {
      const { start, end } = result.annotations.forNode(node)!;
      return text.slice(start.offset, end.offset);
    });
  };
  const cutsOfString = (type: Node['type'], source: string): string[] => cutsOf(type, source, source);
  assert.deepEqual(cutsOfString('emphasis', 'a *b* c'), ['*b*']);
  // A byte order mark at the start of a string, and only there.
  assert.deepEqual(cutsOfString('emphasis', '\ufeff*b*'), ['*b*']);
  assert.deepEqual(cutsOfString('document', '\ufeff*b* \ufeff\n'), ['*b* \ufeff']);
  // A paragraph ends before the CR of its line ending, and a line break holds both characters.
  assert.deepEqual(cutsOfString('paragraph', 'a\r\nb\r\n\r\nc\r\n'), ['a\r\nb', 'c']);
  assert.deepEqual(cutsOfString('softBreak', 'a\r\nb'), ['\r\n']);
  assert.deepEqual(cutsOfString('emphasis', '😀𝄞 *b😀* c'), ['*b😀*']);
  assert.deepEqual(cutsOfString('emphasis', '\ufeff😀\r\n*b*'), ['*b*']);
  // Bytes: a byte order mark, one ill-formed byte, a sequence of three ill-formed parts, and a character outside the BMP.
  const bytes = new Uint8Array([0xef, 0xbb, 0xbf, 0xff, 0x20, 0xed, 0xa0, 0x80, 0xf0, 0x9f, 0x98, 0x80, 0x0d, 0x0a,
    ...new TextEncoder().encode('*b*')]);
  assert.deepEqual(cutsOf('emphasis', bytes, new TextDecoder().decode(bytes)), ['*b*']);
  assert.deepEqual(cutsOf('text', bytes, new TextDecoder().decode(bytes)), ['\ufffd \ufffd\ufffd\ufffd😀', 'b']);
});

test('a byte order mark that decoding removes takes no column', () => {
  assertOutline(new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0x0a]), `
    document 1:1-1:2
      paragraph 1:1-1:2
        text "a" 1:1-1:2
  `);
  assertOutline('﻿a\n', `
    document 1:1-1:2
      paragraph 1:1-1:2
        text "a" 1:1-1:2
  `);
});

test('task items, quotes and headings', () => {
  assertOutline('- [ ] a\n- [x] b\n', `
    document 1:1-2:8
      list 1:1-2:8
        listItem 1:1-1:8
          paragraph 1:7-1:8
            text "a" 1:7-1:8
        listItem 2:1-2:8
          paragraph 2:7-2:8
            text "b" 2:7-2:8
  `);
  // The paragraph of a task item starts after the marker and the spaces, tabs and line endings after it.
  assertOutline('- [x]\n  b\n', `
    document 1:1-2:4
      list 1:1-2:4
        listItem 1:1-2:4
          paragraph 2:3-2:4
            text "b" 2:3-2:4
  `);
  assertOutline('> # t #\n> ---\n', `
    document 1:1-2:6
      blockQuote 1:1-2:6
        heading 1:3-1:8
          text "t" 1:5-1:6
        thematicBreak 2:3-2:6
  `);
  assertOutline('```\ncode\n', `
    document 1:1-2:5
      codeBlock "code\\n" 1:1-2:5
  `);
});

test('a block ends at the end of the last line it holds, and the document where its last block ends (§7.3)', () => {
  // cmark-gfm ends a list, a list item, an indented code block and a footnote definition on the blank line after them,
  // and the document on its last line.
  assertOutline('- a\n\nb\n', `
    document 1:1-3:2
      list 1:1-1:4
        listItem 1:1-1:4
          paragraph 1:3-1:4
            text "a" 1:3-1:4
      paragraph 3:1-3:2
        text "b" 3:1-3:2
  `);
  assertOutline('    code\n    \nnext\n', `
    document 1:1-3:5
      codeBlock "code\\n" 1:5-1:9
      paragraph 3:1-3:5
        text "next" 3:1-3:5
  `);
  assertOutline('[^1]: a\n\nb\n', `
    document 1:1-3:2
      footnoteDefinition 1:1-1:8
        paragraph 1:7-1:8
          text "a" 1:7-1:8
      paragraph 3:1-3:2
        text "b" 3:1-3:2
  `);
  assertOutline('# a\n\n', `
    document 1:1-1:4
      heading 1:1-1:4
        text "a" 1:3-1:4
  `);
  // The `>` holds its line, and a setext heading its underline with the spaces and tabs after it.
  assertOutline('> a\n>\n', `
    document 1:1-2:2
      blockQuote 1:1-2:2
        paragraph 1:3-1:4
          text "a" 1:3-1:4
  `);
  assertOutline('a\n=== \t\n\n', `
    document 1:1-2:6
      heading 1:1-2:6
        text "a" 1:1-1:2
  `);
});

test('a fenced code block holds its blank lines at the end (§7.3)', () => {
  assertOutline('```\n\n', `
    document 1:1-2:1
      codeBlock "\\n" 1:1-2:1
  `);
});

test('an ATX heading ends at the end of its line, after its closing sequence and the spaces and tabs (§7.3)', () => {
  // cmark-gfm ends it before them (`chop_trailing_hashtags`).
  assertOutline('# t #\n', `
    document 1:1-1:6
      heading 1:1-1:6
        text "t" 1:3-1:4
  `);
  assertOutline('# ###\n', `
    document 1:1-1:6
      heading 1:1-1:6
  `);
  assertOutline('#   \n', `
    document 1:1-1:5
      heading 1:1-1:5
  `);
  // U+000B and U+000C are no spaces or tabs (CommonMark §2.1), so they stay in the heading's text.
  assertOutline('# a \v\n', `
    document 1:1-1:6
      heading 1:1-1:6
        text "a \\u000b" 1:3-1:6
  `);
  assertOutline('# \v\n', `
    document 1:1-1:4
      heading 1:1-1:4
        text "\\u000b" 1:3-1:4
  `);
  assertOutline('# a \f #\n', `
    document 1:1-1:8
      heading 1:1-1:8
        text "a \\f" 1:3-1:6
  `);
});

// Where cmark-gfm's sourcepos leaves a block's characters, the block's own characters decide (§7.3).
test('a table row indented unlike the table\'s first line starts at its own first character', () => {
  // cmark-gfm gives every row the start column of its table and counts the cells' columns from there (`table.c:444`).
  assertOutline('a|b\n-|-\n  c|d\n', `
    document 1:1-3:6
      table 1:1-3:6
        tableRow 1:1-1:4
          tableCell 1:1-1:2
            text "a" 1:1-1:2
          tableCell 1:3-1:4
            text "b" 1:3-1:4
        tableRow 3:3-3:6
          tableCell 3:3-3:4
            text "c" 3:3-3:4
          tableCell 3:5-3:6
            text "d" 3:5-3:6
  `);
});

test('an empty list item ends on its own line', () => {
  // CommonMark §5.2: a list item can begin with at most one blank line, so `a` is no part of the item, and the list
  // ends with the item: the line of spaces holds nothing. cmark-gfm lets the indented line of spaces continue the
  // item, and then `a` (`blocks.c:945`).
  assertOutline('*\n  \n  a\n', `
    document 1:1-3:4
      list 1:1-1:2
        listItem 1:1-1:2
      paragraph 3:3-3:4
        text "a" 3:3-3:4
  `);
});

test('a line of only spaces continues a footnote definition, which ends before it unless a later line follows', () => {
  // Spec §3.4 rule 1; cmark-gfm ends the definition before such a line (`blocks.c:929`).
  assertOutline('[^1]: a\n \n    b\n', `
    document 1:1-3:6
      footnoteDefinition 1:1-3:6
        paragraph 1:7-1:8
          text "a" 1:7-1:8
        paragraph 3:5-3:6
          text "b" 3:5-3:6
  `);
  assertOutline('[^1]: a\n \nb [^1]\n', `
    document 1:1-3:7
      footnoteDefinition 1:1-1:8
        paragraph 1:7-1:8
          text "a" 1:7-1:8
      paragraph 3:1-3:7
        text "b " 3:1-3:3
        footnoteReference 3:3-3:7
  `);
});

test('a paragraph after definitions in a list item starts at its own first line', () => {
  assertOutline('1. [a]: /u\nb\n', `
    document 1:1-2:2
      list 1:1-2:2
        listItem 1:1-2:2
          definition /u 1:4-1:11
          paragraph 2:1-2:2
            text "b" 2:1-2:2
  `);
});

test('the own blocks of chapter 3 hold their opener, closer and the block-ID line they take their id from (§7.3)', () => {
  // A fenced container starts at its first `:` and ends with its closer; the list takes the block-ID line after it.
  assertOutline('- ::: note {#a}\n  x\n  :::\n{#b}\n', `
    document 1:1-4:5
      list 1:1-4:5
        listItem 1:1-3:6
          container 1:3-3:6
            paragraph 2:3-2:4
              text "x" 2:3-2:4
  `);
  // An unclosed one ends with its holder, at the last line it holds.
  assertOutline('> ::: a\n> x\n\nb\n', `
    document 1:1-4:2
      blockQuote 1:1-2:4
        container 1:3-2:4
          paragraph 2:3-2:4
            text "x" 2:3-2:4
      paragraph 4:1-4:2
        text "b" 4:1-4:2
  `);
  // A lined container starts at its header line; a heading and a math block hold the block-ID line after them.
  assertOutline('Note\n___\nx\n___\n{#a}\n', `
    document 1:1-5:5
      container 1:1-5:5
        paragraph 3:1-3:2
          text "x" 3:1-3:2
  `);
  assertOutline('# A\n{#h}\n', `
    document 1:1-2:5
      heading 1:1-2:5
        text "A" 1:3-1:4
  `);
  assertOutline('```math tex\nx\n```\n{#m}\n', `
    document 1:1-4:5
      mathBlock "x\\n" 1:1-4:5
  `);
  // A definition list and its item start at the term, a details at its `:`; an empty details is its `:`.
  assertOutline('Term {#t}\nline\n: a\n\n  b\n:\n', `
    document 1:1-6:2
      definitionList 1:1-6:2
        definitionItem 1:1-6:2
          text "Term {#t}" 1:1-1:10
          softBreak 1:10-2:1
          text "line" 2:1-2:5
          definitionDetails 3:1-5:4
            paragraph 3:3-3:4
              text "a" 3:3-3:4
            paragraph 5:3-5:4
              text "b" 5:3-5:4
          definitionDetails 6:1-6:2
  `);
  // An attribution's inlines keep their ranges: its first text starts after the credit marker and its spaces, and a
  // text that the marker was all of leaves.
  assertOutline('> a\n>\n>  --  Thomas Edison\n', `
    document 1:1-3:21
      blockQuote 1:1-3:21
        paragraph 1:3-1:4
          text "a" 1:3-1:4
        text "Thomas Edison" 3:8-3:21
  `);
  assertOutline('> a\n>\n> -- *b*\n> c\n', `
    document 1:1-4:4
      blockQuote 1:1-4:4
        paragraph 1:3-1:4
          text "a" 1:3-1:4
        emphasis 3:6-3:9
          text "b" 3:7-3:8
        softBreak 3:9-4:1
        text "c" 4:3-4:4
  `);
  // An unclosed lined container leaves its header line and fence as a paragraph and a thematic break.
  assertOutline('Ab\n___\nx\n', `
    document 1:1-3:2
      paragraph 1:1-1:3
        text "Ab" 1:1-1:3
      thematicBreak 2:1-2:4
      paragraph 3:1-3:2
        text "x" 3:1-3:2
  `);
});

test('the own inlines span from the first character of their opener to the last of their closer (§7.3)', () => {
  assertOutline('> a ==b\n> c== ++d++\n', `
    document 1:1-2:12
      blockQuote 1:1-2:12
        paragraph 1:3-2:12
          text "a " 1:3-1:5
          mark 1:5-2:6
            text "b" 1:7-1:8
            softBreak 1:8-2:1
            text "c" 2:3-2:4
          text " " 2:6-2:7
          insert 2:7-2:12
            text "d" 2:9-2:10
  `);
  assertOutline('é^\\ 😀^ a~b~ $c$ $`` d ``$\n', `
    document 1:1-1:26
      paragraph 1:1-1:26
        text "é" 1:1-1:2
        superscript " 😀" 1:2-1:7
        text " a" 1:7-1:9
        subscript "b" 1:9-1:12
        text " " 1:12-1:13
        inlineMath "c" 1:13-1:16
        text " " 1:16-1:17
        inlineMath "d" 1:17-1:26
  `);
  assertOutline('a <m\nlang=b>c <m data-d=e></m >\n</m> f\n', `
    document 1:1-3:7
      paragraph 1:1-3:7
        text "a " 1:1-1:3
        metadataSpan 1:3-3:5
          text "c " 2:8-2:10
          metadataSpan 2:10-2:27
          softBreak 2:27-3:1
        text " f" 3:5-3:7
  `);
});

test('a text that an autolink in a link leaves spans the characters of the autolink, not its brackets (§4.6)', () => {
  assertOutline('[<ab:c> d](e)\n', `
    document 1:1-1:14
      paragraph 1:1-1:14
        link e 1:1-1:14
          text "ab:c d" 1:3-1:10
  `);
});

test('a highlight inside a word starts and ends with its runs (§4.2)', () => {
  assertOutline('b==c==d ==e==f\n', `
    document 1:1-1:15
      paragraph 1:1-1:15
        text "b" 1:1-1:2
        mark 1:2-1:7
          text "c" 1:4-1:5
        text "d " 1:7-1:9
        mark 1:9-1:14
          text "e" 1:11-1:12
        text "f" 1:14-1:15
  `);
});

test('an extended autolink that a highlight closes spans its own characters (§4.2)', () => {
  assertOutline('==https://a.de==.\n', `
    document 1:1-1:18
      paragraph 1:1-1:18
        mark 1:1-1:17
          link https://a.de 1:3-1:15
            text "https://a.de" 1:3-1:15
        text "." 1:17-1:18
  `);
});

test('an image block and a resource block have the range of their paragraph (§7.3)', () => {
  assertOutline('[r]: /u\n  ![a][r]\n  *b*  \n', `
    document 1:1-3:8
      definition /u 1:1-1:8
      imageBlock /u 2:3-3:8
        text "a" 2:5-2:6
        text "b" 3:4-3:5
  `);
  assertOutline('- <m lang=a>![b](c)</m> {#d}\n', `
    document 1:1-1:29
      list 1:1-1:29
        listItem 1:1-1:29
          imageBlock c 1:3-1:29
            text "b" 1:15-1:16
  `);
  // With the block-ID line that names it.
  assertOutline('<m video>[a *b*](c)\n*d*</m>\n{#e}\n', `
    document 1:1-3:5
      videoBlock c 1:1-3:5
        text "a " 1:11-1:13
        emphasis 1:13-1:16
          text "b" 1:14-1:15
        text "d" 2:2-2:3
  `);
});

test('a reading keeps ranges and stretches only for the nodes of its tree', () => {
  // Nodes that postprocessing removes: merged texts, footnote references without a definition, a bound block-ID line
  // with the emphasis that `_` makes in it, a credit paragraph and its marker, the code block a math block replaces, a
  // link in a link, the tags of a metadata span, and the paragraph, span, image or link and caption's emphasis that an
  // image block or a resource block replaces.
  const own = ['# A\n{#_a_}\n', '> a\n>\n> -- b\n', '> a\n>\n> --\tb\n> c\n', '```math\nx\n```\n{#m}\n', '[^x] a*b\n',
    '[a <https:b> c](d)\n', 'a <m lang=b>c</m>\n', '![a](b)\n*c*\n', '<m lang=a>![b](c)\\\n*d*</m>\n', '<m audio>[a](b)\n*c*</m>\n'];
  const sources = [...own.map((source) => new TextEncoder().encode(source)),
    ...recordingSets.flatMap((set) => recordedInputs(set)).map(({ bytes }) => bytes)];
  const strays: string[] = [];
  for (const source of sources) {
    const reading = new Reading(decodeSource(source).text, limitsOf());
    const document = new BlockParser(syntax, reading).parse();
    for (const step of syntax.postprocessing) step(document, reading);
    const nodes = new Set<object>();
    const pending: unknown[] = [document];
    while (pending.length > 0) {
      const value = pending.pop();
      if (Array.isArray(value)) pending.push(...value);
      else if (typeof value === 'object' && value !== null && 'type' in value) {
        nodes.add(value);
        pending.push(...Object.values(value));
      }
    }
    for (const node of [...reading.spans.keys(), ...reading.textSegments.keys(), ...reading.urlSpans.keys(),
      ...reading.attributeSpans.keys()]) {
      if (!nodes.has(node)) strays.push(`${JSON.stringify(new TextDecoder().decode(source))}: ${JSON.stringify(node)}`);
    }
  }
  assert.deepEqual(strays, []);
});

test('a reading gives no range for a node of another reading', () => {
  const first = parse('# a\n');
  const second = parse('# a\n');
  assert.ok(first.status === 'ok' && second.status === 'ok');
  assert.ok(first.annotations.forNode(first.document.children[0]!) !== undefined);
  assert.equal(first.annotations.forNode(second.document), undefined);
  assert.equal(first.annotations.forNode(second.document.children[0]!), undefined);
  assert.equal(first.annotations.forNode({ type: 'thematicBreak' }), undefined);
});
