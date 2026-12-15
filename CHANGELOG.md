# Changelog

## Unreleased

- Chapter 1 of the 0.6.0 draft fixes the CommonMark and GFM reading contract,
  its exceptions and canonical forms. Published examples marked pending run
  against the current implementation. Each names its expected failing checks.
  The gate flags any change and requires removing the marker once all
  checks pass. A tree difference alone can keep an example pending.
- The draft applies one pinned GFM profile across the baseline suites,
  keeps unused and duplicate footnotes, and preserves markup in reference
  labels. It reads through HTML delimiters and escapes raw-HTML starts when
  writing. Lined containers stand at document level, and an unclosed colon
  fence extends to the end of its owner.

- Both container forms check their TYPE before and after NFC. U+1FEF in a
  TYPE normalizes to a backtick and gives a syntax error at the container start.
- A first lined container whose TYPE starts with U+FEFF after transport BOM
  removal and footnote extraction gives a semantic error at the document start.
- Highlights (`==`) can cross a paragraph soft break, including inside
  emphasis and link labels. Validation and canonical formatting accept
  multiline highlights, and strict parsing preserves their tree.
- A highlight opener can now expose an overlap or direct nesting on a later
  line. Both modes report a syntax error.
- Insertion (`++`) and obsolete text (`--`) expire at the physical line end,
  even inside a descendant or inline code. A later run can open a new span.
  ``"*++`a\nb`++*"`` gives an overlap error in both modes. When expiry exposes
  direct nesting and the reader can identify its cause, the error explains
  the line boundary.
- A paragraph whose deletion and subscript would open a tilde fence at a
  written line start gives a semantic error. This includes `"    ~~~q~~~"`.

`CodeBlock` gains an optional `meta` string for literal fence information following `lang`.
Multi-field code fence info strings now parse, and a fence opener with meta
ends a table. Both parser modes report a `syntax` error for a backtick in
tilde-fence info or Unicode whitespace inside the language token. CommonMark
import keeps representable meta after trimming ASCII spaces and tabs from its
ends and reports `content-dropped` for meta the block cannot carry.

Section 7.9 of the draft specification now requires source positions, so
that a second implementation reports the same ones: the range of every block
as lines and columns, with columns in Unicode scalar values, and the start
of every `syntax` and `semantic` error. A conforming parser reports them,
in a representation of its own (§7.7). Its rule table settles the delimiter
row of a table, the blank lines in a list item, the `>` prefixes in a quote
and the marker lines of a Grid. A conformance record can state `ranges`,
keyed by JSON Pointer into its `semanticAst`, and the `start` of an error
(`docs/CONFORMANCE.md`). Offsets, the ranges of inline nodes and the end of
an error's range stay the contract of this API (`docs/PARSER_CONTRACT.md`).
The rules state what `parse` already returned, with the changes that follow.

The source ranges in a Grid leave out the blank lines at their edges. Before,
a `GridCell` covered every line of its slot, and its row and its Grid
followed it: in `":::\n\nA\n\n--\n\nB\n\n:::"` the first cell had the range
of `"\nA\n"`. Now each of the three ranges has its own rule.

- A `GridCell` runs from the start of its first block to the end of its last
  block. The blank lines between the cell and a `--`, `==` or `::` line or a
  fence are outside it. In the example the first cell is `A` on line 3, and
  the second is `B` on line 7.
- A `GridRow` runs from its first slot to its last slot. The `--` lines
  between its slots are inside it, and so are the blank lines beside those
  lines, which are in no cell: the row of the example runs from `A` on line 3
  to `B` on line 7. A slot that continues a cell with `^` or `<` counts with
  the line of its marker, so a row can start before its first cell. In
  `":::\nA\n--\nB\n==\n^\n--\nC\n:::"` the second row starts at the `^` on
  line 6, and its only cell, `C`, starts on line 8.
- A `Grid` runs from the start of its first row to the end of its last row.
  The `::` and `==` lines between its rows are inside it, with the blank
  lines beside them. The blank lines after the opening fence and before the
  closing fence are outside it: the Grid of the first example runs from line
  3 to line 7.

An editor that replaces a cell by its range now leaves the blank lines around
it in place. Canonical documents have no such blank lines, so their ranges do
not change.

The range of a block starts at its first character that is no space or tab,
after the prefixes of the blocks around it, as cmark-gfm and comrak report
it. Before, the spaces and tabs that indent the block were inside: in
`"  # Title"` the heading had the range of the whole line, and now it has
that of `# Title`, from column 3. This moves the start of an indented
`Paragraph`, `Heading`, `CodeBlock`, `MathBlock`, `CommentBlock`,
`HorizontalRule`, `Table` and `TableRow`, in the document, after a quote
prefix, in a list item and in a container. A `QuoteBlock`, a `GridCell` and
a `Grid` start with their first block, so they move with it, and so does a
`GridRow` whose first slot holds a cell. A row whose first slot continues a
cell starts at that slot's marker, as above.
The end of a block does not change: spaces and tabs at the end of its last
line stay inside. A `syntax` or `semantic` error whose fault lies in an
indented block starts at the same character: the error of
`"    |a|b|\n|-|-|"` starts in column 5, and no longer in column 1. An
`ErrorBlock` of a recovery keeps its whole lines. Canonical documents have
no such indentation, so these ranges do not change in them.

The range of a `TableCell` holds what stands between its pipes, with the
whitespace around its content, again as cmark-gfm and comrak report it.
Before, it held the content alone. In `"| A | B |"` the first cell had the
range of `A`, and now it has that of `" A "`, columns 2 to 4. This changes
the range of every cell of a canonical table, so an editor that replaces a
cell by its range now writes the padding too. A cell without content holds
its whitespace: in `"| 1 |  |"` the second cell is the two spaces. In a row
without a leading outer pipe the first cell starts with the row, and in a
row without a trailing outer pipe the last cell ends with it. A cell with
nothing in it has the empty range at the pipe that ends it. That is a cell
with nothing between its pipes, as in `"||"`, and also an empty first field,
which has no pipe before it: four spaces keep the first pipe of
`"    |x|y"` from being an outer pipe, so that body row starts at column 5
with an empty cell at column 5, before the cells of `x` and `y`. The ranges
of the inline nodes in a cell do not change.

A table without a body row ends with its delimiter row: the table of
`"| A |\n| --- |"` runs to the end of line 2, and its header row to the end
of line 1. A block-ID line that follows a quote attribution, a container or
a literal block extends the block it is attached to, to the end of that
line.

A space or tab written as a character reference directly before a footnote
reference is a `semantic` error in both modes: `x&#32;[^n]`, and the same
with `&#x20;`, `&#9;` or `&Tab;`, in a paragraph, a heading, a table cell, an
attribution or inside any inline span. Before, normal mode accepted it and
returned a tree that `validate` and `format` refused, and strict mode
reported an error without a range. Remove the character reference: source
whitespace before a reference is discarded anyway (§11.7). The same
reference at the start of a paragraph, a heading or a cell stays accepted,
because those drop whitespace at their edges. A caption keeps the whitespace
at its start, as an attribution does, so `*&#32;[^n]*` as the caption of an
image or of a typed resource is the same error.

A task marker needs its content on its own line: `"- [x]  \n  abc"`, with
only spaces or tabs after the marker, is a `syntax` error in both modes, as
`"-  \n  abc"` already was. Before, normal mode accepted it and took the
first paragraph of the item from the next line. Write the content after the
marker (§9.3.2). The content only begins there: `"- [x] a\n  b"` is one
canonical item, as before.

Sections 9.3 and 9.3.2 now state a tolerance that normal mode already had:
two or more spaces after a task marker are read as one, as after a list
marker. The formatter writes one, and strict mode reports more than one as
`noncanonical`. In `"- [x]  a"` the paragraph starts at column 8. All of
these spaces are consumed before the first content line is classified:
`"- [x]  > q"` is the `syntax` error that `"- [x] > q"` is, and
`"- [x]  {#i}"` the `semantic` error that `"- [x] {#i}"` is. Before, normal
mode accepted both as literal text and wrote `- [x] \> q` and
`- [x] \{#i}`. The continuation column of an item stays anchored to its
list marker (§9.4).

In strict mode, with `readBack` and from `checkCanonical`, an error of a
rule that names a block has the range of the block that owns the fault.
Each block that the rules refuse has an error of its own, and `readBack` names
the first. Errors stand in the source order of their faults, also where two
faults share an owner. In a quote with an unwritable table cell followed by
an unwritable attribution, `invalid table cell` precedes `invalid quote attribution`.
`validate` and `format` report the faults of the blocks of one list, quote
region, container or Grid in source order too, where they came backwards. A block that the rules refuse gives
one error, and which of several problems of the block that error names is
not promised. An inline value without a spelling in a link label, an image
alt or a table cell is such a problem of its block: it no longer hides the
errors of the other blocks. The error of a failed spelling, such as
`cannot format document`, stands only when no rule gives an error: it then
means a gap between the rules and the writer, and no second report of a
fault, and it has the range of the document. `markanto format` and
`markanto adopt` print the start too, for example
`3:1: error[semantic]: invalid table cell` for a faulty table on line 3
(`docs/PARSER_CONTRACT.md`).

`LineMap` is exported, so one result of its `pointAt` changed with the rule
that the LF of a CRLF belongs to the line it ends (§7.9):
`new LineMap("a\r\n").pointAt(2)` now gives column 2 of line 1, where it
gave column 3.

A heading that ends in `}` after a ` {#` in a code span or in a link title
has a canonical spelling: the formatter writes the brace as `&rcub;`, as in
``"# `a {#b`&rcub;"``, because a plain brace would end the line in an ID
suffix and no escape hides a ` {#` outside Text (§10.8.1). Before, `format`
and `validate` refused the tree, and strict mode and `readBack` refused
``"# `a {#b`&#125;"``. That spelling is now tolerated input, and so is
`"# [x](u \"a \\{#b\")}"`.

A pipe-bearing block opener, including a document footnote definition or a
standalone resource, ends an open table. Malformed openers and apparent
header/separator pairs in the body keep their data-row reading. The formatter
writes alignment-shaped data cells directly. Up to three spaces can indent
an outer pipe. A lone pipe supplies zero cells.

Blank lines around a Grid continuation marker do not count. A slot whose only
non-blank line is a lone `^` or `<` continues its neighbour, and the formatter
writes the marker without the blank lines. Before, a blank line beside the
marker made the slot a cell holding the text `^` or `<`. Write `\^` or `\<`
for that text.

An empty Grid header or body is a `semantic` error, with or without blank
lines in it. Before, a `::` directly after the opener or directly before the
closer was a `syntax` error. A second `::` stays a `syntax` error.

In a fenced container, a line that holds only `--`, `==` or `::` at the
body's baseline always separates Grid cells, as the closing fence always
ended the container. Trailing spaces and tabs do not count. Before, a code
span that opened on a line above and closed on a line below kept such a line
as its content, so backticks elsewhere in the body decided what the line
was. Now only a block keeps a separator-shaped line from its role: a code
fence, a math fence or a comment that is open there, or a quote prefix or a
list item's indentation in front of it.
`":::\n`x\n--\ny`\n:::"` is therefore a Grid whose two cells each hold an
unclosed code span, a syntax error. To have `--` in code, write the span on
one line, as in `` `x -- y` ``, or use a code block.

The diagnostic for a second `::` in a Grid points at that line.

With `errorRecovery`, an error block ends before the line that recovery reads
next, and its diagnostic keeps the full range. Before, a lined container
nested where none may stand was returned twice: its header and fence closed
the failed container's error block, and recovery read them again as a
container of their own. An ID line directly after a Grid cell's block with a
forbidden ID starts its error block at its own line. Before, that error
block began with the line ending of the line above.

The GFM importer pads short rows to the header width and reports each discarded
cell of a long row with a `content-dropped` diagnostic at that cell's input location.

CommonMark/GFM import keeps a misplaced block as a literal paragraph and reports
`unrepresentable` at the block. Removing an unused link definition inside a
quote reports `source-structure-loss` at the definition.

`markanto check`, `format` and `adopt` report the first ill-formed UTF-8
sequence with its file, line and column, for example
`input.md: 2:3: error[syntax]: invalid UTF-8 at byte offset 10`. The location
identifies where to repair the file, and tools can read the same diagnostic
form as for other syntax errors. The repository's import and migration
commands also report the fault and exit before writing output.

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
([invariants](docs/INVARIANTS.md#document)).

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
  classification and 256 their diagnostics.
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
See [`docs/MIGRATION.md`](docs/MIGRATION.md) for the consumer cutover and
[`docs/EVOLUTION_V053_TO_010.md`](docs/EVOLUTION_V053_TO_010.md) for every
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
