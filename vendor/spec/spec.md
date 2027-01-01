# Markanto specification

> **Version 0.6.0** · English
>
> The normative specification of Markanto 0.6.0. It does not change: a later version has a specification of its own.
> [0.3.2](https://github.com/markantolang/spec/blob/v0.3.2/spec.md) keeps its own too.

## Changes from 0.3.2

Markanto 0.6.0 is defined anew: it is CommonMark 0.31.2 with the GFM extensions and the exceptions of §1.3. 0.3.2 was
a variant of Markdown that left out a part of CommonMark. There is no version 0.4 or 0.5 of the language.

**Reading**

1. **Every source reads as a tree** (§1.2). 0.3.2 had errors; 0.6.0 has warnings, such as for an `id` that two blocks
   have (§3.1).
2. **What CommonMark and GFM read, Markanto reads.** New are setext headings, indented code blocks, link reference
   definitions and the links that use them, HTML blocks and inline HTML, lazy continuation lines, loose and tight
   lists, block quotes that open at any depth, empty headings, info strings of more than one word and the GFM
   autolinks of `www.` and e-mail addresses. With a backslash before its `@`, an e-mail address stays text
   (§4.7): `a\@b.de`.
3. **A comment, `<i>` and `<b>` are HTML**, no constructs of Markanto. The form `--x--` is text.
4. **A definition list has its term first** (§3.5): `: A fruit.` below the line `Apple`. In 0.3.2, `: ` stood
   before the term, and the definition was indented below it.
5. **An attribution is the last paragraph of its block quote**, below what it quotes (§3.6): `> -- Edison`.
   In 0.3.2 it was a line `-- Edison` below the quote.
6. **A fenced container takes its `id` and its attributes in braces on its opening line** (§3.2):
   `::: note Title {#a level=2}`. In 0.3.2 the braces were a part of the title. A container may be empty and nests in
   containers.
7. **The grid is gone.** `::: grid 3x2` is a container of the type `grid`.
8. **A paragraph takes an `id` at its end** (§3.1): `Text {#a}`.
9. **`$x$` is a formula** (§4.4), and so is `$$x$$`, which can be a math block of its own (§3.7).
   0.3.2 had only the form with a backtick, `` $`x`$ ``, which still reads.
10. **The alerts of GitHub are containers** (§3.8): `> [!NOTE]`.
11. **A faulty `<m>` tag in a text is HTML and warns** (§5.2). In 0.3.2 it was an error.

**Writing**

12. **A thematic break is `---`**, and `***` first in the document, in a list item and in the details of a definition
    (§6.1).
13. **A block nested in an ordered list item is indented by the width of its marker** (§6.1): 3 spaces below `1. `.
14. **A formula in a sentence is written `$x$`**, and `` $`x`$ `` where the dollar form would not read back (§4.4).
15. **A URL that GFM reads as a link on its own is written without angle brackets** (§6.2).
16. **Text is escaped only where it could read as something else** (§6.3): `**a` stays as it is.

**Data model**

17. **The nodes have the names of CommonMark and GFM** (§7.1), such as `thematicBreak`, `blockQuote`, `emphasis`,
    `strikethrough`, `superscript` and `subscript`. A target is `url` everywhere.
18. **Definitions and footnote definitions stand in the tree** at their place (§3.4).
19. **Block quotes and lists nest as blocks.** A list says whether it is `ordered` and `tight`.

## 1. Foundations

### 1.1 Baseline

Markanto is CommonMark 0.31.2 with the GFM extensions and the exceptions of §1.3.

The **baseline** is that combination without the exceptions:

1. CommonMark 0.31.2 decides the shared core. Where its text leaves a reading open, commonmark.js 0.31.2 decides.
2. Tables, strikethrough, extended autolinks and footnotes read as the reference reader reads them, except where the
   table below names a difference.
3. A list item is a **task item** when its first block is a paragraph whose source begins with `[ ]`, `[x]` or `[X]`
   followed by a space, a tab, a line ending or the paragraph's end (GFM §5.3). It is checked for `[x]` and `[X]`.
   The paragraph's link reference definitions are taken before the marker is read. The marker and the spaces,
   tabs and line endings after it are not part of the paragraph, and a paragraph that holds nothing else goes.
   Where GFM §5.3 leaves a reading open, comrak 1.2.0 with its extension `tasklist` decides.
4. Every character property comes from Unicode 18.0.0 (§2.4).
5. A link destination that is not in angle brackets nests at most 32 parentheses; with more, it is no destination.
   CommonMark §6.3 lets a reader limit the nesting, and the reference reader has this limit.

A construct this specification does not name reads as in the baseline. "CommonMark §4.2" names a section of
[CommonMark 0.31.2](https://spec.commonmark.org/0.31.2/); "GFM §6.5" names a section of the
[GFM specification](https://github.github.com/gfm/), version 0.29-gfm.

The **reference reader** is cmark-gfm 0.29.0.gfm.14 with the extensions `table`, `tasklist`, `strikethrough` and
`autolink` and its footnote option. It reads the baseline, except in the cases of this table. The table does not list
the reader's implementation limits, such as the longest backtick run it matches.

| Case | Baseline | Reference reader | Example |
| --- | --- | --- | --- |
| the shared core | CommonMark 0.31.2, then commonmark.js 0.31.2 (item 1) | CommonMark 0.29, with its own decoding order | CommonMark examples 28 and 354, `writing.info-edge-space` |
| a character whose properties differ between Unicode 18.0.0 and the reader's data | Unicode 18.0.0 | the reader's data | `source-text.unicode-version` |
| a link whose text holds an angle autolink | no link holds a link (CommonMark §6.3) | the autolink nested in the link | `link.autolink-inside` |
| an unchecked task list item whose first line holds `[x]` or `[X]` later on | unchecked | checked (`tasklist.c:92`) | `baseline.task-later-x` |
| a task list item marker in a list item that starts inside a block quote or another list item on the same line, that starts with an empty line or with link reference definitions, or with no space or tab after the marker | a task item (item 3) | no task item: the reader scans the item's first line from its first character for a list marker, the marker and a space or tab (`tasklist.c:83`) | `baseline.task-in-quote`, `baseline.task-blank-first`, `writing.task-definition-first` |
| a list item whose first block is not a paragraph | no task item | a task item when its first line begins with the marker, which it drops, or when a later line is no block start and begins with what that scan reads as one, such as `12 [x]` | `baseline.task-setext`, `baseline.task-later-line` |
| a task list item marker alone on its line, followed by a blank line and an indented block | the block is in the item (CommonMark §5.2) | the item is empty and ends at the blank line | `writing.task-heading-loose` |
| a task list item marker followed by a link reference definition | the definition is text of the paragraph | a definition | `baseline.task-definition` |
| a table without body rows in a list item, followed by another block of the item or by the next item, with no blank line between them | a tight list (CommonMark §5.3) | a loose list | `baseline.table-ends-item`, `baseline.table-then-block` |
| a footnote definition in a list item with nothing after its label, followed by another line of the item | a tight list | a loose list: the reader takes the definition's line for a blank line | `baseline.footnote-empty-first-line` |
| the brackets of a footnote reference that hold a link, with another `[` after the link | text around the link, as when no `[` follows (CommonMark §6.3) | a footnote reference without the link (`no_link_openers`, `inlines.c:1164`) | `baseline.footnote-around-link` |
| a run of `*` or `_` beside a `~` | the `~` is the character beside the run, an ASCII punctuation character (CommonMark §6.2) | the reader looks past each `~` beside the run to the next character (`SKIP_CHARS`, `inlines.c:429`) | `baseline.emphasis-beside-tilde` |

```markanto-example
baseline.task-later-x
- [ ] a [x]
.
document
  list ordered=false tight=true
    listItem checked=false
      paragraph
        text "a [x]"
.
canonical
```

```markanto-example
baseline.task-in-quote
> - [x] a
.
document
  blockQuote
    list ordered=false tight=true
      listItem checked=true
        paragraph
          text "a"
.
canonical
```

```markanto-example
baseline.task-blank-first
-
  [x] a
.
document
  list ordered=false tight=true
    listItem checked=true
      paragraph
        text "a"
.
written:
- [x] a
```

```markanto-example
baseline.task-setext
- [x] a
  ---
.
document
  list ordered=false tight=true
    listItem
      heading level=2
        text "[x] a"
.
written:
- ## [x] a
```

```markanto-example
baseline.task-later-line
- # H
  12 [x] b
.
document
  list ordered=false tight=true
    listItem
      heading level=1
        text "H"
      paragraph
        text "12 [x] b"
.
canonical
```

```markanto-example
baseline.task-uppercase
- [X] Done
.
document
  list ordered=false tight=true
    listItem checked=true
      paragraph
        text "Done"
.
written:
- [x] Done
```

```markanto-example
baseline.task-definition
- [x] [a]: /u
.
document
  list ordered=false tight=true
    listItem checked=true
      paragraph
        text "[a]: /u"
.
canonical
```

```markanto-example
baseline.table-ends-item
- a|b
  -|-
- c
.
document
  list ordered=false tight=true
    listItem
      table align=["none","none"]
        head:
          tableRow
            tableCell
              text "a"
            tableCell
              text "b"
        body:
    listItem
      paragraph
        text "c"
.
written:
- | a | b |
  | --- | --- |
- c
```

```markanto-example
baseline.table-then-block
- a
  |-|
  # b
.
document
  list ordered=false tight=true
    listItem
      table align=["none"]
        head:
          tableRow
            tableCell
              text "a"
        body:
      heading level=1
        text "b"
.
written:
- | a |
  | --- |
  # b
```

```markanto-example
baseline.footnote-empty-first-line
- [^1]:
  b
- c
.
document
  list ordered=false tight=true
    listItem
      footnoteDefinition label="1"
      paragraph
        text "b"
    listItem
      paragraph
        text "c"
.
warning footnote/unused
canonical
```

```markanto-example
baseline.footnote-around-link
[^a[b](u)[c]]

[^a]: A
.
document
  paragraph
    text "[^a"
    link url="u"
      text "b"
    text "[c]]"
  footnoteDefinition label="a"
    paragraph
      text "A"
.
warning footnote/unused
written:
\[^a[b](u)[c]]

[^a]: A
```

```markanto-example
baseline.emphasis-beside-tilde
_a_~~b~~
.
document
  paragraph
    emphasis
      text "a"
    strikethrough
      text "b"
.
written:
*a*~~b~~
```

```markanto-example
baseline.destination-parentheses
[a](b((((((((((((((((((((((((((((((((())))))))))))))))))))))))))))))))))
.
document
  paragraph
    text "[a](b((((((((((((((((((((((((((((((((())))))))))))))))))))))))))))))))))"
.
written:
\[a](b((((((((((((((((((((((((((((((((())))))))))))))))))))))))))))))))))
```

```markanto-example
baseline.destination-parentheses-most
[a](b(((((((((((((((((((((((((((((((()))))))))))))))))))))))))))))))))
.
document
  paragraph
    link url="b(((((((((((((((((((((((((((((((())))))))))))))))))))))))))))))))"
      text "a"
.
canonical
```

### 1.2 Reading, writing and warnings

1. Every source reads as a tree. Chapter 7 defines the tree.
2. A **warning** has a code and a source range (§7.3). It reports one of these:
   1. an ill-formed part of the source (§2.1);
   2. a faulty part of one of Markanto's own constructs;
   3. a definition or a table cell that a baseline reader drops (§3.4, §3.9);
   4. a footnote reference without a definition (§3.4);
   5. an `id` that already stands earlier in the source (§3.1);
   6. a fenced code block without a closing fence, or an HTML block whose end condition no line meets (§3.10);
   7. in strict mode, a source that is not canonical.
3. A warning on a faulty part of an own construct comes with a fallback of one of two kinds:
   1. **Fallback A:** the construct is not recognised. Its own markers read as in the baseline, and the blocks or
      inlines it holds keep their reading.
   2. **Fallback B:** the construct is recognised and one of its parts is faulty. That part stays text where it
      stands.
4. The section of each own construct names its warning codes and the kind of each fallback.
5. The **canonical writing** of a tree is the text a writer gives for it. The section of each construct names its
   canonical form.
6. A source is **canonical** when it equals the canonical writing of its tree.
7. Normal mode reads a source as its tree. Strict mode reads the same tree and the same warnings.
8. In strict mode, a source that is not canonical also warns `canonical/differs` (§7.3). When the writer gives no
   writing (§7.2), strict mode reports its `writing/differs` instead.

### 1.3 Exceptions

Each row is an index entry. Its procedure decides; the row does not.

| Exception | Baseline section | Gain | Procedure | Example |
| --- | --- | --- | --- | --- |
| block-id | CommonMark §4.2, §4.8 | name a block for links and tracking | §3.1 | `block-id.paragraph` |
| fenced-container | CommonMark §4.8 | group blocks anywhere, nested | §3.2 | `fenced.typed` |
| container-attributes | CommonMark §4.8 | address and configure a container | §3.2 | `fenced.attributes` |
| lined-container | CommonMark §4.1 | group top-level blocks under a readable header | §3.3 | `lined.typed` |
| definitions-kept | CommonMark §4.7, cmark-gfm footnotes | keep the text of every definition | §3.4 | `definitions.footnote-unused` |
| footnote-binding | cmark-gfm footnotes | the definition that starts first binds | §3.4 | `definitions.footnote-nested-duplicate` |
| footnote-blank-line | cmark-gfm footnotes | a line of spaces is blank, as in CommonMark | §3.4 | `definitions.footnote-space-line` |
| footnote-text | cmark-gfm footnotes | no text is lost from brackets that hold more than a label | §3.4 | `definitions.footnote-other-inline` |
| definition-list | CommonMark §4.8 | keep a term with its definitions | §3.5 | `definition-list.tight` |
| attribution | CommonMark §5.1 | keep the source with its quotation | §3.6 | `attribution.credit` |
| math-block | CommonMark §4.5, §4.8 | a formula as its own node | §3.7 | `math.block` |
| alert | CommonMark §5.1 | a note or warning as a box, as on GitHub | §3.8 | `alert.note` |
| highlight | CommonMark §6.9, GFM §6.9 | mark a passage | §4.2 | `highlight.basic` |
| insertion | CommonMark §6.9, GFM §6.9 | mark added wording | §4.2 | `insertion.basic` |
| superscript | CommonMark §6.9 | raise an exponent in plain text | §4.3 | `superscript.basic` |
| subscript | GFM §6.5 | lower an index in plain text, as Pandoc and comrak write it | §4.3 | `subscript.basic` |
| inline-math | CommonMark §6.9 | a formula inside a sentence | §4.4 | `inline-math.dollars` |
| cjk-flanking | CommonMark §6.2, GFM §6.5 | emphasis beside CJK punctuation without spaces | §4.5 | `cjk.korean-strong` |
| link-in-link | CommonMark §6.3 | a link keeps its target when its text holds a URL in angle brackets | §4.6 | `link.autolink-inside` |
| email-text | GFM §6.9 | an e-mail address can stand as text | §4.7 | `email.escaped` |
| image-block | CommonMark §4.8, §6.4 | an image as a block of its own, with an `id` | §5.1 | `image-block.alone` |
| caption | CommonMark §4.8, §6.4 | keep a description with its image | §5.1 | `image-block.caption` |
| metadata-span | CommonMark §6.6 | state the language or data of a passage | §5.2 | `metadata.span` |
| resource-block | CommonMark §4.8, §6.6 | a video, audio, embed or download as a block of its own | §5.3 | `resource.video` |

### 1.4 Examples

An example states a source, the tree it reads as, its warnings and its canonical writing. It stands in a fence of
the specification whose opening line is a run of 3 or more backticks followed directly by `markanto-example`, in
column 1. The next line of exactly the same backtick run closes it. Such an opening line occurs only at the top
level of the specification.

The lines between the fences read in this order:

1. The **id** line. It matches `[A-Za-z0-9][A-Za-z0-9._-]*` in full. No other example has the same id.
2. Zero or more **source lines**, then a line holding only `.`.
3. One or more **tree lines**, then a line holding only `.`.
4. Zero or more **warning lines**.
5. One **outcome line**: `canonical`, or `written:` followed by zero or more **written lines**.

A block that breaks this order, is not closed or repeats an id is a fault of the specification.

**Source and written lines.** An ordinary line contributes its UTF-8 bytes and one U+000A (line feed). Each `→` in
it stands for U+0009 (tab). A line that starts with `⟨` has the form `⟨HH HH …⟩`: one or more bytes, each two
uppercase hexadecimal digits, separated by single spaces. It contributes exactly those bytes and no line feed. The
source is the concatenation of its lines' bytes. Zero source lines state the empty source, and zero written lines the empty text. A line holding only `.`
in a source or written text is written `⟨2E 0A⟩`.

**Tree lines.** Each line holds one node, or one field that holds nodes. The first line is `document`. A line is
indented 2 spaces deeper than the node it belongs to.

1. A node line holds the node's name as chapter 7 spells it.
2. Each field of the node with a value follows, as ` name=value`, in the order chapter 7 lists the fields. The
   value is JSON. Fields that hold nodes and the field `value` are not written this way.
3. The field `value` follows last, as a space and a JSON string.
4. A field that holds nodes, other than `children`, is a line `name:` below its node. Its nodes follow below it;
   a field that holds none is that line alone.
5. The nodes of `children` follow below their node, after any lines of rule 4.

Two values are equal when they are equal as JSON values and the entries of each `attrs` stand in the same order.

**Warning lines.** Each holds `warning` and a warning code, separated by 1 space. The lines name the warnings of the
reading in normal mode, each as often as it is reported, in any order.

**Outcome.** `canonical` states that the canonical writing of the tree is the source. `written:` states that it is
the written lines. Reading the written lines gives the same tree, and their canonical writing is the written lines
again.

```markanto-example
examples.form
A *word*.
.
document
  paragraph
    text "A "
    emphasis
      text "word"
    text "."
.
canonical
```

### 1.5 Postprocessing

After the inlines of the document are read, a reader changes the tree in these steps. Each step visits the whole tree
before the next one starts.

1. Form extended e-mail autolinks, as the `autolink` extension of cmark-gfm does after inline reading
   (`autolink.c:465`), but from no escaped `@` (§4.7).
2. Replace links inside links by their children (§4.6).
3. Remove each empty `text`, and merge adjacent `text` nodes.
4. Form metadata spans (§5.2).
5. Turn code blocks into math blocks (§3.7).
6. Form image blocks and resource blocks (§5.1, §5.3).
7. Bind block-ID lines (§3.1).
8. Take attributions from block quotes (§3.6).
9. Warn about definitions (§3.4).
10. Warn about repeated ids (§3.1).

## 2. Source text

**Baseline.** CommonMark §2.1 reads a text as characters and leaves its encoding open. It defines a line ending as
U+000A (line feed), a U+000D (carriage return) not followed by a line feed, or a carriage return and a following
line feed. Tabs and U+0000 read as CommonMark §2.2 and §2.3 say.

### 2.1 Decoding

A source is a sequence of bytes. A reader decodes it to its **text**, a sequence of Unicode scalar values:

1. If the source starts with the bytes `EF BB BF`, remove them.
2. Decode the rest as UTF-8, as the UTF-8 decoder of the WHATWG Encoding Standard does: it replaces each maximal
   subpart of an ill-formed sequence by U+FFFD (replacement character).
3. For each run of adjacent U+FFFD that step 2 inserted, warn `encoding/ill-formed`.

Every other section reads the text. A U+FEFF that step 1 leaves is an ordinary character.

A reader that takes its source as UTF-16 code units applies the same steps to them. Step 1 removes a leading U+FEFF.
Step 2 replaces each unpaired surrogate by U+FFFD.

```markanto-example
source-text.bom
⟨EF BB BF⟩
# A
.
document
  heading level=1
    text "A"
.
written:
# A
```

```markanto-example
source-text.bom-second
⟨EF BB BF EF BB BF⟩
# A
.
document
  paragraph
    text "﻿# A"
.
written:
&#xFEFF;# A
```

```markanto-example
source-text.ill-formed
⟨61 FF 62 0A⟩
.
document
  paragraph
    text "a�b"
.
warning encoding/ill-formed
written:
⟨61 EF BF BD 62 0A⟩
```

```markanto-example
source-text.ill-formed-run
⟨61 ED A0 80 62 0A⟩
.
document
  paragraph
    text "a���b"
.
warning encoding/ill-formed
written:
⟨61 EF BF BD EF BF BD EF BF BD 62 0A⟩
```

```markanto-example
source-text.ill-formed-at-end
⟨61 E2 82⟩
.
document
  paragraph
    text "a�"
.
warning encoding/ill-formed
written:
a�
```

### 2.2 Positions

A **position** in the text is a line and a column. Its line is 1 plus the number of line endings before it. Its
column is 1 plus the number of characters between the start of its line and it. A source range is given in
positions.

### 2.3 Canonical text

1. A writer encodes the canonical writing as UTF-8, without the bytes `EF BB BF` at the start.
2. Each line ending of the canonical writing is U+000A.
3. The canonical writing of a document without children is the empty text.
4. Every other canonical writing ends with a line ending.
5. The line it ends is not blank, unless the last block of the document, at any depth, is an `htmlBlock` whose value
   ends with a blank line (§6.1).
6. A U+FEFF at the start of the canonical writing writes as `&#xFEFF;`.

```markanto-example
source-text.crlf
⟨61 0D 0A 62 0D 0A⟩
.
document
  paragraph
    text "a"
    softBreak
    text "b"
.
written:
a
b
```

```markanto-example
source-text.cr
⟨61 0D 62 0D⟩
.
document
  paragraph
    text "a"
    softBreak
    text "b"
.
written:
a
b
```

```markanto-example
source-text.no-line-ending
⟨61⟩
.
document
  paragraph
    text "a"
.
written:
a
```

```markanto-example
source-text.blank-lines-at-end
a


.
document
  paragraph
    text "a"
.
written:
a
```

```markanto-example
source-text.empty
.
document
.
canonical
```

```markanto-example
source-text.only-blank-lines


.
document
.
written:
```

```markanto-example
source-text.blank-line-in-html
<!--

.
document
  htmlBlock "<!--\n\n"
.
warning html/unclosed
canonical
```

### 2.4 Character data

Every character property this specification uses comes from Unicode 18.0.0: the general categories behind
CommonMark's Unicode whitespace and punctuation characters (CommonMark §2.1), the general categories Cc of §3.2 and L
of §3.3, case folding (CommonMark §4.7), and the East Asian Width, Script and emoji data of §4.5.

```markanto-example
source-text.unicode-version
a*⹠b*
.
document
  paragraph
    text "a*⹠b*"
.
canonical
```

## 3. Blocks

### 3.1 Block IDs

**Baseline.** A brace text `{#a}` at the end of a heading or paragraph is text of that block (CommonMark §4.2,
§4.8). A line `{#a}` after a block is a paragraph, a row of a table (GFM §4.10), or a lazy continuation line of a
paragraph inside a block quote, list item or footnote definition (CommonMark §5.1, §5.2).

**Definition.** An **ID brace** is `{#`, zero or more characters other than `}` and a line ending, and `}`. It is
**well-formed** when the characters between `{#` and `}` are an **identifier**: one or more of `A`–`Z`, `a`–`z`,
`0`–`9`, `_` and `-`. Otherwise it is **malformed**.

A **block-ID line** is a line of up to 3 spaces of indentation, an ID brace, and optional spaces or tabs.

A **line-end ID** is an ID brace at the end of a line, before optional spaces or tabs, after a space or a tab. Of two
such ID braces that end at the same place, as in `a {#b {#c}`, the one that starts later is the line-end ID.

An **ID-line block** is a block that holds one block-ID line. It never stays in the tree.

**Places.** A block carries its `id` in one canonical place. The other place in the table also reads.

| Block | Canonical place | Also reads | Example |
| --- | --- | --- | --- |
| heading with text, paragraph | line-end ID on its last line | block-ID line directly after it | `block-id.heading` |
| heading without text | block-ID line directly after it | — | `block-id.heading-empty` |
| image block, resource block | line-end ID (§5) | block-ID line directly after it | `image-block.id` |
| fenced and lined container | `{#id}` in the opener's braces (§3.2) | block-ID line directly after its closer | `fenced.id-line-after`, `lined.id-line-after` |
| thematic break, table, list, definition list, code block, footnote definition | block-ID line directly after it | — | `block-id.thematic-break` |
| math block | block-ID line directly after it | line-end ID on the last line of its `$$` form (§3.7) | `math.double-dollar-id` |
| alert | block-ID line directly after it | — | `alert.id` |
| block quote | block-ID line directly after it | line-end ID on the last line of its credit paragraph (§3.6) | `attribution.credit-id` |
| definition item | line-end ID on the last line of its term (§3.5) | block-ID line directly after its term | `definition-list.item-id` |

An HTML block and a link reference definition carry no `id`. A list item, a definition details, a table row and a table
cell carry none.

**Reading.** At a block start:

1. If all of the following hold, open an ID-line block:
   1. the line is a block-ID line;
   2. the current container is not a paragraph;
   3. a previous line exists and is not blank after its block quote markers, so that a line `>` counts as blank.
2. Close the ID-line block at the end of its line.

When a paragraph or heading is finalised, after link reference definitions and a task list item marker (§1.1, item 3)
are removed from a paragraph:

3. Take the last line of the block's inline content. In a setext heading, it is the line before the underline.
4. If the line is a block-ID line and the block has an earlier line, the candidate is the whole line.
5. Otherwise, if the line ends with a line-end ID, the candidate is that ID brace and the spaces or tabs before it.
6. Otherwise, if the line is a block-ID line, warn `block-id/unattached`, and stop.
7. Otherwise stop.
8. If the candidate's ID brace is malformed, warn `block-id/malformed`, and stop.
9. Remove the candidate from the block.
10. Set the block's `id` to the candidate's identifier.
11. If the block's last line is now a block-ID line, warn `block-id/extra` for its ID brace. Otherwise, if it ends with a
    line-end ID, warn `block-id/extra` for that.

In postprocessing (§1.5):

12. Visit each ID-line block in document order.
13. Take the previous sibling of the ID-line block.
14. If all of the following hold, set the sibling's `id` to the identifier and remove the ID-line block:
    1. the ID brace is well-formed;
    2. the sibling is a block of the table above other than a paragraph;
    3. the sibling has no `id`;
    4. the sibling ends on the line before the ID-line block.
15. Otherwise replace the ID-line block by a paragraph whose inline content is the line, which inline reading reads
    as it reads any paragraph's.
16. If step 15 replaced it and the ID brace is malformed, warn `block-id/malformed`.
17. If step 15 replaced it and the ID brace is well-formed, warn `block-id/unattached`.

An `id` should name one block of the document. After all other steps of §1.5:

18. Take the ID braces, and the `#` fields of brace groups (§3.2), that gave a block its `id`, in source order.
19. For each whose identifier equals, character for character, that of an earlier one, warn `block-id/duplicate`. The
    block keeps its `id`.

A block-ID line is a block start, so it is never a lazy continuation line. Its indentation decides its container, as
for every line in CommonMark: at the indentation of a list item's content it belongs to that item.

```markanto-example
block-id.heading
## Title {#intro}
.
document
  heading level=2 id="intro"
    text "Title"
.
canonical
```

```markanto-example
block-id.paragraph
Text {#a}
.
document
  paragraph id="a"
    text "Text"
.
canonical
```

```markanto-example
block-id.paragraph-lines
One
Two {#a}
.
document
  paragraph id="a"
    text "One"
    softBreak
    text "Two"
.
canonical
```

```markanto-example
block-id.later-brace
Text {#b {#c}
.
document
  paragraph id="c"
    text "Text {#b"
.
canonical
```

```markanto-example
block-id.line-after-paragraph
Text
{#a}
.
document
  paragraph id="a"
    text "Text"
.
written:
Text {#a}
```

```markanto-example
block-id.text-after-brace
One
{#a} two
.
document
  paragraph
    text "One"
    softBreak
    text "{#a} two"
.
canonical
```

```markanto-example
block-id.text-after-brace-first
***
{#a} two
.
document
  thematicBreak
  paragraph
    text "{#a} two"
.
written:
***

{#a} two
```

```markanto-example
block-id.other-braces
The set {a, b}
.
document
  paragraph
    text "The set {a, b}"
.
canonical
```

```markanto-example
block-id.setext-last-line
Title
{#a}
===
.
document
  heading level=1 id="a"
    text "Title"
.
written:
# Title {#a}
```

```markanto-example
block-id.heading-empty
##
{#a}
.
document
  heading level=2 id="a"
.
canonical
```

```markanto-example
block-id.thematic-break
***
{#a}
.
document
  thematicBreak id="a"
.
canonical
```

```markanto-example
block-id.table
| a |
| --- |
| 1 |
{#a}
.
document
  table align=["none"] id="a"
    head:
      tableRow
        tableCell
          text "a"
    body:
      tableRow
        tableCell
          text "1"
.
canonical
```

```markanto-example
block-id.list
- b
{#a}
.
document
  list ordered=false tight=true id="a"
    listItem
      paragraph
        text "b"
.
canonical
```

```markanto-example
block-id.list-item-paragraph
- b {#a}
.
document
  list ordered=false tight=true
    listItem
      paragraph id="a"
        text "b"
.
canonical
```

```markanto-example
block-id.list-item-indented
- b
  {#a}
.
document
  list ordered=false tight=true
    listItem
      paragraph id="a"
        text "b"
.
written:
- b {#a}
```

```markanto-example
block-id.block-quote
> q
{#a}
.
document
  blockQuote id="a"
    paragraph
      text "q"
.
canonical
```

````markanto-example
block-id.code-block
```
x
```
{#a}
.
document
  codeBlock id="a" "x\n"
.
canonical
````

```markanto-example
block-id.footnote-definition
Text[^1].

[^1]: Note.
{#a}
.
document
  paragraph
    text "Text"
    footnoteReference label="1"
    text "."
  footnoteDefinition label="1" id="a"
    paragraph
      text "Note."
.
canonical
```

The fallback of a faulty ID is B: the ID brace stays text where it stands.

```markanto-example
block-id.before-block
{#a}
***
.
document
  paragraph
    text "{#a}"
  thematicBreak
.
warning block-id/unattached
written:
\{#a}

---
```

```markanto-example
block-id.after-blank-line
***

{#a}
.
document
  thematicBreak
  paragraph
    text "{#a}"
.
warning block-id/unattached
written:
***

\{#a}
```

```markanto-example
block-id.after-quote-blank-line
> a
>
> {#b}
> more
.
document
  blockQuote
    paragraph
      text "a"
    paragraph
      text "{#b}"
      softBreak
      text "more"
.
canonical
```

```markanto-example
block-id.after-task-marker
- [x] {#a}
.
document
  list ordered=false tight=true
    listItem checked=true
      paragraph
        text "{#a}"
.
warning block-id/unattached
written:
- [x] \{#a}
```

```markanto-example
block-id.second-line
***
{#a}
{#b}
.
document
  thematicBreak id="a"
  paragraph
    text "{#b}"
.
warning block-id/unattached
written:
***
{#a}

\{#b}
```

```markanto-example
block-id.html-block
<!-- c -->
{#a}
.
document
  htmlBlock "<!-- c -->\n"
  paragraph
    text "{#a}"
.
warning block-id/unattached
written:
<!-- c -->

\{#a}
```

```markanto-example
block-id.after-definition
[a]: /u
{#a}
.
document
  definition label="a" url="/u"
  paragraph
    text "{#a}"
.
warning block-id/unattached
warning definition/unused
written:
[a]: /u

\{#a}
```

```markanto-example
block-id.malformed
## T {#bad id}
.
document
  heading level=2
    text "T {#bad id}"
.
warning block-id/malformed
written:
## T \{#bad id}
```

```markanto-example
block-id.malformed-line
***
{#bad id}
.
document
  thematicBreak
  paragraph
    text "{#bad id}"
.
warning block-id/malformed
written:
***

\{#bad id}
```

```markanto-example
block-id.extra
Text {#a}
{#b}
.
document
  paragraph id="b"
    text "Text {#a}"
.
warning block-id/extra
written:
Text \{#a} {#b}
```

```markanto-example
block-id.duplicate
## Prices {#a}

## Contact {#a}
.
document
  heading level=2 id="a"
    text "Prices"
  heading level=2 id="a"
    text "Contact"
.
warning block-id/duplicate
canonical
```

```markanto-example
block-id.duplicate-container
::: note {#a}
Text {#a}
:::
.
document
  container form="fenced" containerType="note" id="a"
    paragraph id="a"
      text "Text"
.
warning block-id/duplicate
canonical
```

```markanto-example
block-id.duplicate-case
One {#a}

Two {#A}
.
document
  paragraph id="a"
    text "One"
  paragraph id="A"
    text "Two"
.
canonical
```

**Canonical form.**

1. A block writes its `id` in the canonical place that the table above names for it.
2. A line-end ID follows the last line of the block's inline content after 1 space. In a heading written as a setext
   heading, that is the line before the underline.
3. A block-ID line stands directly after the block, without indentation relative to the block's container.
4. Text of a heading or paragraph that would read as an ID brace writes its `{` as `\{`.

### 3.2 Fenced containers

**Baseline.** A line of colons is paragraph text (CommonMark §4.8). An opener, its content and its closer read as
one paragraph when no blank line stands between them.

**Definition.** A **colon fence** is a line of up to 3 spaces of indentation, a run of 3 or more `:`, and the rest of
the line. Its **length** is the number of `:` in the run. It is **bare** when its rest holds only spaces or tabs.

A **fenced container** is a `container` whose `form` is `"fenced"`. It holds blocks. It opens at a colon fence that
is not bare, or at a bare colon fence that closes nothing, and it closes at a bare colon fence. It may stand wherever
a block may stand, and it continues on every line until it closes.

A **TYPE character** is any character other than a Unicode whitespace character (CommonMark §2.1), a character of
Unicode general category Cc, `<`, `>`, `[`, `]`, `{`, `}`, `|`, `\` and `` ` ``.

A **brace group** is `{`, zero or more characters other than `{`, `}` and a line ending, and `}`. It is
**well-formed** when it holds, after optional spaces or tabs, one or more fields separated by spaces or tabs, and
then optional spaces or tabs, where:

1. a field is `#` and an identifier (§3.1), or a key, `=` and a value;
2. a key is a letter `A`–`Z` or `a`–`z`, then zero or more of `A`–`Z`, `a`–`z`, `0`–`9`, `_` and `-`, and is not
   `id`;
3. a value is one or more characters other than spaces, tabs, `"`, `'` and `=`, or `"`, zero or more characters
   other than `"` and `\` or the escapes `\"` and `\\`, and `"`;
4. at most one field is an `#` field;
5. no key stands in two fields.

Otherwise it is **malformed**.

**Reading.** At a block start, when the line is a colon fence:

1. If the colon fence is not bare, open a fenced container with the fence's length, and read its header from the rest
   of the line.
2. If the colon fence is bare and the line opens no block quote or list item before it, find the innermost open
   fenced container that the line has reached.
3. If one is found and the fence's length is at least that container's length, close that container and every block
   open inside it.
4. If step 3 closed nothing, open a fenced container with the fence's length and no header.

A colon fence may interrupt a paragraph. The blocks that a line does not continue close before its block starts are
read (CommonMark §5), so no fenced container is open inside the one that step 3 closes. When the block that holds an
open fenced container closes:

5. Close the fenced container, and warn `container/unclosed`.

**Header.** To read a header from the rest of the opener's line:

1. Remove spaces and tabs at the start and at the end of the rest.
2. If the rest ends with a brace group whose `{` is not part of a backslash escape, take that brace group.
3. If the brace group is well-formed, remove it and the spaces or tabs before it from the rest.
4. If the brace group is well-formed, set `id` from its `#` field and `attrs` from its other fields, in their order.
5. If the brace group is malformed, keep it in the rest, and warn `container/attributes`.
6. Take the longest run of TYPE characters at the start of the rest as `containerType`. If the run is empty,
   `containerType` is null.
7. Remove the run and the spaces or tabs after it from the rest.
8. Decode the backslash escapes and character references of the rest, as in an info string (CommonMark §4.5).
9. Take the rest as `title`. If it is empty, `title` is null.

The fallback of an unclosed container is B: it closes at the end of its owner. The fallback of a malformed brace
group is B: it stays title text.

```markanto-example
fenced.typed
::: note
x
:::
.
document
  container form="fenced" containerType="note"
    paragraph
      text "x"
.
canonical
```

```markanto-example
fenced.no-space
:::note
x
:::
.
document
  container form="fenced" containerType="note"
    paragraph
      text "x"
.
written:
::: note
x
:::
```

```markanto-example
fenced.title
::: note Read this first
x
:::
.
document
  container form="fenced" containerType="note" title="Read this first"
    paragraph
      text "x"
.
canonical
```

```markanto-example
fenced.title-trailing-tab
::: note Title→
:::
.
document
  container form="fenced" containerType="note" title="Title"
.
written:
::: note Title
:::
```

```markanto-example
fenced.bracket-title
:::tip[My title]
x
:::
.
document
  container form="fenced" containerType="tip" title="[My title]"
    paragraph
      text "x"
.
written:
::: tip [My title]
x
:::
```

```markanto-example
fenced.anonymous
:::
x
:::
.
document
  container form="fenced"
    paragraph
      text "x"
.
canonical
```

```markanto-example
fenced.empty
:::
:::
.
document
  container form="fenced"
.
canonical
```

```markanto-example
fenced.attributes
::: note {#a level=2 label="Two words"}
x
:::
.
document
  container form="fenced" containerType="note" attrs={"level":"2","label":"Two words"} id="a"
    paragraph
      text "x"
.
canonical
```

```markanto-example
fenced.attributes-no-space
:::note{#a}
x
:::
.
document
  container form="fenced" containerType="note" id="a"
    paragraph
      text "x"
.
written:
::: note {#a}
x
:::
```

```markanto-example
fenced.escaped-title
::: note Set \{a}
x
:::
.
document
  container form="fenced" containerType="note" title="Set {a}"
    paragraph
      text "x"
.
canonical
```

```markanto-example
fenced.nested
::: note
::: tip
x
:::
:::
.
document
  container form="fenced" containerType="note"
    container form="fenced" containerType="tip"
      paragraph
        text "x"
.
canonical
```

```markanto-example
fenced.nested-longer
::::
:::
x
:::
::::
.
document
  container form="fenced"
    container form="fenced"
      paragraph
        text "x"
.
canonical
```

```markanto-example
fenced.longer-closer
::: note
Text
::::
.
document
  container form="fenced" containerType="note"
    paragraph
      text "Text"
.
written:
::: note
Text
:::
```

```markanto-example
fenced.interrupts-paragraph
Text
::: note
x
:::
.
document
  paragraph
    text "Text"
  container form="fenced" containerType="note"
    paragraph
      text "x"
.
written:
Text

::: note
x
:::
```

```markanto-example
fenced.in-list-item
- ::: note
  x
  :::
.
document
  list ordered=false tight=true
    listItem
      container form="fenced" containerType="note"
        paragraph
          text "x"
.
canonical
```

```markanto-example
fenced.id-line-after
::: note
x
:::
{#a}
.
document
  container form="fenced" containerType="note" id="a"
    paragraph
      text "x"
.
written:
::: note {#a}
x
:::
```

```markanto-example
fenced.unclosed
::: note
x
.
document
  container form="fenced" containerType="note"
    paragraph
      text "x"
.
warning container/unclosed
written:
::: note
x
:::
```

```markanto-example
fenced.closer-outside-item
- ::: note
  x
:::
.
document
  list ordered=false tight=true
    listItem
      container form="fenced" containerType="note"
        paragraph
          text "x"
  container form="fenced"
.
warning container/unclosed
warning container/unclosed
written:
- ::: note
  x
  :::

:::
:::
```

A bare colon fence on a line that opens a block quote or a list item stands inside it, and closes no fenced container
outside it.

```markanto-example
fenced.opener-in-new-quote
::: note
> :::
> x
> :::
:::
.
document
  container form="fenced" containerType="note"
    blockQuote
      container form="fenced"
        paragraph
          text "x"
.
canonical
```

```markanto-example
fenced.attributes-malformed
::: note {.wide}
x
:::
.
document
  container form="fenced" containerType="note" title="{.wide}"
    paragraph
      text "x"
.
warning container/attributes
written:
::: note \{.wide}
x
:::
```

```markanto-example
fenced.key-digit
::: note {1=x}
:::
.
document
  container form="fenced" containerType="note" title="{1=x}"
.
warning container/attributes
written:
::: note \{1=x}
:::
```

```markanto-example
fenced.key-id
::: note {id=x}
:::
.
document
  container form="fenced" containerType="note" title="{id=x}"
.
warning container/attributes
written:
::: note \{id=x}
:::
```

```markanto-example
fenced.value-equals-sign
::: note {a=x=y}
:::
.
document
  container form="fenced" containerType="note" title="{a=x=y}"
.
warning container/attributes
written:
::: note \{a=x=y}
:::
```

```markanto-example
fenced.value-backslash
::: note {a="\x"}
:::
.
document
  container form="fenced" containerType="note" title="{a=\"\\x\"}"
.
warning container/attributes
written:
::: note \{a="\x"}
:::
```

```markanto-example
fenced.two-ids
::: note {#a #b}
:::
.
document
  container form="fenced" containerType="note" title="{#a #b}"
.
warning container/attributes
written:
::: note \{#a #b}
:::
```

```markanto-example
fenced.repeated-key
::: note {a=x a=y}
:::
.
document
  container form="fenced" containerType="note" title="{a=x a=y}"
.
warning container/attributes
written:
::: note \{a=x a=y}
:::
```

```markanto-example
fenced.braces-first
:::{note}
x
:::
.
document
  container form="fenced" title="{note}"
    paragraph
      text "x"
.
warning container/attributes
written:
::: \{note}
x
:::
```

**Canonical form.**

A fenced container is **headless** when it has no `containerType`, `title`, `id` or `attrs`. The **fence length** of
a fenced container is 1 more than the greatest fence length of the headless fenced containers whose nearest enclosing
fenced container it is, or 3 when it has none. A headless fenced container whose opener stands on a line that opens a
block quote or a list item does not count.

1. The opener is `:` repeated the fence length, then 1 space and the `containerType`, if there is one.
2. A `title` follows after 1 space. Each `{` in it is written `\{`, and each other character that would read otherwise
   is escaped.
3. When the `containerType` is null and the `title` begins with a TYPE character, that character is written with a
   backslash before it.
4. `id` and `attrs` follow after 1 space, as one brace group: the `#` field first, then the other fields in their
   order, separated by 1 space. A value is bare when it can be, and quoted otherwise.
5. The content follows on the next line, at the opener's indentation.
6. The closer is `:` repeated the fence length, at the opener's indentation. When the last child is an `htmlBlock` that
   only a blank line ends (CommonMark §4.6, conditions 6 and 7), a blank line stands before the closer.

```markanto-example
fenced.title-escaped
::: \!
:::
.
document
  container form="fenced" title="!"
.
canonical
```

```markanto-example
fenced.html-last
:::
<div>
.
document
  container form="fenced"
    htmlBlock "<div>\n"
.
warning container/unclosed
written:
:::
<div>

:::
```

### 3.3 Lined containers

**Baseline.** A line of 3 underscores is a thematic break (CommonMark §4.1). It may interrupt a paragraph, so a
paragraph line above it stays a paragraph.

**Definition.** An **underscore fence** is a line of up to 3 spaces of indentation, exactly 3 `_`, and optional spaces
or tabs.

A **lined container** is a `container` whose `form` is `"lined"`. It is a child of the document. It opens at a
**header line** directly followed by an underscore fence, and it closes at the next underscore fence that reaches it.
It continues on every line until it closes. A **letter** is a character of Unicode general category L.

**Reading.** At a block start, when the line is an underscore fence:

1. If the innermost container block the line reaches is an open lined container, close it and every block open
   inside it.
2. Otherwise, if all of the following hold, open a lined container:
   1. the innermost container block the line reaches is the document;
   2. a paragraph is open directly above the line, as a child of the document;
   3. the paragraph has exactly one line;
   4. that line starts with a letter.
3. If step 2 opened a lined container, remove the paragraph, and keep its line as the container's header line.
4. If neither step 1 nor step 2 applied, the line reads as in the baseline.

When a lined container closes:

5. Read its header line as a header (§3.2).

At the end of the document:

6. If a lined container is still open, put a paragraph holding its header line in its place. It is finalised as any
   paragraph, so that a line-end ID on the header line gives it an `id` (§3.1).
7. Put a thematic break after that paragraph.
8. Move the container's children after the thematic break, in order.
9. Warn `container/unclosed`.

The fallback of an unclosed lined container is A: its header line reads as a paragraph, its fence as a thematic
break, and its children keep their reading.

```markanto-example
lined.typed
Note
___

Body.
___
.
document
  container form="lined" containerType="Note"
    paragraph
      text "Body."
.
canonical
```

```markanto-example
lined.title-and-id
Note Read this first {#a}
___

Body.
___
.
document
  container form="lined" containerType="Note" title="Read this first" id="a"
    paragraph
      text "Body."
.
canonical
```

```markanto-example
lined.no-blank-line
Note
___
Body.
___
.
document
  container form="lined" containerType="Note"
    paragraph
      text "Body."
.
written:
Note
___

Body.
___
```

```markanto-example
lined.empty
Note
___
___
.
document
  container form="lined" containerType="Note"
.
canonical
```

```markanto-example
lined.after-heading
# Title
Note
___

Body.
___
.
document
  heading level=1
    text "Title"
  container form="lined" containerType="Note"
    paragraph
      text "Body."
.
written:
# Title

Note
___

Body.
___
```

```markanto-example
lined.fenced-inside
Note
___

::: tip
x
:::
___
.
document
  container form="lined" containerType="Note"
    container form="fenced" containerType="tip"
      paragraph
        text "x"
.
canonical
```

```markanto-example
lined.id-line-after
Note
___
___
{#a}
.
document
  container form="lined" containerType="Note" id="a"
.
written:
Note {#a}
___
___
```

A line of 3 underscores that opens and closes nothing is a thematic break.

```markanto-example
lined.inside-fenced
::: tip
x
___
:::
.
document
  container form="fenced" containerType="tip"
    paragraph
      text "x"
    thematicBreak
.
written:
::: tip
x

---
:::
```

```markanto-example
lined.two-lines
One
Two
___
.
document
  paragraph
    text "One"
    softBreak
    text "Two"
  thematicBreak
.
written:
One
Two

---
```

```markanto-example
lined.blank-line-above
Note

___

___
.
document
  paragraph
    text "Note"
  thematicBreak
  thematicBreak
.
written:
Note

---

---
```

```markanto-example
lined.not-a-letter
"Note"
___
.
document
  paragraph
    text "\"Note\""
  thematicBreak
.
written:
"Note"

---
```

```markanto-example
lined.four-underscores
Note
____
.
document
  paragraph
    text "Note"
  thematicBreak
.
written:
Note

---
```

```markanto-example
lined.unclosed
Note
___

Body.
.
document
  paragraph
    text "Note"
  thematicBreak
  paragraph
    text "Body."
.
warning container/unclosed
written:
Note

---

Body.
```

**Canonical form.**

1. The header line is the `containerType`, then the `title`, `id` and `attrs` as in a fenced opener (§3.2).
2. `___` follows on the next line.
3. A blank line and the children follow, if there are any.
4. The closer `___` follows directly after the last child, or after a blank line where §3.2 rule 6 puts one.
5. The `containerType` of a lined container starts with a letter.

```markanto-example
lined.html-last
Note
___

<div>

___
.
document
  container form="lined" containerType="Note"
    htmlBlock "<div>\n"
.
canonical
```

### 3.4 Definitions

**Baseline.** A link reference definition reads as in CommonMark §4.7. A footnote definition reads as cmark-gfm reads
it: it starts at `[^`, a label of characters other than spaces, tabs, line endings and `]`, and `]:`
(`scanners.re:362`); it continues on a line indented 4 spaces or on an empty line (`blocks.c:929`). Both kinds leave
the baseline's tree. cmark-gfm moves each footnote definition that a reference uses to the end of the document and
drops the others (`blocks.c:465`).

**Definition.** A `definition` and a `footnoteDefinition` stay in the tree, in their place. A footnote definition may
stand wherever a block may stand. The **key** of a definition is its label, normalised as CommonMark §4.7 normalises
a link label. A definition **binds** when no definition of the same kind and key starts before it.

**Reading.** When a line continues the open blocks:

1. A line of only spaces or tabs continues an open footnote definition, as an empty line does. A line that holds the
   marker of a block quote is neither.

In postprocessing (§1.5):

2. For each definition that does not bind, warn `definition/duplicate` or `footnote/duplicate`.
3. For each binding definition that no reference uses, warn `definition/unused` or `footnote/unused`.

A link reference uses the binding definition of its key (CommonMark §6.3). A **footnote reference** reads as cmark-gfm
reads it (`inlines.c:1238`), but only from text: a bracket text that forms no link or image, that after decoding is `^`
and at least 1 more character, and whose inlines are all `text` when its `]` is read, as a delimiter run then is. Its
`label` is what follows the `^`. It is a footnote reference when its label matches the key of a footnote definition, and
it uses the binding footnote definition of that key. Otherwise it is a `text` of `[^`, its label and `]`
(`blocks.c:512`), and warns `footnote/undefined`. When the bracket text holds another inline, its brackets are text and
its inlines stay; cmark-gfm drops that inline and what follows it (`inlines.c:1266`). A bracket text inside it that this
rule reads counts as another inline, also when no definition has its key.

```markanto-example
definitions.footnote-undefined
Text[^1].
.
document
  paragraph
    text "Text[^1]."
.
warning footnote/undefined
written:
Text\[^1].
```

```markanto-example
definitions.footnote-paragraph
Text[^1].

[^1]: Note.
.
document
  paragraph
    text "Text"
    footnoteReference label="1"
    text "."
  footnoteDefinition label="1"
    paragraph
      text "Note."
.
canonical
```

```markanto-example
definitions.footnote-blocks
Text[^1].

[^1]: One.

    - Two
.
document
  paragraph
    text "Text"
    footnoteReference label="1"
    text "."
  footnoteDefinition label="1"
    paragraph
      text "One."
    list ordered=false tight=true
      listItem
        paragraph
          text "Two"
.
canonical
```

```markanto-example
definitions.footnote-blocks-in-quote
> Text[^1].
>
> [^1]: One.
⟨3E 20 20 20 20 20 0A⟩
>     Two.
.
document
  blockQuote
    paragraph
      text "Text"
      footnoteReference label="1"
      text "."
    footnoteDefinition label="1"
      paragraph
        text "One."
      paragraph
        text "Two."
.
canonical
```

```markanto-example
definitions.footnote-in-quoted-item
> - Text[^1].
>
>   [^1]: One.
⟨3E 20 20 20 20 20 20 20 0A⟩
>       Two.
.
document
  blockQuote
    list ordered=false tight=false
      listItem
        paragraph
          text "Text"
          footnoteReference label="1"
          text "."
        footnoteDefinition label="1"
          paragraph
            text "One."
          paragraph
            text "Two."
.
canonical
```

```markanto-example
definitions.footnote-empty
Text[^1].

[^1]:
.
document
  paragraph
    text "Text"
    footnoteReference label="1"
    text "."
  footnoteDefinition label="1"
.
canonical
```

```markanto-example
definitions.footnote-blank-first
Text[^1].

[^1]:

    Note.
.
document
  paragraph
    text "Text"
    footnoteReference label="1"
    text "."
  footnoteDefinition label="1"
    paragraph
      text "Note."
.
written:
Text[^1].

[^1]: Note.
```

```markanto-example
definitions.footnote-in-quote
Text[^1].

> [^1]: Note.
.
document
  paragraph
    text "Text"
    footnoteReference label="1"
    text "."
  blockQuote
    footnoteDefinition label="1"
      paragraph
        text "Note."
.
canonical
```

```markanto-example
definitions.footnote-space-line
Text[^1].

[^1]: One.
⟨20 20 0A⟩
    Two.
.
document
  paragraph
    text "Text"
    footnoteReference label="1"
    text "."
  footnoteDefinition label="1"
    paragraph
      text "One."
    paragraph
      text "Two."
.
written:
Text[^1].

[^1]: One.

    Two.
```

```markanto-example
definitions.footnote-key
Text[^A].

[^a]: Note.
.
document
  paragraph
    text "Text"
    footnoteReference label="A"
    text "."
  footnoteDefinition label="a"
    paragraph
      text "Note."
.
canonical
```

```markanto-example
definitions.footnote-other-inline
See [^a~1~] and [^a].

[^a]: Note.
.
document
  paragraph
    text "See [^a"
    subscript "1"
    text "] and "
    footnoteReference label="a"
    text "."
  footnoteDefinition label="a"
    paragraph
      text "Note."
.
written:
See \[^a~1~] and [^a].

[^a]: Note.
```

```markanto-example
definitions.footnote-nested
[^*a*[^b]]
.
document
  paragraph
    text "[^"
    emphasis
      text "a"
    text "[^b]]"
.
warning footnote/undefined
written:
\[\^*a*\[^b]]
```

```markanto-example
definitions.footnote-unused
Text.

[^1]: Note.
.
document
  paragraph
    text "Text."
  footnoteDefinition label="1"
    paragraph
      text "Note."
.
warning footnote/unused
canonical
```

```markanto-example
definitions.footnote-duplicate
Text[^1].

[^1]: First.

[^1]: Second.
.
document
  paragraph
    text "Text"
    footnoteReference label="1"
    text "."
  footnoteDefinition label="1"
    paragraph
      text "First."
  footnoteDefinition label="1"
    paragraph
      text "Second."
.
warning footnote/duplicate
canonical
```

```markanto-example
definitions.footnote-nested-duplicate
Text[^1].

[^1]: Outer.

    [^1]: Inner.
.
document
  paragraph
    text "Text"
    footnoteReference label="1"
    text "."
  footnoteDefinition label="1"
    paragraph
      text "Outer."
    footnoteDefinition label="1"
      paragraph
        text "Inner."
.
warning footnote/duplicate
canonical
```

```markanto-example
definitions.link-unused
[a]: /u
.
document
  definition label="a" url="/u"
.
warning definition/unused
canonical
```

```markanto-example
definitions.link-duplicate
[a]

[a]: /1
[a]: /2
.
document
  paragraph
    link url="/1" reference={"kind":"shortcut","label":"a"}
      text "a"
  definition label="a" url="/1"
  definition label="a" url="/2"
.
warning definition/duplicate
canonical
```

**Canonical form.**

1. A footnote definition is `[^`, its label as stored, and `]:`.
2. Its children follow after 1 space, from the same line on.
3. Every further line of the children is indented 4 spaces, and a blank line separates two children. In a block quote
   or an alert, each blank line between or in the children is indented too, since `>` alone would end the footnote
   definition.
4. A link reference definition is written as chapter 6 says.
5. A footnote reference is `[^`, its `label` written as a `text` is (§6.2), and `]`.

### 3.5 Definition lists

**Baseline.** A line that starts with `:` is paragraph text (CommonMark §4.8). After a paragraph line it continues
that paragraph; after a blank line it starts one.

**Definition.** A **definition marker** is a `:` after up to 3 spaces of indentation, followed by a space, a tab or
the end of the line. The content after it starts as after a bullet list marker (CommonMark §5.2): its **content
column** is the column after the marker and 1 to 4 spaces; after 5 or more spaces, or at the end of the line, it is
the column after the marker and 1 space.

A **definition list** is a `definitionList`. Its children are `definitionItem`s. A definition item holds a **term**,
the inlines of one paragraph, and one or more `definitionDetails`, one for each of its markers. A definition details
holds blocks. It continues on a line indented to its content column, and on a blank line when it holds a block.

**Reading.** At a block start, when the line starts with a definition marker, let C be the innermost container
block the line reaches:

1. If a paragraph is open as the last child of C, call it P, and let the item be **tight**.
2. Otherwise, if the last child of C is a paragraph, call it P, and let the item be **loose**.
3. Otherwise, if the last child of C is a definition list, add a definition details at the marker to the last item of
   that list, and stop.
4. Otherwise the line reads as in the baseline, and stop.
5. If nothing of P would remain once its link reference definitions are taken, the line reads as in the baseline,
   and stop.
6. Take the link reference definitions of P, which stay in its place, and read its block ID (§3.1). No step reads a
   task list item marker from P: it stays in the term, and a list item whose first block is the definition list is
   no task item (§1.1, item 3).
7. Let S be the previous sibling of P.
8. Remove P from C.
9. If S is a definition list, add a definition item to it.
10. Otherwise put a definition list in the place of P, with a definition item.
11. Set the item's `id` to the `id` of P.
12. Keep the inline content of P as the item's term. Inline reading reads it, as it reads a paragraph's.
13. Add a definition details at the marker to the item.

When a definition item closes:

14. If step 2 made it loose, keep `tight` false.
15. Otherwise, if a blank line stands between two blocks of one of its definition details, set `tight` to false.
16. Otherwise set `tight` to true.

A definition marker with no paragraph before it warns nothing: its line reads as in the baseline.

```markanto-example
definition-list.tight
Apple
: A fruit.
.
document
  definitionList
    definitionItem tight=true
      term:
        text "Apple"
      definitionDetails
        paragraph
          text "A fruit."
.
canonical
```

```markanto-example
definition-list.term-reference-later
[a]
: d

[a]: /u
.
document
  definitionList
    definitionItem tight=true
      term:
        link url="/u" reference={"kind":"shortcut","label":"a"}
          text "a"
      definitionDetails
        paragraph
          text "d"
  definition label="a" url="/u"
.
canonical
```

```markanto-example
definition-list.loose
Apple

: A fruit.
.
document
  definitionList
    definitionItem tight=false
      term:
        text "Apple"
      definitionDetails
        paragraph
          text "A fruit."
.
canonical
```

```markanto-example
definition-list.several-details
Apple
: A fruit.
: A company.
.
document
  definitionList
    definitionItem tight=true
      term:
        text "Apple"
      definitionDetails
        paragraph
          text "A fruit."
      definitionDetails
        paragraph
          text "A company."
.
canonical
```

```markanto-example
definition-list.several-details-loose
Apple

: A fruit.
: A company.
.
document
  definitionList
    definitionItem tight=false
      term:
        text "Apple"
      definitionDetails
        paragraph
          text "A fruit."
      definitionDetails
        paragraph
          text "A company."
.
written:
Apple

: A fruit.

: A company.
```

```markanto-example
definition-list.several-items
Apple
: A fruit.

Pear
: Another fruit.
.
document
  definitionList
    definitionItem tight=true
      term:
        text "Apple"
      definitionDetails
        paragraph
          text "A fruit."
    definitionItem tight=true
      term:
        text "Pear"
      definitionDetails
        paragraph
          text "Another fruit."
.
canonical
```

```markanto-example
definition-list.term-lines
Red
apple
: A fruit.
.
document
  definitionList
    definitionItem tight=true
      term:
        text "Red"
        softBreak
        text "apple"
      definitionDetails
        paragraph
          text "A fruit."
.
canonical
```

```markanto-example
definition-list.blocks
Apple
: A fruit.

  It grows on trees.
.
document
  definitionList
    definitionItem tight=false
      term:
        text "Apple"
      definitionDetails
        paragraph
          text "A fruit."
        paragraph
          text "It grows on trees."
.
written:
Apple

: A fruit.

  It grows on trees.
```

```markanto-example
definition-list.lazy
Apple
: A fruit
that grows.
.
document
  definitionList
    definitionItem tight=true
      term:
        text "Apple"
      definitionDetails
        paragraph
          text "A fruit"
          softBreak
          text "that grows."
.
written:
Apple
: A fruit
  that grows.
```

```markanto-example
definition-list.empty-details
Apple
:
.
document
  definitionList
    definitionItem tight=true
      term:
        text "Apple"
      definitionDetails
.
canonical
```

```markanto-example
definition-list.item-id
Apple {#apple}
: A fruit.
.
document
  definitionList
    definitionItem tight=true id="apple"
      term:
        text "Apple"
      definitionDetails
        paragraph
          text "A fruit."
.
canonical
```

```markanto-example
definition-list.item-id-line
Apple
{#apple}
: A fruit.
.
document
  definitionList
    definitionItem tight=true id="apple"
      term:
        text "Apple"
      definitionDetails
        paragraph
          text "A fruit."
.
written:
Apple {#apple}
: A fruit.
```

```markanto-example
definition-list.list-id
Apple
: A fruit.
{#fruits}
.
document
  definitionList id="fruits"
    definitionItem tight=true
      term:
        text "Apple"
      definitionDetails
        paragraph
          text "A fruit."
.
canonical
```

```markanto-example
definition-list.no-term
# Fruit
: A fruit.
.
document
  heading level=1
    text "Fruit"
  paragraph
    text ": A fruit."
.
written:
# Fruit

: A fruit.
```

```markanto-example
definition-list.list-item
- Apple
: A fruit.
.
document
  list ordered=false tight=true
    listItem
      paragraph
        text "Apple"
        softBreak
        text ": A fruit."
.
written:
- Apple
  \: A fruit.
```

```markanto-example
definition-list.reference-only
[a]: /u
: A fruit.
.
document
  definition label="a" url="/u"
  paragraph
    text ": A fruit."
.
warning definition/unused
written:
[a]: /u

: A fruit.
```

```markanto-example
definition-list.reference-only-after-list
Apple
: A fruit.

[a]: /u

: A company.
.
document
  definitionList
    definitionItem tight=true
      term:
        text "Apple"
      definitionDetails
        paragraph
          text "A fruit."
  definition label="a" url="/u"
  paragraph
    text ": A company."
.
warning definition/unused
canonical
```

```markanto-example
definition-list.task-marker-term
- [x] Apple
  : A fruit.
.
document
  list ordered=false tight=true
    listItem
      definitionList
        definitionItem tight=true
          term:
            text "[x] Apple"
          definitionDetails
            paragraph
              text "A fruit."
.
canonical
```

```markanto-example
definition-list.task-marker-loose-term
- [x]

  : A fruit.
.
document
  list ordered=false tight=true
    listItem
      definitionList
        definitionItem tight=false
          term:
            text "[x]"
          definitionDetails
            paragraph
              text "A fruit."
.
canonical
```

**Canonical form.**

1. A blank line separates two definition items.
2. An item writes its term as a paragraph, with its `id` as a line-end ID on the term's last line.
3. A loose item writes a blank line after its term.
4. Each definition details follows on its own line: `:`, then 1 space, or as many as §6.1 rule 6 asks for, and its first
   block from the same line on.
5. Every further line of the details is indented to the column after those spaces.
6. In a loose item, a blank line separates two definition details, and two blocks of one details.
7. An empty definition details is `:` alone.

### 3.6 Attribution

**Baseline.** A paragraph that starts with `--` is paragraph text, also in a block quote (CommonMark §5.1).

**Definition.** An **attribution** names the source of a block quote. It is the field `attribution` of a
`blockQuote`: the inlines of a paragraph. A **credit paragraph** is a paragraph whose first line starts, after its
indentation, with `--` followed by a space or a tab.

**Reading.** In postprocessing (§1.5), for each block quote:

1. Let P be its last child.
2. If P is not a credit paragraph, stop.
3. If P is the first child of the block quote, stop.
4. If P has an `id` and the block quote has an `id`, warn `block-id/extra`, and stop.
5. If P has an `id`, move it to the block quote.
6. Let n be the number of characters of `--` and the spaces or tabs after it on the first source line of P that the
   first inline of P holds. That inline is a `text`.
7. Remove the first n characters of that `text`.
8. If that `text` is now empty, remove it.
9. If the first inline of P is now a `softBreak` or `hardBreak`, remove it.
10. Set the block quote's `attribution` to the inlines of P.
11. Remove P.

Steps 2 and 3 warn nothing.

```markanto-example
attribution.credit
> The beginning of all progress is discontent.
>
> -- Thomas Edison
.
document
  blockQuote
    attribution:
      text "Thomas Edison"
    paragraph
      text "The beginning of all progress is discontent."
.
canonical
```

```markanto-example
attribution.lines
> Quote.
>
> -- Thomas Edison,
> in a letter
.
document
  blockQuote
    attribution:
      text "Thomas Edison,"
      softBreak
      text "in a letter"
    paragraph
      text "Quote."
.
canonical
```

```markanto-example
attribution.nested
> > Inner.
> >
> > -- A
>
> -- B
.
document
  blockQuote
    attribution:
      text "B"
    blockQuote
      attribution:
        text "A"
      paragraph
        text "Inner."
.
canonical
```

```markanto-example
attribution.id
> Quote.
>
> -- Thomas Edison
{#q}
.
document
  blockQuote id="q"
    attribution:
      text "Thomas Edison"
    paragraph
      text "Quote."
.
canonical
```

```markanto-example
attribution.appended
> Quote.
> -- Thomas Edison
.
document
  blockQuote
    paragraph
      text "Quote."
      softBreak
      text "-- Thomas Edison"
.
canonical
```

```markanto-example
attribution.unprefixed
> Quote.
-- Thomas Edison
.
document
  blockQuote
    paragraph
      text "Quote."
      softBreak
      text "-- Thomas Edison"
.
written:
> Quote.
> -- Thomas Edison
```

```markanto-example
attribution.only
> -- Thomas Edison
.
document
  blockQuote
    paragraph
      text "-- Thomas Edison"
.
canonical
```

```markanto-example
attribution.not-last
> Quote.
>
> -- Thomas Edison
>
> More.
.
document
  blockQuote
    paragraph
      text "Quote."
    paragraph
      text "-- Thomas Edison"
    paragraph
      text "More."
.
canonical
```

```markanto-example
attribution.no-space
> Text.
>
> --Name
.
document
  blockQuote
    paragraph
      text "Text."
    paragraph
      text "--Name"
.
canonical
```

```markanto-example
attribution.escaped
> Quote.
>
> \-- Thomas Edison
.
document
  blockQuote
    paragraph
      text "Quote."
    paragraph
      text "-- Thomas Edison"
.
canonical
```

```markanto-example
attribution.credit-id
> Quote.
>
> -- Thomas Edison {#q}
.
document
  blockQuote id="q"
    attribution:
      text "Thomas Edison"
    paragraph
      text "Quote."
.
written:
> Quote.
>
> -- Thomas Edison
{#q}
```

```markanto-example
attribution.leading-space
> Quote.
>
> -- &#32;A
.
document
  blockQuote
    attribution:
      text " A"
    paragraph
      text "Quote."
.
written:
> Quote.
>
> -- &#x20;A
```

```markanto-example
attribution.marker-break
> Quote.
>
⟨3E 20 2D 2D 20 20 0A⟩
> A
.
document
  blockQuote
    attribution:
      text "A"
    paragraph
      text "Quote."
.
written:
> Quote.
>
> -- A
```

```markanto-example
attribution.credit-id-extra
> Quote.
>
> -- Thomas Edison {#a}
{#b}
.
document
  blockQuote id="b"
    paragraph
      text "Quote."
    paragraph id="a"
      text "-- Thomas Edison"
.
warning block-id/extra
canonical
```

**Canonical form.**

1. A block quote with an `attribution` writes it after its last child, separated by a line `>`, or by none where §6.1
   rule 1.1 has none.
2. The attribution's first line is `> -- ` and its inlines; each further line starts with `> `.
3. A space or tab at the start of the attribution writes as a character reference (§6.4).
4. A paragraph that is not an attribution but would read as one writes its leading `--` as `\--`.

### 3.7 Math blocks

**Baseline.** A fenced code block whose info string starts with `math` is a code block (CommonMark §4.5). A
paragraph between two `$$` is a paragraph (CommonMark §4.8).

**Definition.** A **math block** is a `mathBlock`. It holds a formula as literal text, in the field `value`, and the
rest of its info string, in the field `info`. It has two spellings: a fenced code block with the word `math`, and a
paragraph that is a formula between two `$$`. The **first word** of an info string is its text up to the first space
or tab. The **rest** is the text after the first word and the spaces or tabs that follow it.

**Reading.** In postprocessing (§1.5), for each code block:

1. If it is not a fenced code block, stop.
2. If the first word of its info string is not exactly `math`, stop.
3. Replace it by a math block with the same `value` and `id`.
4. If the rest of its info string is not empty, set the math block's `info` to it.

When a paragraph is finalised, after its block ID is read (§3.1); a paragraph that becomes a term of a definition list
(§3.5) is none:

5. If a task list item marker was removed from the paragraph, stop.
6. If the paragraph's inline content does not start with a run of exactly 2 `$`, stop.
7. Scan the characters after the run as §4.4 step 4 does, across line endings, to the next run of 2 or more `$`. If
   there is none, or it is longer than 2 characters, stop.
8. If only spaces, tabs and line endings stand between the two runs, or if anything else follows the closing run,
   stop.
9. Replace the paragraph by a math block with the same `id`. Its `value` is the text between the two runs, without the
   spaces, tabs and line endings at its start and end, followed by a line ending.

No step of this section warns.

````markanto-example
math.block
```math
x^2
```
.
document
  mathBlock "x^2\n"
.
canonical
````

````markanto-example
math.tilde
~~~math
x^2
~~~
.
document
  mathBlock "x^2\n"
.
written:
```math
x^2
```
````

````markanto-example
math.info
```math display
x^2
```
.
document
  mathBlock info="display" "x^2\n"
.
canonical
````

````markanto-example
math.empty
```math
```
.
document
  mathBlock ""
.
canonical
````

````markanto-example
math.id
```math
x^2
```
{#e}
.
document
  mathBlock id="e" "x^2\n"
.
canonical
````

````markanto-example
math.case
```Math
x^2
```
.
document
  codeBlock info="Math" "x^2\n"
.
canonical
````

````markanto-example
math.longer-word
```mathx
x^2
```
.
document
  codeBlock info="mathx" "x^2\n"
.
canonical
````

````markanto-example
math.double-dollar
$$
x^2
$$
.
document
  mathBlock "x^2\n"
.
written:
```math
x^2
```
````

````markanto-example
math.double-dollar-line
$$\{a, b\}$$
.
document
  mathBlock "\\{a, b\\}\n"
.
written:
```math
\{a, b\}
```
````

````markanto-example
math.double-dollar-id
$$
x^2
$$ {#e}
.
document
  mathBlock id="e" "x^2\n"
.
written:
```math
x^2
```
{#e}
````

````markanto-example
math.double-dollar-in-text
Here is
$$
x
$$
.
document
  paragraph
    text "Here is"
    softBreak
    text "$$"
    softBreak
    text "x"
    softBreak
    text "$$"
.
canonical
````

```markanto-example
math.double-dollar-long-opener
$$$x$$
.
document
  paragraph
    text "$$$x$$"
.
canonical
```

```markanto-example
math.double-dollar-long-closer
$$x$$$
.
document
  paragraph
    text "$$x$$$"
.
canonical
```

```markanto-example
math.double-dollar-blank
$$ $$
.
document
  paragraph
    text "$$ $$"
.
canonical
```

```markanto-example
math.double-dollar-text-after
$$x$$ is one
.
document
  paragraph
    inlineMath "x"
    text " is one"
.
written:
$x$ is one
```

````markanto-example
math.double-dollar-task
- [ ] $$x$$
.
document
  list ordered=false tight=true
    listItem checked=false
      paragraph
        inlineMath "x"
.
written:
- [ ] $x$
````

**Canonical form.** A math block writes as a fenced code block (chapter 6) whose info string is `math`, followed by
1 space and its `info` if it has one.

### 3.8 Alerts

**Baseline.** A block quote that starts with a line `[!NOTE]` is a block quote, and the line is text of its first
paragraph (CommonMark §5.1). GitHub shows it as a box.

**Definition.** An **alert marker** is `[!`, one of the words `NOTE`, `TIP`, `IMPORTANT`, `WARNING` and `CAUTION` in any
case, and `]`, followed by a space, a tab or the end of the line. An **alert** is a `container` whose `form` is
`"alert"`. It holds blocks. Its `containerType` is the marker's word in lowercase: `note`, `tip`, `important`, `warning`
or `caution`. It has no `attrs`.

**Reading.** When the first child of a block quote is a paragraph and it is finalised, before its link reference
definitions are taken; a paragraph that becomes a term of a definition list (§3.5) is none:

1. If the paragraph does not begin on the line where the block quote begins, stop.
2. If the paragraph's first line does not start with an alert marker, stop.
3. Take the rest of the line after the marker, without the spaces and tabs at its start and end, and decode its
   backslash escapes and character references, as in an info string (CommonMark §4.5). It is the `title`. If it is
   empty, `title` is null.
4. Remove the line from the paragraph. If nothing remains of the paragraph, remove the paragraph.
5. Replace the block quote by an alert with the same children.

The lines that a table leaves before its header row are such a paragraph as cmark-gfm leaves it: each `\|` in it is `|`,
and it holds no link reference definitions (`table.c:283`).

An alert is no block quote, so that it takes no attribution (§3.6). A title holds no brace group: braces are text of it,
and a block-ID line gives the alert its `id`. GitHub shows an alert with a title as a block quote. A marker with another
word leaves the block quote as it is. No step warns.

```markanto-example
alert.note
> [!NOTE]
> Save your work first.
.
document
  container form="alert" containerType="note"
    paragraph
      text "Save your work first."
.
canonical
```

```markanto-example
alert.case
> [!Tip]
> a
.
document
  container form="alert" containerType="tip"
    paragraph
      text "a"
.
written:
> [!TIP]
> a
```

```markanto-example
alert.lazy
> [!NOTE]
a
.
document
  container form="alert" containerType="note"
    paragraph
      text "a"
.
written:
> [!NOTE]
> a
```

```markanto-example
alert.blocks
> [!WARNING]
>
> - a
>
> b
.
document
  container form="alert" containerType="warning"
    list ordered=false tight=true
      listItem
        paragraph
          text "a"
    paragraph
      text "b"
.
canonical
```

```markanto-example
alert.empty
> [!CAUTION]
.
document
  container form="alert" containerType="caution"
.
canonical
```

```markanto-example
alert.id
> [!NOTE]
> a
{#n}
.
document
  container form="alert" containerType="note" id="n"
    paragraph
      text "a"
.
canonical
```

```markanto-example
alert.table
> [!NOTE] a
> b
> |-|
.
document
  container form="alert" containerType="note" title="a"
    table align=["none"]
      head:
        tableRow
          tableCell
            text "b"
      body:
.
written:
> [!NOTE] a
>
> | b |
> | --- |
```

```markanto-example
alert.in-list
- a

  > [!NOTE]
  > b
.
document
  list ordered=false tight=false
    listItem
      paragraph
        text "a"
      container form="alert" containerType="note"
        paragraph
          text "b"
.
canonical
```

```markanto-example
alert.credit
> [!NOTE]
> a
>
> -- b
.
document
  container form="alert" containerType="note"
    paragraph
      text "a"
    paragraph
      text "-- b"
.
canonical
```

```markanto-example
alert.title
> [!NOTE] Read this first
> a
.
document
  container form="alert" containerType="note" title="Read this first"
    paragraph
      text "a"
.
canonical
```

```markanto-example
alert.title-edge-space
> [!NOTE] &#32;a
.
document
  container form="alert" containerType="note" title=" a"
.
written:
> [!NOTE] &#x20;a
```

```markanto-example
alert.title-text
> [!TIP] *a* \&amp; {#b}
.
document
  container form="alert" containerType="tip" title="*a* &amp; {#b}"
.
canonical
```

```markanto-example
alert.link
> [!NOTE](/u)
.
document
  blockQuote
    paragraph
      link url="/u"
        text "!NOTE"
.
canonical
```

```markanto-example
alert.empty-line-first
>
> [!NOTE]
.
document
  blockQuote
    paragraph
      text "[!NOTE]"
.
written:
> \[!NOTE]
```

```markanto-example
alert.shortcut-link
>
> [!NOTE]

[!NOTE]: /u
.
document
  blockQuote
    paragraph
      link url="/u" reference={"kind":"shortcut","label":"!NOTE"}
        text "!NOTE"
  definition label="!NOTE" url="/u"
.
canonical
```

```markanto-example
alert.other-word
> [!INFO]
> a
.
document
  blockQuote
    paragraph
      text "[!INFO]"
      softBreak
      text "a"
.
canonical
```

```markanto-example
alert.escaped
> \[!NOTE]
> a
.
document
  blockQuote
    paragraph
      text "[!NOTE]"
      softBreak
      text "a"
.
canonical
```

**Canonical form.**

1. An alert writes as a block quote whose first line is the marker, with its word in uppercase. A `title` follows after
   1 space, and each character of it that would read otherwise is escaped.
2. Its first child follows on the next line when it is a paragraph and reads back there, or a definition that §6.1
   rule 10 indents. Every other first child follows after a line `>`.
3. When a block quote begins with a paragraph whose first line would start with an alert marker, the `[` writes as `\[`
   when it is text. When it is the `[` of a shortcut reference, the paragraph follows after a line `>`.

```markanto-example
alert.definition-first
> [!NOTE]
>     [^a]: /u
.
document
  container form="alert" containerType="note"
    definition label="^a" url="/u"
.
warning definition/unused
canonical
```

### 3.9 Extra table cells

**Baseline.** A body row drops its cells beyond those of the header row (GFM §4.10).

**Reading.** A body row warns `table/extra-cells` when a cell that it drops holds more than whitespace (§7.3).

```markanto-example
table.extra-cells
| a |
| --- |
| b | c |
.
document
  table align=["none"]
    head:
      tableRow
        tableCell
          text "a"
    body:
      tableRow
        tableCell
          text "b"
.
warning table/extra-cells
written:
| a |
| --- |
| b |
```

A `|` in a code span ends a cell, and `\|` does not (GFM §4.10).

```markanto-example
table.code-pipe
| a | b |
| --- | --- |
| `c|d` | e |
.
document
  table align=["none","none"]
    head:
      tableRow
        tableCell
          text "a"
        tableCell
          text "b"
    body:
      tableRow
        tableCell
          text "`c"
        tableCell
          text "d`"
.
warning table/extra-cells
written:
| a | b |
| --- | --- |
| `c | d` |
```

```markanto-example
table.extra-cell-empty
| a |
| --- |
| b | |
.
document
  table align=["none"]
    head:
      tableRow
        tableCell
          text "a"
    body:
      tableRow
        tableCell
          text "b"
.
written:
| a |
| --- |
| b |
```

### 3.10 Unclosed code and HTML blocks

**Baseline.** A fenced code block without a closing fence ends with the block or the document that holds it (CommonMark
§4.5). So does an HTML block of the start conditions 1 to 5, such as a comment, when no line meets its end condition
(CommonMark §4.6).

**Reading.** Such a fenced code block warns `code/unclosed`, and such an HTML block warns `html/unclosed`. Neither warning
changes the reading.

````markanto-example
code.unclosed
```js
a

# Title
.
document
  codeBlock info="js" "a\n\n# Title\n"
.
warning code/unclosed
written:
```js
a

# Title
```
````

A closing fence that stands left of a list item's content ends the item, and opens a code block of its own.

````markanto-example
code.unclosed-list-item
- a
  ```
  b
```
c
.
document
  list ordered=false tight=true
    listItem
      paragraph
        text "a"
      codeBlock "b\n"
  codeBlock "c\n"
.
warning code/unclosed
warning code/unclosed
written:
- a
  ```
  b
  ```

```
c
```
````

```markanto-example
html.unclosed-comment
<!-- a

# Title
.
document
  htmlBlock "<!-- a\n\n# Title\n"
.
warning html/unclosed
canonical
```

## 4. Inlines

### 4.1 Strikethrough

**Baseline.** GFM §6.5 reads text between a matching pair of 1 or 2 tildes as strikethrough. cmark-gfm makes a run
of 1 or 2 `~` a delimiter run when it is left- or right-flanking (`strikethrough.c:30`). An opener matches only a
closer of its own length (`strikethrough.c:49`).

**Definition.** A **strikethrough** is a `strikethrough`. Its children are inlines.

**Reading.** When the inline reader meets a run of `~`:

1. If the run is 1 character long, read it as a subscript marker (§4.3) and stop.
2. If the run is not 2 characters long, add it as text and stop.
3. Read the run as the baseline does, with flanking as §4.5 defines it.

```markanto-example
strikethrough.double
~~a~~
.
document
  paragraph
    strikethrough
      text "a"
.
canonical
```

```markanto-example
strikethrough.run-three
a ~~~b~~~
.
document
  paragraph
    text "a ~~~b~~~"
.
canonical
```

```markanto-example
strikethrough.subscript-inside
~~a ~b~ c~~
.
document
  paragraph
    strikethrough
      text "a "
      subscript "b"
      text " c"
.
canonical
```

**Canonical form.** A strikethrough writes as `~~`, its children and `~~`. A `~` in text is escaped where §6.3 says,
and nowhere else.

```markanto-example
strikethrough.text-tildes
Tag 4~5 und 7~8, ~/dev
.
document
  paragraph
    text "Tag 4~5 und 7~8, ~/dev"
.
written:
Tag 4\~5 und 7\~8, ~/dev
```

### 4.2 Highlight and insertion

**Baseline.** `=` and `+` are ordinary characters (CommonMark §6.9).

**Definition.** A **highlight** is a `mark`. An **insertion** is an `insert`. The children of each are inlines.

**Reading.** When the inline reader meets a run of `=` or `+`:

1. If the run is not 2 characters long, add it as text and stop.
2. Otherwise read the run as a delimiter run of `*`: it can open when it is left-flanking and close when it is
   right-flanking, as CommonMark §6.2 defines these terms. The flanking of §4.5 does not apply.

A `==` or `++` run is **inside a word** when the characters directly before and after it are neither Unicode
whitespace, Unicode punctuation nor a CJK character (§4.5). Such a run pairs only within its word: between it and the
run it pairs with, the source holds no Unicode whitespace or punctuation. Any other character may stand there, a CJK
character too.

In process emphasis (CommonMark §6.3), a `==` or `++` closer matches the nearest opener of its character that it can
pair with, as a `**` closer does. The inlines between them become the children of a `mark` or an `insert`.

A `==` or `++` run on the delimiter stack is **open** when it can open, is not inside a word, and no run of its
character above it on the stack can close. When the inline reader has found the end of an extended autolink as the
baseline does (GFM §6.9):

1. If the link ends with a run of exactly 2 `=` or 2 `+`, and a run of that character is open, cut the run from the
   link. Otherwise stop.
2. Cut the punctuation at the link's end as the baseline does, and go to step 1.

An extended autolink that begins with `www.` can also directly follow a `==` or `++` run of 2 characters that is not
inside a word.

An unmatched run warns nothing.

```markanto-example
highlight.basic
==a==
.
document
  paragraph
    mark
      text "a"
.
canonical
```

```markanto-example
highlight.soft-break
==a
b==
.
document
  paragraph
    mark
      text "a"
      softBreak
      text "b"
.
canonical
```

```markanto-example
highlight.run-three
===a===
.
document
  paragraph
    text "===a==="
.
canonical
```

```markanto-example
highlight.inside-word
==Wichtig==es und ==ganz neu==en
.
document
  paragraph
    mark
      text "Wichtig"
    text "es und ==ganz neu==en"
.
canonical
```

```markanto-example
highlight.inside-word-cjk
a==x本y==b
.
document
  paragraph
    text "a"
    mark
      text "x本y"
    text "b"
.
canonical
```

```markanto-example
highlight.beside-cjk
한국어==매우 중요==입니다
.
document
  paragraph
    text "한국어"
    mark
      text "매우 중요"
    text "입니다"
.
canonical
```

```markanto-example
highlight.autolink
==https://a.de==
.
document
  paragraph
    mark
      link url="https://a.de"
        text "https://a.de"
.
written:
==<https://a.de>==
```

```markanto-example
highlight.autolink-punctuation
==Siehe https://a.de/x==.
.
document
  paragraph
    mark
      text "Siehe "
      link url="https://a.de/x"
        text "https://a.de/x"
    text "."
.
written:
==Siehe <https://a.de/x>==.
```

```markanto-example
highlight.autolink-trimmed-again
==https://a.example.==
.
document
  paragraph
    mark
      link url="https://a.example"
        text "https://a.example"
      text "."
.
written:
==<https://a.example>.==
```

```markanto-example
highlight.autolink-not-open
==a== https://a.de/?q=YWJj==
.
document
  paragraph
    mark
      text "a"
    text " "
    link url="https://a.de/?q=YWJj=="
      text "https://a.de/?q=YWJj=="
.
canonical
```

```markanto-example
highlight.autolink-www
==www.a.de==
.
document
  paragraph
    mark
      link url="http://www.a.de"
        text "www.a.de"
.
written:
==[www.a.de](http://www.a.de)==
```

```markanto-example
insertion.basic
++a++
.
document
  paragraph
    insert
      text "a"
.
canonical
```

```markanto-example
insertion.not-flanking
C++ and C++
.
document
  paragraph
    text "C++ and C++"
.
canonical
```

```markanto-example
insertion.inside-word
Haus++es++
.
document
  paragraph
    text "Haus"
    insert
      text "es"
.
canonical
```

```markanto-example
insertion.across-words
++i, C++11 und C++14, C++11/C++14
.
document
  paragraph
    text "++i, C++11 und C++14, C++11/C++14"
.
canonical
```

```markanto-example
insertion.autolink-after-word
C++11, siehe https://de.wikipedia.org/wiki/C++
.
document
  paragraph
    text "C++11, siehe "
    link url="https://de.wikipedia.org/wiki/C++"
      text "https://de.wikipedia.org/wiki/C++"
.
canonical
```

```markanto-example
insertion.www-inside-word
b++www.a.de++
.
document
  paragraph
    text "b++www.a.de++"
.
canonical
```

```markanto-example
insertion.autolink-not-open
https://de.wikipedia.org/wiki/C++
.
document
  paragraph
    link url="https://de.wikipedia.org/wiki/C++"
      text "https://de.wikipedia.org/wiki/C++"
.
canonical
```

**Canonical form.** A highlight writes as `==`, its children and `==`. An insertion writes as `++`, its children and
`++`.

### 4.3 Superscript and subscript

**Baseline.** `^` is an ordinary character (CommonMark §6.9). A footnote reference starts with `[^` (cmark-gfm
footnotes). A run of 1 `~` is a strikethrough delimiter run (GFM §6.5).

**Definition.** A **superscript** is a `superscript`. A **subscript** is a `subscript`. Each holds its text in the
field `value`. Its **marker** is a run of 1 `^` for a superscript and a run of 1 `~` for a subscript.

**Reading.** When the inline reader meets a run of `^`, or a run of 1 `~` (§4.1):

1. If the run is not a marker, add it as text and stop.
2. If the run is `^` and directly follows an unescaped `[`, add it as text and stop.
3. Scan the characters after the run. A backslash followed by an ASCII punctuation character or a space escapes that
   character.
4. Stop the scan at the first unescaped space, tab or line ending, or at the first unescaped character of the
   run's kind (`^` or `~`).
5. If the scan stopped at a space, a tab, a line ending or the end of the inline content, add the run as text and
   stop.
6. If the scan stopped at a run that is not the same marker, add the opening run as text and stop.
7. If no character lies between the two runs, add the opening run as text and stop.
8. Add a superscript or subscript. Its `value` is the characters between the runs, each escape replaced by the
   character it escapes. Continue after the closing run.

A run that stays text warns nothing.

```markanto-example
superscript.basic
m^2^
.
document
  paragraph
    text "m"
    superscript "2"
.
canonical
```

```markanto-example
superscript.space
x^2 + y^2
.
document
  paragraph
    text "x^2 + y^2"
.
canonical
```

```markanto-example
superscript.tab
^a→b^
.
document
  paragraph
    text "^a\tb^"
.
canonical
```

```markanto-example
superscript.line-ending
^a
b^
.
document
  paragraph
    text "^a"
    softBreak
    text "b^"
.
canonical
```

```markanto-example
superscript.escaped-space
^a\ b^
.
document
  paragraph
    superscript "a b"
.
canonical
```

```markanto-example
superscript.literal
^*a*^
.
document
  paragraph
    superscript "*a*"
.
canonical
```

```markanto-example
superscript.double-caret
^^a^^
.
document
  paragraph
    text "^^a^^"
.
canonical
```

```markanto-example
superscript.longer-closer
^a^^
.
document
  paragraph
    text "^a^^"
.
canonical
```

```markanto-example
superscript.footnotes
a[^1][^2]

[^1]: b

[^2]: c
.
document
  paragraph
    text "a"
    footnoteReference label="1"
    footnoteReference label="2"
  footnoteDefinition label="1"
    paragraph
      text "b"
  footnoteDefinition label="2"
    paragraph
      text "c"
.
canonical
```

```markanto-example
subscript.basic
H~2~O
.
document
  paragraph
    text "H"
    subscript "2"
    text "O"
.
canonical
```

```markanto-example
subscript.space
Tag 4~5 und 7~8
.
document
  paragraph
    text "Tag 4~5 und 7~8"
.
written:
Tag 4\~5 und 7\~8
```

**Canonical form.** A superscript writes as `^`, its `value` and `^`. A subscript writes as `~`, its `value` and
`~`. In the `value`, each space, `\` and character of the marker writes with a backslash before it.

### 4.4 Inline math

**Baseline.** `$` is an ordinary character (CommonMark §6.9). A code span reads as CommonMark §6.1 says.

**Definition.** An **inline formula** is an `inlineMath`. It holds the formula as literal text in the field `value`.
It has three spellings. The **dollar form** is `$`, the formula and `$`. The **double form** is `$$`, the formula and
`$$`. The **code form** is a code span with a `$` directly before and after it.

**Reading.** When the inline reader meets a run of `$`:

1. If the run is 2 characters long, go to step 11. If it is longer, add it as text and stop.
2. If a backtick follows the `$`, go to step 9.
3. If a space, tab or line ending follows the `$`, or nothing does, add the `$` as text and stop.
4. Scan the characters after the `$`. A backslash and the character after it are skipped together, unless that
   character is a line ending.
5. Stop the scan at the first line ending, backtick or `$`.
6. If the scan stopped at a line ending, a backtick or the end of the inline content, add the opening `$` as text
   and stop.
7. If a space or tab stands before the closing `$`, or an ASCII digit follows it, add the opening `$` as text and
   stop.
8. Add an inline formula. Its `value` is the characters between the two `$`, unchanged. Continue after the closing
   `$`, and stop.
9. Read a code span at the backtick (CommonMark §6.1). If none starts there, or no `$` follows it directly, add the
   `$` as text and stop.
10. Add an inline formula. Its `value` is the content of the code span. Continue after the `$` that follows it, and
    stop.
11. Scan the characters after the run as in step 4. Stop the scan at the first line ending, backtick or run of 2 or
    more `$`.
12. If the scan did not stop at a run of exactly 2 `$`, or if only spaces and tabs stand between the two runs, add the
    opening run as text and stop.
13. Add an inline formula. Its `value` is the text between the two runs, without the spaces and tabs at its start and
    end. Continue after the closing run.

A paragraph that is one formula between two `$$` is a math block (§3.7).

A `$` that stays text warns nothing.

```markanto-example
inline-math.dollars
a $x^2$ b
.
document
  paragraph
    text "a "
    inlineMath "x^2"
    text " b"
.
canonical
```

```markanto-example
inline-math.code
$`x^2`$
.
document
  paragraph
    inlineMath "x^2"
.
written:
$x^2$
```

```markanto-example
inline-math.code-spaces
$` x `$
.
document
  paragraph
    inlineMath "x"
.
written:
$x$
```

```markanto-example
inline-math.code-without-dollar
$`x`
.
document
  paragraph
    text "$"
    codeSpan "x"
.
canonical
```

```markanto-example
inline-math.prices
It costs $5 or $10.
.
document
  paragraph
    text "It costs $5 or $10."
.
canonical
```

```markanto-example
inline-math.space-after-opener
$ a$
.
document
  paragraph
    text "$ a$"
.
canonical
```

```markanto-example
inline-math.long-opener
a $$$x$
.
document
  paragraph
    text "a $$$x$"
.
canonical
```

```markanto-example
inline-math.one-line
$a +
b$
.
document
  paragraph
    text "$a +"
    softBreak
    text "b$"
.
canonical
```

```markanto-example
inline-math.code-span
echo $HOME, then `$PATH`
.
document
  paragraph
    text "echo $HOME, then "
    codeSpan "$PATH"
.
canonical
```

```markanto-example
inline-math.escaped-dollar
$a\$b$
.
document
  paragraph
    inlineMath "a\\$b"
.
canonical
```

```markanto-example
inline-math.double-dollar
The set $$\{a, b\}$$ has two elements.
.
document
  paragraph
    text "The set "
    inlineMath "\\{a, b\\}"
    text " has two elements."
.
written:
The set $\{a, b\}$ has two elements.
```

```markanto-example
inline-math.double-dollar-spaces
a $$ x$$
.
document
  paragraph
    text "a "
    inlineMath "x"
.
written:
a $x$
```

```markanto-example
inline-math.double-dollar-blank
a $$ $$
.
document
  paragraph
    text "a $$ $$"
.
canonical
```

```markanto-example
inline-math.double-dollar-long-closer
a $$x$$$
.
document
  paragraph
    text "a $$x$$$"
.
canonical
```

```markanto-example
inline-math.double-dollar-backtick
a $$x`y$$
.
document
  paragraph
    text "a $$x`y$$"
.
canonical
```

```markanto-example
inline-math.double-dollar-nested
a $$x \text{ for $y$}$$
.
document
  paragraph
    text "a "
    inlineMath "x \\text{ for $y$}"
.
written:
a $`x \text{ for $y$}`$
```

```markanto-example
inline-math.double-dollar-alone
Print $$ for the process ID.
.
document
  paragraph
    text "Print $$ for the process ID."
.
canonical
```

```markanto-example
inline-math.dollar-before
a \$$x$
.
document
  paragraph
    text "a $"
    inlineMath "x"
.
canonical
```

```markanto-example
inline-math.double-dollar-escaped
a \$\$x$$
.
document
  paragraph
    text "a $$x$$"
.
canonical
```

```markanto-example
inline-math.digit-after
$x$2 and $`x`$2
.
document
  paragraph
    text "$x$2 and "
    inlineMath "x"
    text "2"
.
canonical
```

**Canonical form.** An inline formula writes in the dollar form where reading that form at its place gives the same
formula. Elsewhere it writes in the code form. In text, a `$` writes with a backslash
in two cases: each `$` of a run that would begin an inline formula or a math block (§3.7), and a `$` directly before an
inline formula, whose opening run it would join. Every other `$` writes without one.

### 4.5 CJK-friendly flanking

**Baseline.** CommonMark §6.2 defines left- and right-flanking delimiter runs. GFM §6.5 uses them for `~~`. A
delimiter run between punctuation and a CJK character often cannot open or close, so `**인덱스(Index)**입니다` stays
text.

**Definition.** These terms follow the CommonMark CJK-friendly Amendments
([tats-u/markdown-cjk-friendly](https://github.com/tats-u/markdown-cjk-friendly/blob/main/specification.md)).

1. A **CJK character** is a character whose East Asian Width is W, F or H and that is not an emoji presentation
   character (`Emoji_Presentation`), or a character whose Script is Hangul.
2. A **text variation selector** is a character in U+FE00–U+FE0E.
3. An **ideographic variation selector** is a character in U+E0100–U+E01EF.
4. A **CJK sequence** is a CJK character, alone or followed by a text variation selector.
5. A **punctuation sequence** is a Unicode punctuation character (CommonMark §2.1), alone or followed by a text
   variation selector.
6. A **CJK punctuation character** is a Unicode punctuation character that is a CJK character. Every other Unicode
   punctuation character is a **non-CJK punctuation character**.
7. A **CJK ambiguous punctuation sequence** is U+2018, U+2019, U+201C or U+201D followed by U+FE01.
8. A **non-CJK punctuation sequence** is a non-CJK punctuation character, alone or followed by a text variation
   selector, that is not a CJK ambiguous punctuation sequence.

For a delimiter run of `*`, `_` or `~~`, these definitions replace CommonMark's. The start and the end of a line
count as Unicode whitespace.

1. A run is **left-flanking** when it is not followed by Unicode whitespace, and either it is not followed by a
   non-CJK punctuation character, or it is preceded by Unicode whitespace, a non-CJK punctuation sequence, a CJK
   sequence, a CJK ambiguous punctuation sequence or an ideographic variation selector.
2. A run is **right-flanking** when it is not preceded by Unicode whitespace, and either it is not preceded by a
   non-CJK punctuation sequence, or it is followed by Unicode whitespace, a non-CJK punctuation character or a CJK
   character.
3. In CommonMark §6.2 rules 2 and 6, a `_` run preceded by a punctuation sequence can open, where CommonMark says a
   punctuation character.

Each "preceded by" names characters that end directly before the run.

```markanto-example
cjk.korean-strong
**인덱스(Index)**입니다
.
document
  paragraph
    strong
      text "인덱스(Index)"
    text "입니다"
.
canonical
```

```markanto-example
cjk.chinese-strong
**左右的右，应该怎么定义？**大家
.
document
  paragraph
    strong
      text "左右的右，应该怎么定义？"
    text "大家"
.
canonical
```

```markanto-example
cjk.before-punctuation
字*!a*
.
document
  paragraph
    text "字"
    emphasis
      text "!a"
.
canonical
```

```markanto-example
cjk.strikethrough
~~「旧」~~です
.
document
  paragraph
    strikethrough
      text "「旧」"
    text "です"
.
canonical
```

```markanto-example
cjk.variation-selector
⟨E6 AD A3 E9 AB 94 E5 AD 97 E3 80 82 EF B8 81 5F 54 2E 5F 0A⟩
.
document
  paragraph
    text "正體字。︁"
    emphasis
      text "T."
.
written:
⟨E6 AD A3 E9 AB 94 E5 AD 97 E3 80 82 EF B8 81 2A 54 2E 2A 0A⟩
```

```markanto-example
cjk.ideographic-selector
⟨61 F3 A0 84 80 2A 21 62 2A 0A⟩
.
document
  paragraph
    text "a󠄀"
    emphasis
      text "!b"
.
canonical
```

```markanto-example
cjk.ambiguous-punctuation
⟨61 E2 80 98 EF B8 81 2A 21 62 2A 0A⟩
.
document
  paragraph
    text "a‘︁"
    emphasis
      text "!b"
.
canonical
```

```markanto-example
cjk.ambiguous-closer
⟨2A 61 E2 80 98 EF B8 81 2A 62 0A⟩
.
document
  paragraph
    emphasis
      text "a‘︁"
    text "b"
.
canonical
```

```markanto-example
cjk.not-cjk
a**(b)**c
.
document
  paragraph
    text "a**(b)**c"
.
canonical
```

```markanto-example
cjk.insertion-unchanged
C++，本文 C++ Fiber
.
document
  paragraph
    text "C++，本文 C++ Fiber"
.
canonical
```

**Note.** A line ending between two CJK characters reads as a `softBreak`, as in the baseline. CSS Text Level 3
leaves to the user agent whether such a break shows as a space.

### 4.6 Links in links

**Baseline.** No link holds a link (CommonMark §6.3). The reference reader reads an angle autolink (CommonMark §6.5)
inside a link's text as a link inside the link.

**Reading.** When the inline reader reads an angle autolink, the link openers before it stay active, as
commonmark.js 0.31.2 leaves them: only a closed link deactivates them (`inlines.js:735`). A link that closes later
holds the autolink.

In postprocessing (§1.5), for each `link` that another `link` holds at any depth:

1. Replace it by its children.

A link inside a link warns nothing.

```markanto-example
link.autolink-inside
[<https://a>](u)
.
document
  paragraph
    link url="u"
      text "https://a"
.
written:
[https://a](u)
```

```markanto-example
link.autolink-between-texts
[a <https://b> c](u)
.
document
  paragraph
    link url="u"
      text "a https://b c"
.
written:
[a https://b c](u)
```

### 4.7 E-mail addresses as text

**Baseline.** The reference reader finds extended e-mail autolinks (GFM §6.9) in the decoded text
(`autolink.c:465`). So it reads a link from `a\@b.de`, but text from `http\://b.de`.

**Reading.** When step 1 of §1.5 looks for extended e-mail autolinks in a text:

1. Take each `@` that the source writes as a backslash escape (CommonMark §2.4) for a character that no e-mail address
   holds.

In the `text` that a footnote reference without a definition becomes (§3.4), no `@` counts as escaped, since that text
holds the decoded label. An `@` that the source writes as a character reference is not escaped.

An address that stays text warns nothing.

```markanto-example
email.escaped
a\@b.de
.
document
  paragraph
    text "a@b.de"
.
canonical
```

```markanto-example
email.reference
a&#64;b.de
.
document
  paragraph
    link url="mailto:a@b.de"
      text "a@b.de"
.
written:
a@b.de
```

```markanto-example
email.beside
a\@b@c.de
.
document
  paragraph
    text "a@"
    link url="mailto:b@c.de"
      text "b@c.de"
.
written:
a@b@c.de
```

```markanto-example
email.footnote-label
[^a\@b.de]
.
document
  paragraph
    text "[^"
    link url="mailto:a@b.de"
      text "a@b.de"
    text "]"
.
warning footnote/undefined
written:
\[^a@b.de]
```

**Canonical form.** Step 1 of §1.5 searches the texts and the bare e-mail addresses (§6.2 rule 5) that stand directly
beside each other as one text. A **word** is a longest stretch of that text without a space, a tab or a line ending.
Where the addresses that the search would find in a word are not exactly the bare ones in it, each `@` of a `text` in
that word is escaped.

## 5. Resources

### 5.1 Image blocks and captions

**Baseline.** An image alone in a paragraph is an `image` inside a `paragraph` (CommonMark §6.4). An emphasis on the
next line joins the same paragraph, after a soft or hard line break (CommonMark §6.7, §6.8).

**Reading.** In postprocessing (§1.5), visit each paragraph:

1. If the paragraph holds exactly one node and it is an `image`, the image has no caption.
2. Otherwise, if the paragraph holds exactly three nodes, an `image`, a `softBreak` or `hardBreak`, and an
   `emphasis`, the emphasis's children are the caption.
3. Otherwise the paragraph stays.
4. Replace the paragraph by an `imageBlock`. It takes the image's `url`, `title`, `reference` and `alt`, the
   caption, and the paragraph's `id`.

A linked image alone in a paragraph is a `link` holding an `image`, so it stays a paragraph. No step warns.

```markanto-example
image-block.alone
![Cat](cat.jpg)
.
document
  imageBlock url="cat.jpg"
    alt:
      text "Cat"
.
canonical
```

```markanto-example
image-block.reference
![Cat]

[Cat]: cat.jpg
.
document
  imageBlock url="cat.jpg" reference={"kind":"shortcut","label":"Cat"}
    alt:
      text "Cat"
  definition label="Cat" url="cat.jpg"
.
canonical
```

```markanto-example
image-block.caption
![Cat](cat.jpg)\
*Our cat in the garden*
.
document
  imageBlock url="cat.jpg"
    alt:
      text "Cat"
    caption:
      text "Our cat in the garden"
.
canonical
```

```markanto-example
image-block.caption-soft-break
![Cat](cat.jpg)
*Our cat in the garden*
.
document
  imageBlock url="cat.jpg"
    alt:
      text "Cat"
    caption:
      text "Our cat in the garden"
.
written:
![Cat](cat.jpg)\
*Our cat in the garden*
```

```markanto-example
image-block.id
![Cat](cat.jpg) {#cat}
.
document
  imageBlock url="cat.jpg" id="cat"
    alt:
      text "Cat"
.
canonical
```

```markanto-example
image-block.not-caption
![Cat](cat.jpg "Mia")\
*Our cat, **Mia***. {#mia}
.
document
  paragraph id="mia"
    image url="cat.jpg" title="Mia"
      alt:
        text "Cat"
    hardBreak
    emphasis
      text "Our cat, "
      strong
        text "Mia"
    text "."
.
canonical
```

```markanto-example
image-block.caption-id
![Cat](cat.jpg "Mia")\
*Our cat, **Mia*** {#mia}
.
document
  imageBlock url="cat.jpg" title="Mia" id="mia"
    alt:
      text "Cat"
    caption:
      text "Our cat, "
      strong
        text "Mia"
.
canonical
```

```markanto-example
image-block.linked
[![Cat](cat.jpg)](cat-large.jpg)
.
document
  paragraph
    link url="cat-large.jpg"
      image url="cat.jpg"
        alt:
          text "Cat"
.
canonical
```

```markanto-example
image-block.in-sentence
See ![Cat](cat.jpg) here.
.
document
  paragraph
    text "See "
    image url="cat.jpg"
      alt:
        text "Cat"
    text " here."
.
canonical
```

**Canonical form.** An `imageBlock` writes its image. With a caption, a `\`, a line ending and the caption as an
emphasis follow.

### 5.2 Metadata spans

**Baseline.** `<m lang=fr>` and `</m>` are raw HTML (CommonMark §6.6): an open tag and a closing tag, each an
`htmlInline` node.

**Definition.** An **m opener** is an `htmlInline` node that is an open tag with the tag name `m`, not ending with
`/>`. An **m closer** is an `htmlInline` node that is a closing tag with the tag name `m`. The tag name matches only
in lowercase.

A **kind** is an attribute `video`, `audio`, `embed` or `download` without a value. An m opener's attributes are
**well-formed** when all of the following hold:

1. it has one or more attributes;
2. at most one of them is a kind;
3. each other attribute name is `lang`, `group`, `preview`, or `data-` followed by one or more of `a`–`z`, `0`–`9`,
   `_`, `.` and `-`;
4. each attribute other than the kind has a value;
5. `preview` stands only beside the kind `video`, `audio` or `embed`;
6. no attribute name stands twice.

`lang` names the language of the content, `group` a set of resources that belong together, and `preview` the URL of
an image that stands for the resource. Each value is kept as written.

An attribute's value is the text between its quotes, or the unquoted value, with its character references decoded
(CommonMark §2.5).

**Reading.** In postprocessing (§1.5), take each run of sibling inline nodes: the inline children of a node, or the
nodes of a field that holds inlines. Visit its nodes in order, with an empty stack:

1. At an m opener, push it.
2. At an m closer:
   1. If the stack is empty, warn `metadata/unpaired`, and continue with the next node.
   2. Pop the top opener. The two form a pair.
   3. If the opener's attributes are malformed, leave the pair in place, warn `metadata/attributes`, and continue
      with the next node.
   4. If the opener has a kind and the pair does not fit it (§5.3), leave the pair in place, warn
      `resource/content`, and continue with the next node.
   5. Replace the opener, the closer and the nodes between them by a `metadataSpan`. Its `kind` is the opener's
      kind, its `attrs` are the other attributes in their order, and its children are the nodes between them.

At the end of the nodes, for each opener left on the stack, warn `metadata/unpaired`.

A pair forms only between nodes of the same parent. A `/>` tag named `m` warns `metadata/unpaired`. A tag warns at
most once. The fallback is A: an unpaired or malformed tag stays an `htmlInline` node.

```markanto-example
metadata.span
A <m lang=fr>Bonjour</m> here.
.
document
  paragraph
    text "A "
    metadataSpan attrs={"lang":"fr"}
      text "Bonjour"
    text " here."
.
canonical
```

```markanto-example
metadata.as-written
<m lang=de-DE data-role=term>Hallo</m>
.
document
  paragraph
    metadataSpan attrs={"lang":"de-DE","data-role":"term"}
      text "Hallo"
.
canonical
```

```markanto-example
metadata.single-quotes
A <m data-label='Tom "T"'>cat</m>.
.
document
  paragraph
    text "A "
    metadataSpan attrs={"data-label":"Tom \"T\""}
      text "cat"
    text "."
.
canonical
```

```markanto-example
metadata.reference
<m data-label="Tom &amp; Jerry">cartoon</m>
.
document
  paragraph
    metadataSpan attrs={"data-label":"Tom & Jerry"}
      text "cartoon"
.
written:
<m data-label="Tom & Jerry">cartoon</m>
```

```markanto-example
metadata.nested
<m lang=de>Ein <m lang=fr>mot</m> *hier*</m>
.
document
  paragraph
    metadataSpan attrs={"lang":"de"}
      text "Ein "
      metadataSpan attrs={"lang":"fr"}
        text "mot"
      text " "
      emphasis
        text "hier"
.
canonical
```

```markanto-example
metadata.lines
A <m lang=fr>bon
jour</m>.
.
document
  paragraph
    text "A "
    metadataSpan attrs={"lang":"fr"}
      text "bon"
      softBreak
      text "jour"
    text "."
.
canonical
```

```markanto-example
metadata.unpaired
A <m lang=fr>Bonjour.
.
document
  paragraph
    text "A "
    htmlInline "<m lang=fr>"
    text "Bonjour."
.
warning metadata/unpaired
canonical
```

```markanto-example
metadata.self-closing
x <m/>
.
document
  paragraph
    text "x "
    htmlInline "<m/>"
.
warning metadata/unpaired
canonical
```

```markanto-example
metadata.crossing
*<m lang=fr>Bonjour*</m>
.
document
  paragraph
    emphasis
      htmlInline "<m lang=fr>"
      text "Bonjour"
    htmlInline "</m>"
.
warning metadata/unpaired
warning metadata/unpaired
canonical
```

```markanto-example
metadata.malformed
<m lnag=fr>Bonjour</m> and <m>cat</m>
.
document
  paragraph
    htmlInline "<m lnag=fr>"
    text "Bonjour"
    htmlInline "</m>"
    text " and "
    htmlInline "<m>"
    text "cat"
    htmlInline "</m>"
.
warning metadata/attributes
warning metadata/attributes
canonical
```

```markanto-example
metadata.two-kinds
<m audio video>[A](a.mp3)</m>
.
document
  paragraph
    htmlInline "<m audio video>"
    link url="a.mp3"
      text "A"
    htmlInline "</m>"
.
warning metadata/attributes
canonical
```

```markanto-example
metadata.no-value
<m lang>x</m>
.
document
  paragraph
    htmlInline "<m lang>"
    text "x"
    htmlInline "</m>"
.
warning metadata/attributes
canonical
```

```markanto-example
metadata.repeated-name
<m lang=fr lang=de>x</m>
.
document
  paragraph
    htmlInline "<m lang=fr lang=de>"
    text "x"
    htmlInline "</m>"
.
warning metadata/attributes
canonical
```

```markanto-example
metadata.warns-once
A <m lang=fr>mot <m>deux</m></m>
.
document
  paragraph
    text "A "
    metadataSpan attrs={"lang":"fr"}
      text "mot "
      htmlInline "<m>"
      text "deux"
      htmlInline "</m>"
.
warning metadata/attributes
canonical
```

```markanto-example
metadata.other-tags
<M lang=fr>Bonjour</M>
.
document
  paragraph
    htmlInline "<M lang=fr>"
    text "Bonjour"
    htmlInline "</M>"
.
canonical
```

**Canonical form.** A `metadataSpan` writes `<m`, its kind after 1 space, each attribute after 1 space in its order,
`>`, its children and `</m>`. An attribute is its name, `=` and its value. The value is bare when it can be (CommonMark §6.6). Otherwise it
stands in `"`, or in `'` when it holds a `"` and no `'`, and with a `"` and a `'` it stands in `"` with each `"`
written `&quot;`. An `&` that would begin a character reference is written `&amp;`.

```markanto-example
metadata.both-quotes
<m data-x="&quot;'">x</m>
.
document
  paragraph
    metadataSpan attrs={"data-x":"\"'"}
      text "x"
.
canonical
```

```markanto-example
metadata.ampersand
<m data-x=&amp;amp;>x</m>
.
document
  paragraph
    metadataSpan attrs={"data-x":"&amp;"}
      text "x"
.
canonical
```

### 5.3 Resource blocks

**Baseline.** `<m video>[Talk](talk.mp4)</m>` is a paragraph holding an `htmlInline`, a `link` and an `htmlInline`
(CommonMark §6.3, §6.6).

**Definition.** A **caption tail** is a `softBreak` or `hardBreak` followed by an `emphasis`, as the last two nodes.
A pair of §5.2 **fits** its kind when the nodes between its opener and its closer are one `link`, optionally followed
by a caption tail, and:

1. for `video`, `audio` and `embed`: the opener is the first node and the closer the last node of a paragraph;
2. for `download`: if a caption tail follows, the opener is the first node and the closer the last node of a
   paragraph.

**Reading.** In the pass of §5.1, visit each paragraph that holds exactly one node, a `metadataSpan`:

1. If the span has no kind and holds an `image`, optionally followed by a caption tail, replace the paragraph by an
   `imageBlock` as §5.1 step 4 does, and set its `attrs` from the span.
2. If the span has a kind, replace the paragraph by a `videoBlock`, `audioBlock`, `embedBlock` or `downloadBlock`.
   It takes the link's `url`, `title` and `reference`, the link's children as `label`, the emphasis's children of a
   caption tail as `caption`, the span's `attrs`, and the paragraph's `id`.
3. Otherwise the paragraph stays.

A `download` span elsewhere stays in its place: a link to download. The fallback is A: a pair that does not fit its
kind stays raw HTML.

```markanto-example
resource.video
<m video preview=talk.jpg>[Talk](talk.mp4 "Our talk")</m>
.
document
  videoBlock url="talk.mp4" title="Our talk" attrs={"preview":"talk.jpg"}
    label:
      text "Talk"
.
canonical
```

```markanto-example
resource.embed
<m embed>[Map](https://maps.example)</m>
.
document
  embedBlock url="https://maps.example"
    label:
      text "Map"
.
canonical
```

```markanto-example
resource.caption
<m audio>[Song](song.mp3)\
*Recorded in **2026***</m> {#song}
.
document
  audioBlock url="song.mp3" id="song"
    label:
      text "Song"
    caption:
      text "Recorded in "
      strong
        text "2026"
.
canonical
```

```markanto-example
resource.image
<m group=trip data-size=50%>![Beach](beach.jpg)
*At the sea*</m>
.
document
  imageBlock url="beach.jpg" attrs={"group":"trip","data-size":"50%"}
    alt:
      text "Beach"
    caption:
      text "At the sea"
.
written:
<m group=trip data-size=50%>![Beach](beach.jpg)\
*At the sea*</m>
```

```markanto-example
resource.download-inline
Get <m download>[the report](report.pdf)</m> here.
.
document
  paragraph
    text "Get "
    metadataSpan kind="download"
      link url="report.pdf"
        text "the report"
    text " here."
.
canonical
```

```markanto-example
resource.caption-in-sentence
See <m download>[Text](t.pdf)
*All*</m>
.
document
  paragraph
    text "See "
    htmlInline "<m download>"
    link url="t.pdf"
      text "Text"
    softBreak
    emphasis
      text "All"
    htmlInline "</m>"
.
warning resource/content
canonical
```

```markanto-example
resource.download-block
<m download>[![Cover](cover.jpg)](report.pdf)</m>
.
document
  downloadBlock url="report.pdf"
    label:
      image url="cover.jpg"
        alt:
          text "Cover"
.
canonical
```

```markanto-example
resource.inline-video
See <m video>[Talk](talk.mp4)</m> here.
.
document
  paragraph
    text "See "
    htmlInline "<m video>"
    link url="talk.mp4"
      text "Talk"
    htmlInline "</m>"
    text " here."
.
warning resource/content
canonical
```

```markanto-example
resource.no-link
<m embed>Demo</m>
.
document
  paragraph
    htmlInline "<m embed>"
    text "Demo"
    htmlInline "</m>"
.
warning resource/content
canonical
```

```markanto-example
resource.preview-on-image
<m preview=a.jpg>![Beach](beach.jpg)</m>
.
document
  paragraph
    htmlInline "<m preview=a.jpg>"
    image url="beach.jpg"
      alt:
        text "Beach"
    htmlInline "</m>"
.
warning metadata/attributes
canonical
```

**Canonical form.** A resource block writes `<m`, its kind, its attributes as §5.2 writes them, `>`, its link, and
`</m>`. With a caption, a `\`, a line ending and the caption as an emphasis stand before `</m>`. An `imageBlock` with
`attrs` writes the same way, without a kind, with its image in place of the link.

## 6. Canonical writing

The canonical writing of a tree is the text that this chapter, §2.3 and the canonical forms of chapters 3 to 5 give
it. Where a rule says "where it reads back", the spelling is used where reading the written text gives the same nodes
at that place; otherwise the rule's other spelling is used.

### 6.1 Blocks

Rules 1 and 6 go before the canonical forms of chapter 3, where those ask for a blank line or say on which line a first
child begins.

1. **Separation.** Two blocks in the same parent are separated by one blank line. In a tight list, items follow
   each other, and the blocks of an item follow each other, without a blank line. Three more places have none:
   1. after an `htmlBlock` that one of the start conditions 1 to 5 of CommonMark §4.6 begins and that no line of it
      ends, unless it stands in a block quote or an alert, or in a footnote definition in one of them, that ends before
      the next block: the blank line then ends that block and is no line of the `htmlBlock`;
   2. between a link reference definition and a paragraph, a heading written in setext or a definition list, whose
      first line would begin an HTML block after a blank line;
   3. between two link reference definitions, unless they are children of an item of a loose list or of a definition
      details of a loose item; those before the box of a task item follow rule 8.5.
2. **Paragraph.** Its inlines, each soft break a line ending. Its lines start without indentation. A line on which
   another block would begin, or which would underline the lines before it, starts with 4 spaces when its first
   character is no text, which §6.3 escapes. The lines of a heading written in setext, of a term and of an attribution
   are written the same way.
3. **Heading.** `#` as often as its level, a space and its inlines; an empty heading is the `#` run alone. A heading
   of level 1 or 2 whose written inlines take more than one line is written as its lines and a line `===` or `---`
   (CommonMark §4.3).
4. **Thematic break.** `---`. As the first block of the document, where `---` could open front matter, and as a child of
   a list item or a definition details it is `***`.
5. **Code block.** A fence of backticks, 3 long or one longer than the longest backtick run in the content, then the
   info string, the content and the fence again. The info string follows the fence directly, or after 1 space when it
   begins with the fence's character. If the info string holds a backtick, the fence is of tildes, by the same length
   rule for tildes. A code block read from indentation is written fenced. The info string writes `\` and
   `&` as a destination does (§6.2).
6. **HTML block.** Its value unchanged.
   1. When the value begins with a space or a tab and the block is the first child of a list item, a footnote
      definition or a definition details, it starts on the line after the marker, and no space follows the marker.
   2. When the value begins with n spaces and the block directly follows a list or a definition list without an `id`,
      at least n + 1 columns lie between the start of each marker of that list and the content after it: as many spaces
      follow the marker as that takes.
7. **Block quote.** Each line of its content after `> `; an empty line of it is `>`.
8. **List.**
   1. A bullet list uses the first of `-`, `*` and `+` that differs from the bullet of a bullet list it directly
      follows in the same parent, and with which no item's marker and first line read together as a thematic break.
   2. An ordered item starts with the list's `start` plus the item's index, at most 999999999, and `.`. An ordered
      list that directly follows an ordered list using `.` in the same parent uses `)` instead.
   3. One space follows the marker, or as many as rule 6 asks for, and every further line of the item is indented to the
      column after them.
   4. An empty item that is not a task item is its marker alone.
   5. A task item puts `[ ]` or `[x]` and a space after the marker's space. If it has no children, or its first child
      is not a paragraph, an image block or a resource block, that is the whole line, ending with that space, and its
      children start on the next line, or after a blank line when the list is loose. If its first children are link
      reference definitions, they come first, without a blank line between them, the first of them after the marker's
      space, and the box and its space start the line after the last of them; the rule above then applies to the child
      after them. In a loose list of one item that has one child besides these definitions, the box is the whole line
      also before a paragraph, an image block or a resource block, since only the blank line after it makes the list
      loose.
9. **Table.** Each row is `| `, its cells separated by ` | `, and ` |`. In the written inlines of a cell, each `|` is
   written `\|`. The delimiter row writes `---`, `:--`, `--:` or `:-:` for no, left, right and centre alignment.
   Columns are not padded to a common width.
10. **Link reference definition.** `[`, its label as stored, `]: `, its destination and, if it has one, a space and
    its title, both as §6.2 writes them. A definition whose first line would read as a footnote definition (§3.4)
    follows directly after the line before it and starts with 4 spaces. So does a further line of a label on which
    another block would begin, or which would underline the lines before it.

```markanto-example
writing.html-ends-quote
> <!--

> a
.
document
  blockQuote
    htmlBlock "<!--\n"
  blockQuote
    paragraph
      text "a"
.
warning html/unclosed
canonical
```

```markanto-example
writing.html-ends-footnote
> - [^a]: <!--
>
> - b
.
document
  blockQuote
    list ordered=false tight=false
      listItem
        footnoteDefinition label="a"
          htmlBlock "<!--\n"
      listItem
        paragraph
          text "b"
.
warning html/unclosed
warning footnote/unused
canonical
```

```markanto-example
writing.html-before-attribution
> - <!--
> -- Anna
.
document
  blockQuote
    attribution:
      text "Anna"
    list ordered=false tight=true
      listItem
        htmlBlock "<!--\n"
.
warning html/unclosed
canonical
```

```markanto-example
writing.html-loose-item
- <!-- a -->

- b
.
document
  list ordered=false tight=false
    listItem
      htmlBlock "<!-- a -->\n"
    listItem
      paragraph
        text "b"
.
canonical
```

```markanto-example
writing.html-after-definition
[a]: /u
<b>
.
document
  definition label="a" url="/u"
  paragraph
    htmlInline "<b>"
.
warning definition/unused
canonical
```

```markanto-example
writing.definitions
[a]: /1

[b]: /2
[^c]: d
.
document
  definition label="a" url="/1"
  definition label="b" url="/2"
  footnoteDefinition label="c"
    paragraph
      text "d"
.
warning definition/unused
warning definition/unused
warning footnote/unused
written:
[a]: /1
[b]: /2

[^c]: d
```

```markanto-example
writing.definitions-loose-item
- [a]: /1

  [b]: /2
.
document
  list ordered=false tight=false
    listItem
      definition label="a" url="/1"
      definition label="b" url="/2"
.
warning definition/unused
warning definition/unused
canonical
```

```markanto-example
writing.html-in-paragraph
Join the call:
        <center>Tuesday</center>
.
document
  paragraph
    text "Join the call:"
    softBreak
    htmlInline "<center>"
    text "Tuesday"
    htmlInline "</center>"
.
written:
Join the call:
    <center>Tuesday</center>
```

```markanto-example
writing.html-indented-first
- 
   <!-- a -->
.
document
  list ordered=false tight=true
    listItem
      htmlBlock " <!-- a -->\n"
.
written:
-
   <!-- a -->
```

```markanto-example
writing.html-tab-first
-
⟨20 20 09 3C 64 69 76 3E 0A⟩
.
document
  list ordered=false tight=true
    listItem
      htmlBlock "\t<div>\n"
.
canonical
```

```markanto-example
writing.html-after-list
<div>

-   a

  </div>
.
document
  htmlBlock "<div>\n"
  list ordered=false tight=true
    listItem
      paragraph
        text "a"
  htmlBlock "  </div>\n"
.
written:
<div>

-  a

  </div>
```

```markanto-example
writing.html-item-then-list-end
-
   <div>
-   b

   <p>
.
document
  list ordered=false tight=true
    listItem
      htmlBlock " <div>\n"
    listItem
      paragraph
        text "b"
  htmlBlock "   <p>\n"
.
canonical
```

```markanto-example
writing.html-after-details
Term

:  a

   b

  <p>
.
document
  definitionList
    definitionItem tight=false
      term:
        text "Term"
      definitionDetails
        paragraph
          text "a"
        paragraph
          text "b"
  htmlBlock "  <p>\n"
.
canonical
```

```markanto-example
writing.lists
* one
* two

3) three
3) four
.
document
  list ordered=false tight=true
    listItem
      paragraph
        text "one"
    listItem
      paragraph
        text "two"
  list ordered=true start=3 tight=true
    listItem
      paragraph
        text "three"
    listItem
      paragraph
        text "four"
.
written:
- one
- two

3. three
4. four
```

```markanto-example
writing.adjacent-lists
- one

* two
.
document
  list ordered=false tight=true
    listItem
      paragraph
        text "one"
  list ordered=false tight=true
    listItem
      paragraph
        text "two"
.
canonical
```

```markanto-example
writing.adjacent-ordered
1. one

1) two
.
document
  list ordered=true start=1 tight=true
    listItem
      paragraph
        text "one"
  list ordered=true start=1 tight=true
    listItem
      paragraph
        text "two"
.
canonical
```

```markanto-example
writing.content-column
1. one

   - two
.
document
  list ordered=true start=1 tight=false
    listItem
      paragraph
        text "one"
      list ordered=false tight=true
        listItem
          paragraph
            text "two"
.
canonical
```

```markanto-example
writing.setext
Title
=====
.
document
  heading level=1
    text "Title"
.
written:
# Title
```

```markanto-example
writing.setext-kept
Two
lines
---
.
document
  heading level=2
    text "Two"
    softBreak
    text "lines"
.
canonical
```

````markanto-example
writing.code
    indented
.
document
  codeBlock "indented\n"
.
written:
```
indented
```
````

`````markanto-example
writing.code-fence-length
~~~ md
```
x
```
~~~
.
document
  codeBlock info="md" "```\nx\n```\n"
.
written:
````md
```
x
```
````
`````

```markanto-example
writing.table
|Name|Ort|
|:-|-:|
|Anna|Köln|
.
document
  table align=["left","right"]
    head:
      tableRow
        tableCell
          text "Name"
        tableCell
          text "Ort"
    body:
      tableRow
        tableCell
          text "Anna"
        tableCell
          text "Köln"
.
written:
| Name | Ort |
| :-- | --: |
| Anna | Köln |
```

```markanto-example
writing.table-centre
a
:-:
.
document
  table align=["center"]
    head:
      tableRow
        tableCell
          text "a"
    body:
.
written:
| a |
| :-: |
```

```markanto-example
writing.table-code-pipe
| h |
| --- |
| `x\|y` |
.
document
  table align=["none"]
    head:
      tableRow
        tableCell
          text "h"
    body:
      tableRow
        tableCell
          codeSpan "x|y"
.
canonical
```

```markanto-example
writing.list-break
- x

+ ***
.
document
  list ordered=false tight=true
    listItem
      paragraph
        text "x"
  list ordered=false tight=true
    listItem
      thematicBreak
.
canonical
```

```markanto-example
writing.thematic-break
---

Anna [12:30]: x

* * *
.
document
  thematicBreak
  paragraph
    text "Anna [12:30]: x"
  thematicBreak
.
written:
***

Anna [12:30]: x

---
```

```markanto-example
writing.break-in-details
Term
: ***
.
document
  definitionList
    definitionItem tight=true
      term:
        text "Term"
      definitionDetails
        thematicBreak
.
canonical
```

```markanto-example
writing.task-empty
⟨2D 20 5B 78 5D 20 0A⟩
.
document
  list ordered=false tight=true
    listItem checked=true
.
canonical
```

```markanto-example
writing.list-markers
* - -

- ***
.
document
  list ordered=false tight=true
    listItem
      list ordered=false tight=true
        listItem
          list ordered=false tight=true
            listItem
  list ordered=false tight=true
    listItem
      thematicBreak
.
canonical
```

```markanto-example
writing.fence-info-tilde
~~~ ~`
x
~~~
.
document
  codeBlock info="~`" "x\n"
.
canonical
```

```markanto-example
writing.ordered-overflow
999999999. a
1. b
.
document
  list ordered=true start=999999999 tight=true
    listItem
      paragraph
        text "a"
    listItem
      paragraph
        text "b"
.
written:
999999999. a
999999999. b
```

```markanto-example
writing.task-heading
⟨2D 20 5B 20 5D 20 0A⟩
  # H
.
document
  list ordered=false tight=true
    listItem checked=false
      heading level=1
        text "H"
.
canonical
```

```markanto-example
writing.task-heading-loose
⟨2D 20 5B 20 5D 20 0A⟩

  # H
.
document
  list ordered=false tight=false
    listItem checked=false
      heading level=1
        text "H"
.
canonical
```

```markanto-example
writing.task-definition-first
- [a]: /u
  [x] b
.
document
  list ordered=false tight=true
    listItem checked=true
      definition label="a" url="/u"
      paragraph
        text "b"
.
warning definition/unused
canonical
```

```markanto-example
writing.task-definitions-loose
- [a]: /u
  [b]: /v
  [x] c

  d
.
document
  list ordered=false tight=false
    listItem checked=true
      definition label="a" url="/u"
      definition label="b" url="/v"
      paragraph
        text "c"
      paragraph
        text "d"
.
warning definition/unused
warning definition/unused
canonical
```

```markanto-example
writing.task-box-alone
- [ ] 

  a
.
document
  list ordered=false tight=false
    listItem checked=false
      paragraph
        text "a"
.
canonical
```

```markanto-example
writing.setext-html
a <i
title=x> z
---
.
document
  heading level=2
    text "a "
    htmlInline "<i\ntitle=x>"
    text " z"
.
canonical
```

```markanto-example
writing.definition-caret
[a]: /u
     [^1]: /v
.
document
  definition label="a" url="/u"
  definition label="^1" url="/v"
.
warning definition/unused
warning definition/unused
written:
[a]: /u
    [^1]: /v
```

```markanto-example
writing.definition-label-lines
[a
    : b]: /u
.
document
  definition label="a\n: b" url="/u"
.
warning definition/unused
canonical
```

### 6.2 Inlines

1. **Text.** Its characters, with the escapes of §6.3 and the character references of §6.4.
2. **Breaks.** A soft break is a line ending; a hard break is `\` and a line ending.
3. **Emphasis, strong, strikethrough, highlight and insertion.** `*`, `**`, `~~`, `==` or `++` on each side of the
   children. An emphasis or strong that does not read back so is written with `_` or `__`. A construct that does not
   read back so either is written with the character references of §6.4 rule 5, an emphasis or strong with `*` or `**`
   where that reads back, otherwise with `_` or `__`. An outer construct chooses its delimiter before the constructs
   inside it, and a construct before the ones that follow it.
4. **Code span.** The fewest backticks such that the content holds no run of that length, around the content. One
   space stands inside each side when the content begins or ends with a backtick, or begins and ends with a space and
   holds a character other than a space.
5. **Autolink spelling.** A link with no title and no `reference`, whose children are one text equal to its URL, or to
   its URL without a leading `http://` where that text begins with `www.`, or without a leading `mailto:` where that
   text is an e-mail address, is written as that text, bare, where it and a delimiter of rule 3 directly before it read
   back (GFM §6.9) and it would without the rules of §4.2 for extended autolinks, so that a link beside `==` or `++`
   keeps its target in other readers; otherwise as `<`, that text and `>`, where that reads back as the same link with
   the same children (CommonMark §6.5); otherwise as rule 6 says. Links and the constructs of rule 3 choose in one
   order, that of rule 3; a link chooses only whether it stands bare. A choice stands when the later ones can still be
   written so that all of it reads back, the constructs of rule 3 also with character references.
6. **Link and image.** With a `reference` whose first matching definition gives the same URL and title, the
   reference form it names (§3.4); otherwise `[`, the children, `](`, the destination, a space and the title if it has
   one, and `)`. An image adds `!` before and writes its `alt` as the children.
7. **Destination.** Bare when it is not empty, does not begin with `<`, holds no space, tab or control character,
   and its parentheses are balanced and nest at most 32 deep (§1.1); otherwise between `<` and `>`, with `<` and `>`
   escaped. In both forms, each `\` that the written text follows with an ASCII punctuation character is written `\\`,
   and each `&` that begins a character reference is written `&amp;`.
8. **Title.** Between `"` and `"`, with `"` escaped, and with `\` and `&` written as in a destination.
9. **HTML inline.** Its value unchanged.

```markanto-example
writing.emphasis
_one_ and __two__
.
document
  paragraph
    emphasis
      text "one"
    text " and "
    strong
      text "two"
.
written:
*one* and **two**
```

```markanto-example
writing.nested-emphasis
*_word_*
.
document
  paragraph
    emphasis
      emphasis
        text "word"
.
canonical
```

```markanto-example
writing.autolinks
<https://example.com> and www.example.com
.
document
  paragraph
    link url="https://example.com"
      text "https://example.com"
    text " and "
    link url="http://www.example.com"
      text "www.example.com"
.
written:
https://example.com and www.example.com
```

```markanto-example
writing.autolink-angle
<https://example.com/a.>
.
document
  paragraph
    link url="https://example.com/a."
      text "https://example.com/a."
.
canonical
```

```markanto-example
writing.autolink-order
<https://a.de><a@b.de>
.
document
  paragraph
    link url="https://a.de"
      text "https://a.de"
    link url="mailto:a@b.de"
      text "a@b.de"
.
written:
https://a.de<a@b.de>
```

```markanto-example
writing.autolink-insertion
++<a@b.de>++
.
document
  paragraph
    insert
      link url="mailto:a@b.de"
        text "a@b.de"
.
canonical
```

```markanto-example
writing.link
[a](<my file.pdf> 'The "best" one')
.
document
  paragraph
    link url="my file.pdf" title="The \"best\" one"
      text "a"
.
written:
[a](<my file.pdf> "The \"best\" one")
```

```markanto-example
writing.empty-destination
[a]()
.
document
  paragraph
    link url=""
      text "a"
.
written:
[a](<>)
```

```markanto-example
writing.empty-destination-definition
[a]: <>

[a]
.
document
  definition label="a" url=""
  paragraph
    link url="" reference={"kind":"shortcut","label":"a"}
      text "a"
.
canonical
```

```markanto-example
writing.destination-escapes
[x](a&amp;amp;b) [y](<\<a\>>) [aa](aa)
.
document
  paragraph
    link url="a&amp;b"
      text "x"
    text " "
    link url="<a>"
      text "y"
    text " "
    link url="aa"
      text "aa"
.
canonical
```

```markanto-example
writing.destination-nesting
[a](<((((((((((((((((((((((((((((((((()))))))))))))))))))))))))))))))))>)
.
document
  paragraph
    link url="((((((((((((((((((((((((((((((((()))))))))))))))))))))))))))))))))"
      text "a"
.
canonical
```

```markanto-example
writing.code-span
`` a`b `` and `` `c` ``
.
document
  paragraph
    codeSpan "a`b"
    text " and "
    codeSpan "`c`"
.
written:
``a`b`` and `` `c` ``
```

### 6.3 Escapes

A character in text is escaped with a backslash where its neighbours in the written text could make it begin, end or
belong to a construct, and nowhere else; the `@` of a word are decided together (§4.7). "At a line start" means first on
a line of a paragraph or of a heading written in setext, after the prefixes of its containers. The box of a task item
(§6.1 rule 8.5) and the `-- ` of an attribution (§3.6) belong to their line, and "the first" of such a line is its first
character of text.

A delimiter run **has a partner** when one of these holds in the inline content of its block, written with the escapes
that this table gives a line start and without its others:

1. it can open, and a run of the same character that can close follows it;
2. it can close, and a run of the same character that can open precedes it.

A `==` or `++` run has only partners that it can pair with (§4.2). A run in the children of a link written with
brackets, in the `alt` of an image or in the label of a footnote reference has only partners there, and a run outside
has none there.

A run of a character in text that stands directly beside a delimiter of §6.2 rule 3, a superscript, a subscript or a
code span whose outermost character is the same would be one run with it. Each character of such a run is escaped, and
the run is no partner of another.

| Character | Escaped where | Example |
| --- | --- | --- |
| `\` | it is followed by an ASCII punctuation character or a line ending | `writing.backslash`, `writing.backslash-line-end` |
| `*`, `_` | each character of a delimiter run that has a partner (CommonMark §6.2, with §4.5) | `writing.escapes` |
| `~` | each character of a run of 2 that has a partner; a single `~` that §4.3 would read as a marker, or that stands between two characters each of which is a letter or an ASCII digit | `strikethrough.text-tildes` |
| `*`, `_`, `~`, `=`, `+`, `^`, `` ` `` | each character of a run directly beside a construct that begins or ends with the same character, as above | `writing.beside-delimiter` |
| `^` | a single `^` that §4.3 would read as a marker; first in an image's `alt` | `writing.caret`, `writing.caret-in-alt` |
| `=`, `+` | each character of a run of 2 that has a partner (§4.2) | `insertion.not-flanking`, `writing.equals-and-plus` |
| `$` | where §4.4 says | `inline-math.prices` |
| `` ` `` | each backtick of a run when a run of the same length follows in the same inline content | `writing.escapes` |
| `[` | where a `]` that balances it is followed by `(` or `[`, escaped or not; where its bracket text begins with `^`, or holds no other pair of brackets and matches a definition's label once both are without their backslash escapes; where it begins a task-list marker or an alert marker (§3.8); at a line start, where it would begin a definition (§3.4); directly before a superscript; in a link's children, an image's `alt` or a footnote reference's label, always | `writing.no-escapes`, `writing.label-escapes` |
| `]` | in a link's children or an image's `alt` | `writing.bracket-in-link`, `writing.bracket-in-alt` |
| `(`, `[` | directly after a shortcut reference, of a link or of an image, or a footnote reference | `writing.after-reference` |
| `:` | directly after a shortcut reference of a link that begins a paragraph or a heading written in setext; directly after a footnote reference at a line start | `writing.after-reference` |
| `!` | before a `[` that begins a link | `writing.before-link` |
| `<` | before an ASCII letter, `/`, `!` or `?`; where it begins an autolink (CommonMark §6.5) in the text with its other escapes | `writing.tag`, `writing.other-tags`, `writing.no-autolink` |
| `&` | where it begins a character reference (CommonMark §2.5) | `writing.escapes` |
| `:` | after `http`, `https` or `ftp` in any mix of upper and lower case, where the text would read as an extended autolink (GFM §6.9); at a line start before `::`; at a line start before a space, a tab or the end of the line, where §3.5 would read a definition marker | `writing.escapes`, `writing.colon-fence` |
| `.` | the first `.` after `www`, where the text would read as an extended autolink | `writing.www` |
| `@` | each one in a word where §4.7 says so | `writing.addresses`, `writing.address-uncovered`, `writing.address-in-link` |
| `{` | where it begins an ID brace that §3.1 would read or warn about | `block-id.malformed` |
| `\|`, `:`, `-` | in a line that could be the delimiter row of a table whose header is the line before, its first `\|`, or its first character when it holds no `\|`; in a table cell, §6.1 protects every `\|` | `writing.delimiter-row` |
| `#` | at a line start, in a run of 1 to 6 followed by a space, a tab or the end of the line; in a heading written with `#`, the first of a run at the end after a space | `writing.escapes` |
| `>` | at a line start | `writing.quote-marker` |
| `-`, `+`, `*` | at a line start, before a space, a tab or the end of the line; the first of a line that could be a thematic break or a setext underline | `writing.bullets`, `writing.break-dashes`, `writing.underline-dashes` |
| `-` | the first of `-- ` that §3.6 would read as a credit | `attribution.not-last` |
| `=`, `_` | the first of a line that could be a setext underline, a thematic break or a lined fence | `writing.underline`, `writing.underscores` |
| `.`, `)` | after 1 to 9 digits at a line start, before a space, a tab or the end of the line | `writing.escapes` |
| `` ` ``, `~` | the first of a run of 3 or more at a line start | `writing.code-fence`, `writing.code-fence-backticks` |

```markanto-example
writing.delimiter-row
a|b
---\|---
.
document
  paragraph
    text "a|b"
    softBreak
    text "---|---"
.
canonical
```

```markanto-example
writing.no-escapes
2 * 3 * 4 und snake_case_name, [Anmerkung] und C# ist gut.
.
document
  paragraph
    text "2 * 3 * 4 und snake_case_name, [Anmerkung] und C# ist gut."
.
canonical
```

```markanto-example
writing.backslash
a\\.
.
document
  paragraph
    text "a\\."
.
canonical
```

```markanto-example
writing.backslash-line-end
a\\
b
.
document
  paragraph
    text "a\\"
    softBreak
    text "b"
.
canonical
```

```markanto-example
writing.caret
a \^b^
.
document
  paragraph
    text "a ^b^"
.
canonical
```

```markanto-example
writing.caret-in-alt
![\^a](u)
.
document
  imageBlock url="u"
    alt:
      text "^a"
.
canonical
```

```markanto-example
writing.equals-and-plus
\=\=a\=\= \+\+b\+\+
.
document
  paragraph
    text "==a== ++b++"
.
canonical
```

```markanto-example
writing.label-escapes
x \[a\~b]

[a~b]: /u
.
document
  paragraph
    text "x [a~b]"
  definition label="a~b" url="/u"
.
warning definition/unused
canonical
```

```markanto-example
writing.bracket-in-link
[\]](u)
.
document
  paragraph
    link url="u"
      text "]"
.
canonical
```

```markanto-example
writing.bracket-in-alt
![\]](u)
.
document
  imageBlock url="u"
    alt:
      text "]"
.
canonical
```

```markanto-example
writing.before-link
\![a](u)
.
document
  paragraph
    text "!"
    link url="u"
      text "a"
.
canonical
```

```markanto-example
writing.after-reference
[a]\: b [a]\(c) [a]\[d]

[a]: /u
.
document
  paragraph
    link url="/u" reference={"kind":"shortcut","label":"a"}
      text "a"
    text ": b "
    link url="/u" reference={"kind":"shortcut","label":"a"}
      text "a"
    text "(c) "
    link url="/u" reference={"kind":"shortcut","label":"a"}
      text "a"
    text "[d]"
  definition label="a" url="/u"
.
canonical
```

```markanto-example
writing.after-image-reference
![a]\(b)

[a]: /u
.
document
  paragraph
    image url="/u" reference={"kind":"shortcut","label":"a"}
      alt:
        text "a"
    text "(b)"
  definition label="a" url="/u"
.
canonical
```

```markanto-example
writing.beside-delimiter
**\* a** ~~\~b~~ \^^c^ \``d`
.
document
  paragraph
    strong
      text "* a"
    text " "
    strikethrough
      text "~b"
    text " ^"
    superscript "c"
    text " `"
    codeSpan "d"
.
canonical
```

```markanto-example
writing.link-partners
*[a*](/u) and _[^b_]

[^b_]: c
.
document
  paragraph
    text "*"
    link url="/u"
      text "a*"
    text " and _"
    footnoteReference label="b_"
  footnoteDefinition label="b_"
    paragraph
      text "c"
.
canonical
```

```markanto-example
writing.footnote-label-bracket
[^\[]

[^[]: a
.
document
  paragraph
    footnoteReference label="["
  footnoteDefinition label="["
    paragraph
      text "a"
.
canonical
```

```markanto-example
writing.heading-hashes
## a \##
.
document
  heading level=2
    text "a ##"
.
canonical
```

```markanto-example
writing.colon-fence
\:::
.
document
  paragraph
    text ":::"
.
canonical
```

```markanto-example
writing.quote-marker
\> a
.
document
  paragraph
    text "> a"
.
canonical
```

```markanto-example
writing.bullets
\- a
\+ b
\* c
.
document
  paragraph
    text "- a"
    softBreak
    text "+ b"
    softBreak
    text "* c"
.
canonical
```

```markanto-example
writing.break-dashes
\---
.
document
  paragraph
    text "---"
.
canonical
```

```markanto-example
writing.underline-dashes
a | b
\--
.
document
  paragraph
    text "a | b"
    softBreak
    text "--"
.
canonical
```

```markanto-example
writing.underline
a
\=
.
document
  paragraph
    text "a"
    softBreak
    text "="
.
canonical
```

```markanto-example
writing.underscores
\___
.
document
  paragraph
    text "___"
.
canonical
```

```markanto-example
writing.code-fence
\~~~
.
document
  paragraph
    text "~~~"
.
canonical
```

```markanto-example
writing.code-fence-backticks
\```
.
document
  paragraph
    text "```"
.
canonical
```

```markanto-example
writing.bracket-superscript
\[^b^
.
document
  paragraph
    text "["
    superscript "b"
.
canonical
```

```markanto-example
writing.no-definition
\[`a]: /u`
.
document
  paragraph
    text "["
    codeSpan "a]: /u"
.
canonical
```

```markanto-example
writing.no-autolink
\<1@localhost>
.
document
  paragraph
    text "<1@localhost>"
.
canonical
```

```markanto-example
writing.tag
x \<a>
.
document
  paragraph
    text "x <a>"
.
canonical
```

```markanto-example
writing.other-tags
a \</b> \<!-- c --> \<?d?>
.
document
  paragraph
    text "a </b> <!-- c --> <?d?>"
.
canonical
```

```markanto-example
writing.www
www\.a.example
.
document
  paragraph
    text "www.a.example"
.
canonical
```

```markanto-example
writing.addresses
a\@b.c\@d.e x@y
.
document
  paragraph
    text "a@b.c@d.e x@y"
.
canonical
```

```markanto-example
writing.address-uncovered
x\@y.mailto:\@b.de
.
document
  paragraph
    text "x@y.mailto:@b.de"
.
canonical
```

```markanto-example
writing.address-in-link
[a@b.de](u)
.
document
  paragraph
    link url="u"
      text "a@b.de"
.
canonical
```

```markanto-example
writing.run-cut
\*\*\*a
\*\*\*
.
document
  paragraph
    text "***a"
    softBreak
    text "***"
.
canonical
```

```markanto-example
writing.escapes
\# Kein Titel
1986\. war gut, \*a\* und \`x\` und a \&amp; b und https\://example.com
## Ende \#
.
document
  paragraph
    text "# Kein Titel"
    softBreak
    text "1986. war gut, *a* und `x` und a &amp; b und https://example.com"
  heading level=2
    text "Ende #"
.
written:
\# Kein Titel
1986\. war gut, \*a\* und \`x` und a \&amp; b und https\://example.com

## Ende \#
```

### 6.4 Character references

1. A space or tab at the start of a line of text, or at its end before a line ending, is written `&#x20;` or `&#x9;`.
2. A U+FEFF at the start of the text is written `&#xFEFF;` (§2.3).
3. A U+000A or U+000D in a `text`, a `url`, a `title`, an `info`, a container `title` or an attribute value of a
   metadata span is written `&#xA;` or `&#xD;`.
4. A space or tab at the start or the end of an `info` or of a container `title` is written `&#x20;` or `&#x9;`.
5. A delimiter of §6.2 rule 3 reads back when it opens or closes its construct. Each one that does not is treated by
   itself, and only a character of a `text` is written as a reference:
   1. A Unicode whitespace character directly inside the delimiter is written as a character reference.
   2. Where the delimiter still does not read back, so is the character directly outside it.

   The opening delimiter takes the fewest of these steps with which the construct can read back, and then the closing
   one. Such a reference may stand directly inside another delimiter, which is then treated again.
6. When a construct still does not read back, the writer reports `writing/differs` (§7.2).
7. A character reference that this section writes is `&#x`, the character's code point in uppercase hexadecimal
   digits, and `;`.

````markanto-example
writing.info-edge-space
```&#32;math
x
```
.
document
  codeBlock info=" math" "x\n"
.
written:
```&#x20;math
x
```
````

```markanto-example
writing.line-feed-reference
r&#10;s
.
document
  paragraph
    text "r\ns"
.
written:
r&#xA;s
```

```markanto-example
writing.delimiter-space
*&#32;x&#32;*
.
document
  paragraph
    emphasis
      text " x "
.
written:
*&#x20;x&#x20;*
```

```markanto-example
writing.delimiter-outside
==ganz neu==&#x65;n
.
document
  paragraph
    mark
      text "ganz neu"
    text "en"
.
canonical
```

```markanto-example
writing.delimiter-punctuation
**&#34;Ja&#34;**&#115;agt, ~~&#110;ein.~~&#115;agt
.
document
  paragraph
    strong
      text "\"Ja\""
    text "sagt, "
    strikethrough
      text "nein."
    text "sagt"
.
written:
**"Ja"**&#x73;agt, ~~nein.~~&#x73;agt
```

```markanto-example
writing.delimiter-both-sides
&#x61;++b c++&#x64;
.
document
  paragraph
    text "a"
    insert
      text "b c"
    text "d"
.
canonical
```

```markanto-example
writing.delimiter-link
==a b==<https://a.de>
.
document
  paragraph
    mark
      text "a b"
    link url="https://a.de"
      text "https://a.de"
.
canonical
```

```markanto-example
writing.edge-space
a&#32;
b
.
document
  paragraph
    text "a "
    softBreak
    text "b"
.
written:
a&#x20;
b
```

## 7. Data model

### 7.1 The tree

The tree of shared syntax holds the nodes and attributes that the reference reader's XML writer emits for the
baseline's reading (§1.1), with these differences: a link or image keeps its `reference`; link reference and footnote
definitions stay in their place; the own constructs of chapters 3 to 5 add nodes; the ordered list delimiter and the
footnote order are not kept; empty texts are removed and adjacent texts are merged (§1.5); a URL is kept as written
after decoding, without percent-encoding; a footnote reference keeps its `label` (§3.4). Everything else
is spelling, which chapter 6 decides.

Each node has a name and fields. The tables list the fields in the order the examples write them (§1.4). A field
marked `?` may be absent. An absent `title` and an empty one are the same value.

**Blocks.**

| Node | Fields |
| --- | --- |
| `document` | `children` (blocks) |
| `paragraph` | `id?`, `children` (inlines) |
| `heading` | `level` (1 to 6), `id?`, `children` (inlines) |
| `thematicBreak` | `id?` |
| `blockQuote` | `id?`, `attribution?` (inlines), `children` (blocks) |
| `list` | `ordered`, `start?` (ordered only), `tight`, `id?`, `children` (`listItem`) |
| `listItem` | `checked?`, `children` (blocks) |
| `codeBlock` | `info?`, `id?`, `value` |
| `htmlBlock` | `value` |
| `definition` | `label`, `url`, `title?` |
| `table` | `align` (`"none"`, `"left"`, `"center"` or `"right"` per column), `id?`, `head` (`tableRow`), `body` (`tableRow`) |
| `tableRow` | `children` (`tableCell`) |
| `tableCell` | `children` (inlines) |
| `footnoteDefinition` | `label`, `id?`, `children` (blocks) |
| `container` | `form` (`"fenced"`, `"lined"` or `"alert"`), `containerType?`, `title?`, `attrs?`, `id?`, `children` (blocks) |
| `definitionList` | `id?`, `children` (`definitionItem`) |
| `definitionItem` | `tight`, `id?`, `term` (inlines), `children` (`definitionDetails`) |
| `definitionDetails` | `children` (blocks) |
| `mathBlock` | `info?`, `id?`, `value` |
| `imageBlock` | `url`, `title?`, `reference?`, `attrs?`, `id?`, `alt` (inlines), `caption?` (inlines) |
| `videoBlock`, `audioBlock`, `embedBlock`, `downloadBlock` | `url`, `title?`, `reference?`, `attrs?`, `id?`, `label` (inlines), `caption?` (inlines) |

**Inlines.**

| Node | Fields |
| --- | --- |
| `text` | `value` |
| `softBreak`, `hardBreak` | — |
| `codeSpan` | `value` |
| `emphasis`, `strong`, `strikethrough`, `mark`, `insert` | `children` (inlines) |
| `superscript`, `subscript`, `inlineMath` | `value` |
| `link` | `url`, `title?`, `reference?`, `children` (inlines) |
| `image` | `url`, `title?`, `reference?`, `alt` (inlines) |
| `htmlInline` | `value` |
| `footnoteReference` | `label` |
| `metadataSpan` | `kind?`, `attrs?`, `children` (inlines) |

A `reference` is `{"kind": …, "label": …}`: its kind is `"full"`, `"collapsed"` or `"shortcut"`, its label as
written. `attrs` maps names to values in their order. An `id` is an identifier (§3.1).

### 7.2 Conditions

A validator checks a tree against these conditions and names each one it breaks. A node that breaks condition 1 need
not be checked against the others, nor another node against it. Every tree the reader gives meets them all.

A writer must read its writing back in normal mode and compare the tree it reads with the tree it wrote, without
ranges. When they differ, it reports `writing/differs` and gives no writing. The report names the first block, in
document order, whose tree differs and none of whose child blocks differs: by its path of child indexes from the
document, and by its range when the tree it wrote has ranges.

Some trees that the reader gives have no canonical writing that reads back. Among them are:

- a fenced container whose last child is an `htmlBlock` of the start conditions 1 to 5 of CommonMark §4.6 that no line
  of it ends: the closer would be a line of it;
- an item of a tight list, or a definition details of a tight definition item, with a child that, without a blank line
  before it, continues or underlines the paragraph before it;
- a list for which §6.1 rule 8.1 leaves no bullet;
- a list or a definition list whose last item is empty, or one to which both parts of §6.1 rule 6 apply, when 1 column
  is not enough;
- a shortcut reference or a footnote reference directly before a link written with `[`, when the two would read as one
  reference or the first as text;
- a construct for which §6.4 rule 5 finds no spelling.

A tree that is read from no source can also hold constructs that no writing separates, such as two `mark`s side by
side.

The conditions are:

1. Each field holds what §7.1 names: blocks where blocks stand, inlines where inlines stand.
2. A `paragraph`, a `list`, a `definitionList`, a `text`, a `codeSpan`, a `superscript`, a `subscript`, an
   `inlineMath`, an `emphasis`, a `strong`, a `strikethrough`, a `mark`, an `insert`, a `definitionItem` term and the
   `children` of a `definitionItem` are not empty.
3. No two `text` nodes stand next to each other.
4. A non-empty `codeBlock` or `mathBlock` value ends with a line ending.
5. Every row of a table has as many cells as `align` has entries.
6. An ordered `list` has a `start`, which lies in 0 to 999,999,999.
7. A `footnoteReference` names a `footnoteDefinition` of the document by its matching key (§3.4). The `reference` of a
   node names a `definition` of the document in the same way, and the node has the `url` and the `title` of the one that
   binds (§3.4).
8. A `blockQuote` has an `attribution` only when it has children.
9. A `containerType` holds only TYPE characters (§3.2). A `lined` container is a child of the `document`, and its
   `containerType` begins with a letter. An `alert` container has one of the types of §3.8 and no `attrs`.
10. A `metadataSpan` has a `kind` or `attrs`, and its `attrs` are well-formed (§5.2). A `metadataSpan` whose kind is
    `video`, `audio` or `embed` does not occur; one whose kind is `download` holds exactly one `link`.
11. An `htmlBlock` value reads as one HTML block (CommonMark §4.6) that has this value, and an `htmlInline` value as one
    raw HTML tag, comment, processing instruction, declaration or CDATA section (CommonMark §6.6) that has it.

### 7.3 Positions and warnings

A reading gives the tree and, beside it, a range for every node and a list of warnings. Neither is part of the tree,
and two trees are equal without them.

A **range** is a start position and an end position (§2.2). The start is the node's first character in the source;
the end is the position after its last. The first character of a block other than a table cell is the first of its
first line after the container prefixes and the spaces and tabs that indent it, also for an `htmlBlock`, whose value
keeps them; for an indented code block, it is the first after the indentation that makes it one (CommonMark §4.4);
for the paragraph of a task item (§1.1, item 3), it is the first character that remains of the paragraph after the
marker.

A block other than a table cell ends at the end of the last line it holds, before that line's line ending. A block
holds a line when a character of the line other than a space or a tab belongs to it, such as its text, a list marker,
a fence, the `>` of a block quote, the closing sequence of an ATX heading or the underline of a setext heading. A code
block, a `mathBlock` written as one and an `htmlBlock` also hold each line of their value. A block that takes its `id` from a block-ID line (§3.1)
also holds that line. So the spaces and tabs at the end of a held line belong
to the block, and blank lines after its last held line belong to none. The document starts at line 1, column 1, and
ends where its last block ends.

A node with merged texts (§7.1) spans all of them. The `text` that a footnote
reference without a definition becomes (§3.4), and each node that postprocessing makes of that text, spans the whole
reference, from its `[` or `![` to its `]`.

A table cell spans the source from the `|` before it to the `|` after it, with its spaces and without the two. Where a
row has no outer `|`, its first cell starts with the row, and its last ends with the line.

A node without a character of its own has an **empty range**, whose start and end are the same position:

1. A document that holds no block has the position line 1, column 1.
2. A table cell that the reader adds to a short row, and a last cell without a closing `|` that holds only
   whitespace, have the position at the end of that row's line, before its line ending if it has one.
3. A table cell with no character between its two `|` has the position after the first of them. A cell between two
   `|` that holds only whitespace spans it. Whitespace here is a space, a tab, U+000B or U+000C.

A **warning** has a code and a range. The range covers the part of the source the table names. The list of warnings is in
the order in which their ranges start. The order of two that start at the same place is open.

| Code | Section | Range |
| --- | --- | --- |
| `encoding/ill-formed` | §2.1 | the run of U+FFFD |
| `block-id/malformed` | §3.1 | the ID brace |
| `block-id/unattached` | §3.1 | the ID brace of the block-ID line |
| `block-id/extra` | §3.1 | the ID brace that does not give its block an `id` |
| `block-id/extra` | §3.6 | the ID brace of the credit paragraph |
| `block-id/duplicate` | §3.1 | the later ID brace; of a brace group, its `#` field |
| `container/attributes` | §3.2 | the brace group |
| `container/unclosed` | §3.2, §3.3 | the colon fence of the opener, from its first `:`; for a lined container, its header line from its first character other than a space or a tab, and its fence |
| `definition/unused`, `definition/duplicate`, `footnote/unused`, `footnote/duplicate` | §3.4 | the definition's label, from `[` to `]` |
| `footnote/undefined` | §3.4 | the reference, from `[` or `![` to `]` |
| `table/extra-cells` | §3.9 | the dropped cells, from the first to the last |
| `code/unclosed` | §3.10 | the opening code fence, without its info string |
| `html/unclosed` | §3.10 | the first line of the block, from its `<` |
| `metadata/unpaired` | §5.2 | the tag |
| `metadata/attributes`, `resource/content` | §5.2, §5.3 | the opener's tag |
| `canonical/differs` | §1.2 | the first line of the source that differs from the same line of the canonical writing, without its line ending |
| `writing/differs` | §7.2 | the block the report names |

For `canonical/differs`, lines are compared as bytes, each with its line ending; a reader that takes UTF-16 code units
(§2.1) compares code units with the writing encoded as UTF-16. A byte order mark belongs to the first line. A line of the source that the writing lacks differs. When every line of the source equals the same line of
the writing and the writing has more lines, the range is the empty range at the end of the source.
