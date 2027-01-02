# Changelog

## Unreleased

- `parse` no longer walks the tree in search of e-mail addresses when the source has neither an `@` nor an `&`.

## 0.6.1 — 2027-01-02

The package reads, writes and validates as 0.6.0 does; no code of it has changed. It follows Markanto 0.6.1, which is
the same language with 78 more examples
([changes from 0.6.0](https://github.com/markantolang/spec/blob/v0.6.1/spec.md#changes-from-060)).

- The tests run all 393 examples of the specification, and check that the specification itself reads without a warning.

## 0.6.0 — 2027-01-01

Markanto is now CommonMark 0.31.2 with GitHub's extensions, and its own constructs beside them. The reader is new, a
port of commonmark.js, and so are the canonical writer, the validator and the commands. The language is Markanto 0.6.0
([changes from 0.3.2](https://github.com/markantolang/spec/blob/v0.6.0/spec.md#changes-from-032)).

### What it brings

- **Every text reads as a tree.** `parse` has no `invalid` any more. What is likely a mistake is a warning with a code
  and a range.
- **Your Markdown reads as you know it:** reference links, setext headings, indented code, HTML, nested block quotes,
  loose and tight lists, and links from bare `www.` and e-mail addresses.
- **New constructs:** `$x$` and `$$x$$` for formulas, GitHub's alerts (`> [!NOTE]`), an id at the end of a paragraph,
  attributes on containers, and definition lists with their term first.
- **`format` says what is wrong with a tree.** For a tree that you built or changed, `problems` lists what is
  wrong, each with the path to the place. `differs` names the block whose canonical text would not read back.
- **An e-mail address can stand as text:** `a\@b.de`. `format` writes the backslash where the address would become a
  link.
- **`definitions(document)`** finds the definition that a label binds to: `definitions(document).link('a')`, or
  `.footnote('a')` for a footnote.
- **Likely mistakes warn:**
  - `table/extra-cells`: text in a table row that has no column, often after a `|` in code. `markanto format` leaves a
    file with such cells as it is.
  - `code/unclosed` and `html/unclosed`: a code block without its closing fence, and a block of HTML without
    its end, such as a comment without `-->`.
  - `footnote/undefined`: `[^1]` without its definition.
  - `block-id/duplicate`: an id that already stands earlier in the source.
- **`nodeFields`** names the fields of each node type that hold nodes, for a walk over the tree. **`urlFields`** names
  those that hold a destination.
- **`annotations.forUrl(node)`** gives the range of a destination in the source, and **`annotations.forAttribute(node,
  name)`** that of an attribute's value. So a program can change one of them and leave the rest of the source as it is.
- **`parse(source, { strict: true })` gives `canonical`,** the canonical text of the source, as `format` gives it.
- **The type of a metadata span's `kind` is `'download'`,** the only one in a tree. A span of another kind is a block,
  such as `videoBlock`.
- **`markanto check` and `markanto format` take several files,** and leave their front matter as it is.
  `markanto format --check` says where a file would change, and `-` reads standard input.

### Breaking

- **The tree** has the names of CommonMark and GFM ([`src/ast.ts`](src/ast.ts)):

  | 0.5 | 0.6 |
  | --- | --- |
  | `horizontalRule` | `thematicBreak` |
  | `quoteRegion` with levels | `blockQuote`, nested |
  | `em`, `deletion`, `sup`, `sub` | `emphasis`, `strikethrough`, `superscript`, `subscript` |
  | `inlineImage` | `image` |
  | `autolink` | `link` |
  | `commentBlock` | `htmlBlock` |
  | `href`, `src` | `url` |
  | a footnote's `identifier` | `label` |
  | a list's `kind` and `items` | `ordered`, `tight` and `children` |
  | a list of the kind `definition` | `definitionList` with `definitionItem` and `definitionDetails` |
  | a list item's `task` | `checked` |
  | a table's `alignments`, a row's `cells` | `align`, `children` |
  | a code block's `lang` | `info`, the whole info string |
  | the `value` of a code or math block | ends with its line feed, unless it is empty |
  | `obsolete`, the grid | none |

  Footnote definitions stand in the tree at their place, not in `document.footnotes`, and so do link reference
  definitions (`definition`).
- **The package exports** `parse`, `format`, `validate`, `definitions`, `nodeFields`, `urlFields`, `DEFAULT_MAX_FRAMES`
  and the types. Gone are `adoptDocument`, `checkCanonical`, `semanticDocumentEquals`, `parseBlocks`, the scanner and
  transport helpers and the entry point `@markantolang/parser/commonmark`: `parse` reads CommonMark itself. In place of
  `checkCanonical`, use `parse(source, { strict: true })` and look for `canonical/differs` or `writing/differs`, or
  compare the source with `canonical`.
- **`parse` has no `errorRecovery` and no `readBack`.** In strict mode a source that is not canonical has a warning; it
  still reads.
- **The `offset` of a position** counts a byte order mark at the start of a source string: it is the index in the string
  that you pass.
- **`validate` and `format` report `problems`,** no `diagnostics`. `validate` has no option `identity`, and a link to
  an unknown `#id` is no finding any more: the anchor of a heading may come from the program that renders the page.
- **The limits** are `maxNodes`, `maxFrames` and `maxSourceBytes`. The limits of the grid and of prefixes are gone. All
  tables of a source together may lack 100,000 cells in their short rows, or as many as the source has
  UTF-16 code units.
- **The command `adopt` is gone.** `markanto check` exits with 1 for every warning.
- **`markanto format` rewrites a stored document once** where the canonical form is another now. Blocks nested in an
  ordered item, for one, are indented by the width of its marker.

### Before you format documents written for 0.5

These old forms read as something else, most of them without a warning. Look for them before you format:

- `: term` with its definition indented below: the term stands without a marker now, and `: ` stands before each of its
  definitions on the next lines.
- `-- Name` below a quote: it goes into the quote, as its last paragraph `> -- Name`, after a line `>`.
- `::: grid`: it reads as a container of the type `grid`.
- `--text--`: it is text. Use `~~text~~`.
- `<i>` and `<b>`: they are HTML. Use `*` and `**`. Other tags such as `<div>` are HTML too, and Markdown in the lines
  of an HTML block is not read.
- Images on lines directly below each other, also each in an `<m …>` of its own: they are one paragraph. Put a blank
  line between them, and each is a block of its own again.
- Text directly below a paragraph in a list or a block quote: it goes on with that paragraph. Put a blank line before
  it.
- A line indented by four spaces or more after a blank line, outside a list: it is code.
- Two dollar signs in one paragraph, as in `Costs $5 or 6$`: what stands between them can be a formula. Write `\$`.
- `> -- Name` as the last paragraph of a quote, below what it quotes: it is the attribution of the quote.
- `Text {#a}`: the braces at the end give the paragraph an `id`. So do braces at the end of a container's title.
- `[a]: /url` at the start of a paragraph: it is a link reference definition, and `[a]` in the text a link to it.
- `www.example.com` and `a@b.de`: they are links. Write `www\.example.com` and `a\@b.de` for text.

## 0.5.1 — 2026-12-03

Parsing and formatting ordinary prose take less work. The reader indexes line and column positions on demand,
and both the reader and the writer copy runs of ordinary text directly.

`markanto format` reads a file once when it is already canonical: the tree is the reading of those bytes, so writing
them again needs no second reading.

Attributes are the author's strings: `validate` and `markanto format` no longer warn about an unresolved anchor for a
metadata span whose attributes spell a link, such as `<m data-type=link data-href=#x>`, and `adoptDocument` no longer
treats `<m data-id=x>` as a block ID that is taken.

`validate` and `format` take a tree as data, as JSON gives it: a class instance, or a record or array with a
prototype of its own, is invalid. Trees from `parse` and `JSON.parse`, and a `structuredClone` of such a tree, are
data; getters, non-enumerable fields and own iterators are outside the contract
([invariants](https://github.com/markantolang/markanto-js/blob/v0.5.1/docs/INVARIANTS.md#document)).

`importCommonMark` and the `markanto` commands no longer throw `RangeError` under Node on very wide inline content,
such as tens of thousands of code spans in one footnote, wrapper or paragraph.

The language is Markanto 0.3.2 ([changes from 0.3.1](https://github.com/markantolang/spec/blob/v0.3.2/spec.md#changes-from-031)):
two examples are corrected, and no document reads, validates or formats differently.

## 0.5.0 — 2026-12-03

`validate` and `format` now read back what they write: a source `format` returns parses to the tree it was given, in
normal and strict mode, with the same bytes. That makes a canonical Markdown twin of a document safe to publish. The
language is Markanto 0.3.1 ([changes from 0.3.0](https://github.com/markantolang/spec/blob/v0.3.1/spec.md#changes-from-030)).

### Breaking

- **Language 0.3.1.** `parse` reads the cases 0.3.0 left open as 0.3.1 decides them:
  - A quote line of only spaces or tabs is an empty quote line: it may not open a deeper level (`> c`, `> >  `,
    `> > > y` is an error), and where an empty quote line may stand it reads as one (`> a`, `> > b`, `>  `,
    `> > > c` is valid now).
  - Two lists of one kind with only an outer empty quote line or only a footnote definition between them are an
    error that says where to put the line or the definition.
  - Link brackets are read in one pass from the left with a list of open brackets, as CommonMark's implementations
    do. Escapes, entities, code spans, inline math, bracketed autolinks and MIB wrappers are read whole first, and a
    wrapper's content is a sequence of its own: ``[a `]` b](u)`` and `[a <i>b] c</i> d](u)` are links (were text),
    ``[a `](u)` b`` is text holding a code span (was an error). A `]` not followed by `(` answers the last open
    bracket only: `[a [b] c](u)` is a link whose text is `a [b] c` (was text), and so is
    `NewRegistry[T any, P PStringer[T]]()`, with an empty destination; write `\]` before `(` to keep such text.
  - A table row is cut into cells before any inline syntax is read: a backslash pairs with the character after it,
    and every other `|` is a column delimiter. `` | `a|b` | `` and `| [a | b](u) |` have two cells (were one); write
    `\|` for a pipe in a cell. `\\|` stays a backslash and a delimiter. In a cell, a code span, inline math,
    autolink, superscript or subscript cannot hold a backslash directly before a pipe.
  - An opener of the same kind inside an open emphasis is an error also behind a delimiter that never closes:
    `<b>*<b>a</b></b>` and `<i>a --b *c</i>` are errors, as `<i>a *c</i>` was.
- **Canonical spellings changed** (0.3.1, items 5 to 8). The writer escapes only where the reader needs it (`[\^n]^`,
  not `\[\^n]^`), writes a literal backslash once unless escapable punctuation or a hard break follows (`\`, not
  `\\`), uses the shortest entity name (`&lt;`, `&nbsp;`, decimal where no name exists), and escapes every literal
  opener, also before inline code (`` \*`c` ``). Text that CommonMark would read as a link reference definition at
  the start of a paragraph or a footnote is written `[a\]: b`, and the reader hints at such a line. Normal mode
  reads every old spelling as the same tree; strict mode calls it `noncanonical`. Format stored canonical documents
  again before a strict check.
- **`validate` and `format` decide by reading back.** They write the tree, parse the written source and compare the
  two trees. A tree whose written source failed to parse or read back as another tree was accepted by 0.4.1 and is
  `invalid` now, with the rule that objects or with what the source reads back as. Examples: a strong emphasis that
  is the only child of an emphasis and begins with `_` (0.4.1 wrote a source that read back as an emphasis around
  plain text), a heading `a {#b {#c}` (0.4.1 wrote an invalid ID suffix). `checkCanonical` returns a canonical target only after the same reading.
- **`formatParsed` is removed.** It had become another name for `format`; call `format`.
- **A semantic tree is a tree.** A document that references one object twice, or contains a cycle, is `invalid` ("a
  node appears twice in the document"). Code that builds trees with a shared constant node must create each node anew.
- **Resource budgets are the parser's on every side.** `validate` and `format` allow 1,000 open structural frames by
  default (was 5,000) and count each quote level, as `parse` does. There is no default node limit any more (was
  100,000 for `validate` and `format`). Two new `ResourceBudget` fields bound expansion across the whole document, the
  same for `parse`, `validate` and `format`: `maxTotalMatrixSlots` (100,000 Grid matrix slots; an explicit
  `maxMatrixSlots` raises its default to at least that value) and `maxPrefixUnits` (2,000,000 units of list and
  quote prefixes on written lines). A small tree that would write a huge source, such as many Grids with wide spans,
  is `resource` instead of exhausting memory. `maxSourceBytes` stops the writer while it writes. The defaults are
  exported beside `DEFAULT_MAX_MATRIX_SLOTS`: `DEFAULT_TOTAL_MATRIX_SLOTS`, `DEFAULT_PREFIX_UNITS` and
  `DEFAULT_BLOCK_FRAMES`.
- **A refusal of the engine is `resource`.** A `RangeError` of the engine (a string or allocation it refuses) is
  `resource`; an assertion of the implementation is thrown, as in 0.4.1, and is still a `RangeError`.

### Added

- `parse(source, { readBack: true })` also writes the tree and reads it back, so an `ok` result is one `format`
  writes. Strict mode always does this.

### Fixed

- Strict parsing returns `ok` for deep inline nesting that normal parsing accepts; the writer had its own ceiling of
  5,000 inline frames.
- A tree `parse` returns `ok` under its default budget is never `resource` in `validate` or `format` under theirs: a
  dense 2 MiB document parsed `ok` and could not be formatted.
- A failed reading keeps the document's advisories and the `identity: 'required'` diagnostics.

### Performance

- **0.5.0 is slower than 0.4.1.** On real documents, the realistic corpus and a large synthetic one, `parse` takes
  1.6 to 2.2 times as long as in 0.4.1 under Bun and 1.1 to 1.3 times under Node. `format` reads back what it
  writes and takes 3.2 to 3.8 times as long under Bun and 2.3 to 2.5 times under Node; `readBack` costs about as
  much as `format`. Work stays linear in the input. 0.5.1 is a release for speed alone.

## 0.4.1 — 2026-12-01

### Performance

- `format` is about a quarter faster than in 0.4.0 (realistic corpus, Bun and Node). The writer asked the grammar at every character of a text; it now asks only where an inline construct can start, using the same set of characters as the reader. Every output is the same as in 0.4.0, byte for byte, and so is the charged work.

## 0.4.0 — 2026-11-30

### Security

Parsing untrusted Markanto in 0.3.0 could block the calling application's event loop or throw on deeply nested input.

- **Quadratic inline parsing.** Version 0.3.0 could repeatedly search the same text for the ends of link and image
  labels, footnote references, autolinks, code and math spans, metadata and emphasis wrappers, and destinations.
  Delimiter recovery and table row recognition could also repeat work. The parser now indexes inline boundaries
  once per text range and shares the answers with block and table recognition (§7.5, §10.4–§10.10, §11.2,
  §12.3, §13.2, §14.2).
- **Quadratic block parsing and source positions.** Even valid documents with lined containers could take
  quadratic time in 0.3.0. The parser now indexes fence candidates, classifies logical lines once per sequence,
  and finds the ends of containers, Grid cells and list items as it reads them. Diagnostic position lookups
  also reuse an index (§2.7.3, §2.7.7, §7.5, §9.12, §15.1).
- **Stack exhaustion.** Deep inline nesting could throw a JavaScript `RangeError` in 0.3.0. The reader now
  uses an explicit stack for nested labels and wrappers. A work budget remains in force and returns
  `resource` when exhausted (§7.5, §10.6).
- **Repeated searches during canonical formatting.** Version 0.3.0 could spend superlinear time deciding
  which inline text needed escaping. The formatter now shares the parser's boundary rules and has its own
  work budget (§7.2, §7.5, §10.8).

### Breaking

- **Node.js 24.18.0 or later is required** (`engines.node` `>=24.18.0`, was `>=18.20.0`). The tests now run from
  TypeScript source using Node's type stripping, which Node 18 and 20 lack. CI checks the exact minimum.
- The type declarations keep `.ts` in their relative imports (`export * from './ast.ts'`); a project that
  type-checks against the packed package passed with TypeScript 5.8.3, the version tested, under NodeNext and
  Bundler resolution. The JavaScript in `dist/` imports `.js` as before.
- **The CLI rejects malformed UTF-8** and reports the first bad byte's offset (§7.4). For example, the bytes
  `61 20 FF 0A` could be read as `"a �\n"` in 0.3.0. `markanto format` now rejects that file and leaves its bytes intact.
- **Labels and wrappers.** `[a ![bc] d](u)` now reads as text because a footnote reference requires the caret
  in `[^id]`. A soft break at either edge of a link label, image alt, or inline span is a syntax error, as in
  `"[\nb](u)"` or `"x <b>a\n</b>"` (§10.5.1, §10.7, §11.2). Wrapper closers now follow inline token boundaries
  throughout the enclosing text. A metadata wrapper cut off by an enclosing closer reports an unclosed wrapper
  (§4.7, §10.4).
- **Resource lines.** A block-only wrapper starts a block at the beginning of a logical line. This makes
  ``"p `a\n<m video>[b` c"`` invalid (§4.4, §10.7, §15.1). A malformed typed resource such as
  `<m video>😀]()</m>` is rejected because its primary must be a Markdown link (§4.4).
- A multiline image alt cannot make a block image. A paragraph line occupied only by an image is rejected,
  including `"![a\nb](u)"` and indented or entity-padded images such as `" ![]()"` and `&nbsp;![a](u)`.
  The check also rejects `" ![a](u)\\\n**"` and a download opening a paragraph line such as
  `" <m download>[a](u)</m> z"`. Caption rules apply after a primary with Unicode padding too. For example,
  `"\u3000![a](u)\\\n*c*\\"` reports a caption error (§4.4, §4.5, §7.7).
- An image followed by a hard break with no caption can continue the current paragraph. For example,
  `"p\n![a](u)\\\nx"` now gives one paragraph, previously two (§4.4, §4.5, §10.7).
- **Whitespace.** A paragraph line containing only Unicode whitespace is a syntax error. This includes a
  literal nonbreaking space in `"p\n\u00a0\nq"` and its entity spelling `"p\n&nbsp;\nq"`. Headings, cells and
  paragraphs strip decoded Unicode whitespace at their edges and beside breaks. For example, `"# \tx"`
  loses the tab, the body cell in `"| a |\n| - |\n| \u00a0 |"` is empty, and `"a&nbsp;\nb"` reads as `a`,
  a soft break and `b` (§7.4, §7.7).
- **Lined fences.** A baseline `___` ends the preceding paragraph even when the paragraph starts with
  indentation. For example, `"![a](u)\n <m lang=en>x\n___\n![b](v) z</m>"` reports an unclosed wrapper
  (§2.7.1, §15.1). Inside a lined container, a fence shorter than its opener and any prospective header above
  it stay in the paragraph. `"____\n\na\nBox title\n___\nb\n\n____"` now has one paragraph, previously two.
  With two short fence lines, as in `"____\n\na\n___\nb\n___\nc\n\n____"`, the inline grammar reports nested
  strong emphasis (§2.7.3, §10.6). A baseline `___` can expose forbidden nesting, as in
  `"> p\n>>  > q\n>> <\n>> ___\n>> * c*"` (§2.7.6, §3.16).
- A definition marker above `___` starts a definition list. For example, `": d\n___\nx\n___"` gives a list
  and an anonymous container, previously a container of type `:`. A bare `:` there now reports a missing
  space, as does `":\td"`. Bare, empty, out-of-range and incomplete task list markers keep their list
  diagnostics above a lined fence. `"\t-"` there reports `tab in list indentation`. A spelling such as
  `-x` still works as a TYPE (§2.7.1, §7.4, §9.3, §9.18.1).
- A leading tab keeps a possible header off the baseline. For example, `"\t# h\n___\n\nx\n___"` gives a
  paragraph and an anonymous container. A header such as `"#\th"` above `___` reports `ambiguous lined header`
  because its canonical spelling `# h` introduces a heading. The same check covers `"+\th"` and `"*\th"`
  (§2.7.1, §7.4).
- **List items.** A tab after a marker counts as whitespace. For example, `"- \t\n\n   ___"` reports
  `empty list item` on its first line. A line of spaces between siblings is blank, so `"- a\n \n- b"`
  is one list. A thematic break ends the list, so `"- a\n- --"` gives a list and a break. A blank line
  separates a list from its ID, so `"- a\n\n{#id}"` is invalid. If stripping padding exposes a task-shaped
  link at the start of an item, as in `- &nbsp;[x](u)`, the parser reports a task-marker error
  (§2.2, §5.1, §7.4, §7.7, §9.3, §9.9, §15.1).
- **Tables beside container and list boundaries.** A table row in a list item can begin with `<!--` or
  `~~~`. The next baseline fence closes its container, and the next Grid separator ends its cell
  (§2.7.3, §2.7.7, §12.3). In this example the first `___` after the table closes the container. The final
  `w` and `___` start a typed container with no closer.

  ````text
  ___

  - i

    h | i
    | - | - |
    <!-- | y
  ___
    z -->
  w
  ___
  ````

- In `":::\n- i\n\n  h | i\n  | - | - |\n  <!-- | y\n--\nz -->\n:::"` the same rule makes the body a
  two-cell Grid. Outside a container it can change the indentation of a following comment. In
  `"- q\n  h | i\n  - | -\n  ~~~ | x\n  <!--\n     y\n  z -->"` its value changes from `"\n   y\nz "`
  to `"\ny\nz "` (§2.4.1, §2.7.7, §9.8, §12.3).
- **Grid separators.** In a paragraph, only code spans that the inline reader actually opens can contain a separator line.
  Backticks in link or image titles or destinations, metadata attributes, autolinks, superscript, subscript
  and inline math leave the separator visible. For example, the `--` in
  ``":::\np [a](u \"`\")\n--\nq [b](v \"`\")\n:::"`` now makes a two-cell Grid (§2.7.7, §10.9).
- A Grid separator takes precedence over a whitespace-only quote attribution. In `":::\n> q\n--  \nx\n:::"`,
  the quote and `x` now occupy separate cells. To write an attribution with a literal space, use `-- &#32;`.
  A cell with only blank lines, as in `":::\n\n--\nx\n:::"`, reports `empty grid cell` (§2.7.7, §3.17).
- **Autolinks.** In `<http://\>` the closing angle bracket ends the autolink. Version 0.3.0 read it as a
  bare autolink surrounded by text (§13.2).
- Inline math stays on one line even inside an inline download label. For example,
  ``"x <m download>[$`b\nc`$](u)</m>"`` reports a soft break in inline math (§10.7, §14.2).

### Fixed

- **Metadata and multiline labels.** A kindless `<m>` body is ordinary inline content. For example,
  `x <m lang=en>a](u</m> y` now accepts `a](u` as literal span text. Inline downloads and wrapped images
  preserve internal line endings as soft breaks, as in `"x <m download>[a\nb](u)</m>"` and
  `"x <m lang=en>![a\nb](u)</m>"`. Inline code in those labels folds its line endings to spaces (§4.2,
  §10.5.1, §10.7, §10.9).
- **Image captions.** The primary must fill the line before the parser looks for a caption.
  `"![a](u) x\\\n*a* b"` now parses as a paragraph. Formatting `"![a](u)\\\n\\**"` keeps the escape that
  protects the literal stars from being read as a caption (§4.4, §4.5, §10.8).
- **Table cells.** Only complete atomic inline tokens can shield pipes. For example, `| [a|b](u "") |`
  above `| - |` now reads as one cell, while `"| [a | b](u \"t\x01\") |"` in a two-column table reads as
  two text cells. Formatting preserves a paragraph whose lines could form a table after escaping, as in
  `"a \\| b\n--|--"`, and preserves a tight nested list such as `"- \\|\n\n  - \\|"`. A pipe-led
  paragraph above an escaped separator retains its canonical spelling `"\\| a |\n\\| --- |"`
  (§9.14, §10.8, §12.3, §12.4).
- **Container headers and literal lines.** `" p\n___\n\nq\n___"` now parses as a paragraph and an anonymous
  lined container. After a lined container closes, later `___` lines inside a code fence remain code.
  An attached character after an ordered delimiter can belong to a container TYPE at any number of
  digits. For example, `1764460800.log` above `___` opens a typed lined container, as in 0.3.0. Outside a
  lined header, `9999999999.x` now reports the missing space after the delimiter (§2.4, §2.7.1–§2.7.6,
  §9.3.1, §15.1).
- **List literals and siblings.** `"- a\n- - -"` now parses as a list and a thematic break. A whitespace-only
  line in an item's code fence belongs to the code. The reader matches the closing fence after removing
  the item prefix. For example, the following container successfully parses with an empty code block in
  its item (§2.2, §2.4, §9.8, §9.9, §15.1).

  ````text
  ::::
  * c
    ```
      ```
  ::::
  ````

- A table row that looks like a literal opener can precede a container closer, a Grid separator or a
  nested list. For example, `":::\n| a | b |\n| - | - |\n~~~ | x\n:::"` now closes normally, and
  `"- i\n\n  h | i\n  | - | - |\n  ~~~ | x\n    - n"` keeps the nested list inside the item (§2.7.3,
  §2.7.7, §9.8, §12.3).
- **Grid code and text.** A real inline code span can contain a separator line, as in
  ``":::\na `code\n--\nmore` b\n--\nc\n:::"``, which now reads as two cells. Canonical formatting preserves
  a literal separator in ordinary fenced content, for example by escaping the indented `--` in
  `":::\na\n --\n.\n:::"` (§2.7.7, §10.8, §10.9).
- **Grid and container diagnostics.** A body reports the first block error it encounters. For example,
  `":::\n#\n--\na\n==\nb\n:::"` reports `empty heading` before the geometry check. A faulty cell also takes
  precedence over the matrix budget. With a one-slot budget, `":::\n\n--\nx\n:::"` reports an empty cell
  and `":::\na\n--\nb\n:::"` still reports `resource` (§2.7.7, §7.5).
- An ID in the first cell is a semantic error even when a later block in that cell also fails.
  `":::\n{#i}\n#\n--\na\n:::"` reports the misplaced ID first. Recovery gives the empty heading its own
  diagnostic and source. A suffix following a block in that cell reports `invalid block id suffix` (§5.3).
- Grid geometry recovery produces one error block from the opener through the closer, as in
  `":::\na\n--\nb\n==\nc\n:::"`. A container whose only possible closers belong to literals recovers
  through end of input, as in ``":::\n```\n:::\n```"``. When no later fence could close the container,
  only its opener is the error, as in `":::\na"` (§2.7.3, §2.7.7, §7.5).
- **Canonical escaping.** Formatting preserves emphasis and neighboring literal punctuation across node
  boundaries, as in `_m*_`, `<b>[</b>](1)` and `"\\[^a]^\n[^a]: n"`. It also protects literal checkboxes,
  thematic breaks, footnote definitions and line breaks, as in `- [ \] t`, `--- \{#v}`,
  `"[^a]: .\n\t[^a]: ."` and `"*a*\\\\\nb"`. Text containing U+FEFF at the start of the output is written
  as `&#xfeff;` so that it survives transport decoding (§2.2, §7.2, §7.4, §9.3.2, §10.6–§10.8.1, §11.2).
- **Quote literals.** Validation and formatting reject a literal directly in a quote when one of its
  lines would introduce a deeper quote (§3.15.3). For example, a quoted code block with value `"> q"`
  used to format to a source with an unclosed fence. A comment opener protects its first line, so the same
  value in a quoted comment is representable.
- **Resource limits and adoption.** Structural frame limits count the list and quote structure the reader
  actually opens. For example, `"  x"` parses with `maxFrames: 0` (§7.5, §9.11).
  `adoptDocument` now copies nested trees iteratively, detects cyclic
  trees, and accepts an optional resource budget. The budgeted overload returns a tagged result
  (§6.2, §7.5).

### Repository

- Bun and Node run the same test files from source, 49 files and 2,346 tests, where Node ran 382 compiled ones:
  Bun by its own discovery, Node by the globs of the naming convention, which the gate checks. The three compiled
  test trees and their `tsconfig.node.json` are gone. The package smoke test runs the packed package,
  `@markantolang/parser/commonmark` too, on the job's Node and on Bun.
- CI and local development install Bun, Node and gitleaks from `mise.toml`. The newest Node job overrides only Node.

## 0.3.0 — 2026-11-16

Markanto 0.3.0 (`vendor/spec/0.3.0/spec.md`, tag `v0.3.0` of `markantolang/spec`):
eight changes that read more of what Markdown writers write and say what Markanto reads differently. Strict mode
accepts what it accepted before, and no canonical form changes.

### Language

- **A nested list on two spaces, the parent's content column, or four spaces.** Each nested marker is read on any of
  the three, under every kind of marker: `- A` over `    - B`, `1. A` over `    - B`, and `1. A`, `   - B`, `    - C`
  are lists now. A marker on any other column is error 9.3, as before; the formatter writes two spaces per level.
- **Two or more spaces after a list marker** open an item: `-  item`, `1.  item`, `:  term`. Before, they were
  "empty list item". The formatter writes one space.
- **A block after a blank line belongs to the item from its base.** The base is two spaces, or the column of the
  item's first nested marker. A line four or more spaces past it stays in the item, with the advisory for dropped
  indentation, where 0.2.3 ended the list: `- A\n\n      text` gives A a second paragraph.
- **A paragraph line over `---` is an error**, "setext heading not permitted", as one over `===` has been. Before,
  it was a paragraph and a thematic break. `x` over `--` stays a paragraph, and `- - -` a thematic break.
- **New warnings in normal mode**, none of which makes a document invalid: a line without `>` right after a quote,
  except an attribution, a block ID, or the closer or Grid marker that ends the sequence; tag-like text such as
  `<br>` or `</div>` in ordinary inline text; a paragraph that begins with `[label]:`; a tab in front of a
  paragraph's first line, which gets the advisory four spaces have had, at the top level and in a list item alike:
  `\t2026 report` and `\t*em*` are paragraphs. Only a list marker after the tab, `\t- item` or `\t1. item`, stays
  an error.
- **Diagnostics say what to write**: an emphasis opened inside the same kind names its escape (`\*\*` for `**`,
  `\<i>` for `<i>`); a broken link destination says what is wrong with it, and for a space that `<…>` or `%20`
  writes it; a list marker on a column Markanto does not read says how far it stands from its parent's marker and
  which columns are read there; an unclosed backtick and a code fence with more than one info field say what to
  write instead.

### Fixed

- **A continuation line continues the nested item it reaches.** Without a blank line before it, a line that is no
  list marker continues the paragraph of the deepest open item whose base it reaches, as §9.6 has said since 0.2.0:
  `- A\n  - B\n    continued` is one paragraph `B⏎continued` in B, under every marker and on each of the three
  columns of §9.4. 0.2.0 to 0.2.3 gave the line to A as a paragraph after the nested list, so the formatter's own
  form of a soft break in B was not valid strict input. A code fence at that place belongs to B the same way, with
  its content's indentation. A line under the nested item's base but on the outer item's, `- A\n  - B\n  text`,
  still closes B and is A's.
- The canonical form of a third-level item's second block, `- A\n  - B\n    - C\n\n      text`, is read back into
  C. In 0.2.3 `text` landed outside the list, and strict mode refused the formatter's own output.
- **A tab in the content of a code or math block deep in a list stays content.** Only the item that reads a line
  checks it for a tab in front of a list marker, so the fenced block of a third- or deeper-level item keeps a line
  such as `\tx` or `\t- x` (§2.4), in strict mode too. Before, an outer item checked the line as its own indentation
  and reported "tab in list indentation", so the formatter's own output of such a block was not valid input.

### Conformance

- 118 new corpus cases, among them the 26 owners of a block after a blank line from the specification's table, and the
  corpus sweep now requires every valid case to state its warnings; eight footnote cases state the warning for an
  unused definition they had before. The corpus has 784 cases. Of the 672 CommonMark and GFM cases, 24 change their
  classification and 256 their diagnostics (`docs/COMMONMARK_DIVERGENCE.md`).
- `bun run check:spec-sync` fails until `v0.3.0` is tagged in `markantolang/spec`.

## 0.2.3 — 2026-11-10

### Fixed

- Code and math blocks in a list item keep the indentation of their content, with or without a blank line before them. Before, a `python` block right under `- A` lost the indentation of its lines.
- A nested list on its parent's content column is read as the parent's child, as §9.4 requires: three spaces under `1. `, four under `10. `. Before, it was a syntax error. Two spaces per level remain the canonical form, which the formatter writes and strict mode requires, and documents that were valid keep their meaning.
- Indentation of four or more spaces that Markanto drops now gets its advisory in quotes, containers, Grid cells and list items too, not only at the top level. Continuation lines and the content of code or math blocks get none.

## 0.2.2 — 2026-11-09

### Fixed

- With `errorRecovery`, a container whose name has a character a name may not have (`::: A|B`) made `parse` run forever: the recovery read the same line again and again. It goes on after the line now, as after any error. From a security review.
- With `errorRecovery`, a block that failed lost part of what it had read: a container whose body failed lost the lines between its opener and the failing line, a quote that failed at one level its other levels, a table whose header failed its separator, and a second definition of a footnote all of itself. They were in neither a node nor an error block. The error block now holds all of it, and the diagnostic stays where the error is. An unclosed container no longer claims the lines after it, which then appeared twice. Found in hadley, where a mistyped `:::tldr` turned the following `:::` into an opener and three blocks of the page disappeared.
- `:::tldr`, a fence on its baseline with its name but without the space before it, is refused as before, now with "a fenced container's name follows its fence after a space" instead of "list marker requires exactly one space".

### Repository

- `docs/facts.lima` holds what is measured about the repository, from `scripts/facts.ts`, which `verify` checks; markanto.org reads its numbers from it at a commit.

## 0.2.1 — 2026-10-31

### Fixed

- A document of open brackets did not end: each `[` or `![` doubled the time the search for a label's end took, so a line of forty stopped `parse` for good. The search is one forward pass now, with the same results. From a security review.

### Repository

- The specification has its own repository,
  [`markantolang/spec`](https://github.com/markantolang/spec): one `spec.md`,
  one tag per version, and the named character references it makes normative.
  `vendor/spec/` holds the copies the tests read; `scripts/check-spec-sync.ts`
  compares them, and `data/`, with the tagged commits. The CommonMark and GFM
  suites of the compatibility harness moved to `test/compat/data/`.

## 0.2.0 — 2026-10-29

Markanto 0.2.0 (`spec/markanto-spec-v0.2.0.md`): two changes towards GFM. The
specification of 0.1.0 stays as it was.

### Language

- **A number with a dot is text.** Digits followed by `.` or `)` and then a
  decimal digit open no list item: `3.14 is close to pi`, `2.0 and later` and
  `1.2.3 Overview` are ordinary text at the start of a line, where 0.1.0
  reported "list marker requires exactly one space". `1.Item` and `2)Second`
  stay errors. The escape 0.1.0 needed (`3\.14`) is now a tolerated,
  noncanonical surface.
- **`\|` in a table cell is a pipe, inside code too.** Within a table cell,
  `\|` stands for `|` also inside a code span, inline math, an autolink, a
  superscript and a subscript, as in GFM; `\\|` stands for `\|` in a code
  span, inline math and an autolink. Canonical cells write every literal `|` as
  `\|`, in all of these and in link destinations and titles as well, so a
  canonical table is the same table on GitHub. An MIB attribute value keeps `|`
  as written, and GitHub splits a cell there. A superscript or subscript is not
  atomic for the row tokenizer, so in a cell its value cannot hold a `\`
  directly before a `|`; `format` reports such a tree as invalid.

### Conformance

- Nine table cases now expect the escaped canonical form; thirty-nine new cases
  cover both changes, among them pipes in wrapped images, downloads, metadata
  spans, superscripts and subscripts, and numbers in list items, quotes,
  footnotes and headings. The corpus has 622 cases.

## 0.1.1 — 2026-09-16

Diagnostics now carry source locations.

### Parser

- `Diagnostic.range` — part of the type since 0.1.0, but never populated by
  any emission site — is now set on every syntax, semantic, and advisory
  diagnostic `parse()` reports: duplicate/unreferenced footnote definitions,
  an unresolved footnote reference, invalid or duplicate block ids, unclosed
  wrappers and other recognition failures, malformed `{#id}` suffixes,
  dropped leading indentation, and invalid transport (lone CR / lone
  surrogate). A consumer (e.g. an editor) can now locate an error precisely
  instead of matching on message text, which stays implementation-defined.
- No parsing behaviour changed and no new public API was added — `range` was
  already part of the `Diagnostic` type (`docs/IMPLEMENTATION.md` §12). As
  before, `validate()`, `format()`, and strict-mode canonicality diagnostics
  operate on a source-less semantic AST and never carry `range`.

## 0.1.0 — 2026-09-04

First release of `@markantolang/parser` as the reference implementation of the
**redesigned Markanto 0.1.0 language**. It supersedes the earlier builds based
on the 0.5.3-era specification (previously versioned `0.3.0` package-local). The
lower version number is deliberate: it marks the new, stable language baseline.
See [`docs/MIGRATION.md`](https://github.com/markantolang/markanto-js/blob/v0.1.0/docs/MIGRATION.md) for the consumer cutover and
[`docs/EVOLUTION_V053_TO_010.md`](https://github.com/markantolang/markanto-js/blob/v0.1.0/docs/EVOLUTION_V053_TO_010.md) for every
language delta.

### Public API

- Every operation returns a **tagged status union** — consumers branch on
  `status` before reading a payload. `parse()` yields
  `status: "ok" | "invalid" | "resource"`; `format()`, `validate()`, and
  `checkCanonical()` use corresponding envelopes. This replaces the previous
  thrown-error and inline-`ErrorBlock` model for ordinary failures.
- Source positions are no longer fields of AST nodes. Each `ok` (and each
  recovery) result carries an `annotations` sidecar that maps nodes to source
  ranges on demand.
- `parse(source, { strict: true })` accepts only the canonical surface;
  `{ errorRecovery: true }` adds a `RecoveryDocument` on invalid input without
  affecting valid input.
- CommonMark / GFM import moved to the explicit `@markantolang/parser/commonmark`
  subpath. Its `micromark` / `mdast` dependencies are **optional peer
  dependencies**; the core parser and root entry point ship dependency-free.

### Language

- Canonical surface: exactly one serialisation per meaning, enforced by the
  formatter and the `spec-dogfood` gate (the specification itself is stored in
  canonical Markanto).
- Wrapper tags reduced from 7 to 3; reference links resolved at import time;
  hard breaks in headings written as `\n`; uniform list model (spec §9.9).
- Full v0.5.3 → 0.1.0 migrator (`tools/migrate/`) with a frozen-corpus
  evolution gate: every case maps to a valid 0.1.0 AST or a construct-named
  diagnostic — no silent loss.

### Quality

- Language design and specification independently audited (2026-08-30);
  independent whole-repo review of the implementation completed with a
  **SHIP / FREEZE** verdict — 0 blockers, 0 retained major findings.
- Resource safety: a Grid occupancy matrix is bounded by a caller-tunable
  default (`DEFAULT_MAX_MATRIX_SLOTS`, 100 000) and an absolute, non-overridable
  ceiling (`HARD_MAX_MATRIX_SLOTS`, 1 000 000); an over-budget or
  non-representable matrix returns `resource`, never a native `RangeError`.
- Gates at release: `verify` (type + boundary + 583-case conformance corpus +
  the full 1898-test suite), `verify:node`, `compat:report` (672 vendored
  CommonMark 0.31.2 / GFM cases, 0 `fail`), `soak` (100 000 seeded documents
  per stream through the §7.2 laws plus a parser-linearity probe).
