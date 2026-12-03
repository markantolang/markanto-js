# Inline run tables compared with ccfa39b

This audit records the implementation at `e4363a9`.

The reader gets each lookahead answer from a right-to-left table of the inline run.
The row tokenizer and the formatter use the same tables. The position of a closer
can be compared with the current scope end without reading the nested body again.

## Public API differential

Acceptance commit `deb21f7` contains the one-off comparator. In that revision,
`bun scripts/compare-inline.mjs BASE_DIRECTORY` compares against a checkout of
`ccfa39b` with both strict settings and both recovery settings.
It compares status, complete diagnostics including ranges, semantic and recovery
trees, ranges of annotated nodes, and the public formatter result. The fragment
stream inserts raw closers, backtick runs, destinations, footnotes and quoted
metadata among one another in 14 surrounding contexts. Four more frames put a
kindless wrapper after a paragraph line, or wrap an image with a malformed destination.

| Inputs | Sources | Comparisons | Differences | Successful round trips | Formatting refusals | Formatter frame limits |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Conformance | 784 | 3,136 | 0 | 646 | 0 | 0 |
| Realistic documents | 16 | 64 | 0 | 16 | 0 | 0 |
| Generated documents | 1,500 | 6,000 | 0 | 1,318 | 0 | 0 |
| Fragments | 150,000 | 600,000 | 16,258 | 38,334 | 741 | 0 |
| Additional wrapper frames | 20,000 | 80,000 | 11,370 | 1,709 | 48 | 0 |
| Targeted cases | 13 | 52 | 28 | 6 | 1 | 0 |
| Deep families A and E | 2 | 8 | 4 | 0 | 0 | 2 |
| Total | 172,315 | 689,260 | 27,660 | 42,029 | 790 | 2 |

All 42,029 emitted documents parsed strictly to their original tree and
formatted again to identical bytes. Validation rejected the 790 trees refused
by the writer. Both deep documents reached its inline frame limit.

### Changed comparisons

Counts include both recovery settings. For classification, isolated copies of
the baseline applied the label and kindless-body decisions independently, then
together, then with run-wide wrapper matching. Each changed result matched
the corresponding control, including its annotations and formatter result, or
exhibited the documented budget transition.

| Cause | Comparisons | Example |
| --- | ---: | --- |
| A footnote reference requires a caret | 7,212 | `[a ![bc] d](u)` becomes text. The first bare closing bracket ends the label search. |
| A kindless body is read once | 20,308 | `x <m lang=en>a](u</m> y` contains a span with literal text. This also changes diagnostics from the former speculative label and the canonical spelling of a stray group. |
| A wrapped image inherits paragraph soft breaks | 108 | With a line break between `a` and `b` in `<m lang=en>![a b](u)</m>`, the alt contains a SoftBreak. |
| Both the label and metadata decisions apply | 16 | `p <m lang=en>![![bc]\(](u)</m> q` |
| Wrapper matching across a cut metadata tag | 4 | Alternating emphasis and metadata around a quoted attribute containing the enclosing closer (family G) gives an unclosed metadata wrapper. |
| Formatter checks the run-wide closer | 4 | The regression “a metadata closer must match on the complete planned surface” has a fixed raw token that captures the planned closer. The writer refuses that tree. |
| Work budget | 4 | The baseline exhausted its strict-parse budget on nested metadata text and cut destinations. Strict parsing now finishes with a canonical tree and a noncanonical diagnostic respectively. |
| Formatter frame limit | 4 | Strict parsing of A at 16,384 and E at 4,096 now reports `resource` instead of `invalid`, with and without recovery (§7.5). |

## Work measurements

The growth tests use marginal steps between three doubling sizes. They cover
nested image labels and metadata, cut destinations and openers, delimiter and
footnote runs, and mixtures of raw closers in quoted values or code. The table
families also exercise each title terminator, escaped stops, blanks, and math.
The opener-pair search combines complete and incomplete carriers in paragraphs,
headings and table cells.

The independent normal-parse ceiling is `32 × UTF-16 units + 256`. Across the
172,315 differential inputs the maximum was 10.90 normal parse steps per unit.
Across 8,800 parse measurements from the family and property tests it was 20.10
in normal mode and 29.54 on the strict header regression. The highest observed
ratio of instrumented native probes to counted steps was 14.50, with a test
ceiling of 32. These counts measure string operations including the length of
slices and searches. The probe test exercises public parsing, formatting,
validation and canonical checking.

| Family and size | Normal parse steps/unit | Strict parse and canonical check | Format and validate |
| --- | ---: | ---: | ---: |
| Nested primary-looking text (F1), 12,801 units | 4.52 | 12.73 | 8.66 |
| Nested cut destination (F2), 13,320 units | 4.21 | 12.23 | 8.29 |
| Cut metadata tag (G), 30,211 units | 3.17 | 3.17 | No semantic tree |

A 4,115-unit image-led header exercises all three wrapper tables and all four
destination terminators during row and cell recognition. A paragraph boundary
hands the confirmed header to the table reader, which shares its lookups with
the cells. Compared with the first run-table implementation, normal parsing
fell from 48.31 to 20.10 steps per unit and strict parsing from 57.74 to 29.54.

| Operation | Earlier steps / native probes | Revised steps / native probes |
| --- | ---: | ---: |
| Header, normal parse | 198,807 / 299,926 | 82,726 / 122,012 |
| Header, strict parse | 237,608 / 332,443 | 121,542 / 154,529 |
| Header, canonical check | 237,608 / 340,676 | 121,542 / 162,762 |
| Format 10,000 backticks in a code block | 0 / 20,002 | 20,005 / 20,002 |
| Validate an image with four 5,000-unit strings | 0 / 30,006 | 20,010 / 30,006 |
| Parse 10,000 equals signs | 0 / 60,047 | 20,004 / 60,047 |
| Validate 800 empty titled images in a tight list | 80,624 / 83,565 | 91,113 / 83,567 |
| Format the same tight list | 114,416 / 127,159 (resource) | 134,533 / 146,503 (ok) |

The runtime budget remains `128 × units + 4096`. Table storage is linear in the
run length. Peak resident memory was not measured.

## Block lookahead on the inline tables

The sketch is `12126d8`. The work measurements compare it with the block
build in `f00ec8b`. The differential and closure counts below include the
subsequent changes to inline breaks, cell boundaries, paragraph whitespace
and the writer's table guards.
The pattern follows markdown-it's separator-first check,
pulldown-cmark's sharing of inline machinery between recognition and cell
reading, and Pandoc's tree-level decision as a final paragraph check. Section
12.3 requires atomic inline tokens to shield pipes. A lexical split would
change the cells of a row such as `a | [b|c](u)`.

A reader takes a logical line with the tables for its contiguous text range.
`rowCells` returns delimiters and trimmed cell spans. A confirmed header
carries its cells and alignments to the reader. A declined body row carries
its line facts back to dispatch. A paragraph passes on its interrupting
line and the resource or header it already recognised. The parser and
validator apply the same tree rule to the completed paragraph. The writer
retains line facts alongside the planned text ownership so its paragraph and
tight-list guards can use the same classifiers.

### Observable differences

For each source, both recovery settings and both strict settings were compared
with each baseline. A snapshot contains status, diagnostics including ranges,
the semantic or recovery tree, traversed node ranges and the full formatter
result for a semantic tree. Counts include repeated inputs and modes.

| Input stream | Sources | Changed against `d78b476` | Changed against `ccfa39b` |
| --- | ---: | ---: | ---: |
| Conformance | 784 | 0 | 0 |
| Realistic documents | 16 | 0 | 0 |
| Individual review inputs | 30 | 24 | 28 |
| Review and earlier inline families | 88 | 0 | 38 |
| Generated documents | 3,000 | 252 | 252 |
| Block fragments | 120,000 | 52,748 | 54,372 |
| Typed label fragments | 605 | 1,368 | 1,368 |
| Cell and line boundary fragments | 189 | 586 | 586 |
| Structural boundaries | 12 | 4 | 4 |
| **Total** | **124,724** | **54,982** | **56,648** |

Across 997,792 comparisons, the following classes account for all differences.
The comparator applies decisions in order to isolated exports of the baselines.
For sources exercising several decisions, it attributes the difference to the
last change needed to match the complete snapshot. The examples use ⏎ for LF.

| Cause | `d78b476` | `ccfa39b` | Example |
| --- | ---: | ---: | --- |
| Block-only opener commits at line start | 25,154 | 25,154 | `p⏎<m video>` |
| Extent of download primary and wrapper | 20,138 | 20,138 | `<m download>` |
| Resource on a stripped paragraph line | 2,866 | 2,866 | `![a](u)` followed by U+00A0 |
| Image before hard break or caption | 1,686 | 1,686 | `p⏎![a](u)\⏎x` |
| Kindless wrapper closer | 708 | 708 | `<m lang=en>![a</m> <m lang=de>b](u</m>` |
| Soft break at an inline scope edge | 1,250 | 1,250 | `[a⏎[⏎b](u)`, `x <b>a⏎</b>` |
| Paragraph breaks in a typed label | 596 | 596 | `x <m download>[a⏎b](u)</m>` |
| Paragraph tree rule | 690 | 690 | `![a⏎b](u)` |
| Unicode whitespace | 556 | 556 | `p⏎` U+00A0 `⏎q` |
| Partial image label or destination | 446 | 446 | `p⏎![<tag> [x](v)](u) tail` |
| Writer's resource-line check | 158 | 158 | `p⏎![](u)\⏎c` |
| Complete row tokens | 16 | 16 | A body row containing `[d](v "")` inside a larger label that also contains a pipe |
| Decoded whitespace at a paragraph or break edge | 540 | 540 | `p⏎&nbsp;⏎q` |
| Shared table-header question in the writer | 174 | 174 | An escaped pipe above an obsolete span |
| Anonymous lined fence ends an inline range | 4 | 4 | An indented, unclosed metadata span before `___` |
| Earlier kindless body and label decision | 0 | 1,516 | `p⏎<m lang=en>[a](u)\⏎⏎` |
| Earlier partial wrapped image decision | 0 | 104 | A continuation with a partial `<m lang=en>![[^n]…](u)` followed by a backslash and a caption line |
| Caret required for a footnote reference | 0 | 8 | `[a⏎![word]⏎b](u)` |
| Earlier kindless-body decision and work budget on deep inputs | 0 | 22 | F1 and F2, including eight strict budget transitions |
| Earlier run-wide wrapper match and work budget | 0 | 16 | G, including eight budget transitions |

On the original 123,918 sources the edge-break class covers 170 distinct
fragment sources. Against each baseline, 348 comparisons changed from successful
to invalid and 614 stayed invalid with a different diagnostic or recovery tree. The net
increase was 732 differences per baseline. The new diagnostic also accounts
for 212 comparisons formerly attributed to the paragraph tree rule and 18
to the block-only opener. Comparing directly with `a6d21b9`, every changed
snapshot has the new syntax error. Every formerly successful normal tree in
that comparison already failed validation.

Compared directly with `218501c`, all 596 changes came from 149 of the added
typed label fragments. In 240 normal comparisons the corrected download
tree validated and formatted. Strict parsing accepted 128 canonical inputs
and reported 112 as noncanonical. The other 116 comparisons reported a soft
break inside inline math. This diagnostic also applies when a label is read
inside a misplaced block-only wrapper or an image supplied as a typed primary.

A third comparison used the reviewed tip, `5996cfd`. Of 498,896 snapshots,
750 changed. The original 120,000 block fragments accounted for 152, the new
189 boundary fragments for 586, and the structural fixtures for 12.

| Cause since `5996cfd` | Comparisons | Example |
| --- | ---: | --- |
| Decoded whitespace | 540 | `[&nbsp;⏎b](u)` now reports a link label beginning with a soft break. |
| Shared table-header guard | 174 | The writer escapes one Text-owned character of the separator. |
| Cell boundary | 24 | A quoted metadata opener inside inline code loses its closing quote at the cell boundary. |
| Anonymous lined fence | 12 | Both repeating fence families finish at 128 repetitions. Four snapshots also change where the unclosed span ends before a fence. |

For `a \| b⏎--|--`, the canonical paragraph is `a | b⏎--\|--`.
The pipe in the obsolete span belongs to Text. Its delimiter hyphens belong
to the inline construct. Guarding that separator once preserves both lines.

The cell cases recover the behavior of both older baselines. A literal quote in
the second cell and its `&#34;` spelling yield the same table in normal mode.
The literal quote is canonical. A link destination cut by a delimiter reports
its missing `>` with either suffix in the next cell. The cell's label and
metadata lookups share the row's marker positions and take the cell end as
their terminal position.

### Closure and recovery limits

The original fragment generator uses seed 20261129. This table compares its
120,000 inputs before and after the edge-break change in `218501c`. Closure
checks validation, formatting, parsing the output in both modes, tree equality
and byte idempotence.

| Fragment result | Normal before | Normal after | Strict before | Strict after |
| --- | ---: | ---: | ---: | ---: |
| Accepted inputs | 24,081 | 23,960 | 9,181 | 9,181 |
| Successful round trips | 23,957 | 23,957 | 9,181 | 9,181 |
| Cell-escaping exceptions | 3 | 3 | 0 | 0 |
| Unexpected closure failures | 121 | 0 | 0 | 0 |

The 121 former failures comprise 100 distinct sources. One fragment has both a
link label ending with a break and an image alt beginning with one. The table
counts each affected sequence in the old trees once. Every break was soft.

| Construct | Leading only | Trailing only | Both edges |
| --- | ---: | ---: | ---: |
| Link label | 28 | 36 | 0 |
| Image alt | 35 | 1 | 1 |
| Emphasis (`<i>`) | 1 | 0 | 1 |
| Strong emphasis (`<b>`) | 0 | 2 | 0 |
| Metadata span | 5 | 10 | 2 |

Every inline label inherits its owning context's soft breaks. At the close of
a label or tagged scope, the reader checks its first and last child. This works
through line-edge whitespace and projected quote and list prefixes. For example,
`[a⏎[⏎b](u)` reports “link label begins with a soft break”, and
`x <m lang=en>a⏎</m>` reports “metadata span ends with a soft break”.
Delimiter flanking examines source characters. An entity can supply whitespace
beside a break even when the delimiter flanks punctuation in the source.
Closing a delimiter frame checks the same break-edge rule as closing a label. A hard break ends the inline run. Inline code
collapses interior line endings to spaces.

Normal and strict fragment closure run in the gate. The helper names the
three fragment sources with the cell-count error and the direct review example
`| \[ | ](u) |`.

A further 605 fragments place complete typed labels in paragraphs, spans,
quotes and list items, and at the start of a logical line. In `218501c`, all
128 accepted normal-mode inputs in this stream failed validation. The LF
was in `Text.value` in 112 trees, inline code in eight and inline math in
eight. The download reader now preserves a soft break in ordinary label
content, collapses it to a space in code, and reports a syntax error in math.
Block resources still take their labels from one logical line.

| Closure on all 120,605 fragments | Normal at `218501c` | Normal at `5996cfd` | Strict at `218501c` | Strict at `5996cfd` |
| --- | ---: | ---: | ---: | ---: |
| Accepted inputs | 24,088 | 24,080 | 9,181 | 9,245 |
| Successful round trips | 23,957 | 24,077 | 9,181 | 9,245 |
| Cell-escaping exceptions | 3 | 3 | 0 | 0 |
| Unexpected closure failures | 128 | 0 | 0 | 0 |

The gate keeps the original seeded stream and adds 189 boundary fragments.
These place incomplete label and metadata openers inside code in header and
body cells, vary the following cell, and put named and numeric whitespace
references at paragraph, break, resource and scope edges.

| Closure on all 120,794 fragments | Normal at `5996cfd` | Normal reviewed build | Strict at `5996cfd` | Strict reviewed build |
| --- | ---: | ---: | ---: | ---: |
| Accepted inputs | 24,239 | 24,144 | 9,249 | 9,228 |
| Successful round trips | 24,097 | 24,141 | 9,249 | 9,228 |
| Cell-escaping exceptions | 3 | 3 | 0 | 0 |
| Unexpected closure failures | 139 | 0 | 0 | 0 |

Of the 139 former failures, 132 had invalid inline sequences, five had
unrepresentable paragraph lines and two formatted with an unclosed metadata
wrapper. Across the full differential there were four distinct remaining
cell-escaping failures, including the direct review input.

A separate exploratory run mixed the new pieces into arbitrary positions
in 120,000 more fragments. Normal-mode closure failures fell from 1,999
to three. All 8,771 accepted strict inputs closed. Each remaining example
also fails on `ccfa39b`, `d78b476` and `5996cfd`.

- In `p⏎[b|c](v)\[b|c](v)⏎--- | ---` the writer exposes a cross-cell link.
- In ``[a⏎`[b`(<u](u)](u) (<u⏎b](u)`` the label contains a fixed code span and the writer refuses the tree.
- In ``p⏎\⏎&#34;\_`|`)#*c*`` the writer emits a literal underscore that opens emphasis on reparsing.

The sweep test covers 24 block families at sizes 64 and 128, with recovery
enabled. On those inputs each text position is covered by at most one set of tables,
or two when a prefix forces a projected paragraph. The separate unclosed-span
input at an anonymous fence also reaches one sweep in all four modes. A
thematic break after a table only looks one line ahead. The former range
planner scanned the following paragraph before dispatch recognized the break.
On the original 22 families the same test records excess coverage on 18
families at `d78b476` and one at the sketch.
Grid recovery changes the range in this additional input.

```text
:::
<m video>[
![a](u) [open
--
close](v)
:::
```

The failed cell's range is `[4, 28)`. After that error, document recovery
resumes at 15 and reads the link across the old cell separator. Its range is
`[15, 41)`. Positions 15 through 27 are swept twice without a prefix. Passing
the old tables forward supplies no link closer after the former boundary.
The recovery tree and its ranges are preserved. This case prevents a general
one-sweep guarantee across a change of recovery context.

### Counted work

The work unit is a charged `InlineWork` step per UTF-16 input unit. Strict
counts include the canonical writer. The gate checks both absolute and
marginal normal parse work at three doubling sizes. The build's highest
absolute ratios in the family tables below are **27.22 normal** and **45.93
strict**, against 27.22 and 51.14 in the sketch. The highest marginal ratios
are **27.78 normal** and **46.66 strict**. The runtime policy remains
`128 × units + 4096` with a `resource` diagnostic on exhaustion.

For the quoted candidate, strict parsing used 26,160 steps for 594 units,
50,048 for 1,106 and 97,824 for 2,130. The last increase is 47,776 steps
for 1,024 added units. The requested 32-step ceiling fails here. At the
review's larger input of 4,082 units, the build took 112,207 normal and
188,897 strict steps (27.49 and 46.28 per unit). The unquoted review input
of 4,076 units took 76,510 and 153,200 steps.

On the conformance corpus, sketch/build steps per unit were 3.16/3.40
normal and 6.52/6.76 strict. On the realistic documents they were
3.73/4.22 normal and 10.27/10.75 strict.

On the seven new block families, the sketch's worst excess sweep is the
heading with a shielded pipe directly after a table. That line is first
considered as a body row, then read as a heading. Both use the handed-on
tables in the build.

The tables give the last sample of each doubling series. The first group
starts at 128 and ends at 2,048. The additional inline, cell and mixed
header families start at 32 and end at 128. T1, T4, FM2 and the shared-cell
generator are reconstructions from the available descriptions.

#### Families at n = 2,048

| Family | Sketch normal | Build normal | Sketch strict | Build strict |
| --- | ---: | ---: | ---: | ---: |
| A | 5.09 | 5.09 | 17.13 | 17.13 |
| B | 5.17 | 5.17 | 5.17 | 5.17 |
| C | 5.17 | 5.17 | 5.17 | 5.17 |
| D | 4.21 | 4.21 | 4.21 | 4.21 |
| E | 5.11 | 5.11 | 14.91 | 14.91 |
| F1 | 4.68 | 4.68 | 12.89 | 12.89 |
| F2 | 4.29 | 4.29 | 12.30 | 12.30 |
| G | 3.17 | 3.17 | 3.17 | 3.17 |
| nested image labels in &lt;m&gt; | 5.49 | 5.49 | 17.85 | 17.85 |
| image-led header | 18.92 | 19.92 | 28.36 | 29.35 |
| T1 quoted &lt;m tags (rebuilt) | 5.13 | 5.13 | 13.45 | 13.45 |
| T4 one tag, n attributes (rebuilt) | 7.06 | 7.06 | 14.78 | 14.78 |
| FN1 nested images, long footnote id | 4.62 | 4.62 | 4.62 | 4.62 |
| D5 image-led continuation lines | 4.80 | 5.88 | 17.03 | 18.11 |
| SB1 code span over soft breaks | 3.28 | 4.41 | 8.28 | 9.41 |
| FM2 links with nested parentheses (rebuilt) | 5.69 | 5.69 | 17.80 | 17.80 |
| cells sharing one row (rebuilt) | 7.28 | 7.48 | 13.95 | 14.14 |
| unconfirmed candidate, quoted | 27.21 | 27.22 | 51.14 | 45.93 |
| unconfirmed candidate | 17.62 | 18.62 | 41.61 | 37.38 |
| heading above a separator | 13.80 | 14.80 | 26.19 | 27.19 |
| a header candidate whose only pipe is in a code span | 17.62 | 18.62 | 41.61 | 37.38 |
| the same in a quote | 27.21 | 27.22 | 51.14 | 45.93 |
| a row, header and resource candidate after a table | 17.56 | 18.56 | 41.44 | 37.22 |
| a heading above a separator | 13.56 | 14.56 | 25.90 | 26.90 |
| image-led continuation lines | 4.83 | 5.91 | 17.10 | 18.18 |
| wrapper-led continuation lines | 6.00 | 7.06 | 18.85 | 19.91 |
| images before hard breaks | 5.64 | 6.75 | 18.72 | 19.83 |
| alternating text and block images | 5.26 | 6.19 | 10.57 | 11.49 |
| alternating text and one-row tables | 5.12 | 5.18 | 9.18 | 9.23 |
| escaped pipes above separators | 6.93 | 8.06 | 20.53 | 21.81 |
| a long label that never closes on its line | 4.86 | 5.86 | 16.39 | 17.39 |
| nested images that fill the line | 4.52 | 5.52 | 15.23 | 16.23 |
| nested images with a trailing word | 4.69 | 5.69 | 16.40 | 17.40 |
| a wrapper whose closer is on a later line | 4.27 | 5.27 | 5.26 | 6.27 |
| a typed wrapper with a caption | 4.25 | 4.92 | 10.63 | 11.30 |
| a table and resource in a quote | 26.45 | 26.44 | 49.67 | 44.62 |
| a table and resource in a list item | 26.35 | 26.35 | 49.50 | 44.47 |
| a declined candidate in a list paragraph | 27.22 | 27.22 | 51.14 | 45.93 |
| rows and resources in a long text range | 9.53 | 10.31 | 22.34 | 21.19 |
| a heading with a shielded pipe after a table | 17.50 | 17.50 | 41.30 | 36.11 |
| a questioned row after a diagnosed row | 1.04 | 2.00 | 1.04 | 2.00 |
| a resource passed out of a failed fenced body | 2.11 | 3.10 | 2.11 | 3.10 |

#### Families at n = 128

| Family | Sketch normal | Build normal | Sketch strict | Build strict |
| --- | ---: | ---: | ---: | ---: |
| Delimiter family 1 &quot;&#42;a&#42;&quot; | 1.02 | 1.03 | 1.02 | 1.03 |
| Delimiter family 2 &quot;&#42;a &#42;&#42;a b a&#42;&#42; a&#42;&quot; | 3.43 | 3.43 | 13.42 | 13.42 |
| Delimiter family 3 &quot;a&#95; &quot; | 3.02 | 3.03 | 10.03 | 10.04 |
| Delimiter family 4 &quot;&#95;a &quot; | 1.04 | 1.04 | 1.04 | 1.04 |
| Delimiter family 5 &quot;&#42;a&#95; &quot; | 1.03 | 1.03 | 1.03 | 1.03 |
| Delimiter family 6 &quot;&#42;&#95; &quot; | 1.03 | 1.04 | 1.03 | 1.04 |
| Delimiter family 7 &quot;&#42;a &#95;a&#42;&#95; &quot; | 1.01 | 1.01 | 1.01 | 1.01 |
| Delimiter family 8 &quot;a&#42;&#42;bc&#42; &quot; | 2.36 | 2.36 | 9.37 | 9.37 |
| Delimiter family 9 &quot;&#42;&#95;&#42; &#95; &quot; | 1.01 | 1.01 | 1.01 | 1.01 |
| Delimiter family 10 &quot;&#42;&#42;&#95;&#42; &quot; | 1.03 | 1.03 | 1.03 | 1.03 |
| Delimiter family 11 &quot;a&#42;&#42;&#42;&quot; | 3.51 | 3.51 | 20.29 | 20.30 |
| Delimiter family 12 &quot;a&#42;&#42;&#42;&#95;b&#95;&#95;&quot; | 1.01 | 1.01 | 1.01 | 1.01 |
| Delimiter family 13 &quot;a&#42;&#42;&#42;b~~&quot; | 3.01 | 3.01 | 16.53 | 16.53 |
| Delimiter family 14 &quot;&#42;~~ &quot; | 1.02 | 1.02 | 1.02 | 1.02 |
| Delimiter family 15 &quot;&#42;&#42;x [a&#42;b&#42;&#42;c&#42;](d)&quot; | 3.32 | 3.32 | 3.32 | 3.32 |
| Delimiter family 16 &quot;a]&quot; | 2.04 | 2.04 | 9.08 | 9.08 |
| Delimiter family 17 &quot;a] &quot; | 2.03 | 2.03 | 9.04 | 9.04 |
| Delimiter family 18 &quot;[a&quot; | 4.22 | 4.22 | 13.61 | 13.61 |
| Delimiter family 19 &quot;[a &quot; | 3.88 | 3.88 | 12.89 | 12.90 |
| Delimiter family 20 &quot;[ a&#95;&quot; | 4.20 | 4.21 | 13.07 | 13.07 |
| Delimiter family 21 &quot;[ a&#95; &quot; | 4.20 | 4.20 | 12.95 | 12.95 |
| Delimiter family 22 &quot;[&#42;&#95;a&quot; | 2.46 | 2.46 | 2.46 | 2.46 |
| Delimiter family 23 &quot;[ (](&quot; | 4.72 | 4.72 | 4.72 | 4.72 |
| Delimiter family 24 &quot;[ (]( &quot; | 4.53 | 4.53 | 4.53 | 4.53 |
| Delimiter family 25 &quot;![[]()&quot; | 3.86 | 3.87 | 3.86 | 3.87 |
| Delimiter family 26 &quot;[[]()&quot; | 3.80 | 3.80 | 3.80 | 3.80 |
| Delimiter family 27 &quot;[a]&quot; | 4.24 | 4.25 | 14.66 | 14.67 |
| Delimiter family 28 &quot;[a](&lt;b&quot; | 2.65 | 2.65 | 2.65 | 2.65 |
| Delimiter family 29 &quot;[a](&lt;&quot; | 2.72 | 2.72 | 2.72 | 2.72 |
| Delimiter family 30 &quot;[](&lt;&quot; | 2.82 | 2.82 | 2.82 | 2.82 |
| Delimiter family 31 &quot;[a](b&quot; | 3.60 | 3.60 | 3.60 | 3.60 |
| Delimiter family 32 &quot;[](&quot; | 3.87 | 3.87 | 3.87 | 3.87 |
| Delimiter family 33 &quot;[&#92;&quot;[]]&#92;&#92;(&quot; | 4.05 | 4.06 | 13.22 | 13.22 |
| Delimiter family 34 &quot;[&#92;&#92;&#92;n&quot; | 3.78 | 3.79 | 13.08 | 13.09 |
| Delimiter family 35 &quot;[test](&#92;&#92;url &#92;&quot;&#92;&#92;&#92;n&quot; | 6.20 | 6.21 | 6.20 | 6.21 |
| Delimiter family 36 &quot;e&#96;&quot; | 3.08 | 3.08 | 3.08 | 3.08 |
| Delimiter family 37 &quot;&#96;&#96;&#92;&#92;&quot; | 2.78 | 2.78 | 2.78 | 2.78 |
| Delimiter family 38 &quot;&#92;&#92;&#96;&#96;&quot; | 2.78 | 2.78 | 2.78 | 2.78 |
| Delimiter family 39 &quot;&#96;a&#96;&#96;&quot; | 2.78 | 2.78 | 2.78 | 2.78 |
| Delimiter family 40 &quot;&lt;&gt;&quot; | 4.36 | 4.36 | 13.60 | 13.61 |
| Delimiter family 41 &quot;https://example.org?&#42;a&quot; | 2.01 | 2.02 | 7.07 | 7.07 |
| Delimiter family 42 &quot;[^x]&#92;n&quot; | 5.58 | 6.97 | 5.58 | 6.97 |
| Delimiter family 43 &quot;x x  &#92;nx&quot; | 2.14 | 2.17 | 9.23 | 9.26 |
| Cell family 1 &quot;![&#92;&#92;]x](a(b)c)&quot; | 5.39 | 5.40 | 13.02 | 13.02 |
| Cell family 2 &quot;![![^ref](v)](&lt;a&#92;&#92;&gt;b&gt;)&quot; | 5.69 | 5.69 | 11.35 | 11.36 |
| Cell family 3 &quot;![x](u &#92;&quot;t&#92;&#92;&#92;&quot;x&#92;&quot;)&quot; | 6.62 | 6.63 | 14.50 | 14.51 |
| Cell family 4 &quot;![x](u &#x27;t&#92;&#92;&#x27;x&#x27;)&quot; | 6.62 | 6.63 | 13.87 | 13.87 |
| Cell family 5 &quot;![x](u (t&#92;&#92;)x))&quot; | 6.62 | 6.63 | 13.87 | 13.87 |
| Cell family 6 &quot;[x](v &#92;t&#92;&quot;title&#92;&quot;)&quot; | 5.44 | 5.47 | 5.89 | 5.92 |
| Cell family 7 &quot;&lt;b&gt;&lt;i&gt;a&lt;/i&gt;&lt;/b&gt;&quot; | 4.30 | 4.31 | 9.55 | 9.55 |
| Cell family 8 &quot;&lt;m data-x=&#92;&quot;&lt;/m&gt;&#92;&quot;&gt;&lt;i&gt;a&lt;/i&gt;&lt;/m&gt;&quot; | 4.28 | 4.28 | 4.28 | 4.28 |
| Cell family 9 &quot;&lt;tag &#92;&#92;&gt;&gt;&quot; | 7.89 | 7.90 | 14.91 | 14.92 |
| Cell family 10 &quot;&#96;a&#96;b&#96;&quot; | 4.13 | 4.17 | 4.24 | 4.27 |
| Cell family 11 &quot;$&#96;x&#96;$&quot; | 4.89 | 4.92 | 4.89 | 4.92 |
| Mixed header | 9.16 | 10.15 | 18.14 | 19.14 |
| Mixed header with &lt; | 12.12 | 13.12 | 23.51 | 24.50 |
| Mixed header with &gt; | 11.15 | 12.14 | 21.56 | 22.55 |
| Mixed header with &#92; | 13.10 | 14.09 | 23.51 | 24.50 |

#### Work after the block lookahead review

At 8, 16, 32, 64 and 128 repetitions the two anonymous-fence families gave
these steps per UTF-16 unit. Each repetition contains a complete pair of
fences. At 128 both families previously exhausted the runtime budget.

| Repetitions | Tables, normal | Tables, strict | Resource, normal | Resource, strict |
| ---: | ---: | ---: | ---: | ---: |
| 8 | 6.252 | 9.329 | 5.240 | 10.924 |
| 16 | 6.251 | 9.328 | 5.238 | 10.923 |
| 32 | 6.251 | 9.328 | 5.238 | 10.922 |
| 64 | 6.250 | 9.327 | 5.237 | 10.921 |
| 128 | 6.250 | 9.327 | 5.237 | 10.921 |

Across all 102 family series, the maximum absolute ratios were 27.22 normal
and 45.93 strict. The maximum marginal ratios were 27.78 and 46.66. Every
normal series met both ceilings. The quoted candidate still took 97,824
strict steps at 2,130 units. The nine strict series above the marginal
ceiling exercise unconfirmed headers, including the variants in quotes and
lists and the heading after a table. The corpus ratios were 3.42 normal and
6.78 strict on conformance, and 4.23 and 10.76 on realistic documents.

The following measurements update the final samples in the two preceding
tables. Every other measurement agrees with its build column to two decimals.

| Family | Reviewed normal | Reviewed strict |
| --- | ---: | ---: |
| image-led header | 21.12 | 30.55 |
| cells sharing one row (rebuilt) | 8.41 | 15.08 |
| images before hard breaks | 6.64 | 19.72 |
| a wrapper whose closer is on a later line | 5.26 | 5.26 |
| a table and resource in a quote | 26.45 | 44.63 |
| a table and resource in a list item | 26.36 | 44.48 |
| rows and resources in a long text range | 10.45 | 21.34 |
| Delimiter family 43 | 2.16 | 9.25 |
| Cell family 1 | 5.86 | 13.48 |
| Cell family 2 | 6.22 | 11.88 |
| Cell family 3 | 7.09 | 14.97 |
| Cell family 4 | 7.09 | 14.34 |
| Cell family 5 | 7.09 | 14.34 |
| Cell family 6 | 5.64 | 6.09 |
| Cell family 8 | 5.27 | 5.27 |
| Mixed header | 10.74 | 19.73 |
| Mixed header with &lt; | 14.32 | 25.70 |
| Mixed header with &gt; | 12.37 | 22.78 |
| Mixed header with &#92; | 15.30 | 25.70 |

At the reviewed revision the formatter refused paragraphs with an image, a
hard break and caption-looking text. The review's
long container type and title each have 20,000 payload units, yet validation
and formatting each charge eight steps. With 1,001 rising quote levels the
writer succeeds and the strict reader reaches its frame budget. Those
formatter and validator limits, and cell escaping, belong to separate work.
Memory residency, execution on macOS and Windows, and an external specification
sync were not measured here.

#### Shared block-line classification

The bound test measures normal parsing with recovery off and on at three
doubling sizes. Units are UTF-16 code units. The marginal column divides
the additional steps by the additional source length between successive
sizes. All 732 parses finished within 32 steps per unit plus 256 setup steps.
Both marginal intervals in each series stayed below 32.

| Family group | Families | Generator sizes | Highest steps/unit | Highest marginal steps/unit |
| --- | ---: | --- | ---: | ---: |
| Earlier inline and cell families | 16 | 128, 256, 512 | 8.25 | 8.25 |
| Block lookahead | 24 | 512, 1,024, 2,048 | 27.22 | 27.78 |
| Second review | 50 | 2,048, 4,096, 8,192 | 8.46 | 8.47 |
| Structural starts, edges and successors | 32 | 2,048, 4,096, 8,192 | 17.85 | 17.94 |

The highest absolute cost was a declined header in a quoted paragraph. The
range scan looks up structural classifications already charged to the owning
sequence. A prefixed paragraph may still need a projected inline run. In
a table cell the label and metadata recurrences each use the shared marker
index over the cell's own extent. The sweep test records those individual
sweeps as well as range-wide table sets. In the cell-scope probe all
1,266,872 cell readings agreed with their isolated readings.

#### Comparison with the reviewed build and the release

Seeds 20261129 and 7 supplied 69,504 and 69,387 distinct inputs respectively.
Each ran in normal and strict mode with recovery off and on. The comparison
included status, diagnostics and their offsets, the document or recovery
tree, all node ranges and formatted output. All 784 conformance cases and
16 realistic documents matched both revisions in all four modes.

The counts below include each differing (source, mode) pair once across
both seeds. Rows with two causes count only in their own row. To distinguish
overlapping changes, the comparison also ran the sketch and builds with
individual decisions reversed. The first row counts release differences for
which the result already matched the reviewed build exactly. In the examples
⏎ denotes a newline, · a space, ⇥ a tab and NBSP a literal nonbreaking space.
A final newline is implicit.

| Change | Against 15d0005 | Against ccfa39b | Example |
| --- | ---: | ---: | --- |
| Inherited release difference | 0 | 110,828 | NBSP alone on a line |
| Short lined fence | 2,472 | 1,922 | <code>____⏎⏎a⏎___⏎⏎____</code> |
| Image before a hard break | 1,788 | 1,468 | <code>![a](u)·&#92;⏎**</code> |
| Escape of a pipe-led header | 1,330 | 204 | <code>&#92;&#124;⏎---&#124;</code> |
| Definition marker above a lined fence | 156 | 156 | <code>: d⏎___</code> |
| Bare or malformed marker above a lined fence | 574 | 574 | <code>* i⏎-⏎___</code> |
| Blank line in a list | 888 | 888 | <code>- *a⏎···</code> |
| Backtick in the info of a header candidate | 234 | 234 | <code>&#96;&#96;&#96; a&#96;b⏎____</code> |
| Grid's indexed cell end | 48 | 48 | <code>:::⏎x⏎--⏎b&#96;⏎==⏎:::</code> |
| Metadata opener at a cell's edge | 4 | 4 | <code>&#124; &lt;m data-x="" &#124; x &#124;⏎&#124; - &#124; - &#124;</code> |
| Caption padding diagnostic | 144 | 144 | <code>![a](u)&#92;⏎**</code> followed by NBSP |
| Resource extent at an escaped backslash | 4 | 4 | <code>- &amp;#x20; &lt;m video&gt;[a](u)⇥&#92;&#92;&amp;nbsp;⏎···*c*&lt;/m&gt;</code> |
| Pipe guard and short fence | 106 | 102 | <code>____⏎⏎&#92;&#124;⏎&#124;:-:&#124;⏎___⏎a⏎____</code> |
| Definition marker and short fence | 2 | 2 | <code>____⏎⏎&amp;nbsp;⏎&#124; -- &#124; x &#124;⏎___⏎: &#124; &lt;/m&gt;⏎____</code> |
| Malformed marker and short fence | 2 | 2 | <code>Box t⏎_____⏎2.5⏎____⏎- i⏎#h⏎-·⏎_____</code> |
| Backtick header and malformed marker | 2 | 2 | <code>___⏎⏎-·⏎+⏎_____⏎:x⏎&#96;&#96;&#96; a&#96;b⏎___</code> |
| **Total** | **7,754** | **116,582** | |

The explicit `-x` container keeps its type in all four modes. The
derived header test changes the bare-marker and backtick-info cases. The
Grid, cell extent and resource diagnostic rows are observable consequences
of the corresponding parser fixes.

That historical comparison included three changes from invalid input to
successful parses. Bare, empty, task-only and out-of-range list markers could
become typed headers. Raw backtick pairing could hide a real Grid separator,
even when both backticks belonged to link titles. Blank lines in lists could
admit a nested marker and could also let a block ID attach across a blank.
The reader comparison below distinguishes these outcomes.

The two canonical-document samples contained 15,574 and 15,640 distinct
documents written by ccfa39b. Respectively 19 and 10 failed the current
strict parse, all for the previously decided paragraph-initial download.
The fixed tests also cover the release-canonical typed definition marker
whose current form separates the list from the anonymous container.

Three closure seeds of 120,000 block fragments exercised the writer. The
known cell-count diagnostic remains reachable. On seed 3 two sources also
reproduced the release writer's nested-emphasis fault. The test admits that
diagnostic only when the isolated inline reader independently produces it on
the written line.

## The remaining block readers

### Grid ownership and work

GFM row splitting in cmark-gfm and pulldown-cmark requires an escaped pipe
inside code. Section 2.7.7 instead gives an entire subdivision line to the
inline code span that crosses it. The implementation follows the existing
text-range pattern. The reverse container index records raw candidates,
literal jumps and the matching outer fence. A confirmed table owns its pipe
rows, including rows that would open a fence or comment on their own.

Within a claimed fenced body, only a baseline paragraph can carry code across
a candidate. The structural pass uses the same line, list-extent, text-block
and hard-break decisions as the child readers. In a soft-break run containing
candidates and backticks, a forward cursor asks the same equal-length,
scope-bounded code-span lookup as the inline reader. Complete single-line
tokens can be skipped. A multiline link or wrapper enters its inline body
and resumes after its closing syntax. Only a code span can advance this cursor
across a marker. A visible marker clears the scopes for the next cell.

Claimed bodies are disjoint even when recovery resumes inside a failed
container. Their paragraph runs are disjoint too. Each lexical scope is
pushed and popped at most once. The cursor and marker index only advance
and each kind of closer or destination builds at most one table per run.
The shallow pass and the deep parse therefore cost a constant number of
visits per input unit. The child parser builds each final cell once.
The separate recovery sweep after a geometry error remains outside this
measurement claim about disjoint recognition.

An independent composition check placed 9,103 accepted standalone cell
samples beside a second cell and compared each Grid cell with its
standalone tree. All matched, including labels and nested wrappers. The
regression tests also cover a real span crossing the only subdivision
line, backticks in each literal token, and blank padding after a quote.
Two marker probes found zero escaped subdivision lines in the outputs of
6,461 and 6,328 accepted bodies, from 58,680 and 58,683 distinct inputs.
All 43 directly constructed Grid trees round-tripped in strict mode using
structural tree equality, which ignores object property order.

| Normal parse family | Series | Three sizes | Peak steps/unit | Peak marginal steps/unit |
| --- | ---: | --- | ---: | ---: |
| Earlier inline and cell | 16 | 128–512 | 8.25 | 8.25 |
| Block lookahead | 24 | 512–2,048 | 27.23 | 27.78 |
| Second review | 50 | 2,048–8,192 | 9.48 | 9.48 |
| Line classifier | 32 | 2,048–8,192 | 17.85 | 17.94 |
| Grid and list readers | 7 | 2,048–8,192 | 15.03 | 15.05 |
| Inline research families | 43 | 32–128 | 6.58 | 6.59 |
| Table inline families | 11 | 32–128 | 7.89 | 7.93 |
| Structural families | 41 | 4,096–16,384 | 9.00 | 9.00 |

All 1,344 parses across these 224 series passed with recovery off and on.
The absolute bound is 32 × UTF-16 units + 256. The marginal bound is 32
additional steps per additional unit in each doubling interval.

### Observable differences in four modes

Seeds 20261129 and 7 supplied 79,781 and 79,685 inputs respectively after
deduplicating within each stream. The streams include all 784 conformance
cases (772 distinct sources), 16 realistic documents, generated documents,
block, table, edge, header and typed-label fragments, and reader regressions.
Both corpora had zero differences against both baselines. Each comparison
includes status, full diagnostics and ranges, annotated semantic or recovery
trees, and public formatter output. Each distinct (source, mode) counts once
across streams and seeds.

The first table attributes changes using isolated builds enabling one reader
decision at a time. The second accounts for release differences whose entire
snapshot already matched the reviewed build. An “invalid → ok” row includes
strict acceptance of a newly canonical spelling. All other rows exclude
those transitions. Examples omit the final LF and use ⏎ for line boundaries,
· for spaces where significant, ⇥ for tabs and NBSP for U+00A0.

| Reader change | Against `0cfc3b9` | Against `ccfa39b` | Example |
| --- | ---: | ---: | --- |
| List marker error above a lined fence | 764 | 160 | <code>-⏎___⏎⏎x⏎___</code> |
| Header baseline and canonical introducer | 316 | 316 | <code>⇥#·h⏎___⏎⏎x⏎___</code> |
| Thematic break at a list sibling or continuation | 670 | 662 | <code>-·"⏎-·---</code> |
| Thematic break at a list sibling or continuation (invalid → ok) | 360 | 356 | <code>-·"⏎-·---</code> |
| ID after a trailing list blank | 28 | 16 | <code>-·a⏎⏎{#id}</code> |
| Blank content in an item literal | 28 | 28 | <code>-·a⏎··&#96;&#96;&#96;⏎⇥⏎··&#96;&#96;&#96;⏎-·b</code> |
| Blank content in an item literal (invalid → ok) | 4 | 4 | <code>-·a⏎··&#96;&#96;&#96;⏎⇥⏎··&#96;&#96;&#96;⏎-·b</code> |
| Decoded padding exposes a task-shaped link | 44 | 44 | <code>-·&amp;nbsp;[x](u)</code> |
| Quote attribution at a Grid boundary | 6 | 6 | <code>:::⏎&gt;·q⏎--··⏎x⏎:::</code> |
| Quote attribution at a Grid boundary (invalid → ok) | 2 | 2 | <code>:::⏎&gt;·q⏎--·&amp;#32;⏎--⏎x⏎:::</code> |
| Grid separator outside an inline code span | 1,488 | 1,350 | <code>:::⏎[a](u·"&#96;")⏎--⏎[b](v·"&#96;")⏎--⏎c⏎:::</code> |
| Grid separator outside an inline code span (invalid → ok) | 586 | 588 | <code>:::⏎[a](u·"&#96;")⏎--⏎[b](v·"&#96;")⏎--⏎c⏎:::</code> |
| Table body owns an apparent literal opener | 8 | 8 | <code>:::⏎⏎&#124;·a·&#124;·b·&#124;⏎&#124;·-·&#124;·-·&#124;⏎~~~·&#124;·x⏎:::</code> |
| Table body owns an apparent literal opener (invalid → ok) | 8 | 8 | <code>:::⏎⏎&#124;·a·&#124;·b·&#124;⏎&#124;·-·&#124;·-·&#124;⏎~~~·&#124;·x⏎:::</code> |
| Cell containing only blank lines | 588 | 588 | <code>:::⏎⏎--⏎=⏎:::</code> |
| Grid separator and blank-only cell | 8 | 8 | <code>:::⏎·⏎==⏎[^n]:·n·&#96;c⏎==⏎[^n]⏎==⏎#·h⏎:::</code> |
| **Differences involving the current readers** | **4,908** | **4,144** | |

For example, a leading tab before a heading marker now gives a paragraph and
an anonymous container in normal mode. Strict parsing reports the canonical
spelling. Six strict results previously failed inside the formatter, and six
more reached that failure with list punctuation and a tab. These are included
in the header and list-marker rows respectively. A task-shaped link in the
first position of an untasked item is checked after its paragraph strips
decoded padding, using the same predicate as validation.

The following release differences each matched a historical build. Rows
through the writer guards use the first sampled revision that reproduces
the complete snapshot. The later classifier changes were also isolated
within `0cfc3b9` to distinguish their causes.

| Inherited change | Against `ccfa39b` | Example |
| --- | ---: | --- |
| Earlier inline run tables and label scopes | 496 | <code>p⏎&lt;m·group=g&gt;[a](u)\⏎_c_</code> |
| Earlier inline run tables and label scopes (invalid → ok) | 10 | <code>![a](u)&lt;m·data-x="&#124;"&gt;&#124;\\:](*&lt;/m&gt;:\⏎**</code> |
| Inline tokens in a table row | 16 | <code>&#124;·[a&#124;b](u·"")·&#124;⏎&#124;·-·&#124;</code> |
| Inline tokens in a table row (invalid → ok) | 4 | <code>&#124;·[a&#124;b](u·"")·&#124;⏎&#124;·-·&#124;</code> |
| Block resource recognition and label extent | 24,924 | <code>![\⏎*c</code> |
| Block resource recognition and label extent (invalid → ok) | 506 | <code>![\⏎*c</code> |
| Block lookahead, handoff and paragraph extent | 12,318 | <code>NBSP</code> |
| Break at the edge of an inline scope | 656 | <code>[⏎b](u)</code> |
| Paragraph breaks in an inline download label | 468 | <code>x·&lt;m·download&gt;[a⏎b](u)&lt;/m&gt;</code> |
| Paragraph breaks in an inline download label (invalid → ok) | 128 | <code>x·&lt;m·download&gt;[a⏎b](u)&lt;/m&gt;</code> |
| Lined fence ends the text range | 1,080 | <code>#·h⏎·p⏎___</code> |
| Lined fence ends the text range (invalid → ok) | 2 | <code>·p⏎___⏎⏎q⏎___</code> |
| Decoded paragraph padding and exposed edges | 71,520 | <code>&amp;Tab;</code> |
| Decoded paragraph padding and exposed edges (invalid → ok) | 260 | <code>![a](u)·\⏎*c*&amp;nbsp;</code> |
| Table-header guard and declined rows | 606 | <code>---\&#124;⏎--&#124;--</code> |
| Table-header guard and declined rows (invalid → ok) | 46 | <code>^a&#124;b^⏎--\&#124;--</code> |
| Short fence and its paragraph range | 1,892 | <code>____⏎⏎&lt;⏎*c*⏎___⏎____</code> |
| Short fence and its paragraph range (invalid → ok) | 8 | <code>____⏎⏎\*&amp;#124;&#96;⏎&#124;:-:&#124;⏎___⏎$&#96;&#124;&#96;$&#96;&lt;http://x&#124;y&gt;⏎____</code> |
| Resource padding at an escaped backslash | 4 | <code>-·&amp;#x20;·&lt;m·video&gt;[a](u)⇥\\&amp;nbsp;⏎···*c*&lt;/m&gt;</code> |
| Writer guards for paragraph lines and their successors | 1,634 | <code>&#124;##&#124;⏎--\&#124;--</code> |
| Writer guards for paragraph lines and their successors (invalid → ok) | 24 | <code>![a](u)\⏎\**</code> |
| Header candidate above a short fence in a lined body | 4 | <code>Box·t⏎_____⏎===⏎___⏎NBSP⏎____⏎_____</code> |
| Blank lines in a list | 1,196 | <code>-·*a⏎···</code> |
| Definition marker over a lined fence | 168 | <code>:·d⏎___</code> |
| Backtick in the info of a header candidate | 226 | <code>&#96;&#96;&#96;·a&#96;b⏎____</code> |
| Indexed end of a real code span in a Grid | 12 | <code>:::⏎a·&#96;code⏎--⏎more&#96;·b⏎--⏎c⏎:::</code> |
| Indexed end of a real code span in a Grid (invalid → ok) | 4 | <code>:::⏎a·&#96;code⏎--⏎more&#96;·b⏎--⏎c⏎:::</code> |
| Padding after a caption carrier | 144 | <code>![a](u)\⏎**NBSP</code> |
| Metadata opener cut at a cell edge | 4 | <code>&#124;·&lt;m·data-x=""·&#124;·x·&#124;⏎&#124;·-·&#124;·-·&#124;</code> |
| **Inherited differences** | **118,360** | |

In total, **4,908** pairs differed from `0cfc3b9` and **122,504** from
`ccfa39b`. Of these, respectively **960** and **1,950** changed from invalid
to successful parses. Across the two baselines 123,268 distinct pairs
differed from at least one. No sampled difference fell outside these classes.

### Canonical documents and closure

The source streams yielded 17,334 and 17,459 distinct documents respectively
that the release both wrote and read strictly as the original tree. The
previously decided paragraph-initial download accounted for 19 and 10
canonical losses. The previously decided definition marker above a lined
fence accounted for one more in each seed. Every other document parsed
strictly to the same tree and formatted to the same bytes. An independent
stream of 100,000 trees per seed supplied another 77,105 and 76,823 distinct
release-canonical documents within the respective streams. All passed.

The closure test requires a table escaping failure to reproduce on the table
alone and checks closure after replacing the tables. A nested-emphasis
diagnostic must reproduce on the unguarded inline planner's actual line.
A different inline tree must reproduce through the standalone inline reader
and account for the complete tree difference. The remaining validation
admissions isolate an unplannable inline sequence, an empty starting quote
level, or lists split by an extracted footnote and check the repaired tree.

## Container, cell and item boundaries

The acceptance run compared status, error category, message and UTF-16 range,
and the semantic or recovery tree in normal and strict mode, each with recovery
off and on. Each generated stream used `generatedSources(8000, seed)` followed
by `ownerFragments(20000, seed)` from `0d4b6a1`, retaining each source at its
first occurrence. This samples both versions of the table-owner generator.

| Input stream | Distinct sources | Changed sources vs. `44c7ff1` | vs. `0cfc3b9` | vs. `ccfa39b` |
| --- | ---: | ---: | ---: | ---: |
| Conformance and realistic corpora | 786 | 10 | 10 | 10 |
| Review inputs | 81 | 10 | 47 | 38 |
| Generated, seed 20261130 | 90,417 | 13,977 | 13,357 | 21,353 |
| Generated, seed 7 | 90,292 | 13,907 | 13,459 | 21,367 |

The ten corpus changes are recovery of invalid Grids. Each now includes its
closer in a single error block. The corpus first diagnostics and accepted
trees agree across all four states.

The following counts are (source, mode) pairs, deduplicated within each stream.
Each differing pair is attributed once per baseline. For the new decisions,
comparison with the sketch and with the previous item reader in isolation
distinguishes item handover from Grid recovery and first-cell ID scope. For
earlier decisions, the comparison uses the first sampled revision with the
same snapshot and, in the two classifier revisions, successive substitutions
of the earlier reader rules. A row identifies the controlling difference
when a source exercises several rules. Examples use ⏎ for a line ending,
· for space and ⇥ for tab.

| Observable change | `44c7ff1` | `0cfc3b9` | `ccfa39b` | Example |
| --- | ---: | ---: | ---: | --- |
| Fault in a body before a missing closer | 69,616 | 58,232 | 58,548 | <code>:::⏎&#96;&#96;&#96;⏎:::</code> |
| Fault in a cell before Grid geometry | 22,070 | 14,482 | 15,012 | <code>:::⏎&#96;⏎::⏎:::</code> |
| Grid geometry and recovery through its closer | 5,516 | 5,516 | 5,516 | <code>:::⏎::⏎:::</code> |
| S1. Line above a table separator belongs to another block | 3,632 | 0 | 0 | <code>___⏎⏎-·i⏎··h·&#124;·i⏎-·&#124;·-⏎~~~·a&#124;b⏎~~~⏎___</code> |
| ID scope or consumed range of the first fenced slot | 1,270 | 1,236 | 1,238 | <code>:::⏎{#i}⏎[a⏎:::</code> |
| Diagnostic range of the body or cell read | 860 | 596 | 744 | <code>:::⏎&#96;x⏎==··⏎y&#96;⏎:::</code> |
| Earlier fault while reading an item | 696 | 688 | 688 | <code>-·&gt;·⏎······-·m</code> |
| Later diagnostics or recovery after a body fault | 568 | 568 | 568 | <code>____⏎____⏎&#96;&#96;&#96;⏎____</code> |
| S2. Table row in an item | 388 | 388 | 388 | <code>-·i⏎⏎··h·&#124;·i⏎··&#124;·-·&#124;·-·&#124;⏎··~~~·&#124;·x⏎····-·n</code> |
| Extent of a failed item or its literal | 128 | 104 | 68 | <code>-·~~~⏎</code> |
| Later recovery after an unclosed opener | 30 | 30 | 30 | <code>:::⏎___⏎&#96;&#96;&#96;·&#124;·x⏎&lt;⏎___⏎··&#124;·a·&#124;·b·&#124;⏎[^n]:·d</code> |
| Indexed container and cell boundaries | 0 | 9,490 | 8,962 | <code>:::⏎b&#96;⏎--⏎⏎:::</code> |
| Paragraph code-span ownership of a separator | 0 | 3,206 | 3,162 | <code>:::⏎&#96;x⏎==⏎y&#96;⏎:::</code> |
| List marker error above a lined fence | 0 | 2,270 | 590 | <code>-⏎____</code> |
| Decoded padding exposes a task-shaped link | 0 | 1,018 | 1,018 | <code>-·NBSP[x](u)</code> |
| List siblings, thematic breaks and literal indentation | 0 | 974 | 946 | <code>-·a⏎-·--</code> |
| Header baseline and canonical introducer | 0 | 912 | 890 | <code>:⇥d⏎___</code> |
| Visible marker in an ordinary fenced paragraph | 0 | 504 | 504 | <code>:::⏎$&#96;a&#96;b&#96;$⏎::⏎--&gt;⏎:::</code> |
| Cell containing only blanks | 0 | 188 | 188 | <code>:::⏎⏎--⏎p⏎:::</code> |
| Quote attribution at a Grid separator | 0 | 168 | 128 | <code>:::⏎&gt;·q⏎--··⏎x⏎:::</code> |
| Blank separates a list from its ID | 0 | 44 | 20 | <code>-·a⏎⏎{#id}</code> |
| Canonical header with a tab in strict mode | 0 | 28 | 28 | <code>⇥#·h⏎___⏎x⏎___</code> |
| Decoded whitespace at paragraph and break edges | 0 | 0 | 31,508 | <code>&amp;nbsp;#⏎&#124;</code> |
| Resource recognition and label extent | 0 | 0 | 11,544 | <code>![\⏎*c</code> |
| Block lookahead and paragraph extent | 0 | 0 | 6,066 | <code>NBSP</code> |
| Lined fence ends a text range | 0 | 0 | 3,998 | <code>·p⏎____</code> |
| Short fence and paragraph continuation | 0 | 0 | 1,792 | <code>____⏎⏎---&#96;&#124;⏎&#124;⏎___⏎:⏎____</code> |
| End of the indexed cell containing a literal marker | 0 | 0 | 1,570 | <code>:::⏎&gt;·q⏎--··⏎*x⏎x⏎:::</code> |
| Marker inside a cell literal | 0 | 0 | 1,004 | <code>:::⏎a·&#96;x⏎==⏎y&#96;·b⏎::⏎&gt;·q·&#96;x⏎:::</code> |
| Whitespace-only line in an item | 0 | 0 | 572 | <code>-·a⏎·⏎-·b</code> |
| Candidate above a shorter lined fence | 0 | 0 | 384 | <code>Box·t⏎____⏎::⏎___⏎⏎x⏎___⏎____</code> |
| Guards on finished paragraph lines | 0 | 0 | 280 | <code>![](u)\⏎\**</code> |
| Table-header guard and declined rows | 0 | 0 | 268 | <code>[x\&#124;⏎--\&#124;--</code> |
| Inline run tables and label scopes | 0 | 0 | 208 | <code>p⏎&lt;m·lang=en&gt;[b&#124;c](v)\⏎**</code> |
| Break at the edge of an inline scope | 0 | 0 | 184 | <code>[a⏎![⏎b](u)</code> |
| Definition marker above a lined fence | 0 | 0 | 174 | <code>:·d⏎___</code> |
| Backtick in fence info above a lined fence | 0 | 0 | 72 | <code>-·&#96;&#96;&#96;·a&#96;b⏎··____</code> |
| Caption carrier ending in padding | 0 | 0 | 44 | <code>p⏎![a](u)\⏎*c*&amp;nbsp;⏎q</code> |
| **Total** | 104,774 | 100,642 | 158,904 | |

In normal mode S1 accounts for 783 invalid sources becoming valid and 250
accepted sources changing tree, counted within streams. Both older baselines
already give those trees. S2 accounts for 54 becoming valid, six changing
tree and ten becoming invalid against `44c7ff1`. All 1,093 new or changed
accepted trees validated, lay within their parent ranges, retained no exposed
separator as text, and reparsed in both modes with byte-stable output.

### Release-canonical documents

The release formatted and strictly reread 564 distinct canonical documents
from the corpora, 29 from the reviews and 23,374 and 23,639 from the generated
streams. Respectively 0, 4, 14 and 17 failed to reproduce the same tree and
bytes on this build. Every one also failed on `44c7ff1`. The cases involve a
paragraph-initial download, a definition or malformed list marker above a
lined fence, or a quote postfix at a Grid separator. The malformed ordered
TYPE with ten digits is the fourth review's open classifier finding.

| Release-canonical loss | Review inputs | Seed 20261130 | Seed 7 |
| --- | ---: | ---: | ---: |
| Paragraph-initial download | 0 | 7 | 6 |
| Definition marker over a lined fence | 2 | 2 | 3 |
| Bare definition marker over a lined fence | 1 | 3 | 3 |
| Out-of-range ordered TYPE | 1 | 0 | 1 |
| Quote postfix at a Grid separator | 0 | 2 | 4 |

Five sources accepted by both the release and `44c7ff1` became invalid in
normal mode. In each, the first baseline fence after a comment-looking table
row closes the lined container.

- <code>___⏎⏎-·i⏎⏎··h·&#124;·i⏎··&#124;·-·&#124;·-·&#124;⏎··&lt;!--·&#124;·y⏎___⏎··z·--&gt;⏎w⏎___⏎⏎#·next⏎⏎p</code>
- <code>___⏎⏎-·i⏎⏎··h·&#124;·i⏎··&#124;·-·&#124;·-·&#124;⏎··&lt;!--·&#124;·y⏎___⏎··z·--&gt;⏎w·&#96;k&#96;⏎___⏎⏎#·next⏎⏎p</code>
- <code>___⏎⏎-·i⏎⏎··h·&#124;·i⏎··&#124;·-·&#124;·-·&#124;⏎··&#124;·a·&#124;·b·&#124;⏎··&lt;!--·&#124;·y⏎___⏎··z·--&gt;⏎··w⏎___</code>
- <code>___⏎⏎-·i⏎··h·&#124;·i⏎···&#124;·-·&#124;·-·&#124;⏎··a·&#124;·b⏎··&lt;!--·&#124;·y⏎___⏎--⏎··z·--&gt;⏎··w⏎___</code>
- <code>___⏎⏎1.·o⏎···h·&#124;·i⏎··&#124;·-·&#124;·-·&#124;⏎··&lt;!--·&#124;·y⏎___⏎--⏎··z·--&gt;⏎··w⏎___⏎⏎#·next⏎⏎p</code>

<details>
<summary>Every release-accepted source rejected by the build, including inherited changes</summary>

Each number identifies one source by its zero-based position in the stream
defined above. The review positions index the distinct sources of
`sketch2/review-inputs.json` in file order. The corpora have no losses.
Recovery gives the same status for every entry. Each position appears under
the mode or modes in which release acceptance was lost.

reviews-0, normal (13 sources)

```text
4 21 22 23 24 25 31 36 39 58 59 60 61
```

reviews-0, normal and strict (2 sources)

```text
54 72
```

generated-20261130, normal (1,897 sources)

```text
623 2676 3384 3807 4769 5124 5371 5443 6842 7025 7977 8631 14448 14648 15532 15533 15648 15649 15692 15693
16026 16027 16074 16075 16318 16319 16486 16487 16564 16565 16650 16651 17044 17045 17436 17437 17706 17707
17944 17945 18392 18393 18608 18609 18862 18863 19192 19193 19832 19833 20076 20077 20418 20419 20812 20813
21526 21527 21686 21687 21734 21735 22120 22121 22148 22149 22180 22181 22226 22227 22266 22267 22402 22403
22492 22493 22574 22575 22748 22749 22799 22904 22908 23399 23492 24069 24132 24170 24556 24637 24842 25268
25416 25821 25825 25979 26465 26597 26605 26695 27212 27493 27590 27612 27628 27732 28062 28163 28536 28937
29061 29170 29250 29342 29620 30016 30031 30103 30256 30410 30455 30558 30751 30753 30891 30921 31171 31388
31704 31834 31850 32199 32251 32364 32369 32394 32513 32600 32880 33136 33252 33307 33905 34106 34123 34165
34188 34904 35138 35276 35323 35326 35338 35358 35581 35670 35990 36034 36095 36618 36741 36910 37058 37261
37271 37289 37570 37916 38252 38353 38451 38516 38796 39008 39011 39092 39372 39529 39581 39714 39771 39803
39812 39846 39991 39994 40071 40118 40134 40314 40542 40720 40756 40784 40826 40832 40834 41144 41203 41248
41375 41418 41440 41481 41548 41553 41624 41784 41855 41918 41958 41959 41972 42030 42040 42187 42260 42359
42366 42367 42428 42560 42568 42612 42669 42721 42808 42838 42933 43054 43150 43227 43233 43308 43322 43324
43428 43440 43512 43564 43859 43886 43918 44018 44057 44081 44154 44172 44201 44341 44454 44493 44541 44560
44567 44705 44789 44901 44925 44959 45058 45070 45169 45182 45183 45272 45301 45452 45543 45667 45748 45795
45798 45902 46028 46058 46064 46065 46141 46159 46170 46386 46588 46649 46654 46656 46703 46706 46711 46717
46722 46725 46726 46727 46731 46734 46737 46749 46762 46763 46772 46773 46781 46788 46798 46799 46809 46823
46827 46831 46832 46833 46834 46840 46880 46881 46884 46885 46890 46893 46902 46905 46906 46925 46927 46933
46940 46941 46957 46960 46964 46965 46966 46980 46983 46985 46986 46988 46993 47004 47005 47006 47027 47031
47032 47034 47036 47039 47040 47046 47050 47054 47055 47061 47072 47075 47078 47085 47091 47092 47100 47101
47103 47104 47106 47115 47116 47117 47118 47123 47124 47129 47133 47140 47146 47159 47162 47164 47168 47192
47208 47218 47227 47234 47237 47240 47243 47245 47256 47257 47261 47265 47271 47273 47281 47285 47288 47296
47297 47305 47311 47315 47317 47325 47326 47327 47335 47342 47347 47351 47352 47355 47358 47366 47369 47377
47378 47390 47392 47398 47401 47406 47408 47438 47441 47443 47450 47456 47457 47458 47462 47477 47483 47496
47501 47502 47506 47507 47514 47516 47521 47535 47543 47547 47552 47557 47559 47567 47571 47582 47585 47588
47592 47593 47599 47611 47618 47622 47623 47627 47633 47635 47636 47637 47638 47639 47651 47660 47665 47672
47673 47674 47686 47694 47695 47703 47706 47712 47718 47720 47729 47735 47743 47747 47752 47754 47755 47764
47778 47787 47804 47808 47812 47820 47829 47830 47832 47834 47838 47841 47842 47843 47857 47859 47860 47861
47863 47869 47870 47871 47880 47884 47889 47894 47906 47908 47910 47915 47918 47929 47933 47945 47954 47958
47960 47969 47977 47979 47988 47991 47994 47996 47998 48006 48012 48016 48021 48027 48028 48043 48044 48045
48046 48047 48050 48056 48057 48063 48078 48088 48089 48090 48094 48105 48110 48111 48116 48126 48129 48143
48148 48151 48153 48158 48176 48180 48182 48183 48185 48189 48191 48192 48196 48203 48214 48220 48225 48239
48244 48245 48247 48249 48250 48252 48263 48273 48274 48278 48280 48287 48305 48307 48314 48328 48335 48342
48344 48348 48355 48365 48370 48373 48374 48375 48379 48387 48393 48394 48401 48408 48410 48415 48416 48425
48426 48429 48434 48441 48449 48451 48456 48461 48462 48490 48509 48510 48511 48529 48530 48534 48535 48539
48555 48558 48574 48577 48578 48583 48596 48611 48614 48618 48619 48621 48626 48628 48630 48631 48633 48640
48650 48651 48658 48659 48662 48663 48664 48671 48677 48682 48688 48690 48691 48694 48698 48702 48712 48716
48718 48724 48728 48730 48732 48739 48741 48761 48763 48765 48766 48772 48778 48787 48788 48794 48795 48796
48797 48800 48801 48804 48810 48812 48813 48814 48819 48830 48841 48842 48843 48844 48845 48846 48848 48851
48858 48864 48871 48875 48877 48878 48882 48887 48890 48895 48900 48904 48906 48915 48924 48925 48927 48930
48945 48946 48949 48950 48951 48955 48957 48958 48970 48974 48975 48989 48995 48996 48999 49001 49014 49015
49017 49023 49025 49031 49032 49039 49047 49049 49053 49055 49057 49059 49076 49082 49086 49090 49093 49096
49097 49102 49109 49110 49111 49113 49122 49131 49136 49158 49165 49167 49172 49176 49185 49187 49191 49195
49203 49217 49234 49240 49244 49248 49258 49272 49278 49280 49291 49300 49301 49303 49309 49314 49316 49320
49326 49343 49346 49351 49352 49353 49354 49359 49367 49376 49380 49382 49384 49385 49386 49388 49390 49393
49399 49400 49402 49403 49404 49406 49408 49409 49411 49415 49416 49427 49431 49441 49447 49454 49460 49464
49469 49470 49484 49486 49490 49496 49502 49517 49521 49527 49529 49533 49549 49556 49561 49571 49588 49593
49595 49599 49603 49608 49610 49620 49621 49627 49628 49630 49641 49642 49646 49650 49653 49655 49656 49680
49682 49701 49707 49710 49711 49712 49714 49717 49724 49736 49737 49738 49742 49744 49748 49749 49750 49752
49766 49767 49770 49780 49796 49806 49807 49811 49815 49816 49821 49825 49826 49833 49835 49842 49855 49856
49858 49868 49871 49877 49882 49883 49884 49890 49892 49908 49911 49915 49916 49917 49922 49923 49925 49926
49931 49934 49938 49940 49948 49964 49970 49971 49972 49973 49986 49988 49992 49995 50000 50021 50030 50042
50043 50045 50056 50059 50073 50077 50084 50086 50090 50095 50098 50099 50100 50104 50108 50109 50115 50119
50122 50125 50126 50129 50135 50138 50140 50142 50145 50148 50161 50163 50166 50172 50185 50189 50190 50192
50200 50202 50204 50205 50210 50216 50218 50219 50221 50226 50228 50230 50239 50241 50242 50243 50244 50245
50250 50251 50260 50270 50272 50280 50281 50284 50288 50295 50296 50304 50307 50308 50310 50313 50317 50323
50336 50353 50356 50358 50364 50365 50375 50376 50380 50384 50395 50397 50402 50416 50417 50424 50427 50431
50436 50440 50441 50443 50444 50446 50453 50464 50470 50471 50473 50480 50499 50500 50514 50519 50520 50529
50537 50544 50546 50549 50555 50566 50572 50573 50576 50579 50581 50589 50591 50613 50618 50633 50634 50637
50642 50644 50645 50650 50659 50662 50663 50676 50689 50697 50707 50714 50717 50720 50737 50764 50770 50771
50772 50773 50778 50780 50788 50791 50807 50816 50825 50839 50840 50848 50849 50850 50852 50854 50862 50872
50880 50886 50889 50891 50896 50897 50899 50910 50916 50920 50925 50929 50931 50938 50947 50950 50963 50966
50973 50976 50979 50980 50982 50984 50986 50988 50989 50995 50999 51000 51011 51013 51016 51024 51025 51028
51031 51044 51047 51052 51053 51058 51059 51070 51072 51079 51081 51083 51091 51093 51095 51115 51117 51122
51129 51130 51132 51140 51143 51155 51163 51164 51166 51171 51183 51194 51196 51204 51211 51215 51222 51227
51230 51236 51241 51243 51246 51254 51262 51273 51283 51289 51292 51303 51304 51308 51312 51316 51319 51326
51329 51335 51340 51361 51362 51364 51376 51381 51387 51391 51394 51399 51402 51404 51408 51414 51418 51425
51432 51434 51467 51468 51471 51472 51478 51481 51482 51486 51495 51496 51501 51503 51514 51517 51519 51531
51534 51535 51537 51550 51558 51562 51569 51570 51572 51577 51585 51589 51590 51591 51592 51598 51600 51604
51606 51611 51612 51613 51614 51618 51619 51623 51629 51633 51636 51639 51642 51652 51653 51665 51666 51676
51678 51679 51681 51689 51691 51692 51694 51705 51706 51714 51724 51727 51741 51742 51756 51759 51763 51764
51765 51767 51769 51772 51779 51785 51786 51794 51804 51807 51809 51810 51811 51813 51841 51842 51855 51857
51864 51870 51876 51877 51879 51885 51892 51893 51894 51901 51910 51921 51922 51923 51924 51934 51937 51940
51941 51946 51948 51949 51955 51961 51981 51995 51998 52001 52004 52007 52012 52016 52017 52018 52022 52034
52040 52041 52045 52047 52054 52055 52067 52068 52084 52085 52092 52093 52096 52107 52111 52121 52122 52124
52130 52133 52141 52145 52149 52150 52157 52161 52165 52174 52181 52193 52196 52214 52216 52217 52224 52226
52230 52232 52237 52245 52246 52247 52249 52255 52262 52265 52270 52273 52275 52277 52280 52286 52287 52303
52310 52314 52328 52330 52331 52350 52360 52362 52380 52381 52389 52392 52396 52397 52400 52401 52404 52405
52408 52411 52419 52426 52433 52435 52438 52440 52444 52452 52453 52456 52458 52463 52466 52467 52470 52481
52483 52490 52492 52493 52501 52507 52512 52513 52515 52519 52521 52535 52539 52542 52549 52551 52560 52563
52565 52566 52567 52568 52580 52584 52587 52588 52589 52591 52594 52599 52602 52618 52620 52632 52643 52644
52647 52651 52653 52655 52663 52669 52675 52679 52694 52695 52703 52706 52709 52714 52724 52728 52736 52745
52747 52756 52764 52777 52780 52790 52794 52796 52802 52806 52815 52816 52837 52850 52856 52864 52870 52871
52872 52878 52881 52885 52898 52904 52915 52920 52924 52929 52931 52938 52939 52941 52944 52957 52959 52963
52968 52973 52981 52993 53002 53007 53018 53023 53033 53036 53046 53049 53051 53054 53059 53066 53072 53073
53075 53078 53082 53084 53085 53091 53099 53100 53110 53112 53121 53130 53135 53154 53160 53161 53167 53168
53175 53197 53203 53207 53208 53209 53211 53213 53214 53217 53225 53228 53229 53231 53242 53253 53257 53259
53262 53269 53271 53276 53277 53278 53284 53300 53308 53313 53325 53333 53334 53335 53337 53341 53342 53349
53363 53373 53390 53398 53404 53414 53415 53418 53420 53422 53430 53432 53435 53436 53439 53454 53455 53464
53471 53475 53477 53488 53490 53506 53507 53508 53509 53513 53515 53518 53523 53530 53536 53547 53549 53552
53562 53567 53572 53575 53588 53590 53596 53606 53611 53613 53632 53635 53642 53643 53650 53655 53658 53659
53662 53663 53667 53684 53692 53699 53703 53713 53729 53735 53736 53738 53740 53762 53768 53774 53776 53782
53783 53786 53797 53801 53802 53806 53807 53810 53815 53819 53824 53842 53844 53845 53847 53853 53854 53867
53868 53869 53874 53875 53876 53881 53903 53908 53916 53917 53924 53925 53928 53930 53932 53938 53939 53942
53951 53954 53973 53991 53993 53997 53998 54000 54021 54025 54030 54038 54045 54047 54063 54067 54078 54079
54082 54083 54084 54085 54086 54090 54091 54095 54097 54103 54116 54118 54120 54128 54129 54134 54137 54138
54139 54158 54172 54182 54190 54196 54200 54201 54202 54210 54219 54222 54239 54247 54266 54275 54288 54301
54305 54306 54308 54309 54313 54321 54329 54342 54344 54349 54350 54353 54356 54360 54370 54377 54381 54383
54384 54389 54393 54401 54402 54404 54420 54456 54559 54576 54694 54828 54939 54992 55053 55060 55289 55306
55677 56216 56280 56317 56428 56752 56768 57053 57251 57466 57473 57571 57590 57652 57756 57861 58189 58195
58236 58611 58865 58972 59077 59186 59303 59654 59738 59848 59859 60104 60105 60138 60191 60256 60542 60692
60869 60912 61051 61057 61095 61135 61253 61263 61317 61407 61563 61583 61728 61744 61930 62025 62207 62358
62369 62370 62374 62376 62377 62381 62391 62393 62399 62402 62403 62408 62413 62415 62419 62426 62428 62429
62430 62436 62437 62444 62449 62464 62465 62473 62484 62495 62501 62506 62539 62594 62694 62795 62970 63370
63829 64134 64403 65657 66787 66916 67134 67298 67678 68469 68986 69932 73741 77586 77707 77999 78949 82844
82928 85639 87038 87079 87675
```

generated-20261130, strict (1 sources)

```text
24981
```

generated-20261130, normal and strict (17 sources)

```text
38989 39662 40175 41740 42113 42332 42339 42436 43858 44180 46329 46385 47022 49535 63537 66594 67948
```

generated-7, normal (2,048 sources)

```text
2831 4551 4603 4734 5370 7275 7461 8827 8996 9412 11088 11344 11921 12781 13641 14195 15200 15201 15378 15379
15683 15684 15711 15712 16162 16163 16232 16233 16286 16287 16334 16335 16344 16345 16712 16713 16716 16717
16740 16741 17112 17113 17120 17121 17166 17167 17464 17465 17560 17561 17660 17661 17838 17839 17850 17851
17922 17923 18124 18125 18262 18263 18332 18333 18374 18375 18722 18723 19032 19033 19182 19183 19866 19867
19886 19887 19910 19911 19978 19979 20046 20047 20162 20163 20440 20441 20582 20583 20782 20783 20868 20869
20988 20989 21492 21493 21930 21931 22222 22223 22268 22269 22496 22497 22536 22537 22560 22561 22662 22663
22807 22820 22871 22877 22948 23132 23156 23268 23308 23436 23563 23689 23805 23894 24051 24096 24117 24457
24614 25019 25159 25289 25346 25850 25859 26068 26137 26609 27098 27495 27985 27999 28176 28202 28254 28391
28597 28700 28731 28749 28775 28776 28940 28975 28984 29013 29221 29377 29388 29486 29553 29655 30368 30672
30778 30871 30979 30999 31090 31381 31417 31535 31741 31789 31835 31958 31963 31994 32015 32248 32503 32506
32828 33149 33584 33852 33941 34020 34311 34613 34907 35224 35431 35623 35830 35917 36117 36321 36332 36337
36470 36893 37533 37727 37844 38257 38433 38655 38694 38775 38779 38819 38824 38851 38917 38958 39045 39060
39119 39149 39267 39308 39310 39561 39728 39786 39827 39952 39964 40037 40080 40109 40172 40225 40356 40369
40540 40561 40574 40600 40615 40619 40692 40861 40909 40950 40978 41013 41059 41069 41142 41182 41299 41370
41388 41407 41416 41458 41491 41545 41590 41775 41815 41850 41873 41905 41946 42033 42159 42209 42351 42464
42545 42584 42763 42832 42889 42974 43049 43118 43121 43132 43235 43260 43344 43390 43566 43609 43631 43717
43855 43936 44035 44051 44072 44077 44128 44151 44216 44241 44255 44371 44425 44626 44782 44784 44810 44896
44904 44936 45069 45119 45125 45241 45275 45311 45449 45460 45504 45554 45621 45684 45851 45965 46005 46089
46239 46282 46407 46430 46452 46512 46544 46565 46592 46710 46715 46717 46722 46730 46739 46752 46757 46758
46759 46761 46773 46775 46776 46777 46778 46779 46794 46795 46816 46818 46820 46824 46827 46830 46831 46841
46842 46843 46844 46851 46859 46868 46869 46890 46892 46897 46903 46904 46909 46932 46934 46937 46944 46947
46951 46953 46959 46967 46974 46978 46988 47001 47002 47003 47006 47011 47015 47020 47025 47035 47036 47037
47047 47049 47052 47054 47061 47069 47070 47074 47077 47082 47083 47087 47090 47097 47115 47116 47120 47123
47124 47132 47149 47153 47156 47170 47175 47176 47178 47190 47202 47203 47211 47212 47213 47216 47219 47230
47239 47246 47254 47258 47266 47267 47269 47274 47277 47280 47281 47282 47285 47292 47294 47298 47299 47301
47303 47305 47307 47310 47311 47313 47319 47320 47321 47323 47325 47336 47340 47345 47346 47351 47365 47369
47385 47393 47411 47426 47427 47431 47438 47442 47443 47456 47463 47472 47481 47482 47489 47494 47500 47504
47505 47506 47510 47513 47520 47538 47548 47557 47558 47559 47563 47570 47575 47579 47581 47582 47586 47590
47598 47599 47605 47610 47612 47615 47616 47617 47623 47624 47626 47628 47631 47635 47645 47647 47653 47654
47662 47664 47666 47675 47676 47677 47678 47682 47685 47688 47691 47698 47699 47701 47706 47710 47713 47715
47724 47731 47735 47746 47755 47756 47757 47758 47761 47766 47776 47780 47783 47784 47785 47787 47793 47801
47807 47825 47828 47833 47840 47846 47848 47854 47861 47862 47879 47882 47883 47893 47894 47900 47907 47911
47913 47923 47925 47926 47927 47928 47930 47932 47943 47946 47961 47963 47966 47970 47971 47981 47988 47989
47994 47997 48004 48005 48012 48014 48015 48019 48020 48021 48029 48030 48054 48058 48078 48079 48085 48090
48092 48095 48097 48112 48121 48131 48133 48140 48156 48161 48166 48167 48171 48174 48185 48189 48194 48201
48202 48206 48211 48214 48216 48222 48238 48241 48242 48248 48249 48253 48260 48268 48269 48271 48279 48281
48284 48290 48304 48308 48310 48315 48320 48322 48324 48326 48337 48347 48348 48356 48363 48365 48366 48375
48378 48393 48394 48406 48410 48412 48421 48424 48425 48429 48432 48441 48442 48445 48452 48453 48455 48456
48457 48461 48464 48475 48480 48507 48510 48515 48516 48519 48523 48529 48532 48533 48545 48555 48556 48558
48560 48579 48591 48596 48598 48599 48601 48613 48614 48616 48617 48621 48626 48631 48633 48634 48637 48641
48642 48643 48650 48676 48681 48683 48686 48695 48696 48697 48706 48712 48718 48734 48740 48741 48744 48749
48753 48764 48766 48767 48770 48777 48779 48780 48781 48783 48785 48793 48797 48798 48801 48808 48813 48815
48818 48824 48831 48836 48842 48845 48846 48858 48859 48864 48865 48866 48867 48880 48883 48885 48890 48891
48892 48897 48901 48913 48916 48917 48921 48928 48938 48953 48956 48961 48980 48987 48991 48998 49002 49003
49010 49023 49029 49033 49035 49046 49061 49062 49063 49065 49070 49071 49072 49073 49075 49079 49084 49087
49088 49095 49106 49108 49111 49118 49121 49125 49133 49141 49142 49145 49146 49149 49152 49155 49159 49168
49169 49175 49177 49184 49201 49207 49208 49212 49213 49215 49224 49227 49230 49234 49239 49243 49246 49253
49255 49263 49269 49274 49277 49279 49286 49287 49288 49294 49295 49296 49303 49315 49318 49319 49331 49334
49342 49344 49345 49346 49349 49360 49363 49375 49378 49385 49391 49413 49418 49424 49426 49433 49440 49444
49445 49468 49471 49472 49483 49484 49493 49502 49508 49510 49513 49515 49516 49517 49519 49532 49541 49542
49550 49558 49560 49562 49564 49567 49568 49584 49599 49602 49603 49606 49615 49618 49619 49622 49623 49628
49630 49648 49651 49654 49658 49663 49666 49671 49675 49678 49682 49688 49692 49701 49706 49709 49711 49722
49729 49736 49741 49750 49751 49755 49764 49765 49767 49771 49781 49789 49793 49799 49801 49807 49810 49811
49824 49825 49827 49830 49836 49837 49847 49853 49855 49859 49866 49867 49870 49880 49881 49885 49896 49904
49918 49921 49926 49931 49933 49934 49936 49938 49945 49949 49954 49961 49966 49968 49973 49983 49988 49998
49999 50007 50013 50018 50020 50022 50024 50028 50040 50041 50046 50047 50054 50061 50069 50075 50076 50077
50082 50086 50090 50091 50092 50094 50096 50107 50111 50112 50117 50118 50119 50120 50129 50133 50139 50147
50150 50152 50161 50163 50169 50171 50175 50176 50184 50197 50198 50218 50219 50233 50236 50239 50240 50241
50246 50247 50251 50257 50261 50268 50273 50277 50279 50283 50284 50285 50287 50288 50297 50301 50323 50326
50327 50339 50344 50345 50347 50358 50359 50360 50380 50383 50385 50387 50390 50396 50399 50405 50411 50413
50414 50419 50437 50440 50447 50453 50458 50467 50468 50470 50472 50474 50476 50486 50490 50491 50495 50499
50503 50508 50509 50527 50533 50535 50543 50546 50547 50557 50561 50564 50572 50577 50579 50586 50589 50590
50596 50604 50606 50611 50624 50633 50634 50640 50645 50647 50650 50659 50661 50662 50669 50670 50677 50678
50685 50686 50687 50704 50705 50711 50729 50733 50735 50740 50742 50750 50755 50756 50761 50766 50777 50778
50785 50790 50792 50793 50794 50797 50798 50808 50810 50815 50822 50824 50834 50837 50838 50839 50848 50858
50862 50870 50878 50882 50888 50889 50891 50894 50900 50902 50903 50905 50916 50919 50920 50923 50924 50926
50929 50934 50935 50938 50942 50946 50961 50967 50972 50980 50991 50994 50998 51003 51009 51013 51027 51036
51045 51047 51055 51065 51084 51094 51103 51107 51110 51111 51115 51116 51118 51123 51130 51132 51134 51138
51143 51147 51150 51153 51156 51163 51164 51166 51167 51182 51183 51186 51196 51199 51203 51212 51216 51219
51228 51230 51235 51240 51241 51251 51255 51259 51264 51274 51282 51305 51308 51310 51311 51312 51320 51330
51331 51332 51335 51342 51346 51364 51365 51366 51367 51388 51390 51391 51396 51409 51411 51418 51419 51422
51428 51434 51435 51439 51441 51445 51447 51448 51449 51460 51471 51473 51484 51486 51495 51504 51510 51522
51541 51546 51547 51550 51556 51558 51563 51568 51575 51580 51583 51588 51594 51596 51601 51602 51604 51610
51612 51613 51621 51623 51626 51638 51642 51647 51648 51651 51652 51654 51655 51656 51664 51669 51679 51691
51694 51705 51712 51719 51728 51731 51739 51741 51743 51751 51752 51758 51760 51762 51764 51769 51770 51771
51775 51777 51786 51797 51804 51805 51811 51817 51819 51821 51824 51825 51832 51836 51843 51845 51847 51848
51850 51862 51878 51882 51883 51894 51898 51899 51900 51901 51907 51910 51916 51921 51934 51943 51951 51954
51968 51970 51972 51979 51982 51992 51993 51999 52000 52011 52013 52016 52020 52021 52031 52036 52037 52041
52042 52046 52052 52053 52056 52066 52069 52086 52087 52088 52093 52103 52105 52106 52111 52119 52123 52125
52140 52145 52147 52157 52159 52160 52162 52167 52173 52178 52182 52184 52193 52206 52208 52210 52216 52217
52218 52226 52236 52241 52247 52249 52258 52264 52265 52266 52271 52277 52280 52293 52294 52295 52301 52306
52311 52317 52328 52329 52330 52333 52342 52343 52347 52363 52366 52373 52376 52379 52380 52382 52389 52392
52394 52402 52403 52406 52413 52422 52423 52429 52431 52434 52436 52440 52451 52453 52456 52457 52458 52467
52471 52475 52481 52489 52491 52492 52493 52500 52501 52503 52518 52525 52528 52529 52539 52543 52547 52553
52559 52562 52566 52571 52576 52580 52581 52582 52583 52592 52597 52600 52607 52613 52614 52618 52620 52629
52632 52637 52638 52640 52649 52654 52664 52667 52670 52683 52684 52692 52703 52705 52712 52715 52716 52717
52721 52735 52738 52739 52743 52750 52752 52755 52757 52760 52761 52776 52778 52786 52794 52800 52802 52809
52811 52812 52815 52816 52820 52832 52837 52842 52851 52856 52863 52868 52869 52873 52888 52893 52903 52904
52906 52908 52915 52916 52922 52931 52936 52949 52953 52957 52959 52965 52966 52980 52985 52998 53000 53005
53008 53023 53025 53031 53032 53044 53047 53051 53055 53066 53091 53101 53106 53112 53120 53129 53130 53132
53136 53142 53147 53149 53155 53157 53166 53177 53178 53185 53188 53190 53193 53204 53215 53220 53228 53236
53245 53247 53248 53250 53258 53259 53260 53261 53262 53264 53265 53267 53271 53273 53278 53287 53288 53298
53306 53307 53308 53317 53320 53326 53330 53332 53343 53351 53352 53358 53374 53381 53383 53386 53387 53392
53394 53395 53398 53405 53406 53410 53411 53412 53415 53417 53419 53422 53426 53428 53429 53431 53439 53440
53441 53443 53448 53450 53459 53462 53467 53470 53472 53476 53482 53492 53493 53496 53498 53506 53508 53515
53516 53519 53521 53526 53529 53534 53538 53542 53546 53548 53554 53569 53575 53577 53581 53583 53592 53596
53601 53604 53614 53622 53626 53629 53630 53632 53641 53643 53649 53659 53660 53666 53669 53673 53677 53679
53682 53688 53692 53694 53706 53709 53712 53721 53722 53724 53728 53745 53749 53750 53751 53754 53757 53763
53764 53766 53769 53802 53803 53805 53807 53809 53817 53820 53822 53829 53830 53833 53834 53853 53857 53859
53863 53868 53874 53875 53878 53885 53891 53895 53898 53926 53934 53935 53936 53944 53949 53951 53952 53958
53965 53973 53974 53979 53995 54001 54004 54011 54015 54025 54028 54030 54052 54054 54057 54059 54065 54071
54073 54076 54091 54093 54098 54099 54105 54110 54113 54124 54129 54130 54133 54138 54139 54143 54149 54160
54168 54182 54183 54188 54189 54191 54194 54197 54198 54201 54203 54208 54214 54215 54225 54229 54231 54233
54235 54237 54240 54249 54250 54252 54257 54267 54269 54270 54273 54274 54281 54282 54287 54304 54306 54314
54315 54316 54321 54322 54323 54328 54339 54341 54349 54353 54355 54356 54357 54385 54387 54393 54412 54413
54415 54418 54419 54524 54640 54845 54903 54985 55051 55615 55703 55755 55898 55905 56024 56062 56143 56198
56426 56486 56523 56561 56655 56774 56784 56787 56815 56839 57342 57377 57643 57665 58029 58077 58100 58232
58306 58408 58513 58529 58565 58765 59054 59610 59611 59964 60000 60026 60082 60091 60147 60149 60213 60299
60446 60513 60541 60567 60666 60769 60981 60987 60998 61045 61121 61498 61593 61653 61665 61726 61732 62039
62187 62299 62377 62379 62381 62384 62385 62392 62393 62395 62396 62403 62404 62406 62416 62418 62420 62421
62422 62423 62431 62434 62442 62447 62460 62462 62465 62472 62489 62496 62503 62513 62548 62591 62784 62851
63523 63650 63899 64056 64062 65667 65800 65949 66080 66290 66638 66892 67279 67649 68121 68321 68516 68725
69482 69626 69795 72393 73323 73948 74172 74181 75538 75904 78259 79333 80626 80804 81699 83070 83350 83497
83825 84080 84389 84913 85343 85943 86501 87125 87209 87728 87831 88209
```

generated-7, strict (1 sources)

```text
62481
```

generated-7, normal and strict (19 sources)

```text
41053 42478 42711 43744 44337 45180 45919 46692 47422 50192 50201 51499 64144 65546 66355 66546 66831 67344
67802
```

</details>

### Laws and counted work

Three seeds (20261130, 7 and 11) each supplied 12,000 closer and owner fragments.
Across both recovery settings, 7,254, 7,338 and 7,238 successful parses passed
the parent-range and separator-as-text laws. Closure used 8,000 fragments per
seed. In normal mode 2,438, 2,495 and 2,427 accepted trees closed. In strict
mode 188, 170 and 159 closed. None needed a closure admission.

The independent cell oracle tries the possible partitions and reads each cell
alone with its content markers masked. The gate samples 700 bodies per seed,
in both container placements and all four modes. The full runs covered
340,198 and 172,243 distinct bodies within their streams. The oracle set
aside 3,123 and 1,564 with more than six markers or continuation cells.
Every comparable normal parse agreed, with and without recovery. In strict
mode ten and three bodies respectively reached the existing
`cannot format document` classes. Nine of those trees failed validation with
`invalid code language` and four with `invalid inline sequence`. All thirteen
gave the same normal tree and strict failure on `44c7ff1`. No measured parse threw the inline
reader's separator check. Its negative unit test supplies a deliberately
inconsistent soft break.

The gate exercises 48 closer families and 13 item families at sizes 2,048,
4,096 and 8,192. Across all 190 families the acceptance run checked 380
normal and recovery rows at three doubling sizes up to 65,536 (the earlier
inline families at one sixteenth, block lookahead at one quarter). All
stayed within 32 × source length + 256 and the marginal bound on both
doublings. The maxima were 27.71 counted steps per source unit, 27.78
marginal steps per additional unit and 39.91 native probes per unit.
The falling lined fences with a hidden closer cost 5.51 steps per unit, the
span crossing every separator 6.09, and the item table row followed by a
nested marker 4.64. The sweep test counts one set of inline tables per
position across adjacent cells. These measurements cover parsing. The
validator and formatter have separate work policies.

### Fifth review follow-up

The follow-up compared the reviewed build (`7322616`), the release line
(`ccfa39b`) and the last fix round (`44c7ff1`). Each entry below counts
(source, mode) pairs with a different status, semantic or recovery tree, or
error category, message or range. The four original streams use the ordering
above. The focused examples include the review inputs, shifted fences,
literal-like rows, numeric types, ambiguous headers, blank marker lines and
first-slot ID faults. Each fifth-review seed adds 20,000 documents from each of
`ownDocuments` and `nestedDocuments` and 10,000 fenced bodies from `ownBodies`.
Deduplication is within each stream.

| Input | Sources | Different from `44c7ff1` | Different from `ccfa39b` | Changed since `7322616` |
| --- | ---: | ---: | ---: | ---: |
| Both corpora | 786 | 20 | 20 | 0 |
| Original review inputs | 81 | 34 | 134 | 8 |
| Generated, seed 20261130 | 90,417 | 53,096 | 79,630 | 888 |
| Generated, seed 7 | 90,292 | 52,730 | 79,754 | 786 |
| Focused examples | 82 | 56 | 126 | 48 |
| Fifth-review generators, seed 13 | 48,412 | 43,652 | 59,042 | 866 |
| Fifth-review generators, seed 20261201 | 48,422 | 43,280 | 58,770 | 722 |
| **Total** | **278,492** | **192,868** | **277,476** | **3,318** |

Isolating the marker whitespace, numeric delimiter, canonical header and
first-slot changes gave the following attribution. The last two columns show
how many of the affected pairs in the **four original streams** differed
from each baseline before and after the follow-up. The classifications
above still apply to pairs with identical readings on the two builds.

| Changed reading since review | Example | All seven streams | Original four vs. `44c7ff1` | Original four vs. `ccfa39b` |
| --- | --- | ---: | ---: | ---: |
| Whitespace-only item content | `-·⇥⏎⏎···___` | 340 | 4 → 112 | 8 → 112 |
| Ordered delimiter spacing before range | `1764460800.log⏎___⏎⏎x⏎___` | 1,060 | 62 → 1,048 | 276 → 890 |
| Canonical header introduces a block | `#⇥h⏎___⏎⏎x⏎___` | 154 | 4 → 138 | 128 → 124 |
| ID scope and later faults before the first separator | `:::⏎{#i}⏎#⏎--⏎a⏎:::` | 1,754 | 342 → 218 | 320 → 238 |
| Both delimiter spacing and first-slot recovery | `:::⏎{#id}⏎>·>·s⏎9999999999.x⏎==⏎y⏎:::` | 10 | 6 → 8 | 6 → 8 |

An attached character also changes the diagnostic outside a lined header.
For example, `9999999999.x` alone reports the missing space (§9.3.1).
In the review's 448 marker-line examples, all 336 with only whitespace after
the marker report `empty list item`. Of those, 63 were accepted by `ccfa39b`
and 129 by `44c7ff1` in normal mode.

Across the seven streams, the release formatted and strictly reread 61,600
canonical documents, counted within streams. All 35 losses on this build
already occurred on `7322616`. On the four original streams the losses went
from 0, 4, 14 and 17 to 0, 3, 14 and 16. Numeric TYPEs regained their canonical
spelling. The three explicit long numeric TYPEs passed in all four modes.

The following distinct differential sources were accepted by both the release
and the reviewed build and became invalid in this follow-up. All changes were
in normal mode, with the same status in both recovery settings.

```jsonl
"#\th\n___\n\nx\n___\n"
"##\th\n___\n\nx\n___\n"
"*\th\n___\n\nx\n___\n"
"+\th\n___\n\nx\n___\n"
"- \t\n    -- who\n"
"- \t\n    x\\\n"
"-   \t\n      <!--\n  - | a |\n    --\n"
"-   \t\n    b](u)\n  - [ ] k\n    -- who\n"
"- a\n  -- who\n    p\n#\th\n___\n\nx\n___\n- z\n"
"- a\n***\n#\th\n___\n\nx\n___\n- z\n"
":::\n1.   \t\n     [a\n     x\\\n     <!-- c -->\n:::\n"
"> q\n\tp\n#\th\n___\nx\nx\n___\n"
"___\n\n- \t\n  ===\n    a\n___\n"
"a `x` b\n#\th\n___\n\nx\n___\n"
"| h |\n| - |\n#\th\n___\nx\nx\n___\n"
```

**Laws and work.** The three original seeds reproduced the successful range,
separator and closure counts above. Both full cell-oracle runs reproduced
the previous counts, including the thirteen strict writer failures.
The oracle now tests an ID against the selected partition, allowing it in
an ordinary body. Its four-mode regression includes an apparent separator
inside code. No generated parse threw the inline reader's separator check.

A further 144,184 sources on seeds 13, 20261201 and 31 gave 30,224 normal
successes. There was no parent-range violation, exposed separator, throw or
resource result. Sixteen source-closure failures fell into the inherited
empty-quote-level (13), adjacent-list-in-quote (2) and extracted-footnote
(1) classes. The separate recovery probe still found overlaps after
`empty container` (27) and `forbidden container nesting` (10) on 115,824
sources. Its ID overlap is covered directly in the gate.

On the review's 300,000 generated trees, validation accepted 71,762, down
from 72,617 by exactly the 855 unspellable quoted literals. Every accepted
tree closed. Of the 126 focused trees, 75 are now rejected and the other 51
still close. Additional controls exercise the protected first line of a comment.

The 190 work families at three doubling sizes through 65,536 reached the same
27.71 steps per unit and 27.78 marginal maximum. The 51 fifth-review families
at 131,072, 262,144 and 524,288 reached 8.67 for both, with 22.00 native probes
per unit (previously 22.67). All normal and recovery rows met the existing
bound. These counters measure parsing.

All 57 first-ID expectations in four modes gave the same first error as
`44c7ff1`. Twelve of the review's 716 original expectations specify the
superseded `empty heading` priority for a heading carrying a forbidden ID,
in three placements and four modes. Here the ID is the first fault and
recovery also diagnoses the empty heading.
