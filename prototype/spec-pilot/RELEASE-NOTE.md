# Notes for publishing the revised specification

## Language changes against 0.3.2

- Well-formed headings, lists, quotes, literal blocks, containers, document
  footnote definitions and standalone resources interrupt an open table
  even on a line containing a pipe. An immediate block-ID line ends the
  table and attaches its ID where the owner permits it.
- One to three ASCII spaces may indent the leading outer pipe in any row.
  A lone pipe supplies zero cells and ends an open table.
- Markanto input is UTF-8. Both modes report `syntax`/`error` for
  ill-formed bytes, including an encoded surrogate (7.4).
- A space or tab written as a character reference directly before a
  footnote reference, as in `Text.&#32;[^note]`, is a `semantic` error in
  both modes (11.7). The reference implementation of 0.3.2 accepted it in
  normal mode and gave a tree that has no canonical form.
- Blank lines around a Grid continuation marker do not count. A slot whose
  only non-blank line is a lone `^` or `<` is a continuation slot, whatever
  blank lines stand before or after that line within the slot (2.7.7,
  step 5). In 0.3.2 a blank line beside the marker made the slot a cell
  holding the text `^` or `<`. A `^` in the first row of a region and a `<`
  in the first column therefore fail with or without such a blank line.
  The canonical form writes the marker without blank lines, and strict
  mode rejects them as it rejects any blank line at the edge of a slot. A
  cell that holds the text `^` or `<` is written `\^` or `\<`, as before.
- An empty Grid header or body is a `semantic` error, whether the region
  has no line or only blank lines (2.7.7, step 6). The divider is
  recognised, and the invariant “Nonempty regions” fails. The reference
  implementation of 0.3.2 reported `syntax` for a `::` directly after the
  opener or directly before the closer. A second `::` stays a `syntax`
  error.
- In a fenced body, a line that holds only `--`, `==` or `::` at the
  baseline is always a Grid separator (2.7.7, step 1), as the closing fence
  always ended the container. Trailing ASCII blanks do not count. Inline
  content cannot keep such a line: in 0.3.2 a code span that opened above
  the line and closed below it held the line as content. Only a block does:
  an open code fence, math fence or comment, or the quote prefix or list
  item indentation in front of the line. That source of 0.3.2 is now a Grid
  whose two cells each hold an unclosed code span, a syntax error. The
  author writes the span on one line, as in `` `x -- y` ``, or uses a code
  block.

Section 1.2 and the CommonMark divergence catalogue record the table and
encoding differences. The parser contract tells byte-reading hosts to decode strictly before
calling `parse`. The CLI, import and migration scripts, and conformance
tests share that decoder.

Section 1.5 specifies a top-level fence that a physical-line scanner can
read before an implementation has a Markanto parser. Each example states
mode validity, formatter bytes for accepted input and any required diagnostic
pairs. An example can require an advisory warning in normal mode. An accepting
mode may report only warnings. The normal-only outcome requires strict rejection.
Further diagnostics in a rejecting mode and the order in every mode are free.
Each accepted reading round-trips through strict parsing and formatting.
Every published example with outcome `syntax error` or `semantic error`
contains exactly one fault. Section 7.8 adds that an input with several
faults is rejected and that which of them a parser reports is not specified.
Three examples change for that: the cut table cell of 12.3.2 cuts a link
destination, where a cut code span left a second backtick unclosed, the
nested footnote reference of 10.5.1 has its definition, and the indented
`::` of 2.7.7 stands in a list item, because under a paragraph line the
indentation of its list was a second fault. For each such example the corpus
holds one replacement inside one line after which normal mode accepts the
input (`docs/CONFORMANCE.md`). Section 2.7.7 gains the example of a closing
fence that ends its container inside a would-be code span.

Section 7.9 is new. It defines line, column and the coordinate space, and
requires the range of every block and the start of every `syntax` and
`semantic` error: a conforming parser reports them, in a representation of
its own, as the changed second and third layers of 7.7 say. A table of
boundary rules and a table of where a fault starts each give an example per
row, and the conformance record of each example states the positions
(`docs/CONFORMANCE.md`). A paragraph before the boundary rules says how they
combine: the row of a construct fixes its extent, the row of the table cell
gives a cell's two ends on its line, and an attached block-ID line then
extends the extent. The ranges of inline nodes, the end of an error and
every offset stay with each implementation's API. The rules describe what the
reference implementation returned before, with three changes. A Grid, its
rows and its cells no longer hold the blank lines that normal mode tolerates
beside a separator or a fence. A block starts at its first character that is
no space or tab, and no longer holds the spaces and tabs that indent it. A
table cell holds what stands between its pipes, with the whitespace around
its content. The last two follow cmark-gfm and comrak, which agree on them.
The start of an error is that of the block the fault lies in, which is
coarser than the fault itself for a table or a list. A later version can
narrow it.

Section 9.3.2 says in a sentence of its own that the content of a task item
begins on its marker line, with a rejecting example: `- [x]` followed by
spaces alone is a syntax error, also when the next line continues the item.
The section already required non-empty content after the marker, and the
reference implementation took it from the next line in normal mode. Sections
9.3 and 9.3.2 also state that normal mode reads two or more spaces after a
task marker as one, as after a list marker, which the reference
implementation already did. The example `- [x]  a` shows it, and its
conformance record states that the paragraph starts in column 8. Section
9.3.2 adds that the first content line is classified after all of these
spaces: `- [x]  > q` is the syntax error that `- [x] > q` is. The reference
implementation read it as text, and `- [x]  {#i}` too.

Markanto-js checks the scanner against the draft's parsed blocks. Its corpus
keeps exact diagnostic lists and semantic snapshots, with the runner's checks
and failure reports documented in `docs/CONFORMANCE.md`. The examples stand
alone for other implementations. For readers who also want the reference
snapshots, publish the matching records or identify their immutable revision.

Section 2.7.7 states Grid composition as two procedures with eleven
continuously numbered steps, a table of the five markers and a table of
invariants. Apart from the Grid changes above, they state what the reference
implementation of 0.3.2 already does. The marker table gives the whitespace each
marker tolerates. Step 1 states which lines a block owns, and step 6 the
errors for a second divider and for an empty slot or region. The marker
table and the invariants name the steps that decide what they repeat.
Sections 2.5, 10.9 and 15.1 each gain the sentence that points to these
steps. The three worked Grid displays are executable examples. The third
uses the text of its conformance case, `Vergleich` and `Alpha`, in place of
`Feature` and `One cell`. The CommonMark divergence catalogue does not
change, because Grid has no counterpart in CommonMark or GFM.

Section 7.3.1 indexes collisions and ties each row to examples in the draft by id.
Its Grid rows are “Fenced body”, “Grid boundary” and “Grid cell”.
Its opening sentence assigns decisions to the cited sections. The postfix
row cites §5.1 for block-ID placement, and the tilde row cites §§2.4, 10.11
and 15.1 for fence recognition, the unclosed-fence error and block priority.
Section 10.5.1 supplies the token list for the label-bracket row. Section 2.1
keeps the Setext check beside its paragraph rule and cites §2.5 for the
exception to the usual thematic-break boundary.
Section 10.5.1 presents the 18 source, reading and rule triples from 0.3.2 in
order, with the five normalisations written out. Two further examples cover
the code span containing a reference spelling and the caret inside a wrapper.

## Text retired or redirected since 0.3.2

The following four sentences leave the paragraph after the list in §15.1.

| Sentence in 0.3.2 | Where the decision lives |
| --- | --- |
| “Escapes are accounted for before a candidate marker run is accepted as a container fence.” | §§2.7.3 and 10.8 cover the fence run and the escaped character. |
| “A paragraph in progress checks a Setext underline (2.1) before it lets a thematic break (step 8) or a list marker (step 9) end it.” | §2.1 gives the paragraph check, including the whitespace boundary. |
| “Table and typed-lined confirmation each use at most one logical line of lookahead.” | §§12.3 and 2.7.1 give each confirmation procedure and its first-line conditions. |
| “A later table separator never retroactively overrides a structural opener recognised at step 8.” | The list in §15.1 places thematic breaks at step 8, structural openers at step 9 and tables at step 10. Section 12.3 gives the structural-opener and context checks. |

The following passages leave §§2.7.7 and 2.7.8. Each is named by its
opening words.

| Passage in 0.3.2 | Where the decision lives |
| --- | --- |
| The display “The five structural marker lines are:” | The marker table of §2.7.7. |
| “A fenced container begins with its body classification **undecided**.” through “it does not parse a slice twice.” | Steps 1 and 2. The paragraph before step 1 keeps deferred commitment. The sentence on a still-open inline code span is withdrawn by the language change above. |
| “Once a Grid trigger occurs, the complete fenced body” through “otherwise it remains ordinary cell content.” | Steps 3 to 5. |
| “The rows before and after it are resolved as two independent span geometries” and “Both regions must contain at least one row when `::` is present.” | Steps 6 and 8 and the invariant “Nonempty regions”. |
| “Here `::` is a structural Grid marker rather than a general-purpose section separator.” with the sentence after it | Step 1. |
| “Every parsed row must have the same logical number of slots.” through the two list items on `^` and `<` | Steps 5, 7 and 8. |
| “Continuation resolution proceeds in row-major order.” through “without adding numeric source syntax.” | Steps 8 and 9. |
| “When a continuation slot could be expressed either as `^` or `<`” through “exactly one canonical surface form.” | Step 11. |
| “Omitted span fields mean `1`; canonical semantic ASTs do not store `rowSpan: 1` or `colSpan: 1`.” | The invariant “Omitted unit spans”. |
| “A `Grid` may occur only as the sole child of a fenced container.” in §2.7.8 | The invariant “Placement”, to which §2.7.8 now refers. |

The following sentence on active closers stays in §15.1, alongside the block
order. Chapter 15 retains its description as a summary. Section 10.4 keeps
its direct reference to §10.11, and §10.11 keeps its reference to §15.1 for
the rule that block recognition wins over inline: §7.3.1 is an index and
decides nothing of its own.

Section 10.5.1 retains the sentence describing the label in
``[`[^n]` syntax](u)`` as “a link whose text is a code span”. Its snapshot
contains both the code span and the following text ` syntax`. The original
sentence singles out the span, while the example records the entire label.

For publication, replace the draft banner with the release version, status and
previous-version link. It replaces the 0.3.2 banner “Version 0.3.2 · frozen ·
English (normative edition)” and the three sentences “The normative
specification for Markanto 0.3.2.”, “It does not change; later versions may
evolve the language, and there is no 1.0 compatibility freeze yet.” and
“Markanto 0.3.1 keeps its own specification, `v0.3.1`.”

Update these version references in `spec.md` at publication.

- Line 16 calls the document “normative for Markanto 0.3.2”. Name the release version.
- Qualify “The language does not change” on line 21 as a statement about 0.3.2.
  Add the language changes listed above.
- Line 117 labels the §1.2 column “Markanto 0.3.2”. Use the release version above
  the encoding row.

In markanto-js, point the corpus loader in
`test/helpers/corpus.ts` to the released vendored file before removing
the prototype directory.
