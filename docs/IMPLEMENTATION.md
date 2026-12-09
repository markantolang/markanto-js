# Markanto — Implementation Contract

This is a compact engineering companion to the normative specification. The
specification remains authoritative.

## 1. Core model

Markanto accepts explicitly documented tolerant input in normal mode, projects
it to one semantic AST, validates that AST/context, and serializes canonical
source. Strict mode accepts canonical source only; it must not change meaning.

The reference writer's domain and closure law are defined in
[Semantic and Validation Invariants](INVARIANTS.md#valid-semantic-ast--formatter-domain).

## 2. Baselines

- CommonMark 0.31.2 for retained CommonMark grammar.
- Unicode 15.1.0 for Unicode-dependent Core normalization/property behavior.
- GFM 0.29-gfm only for explicitly retained extensions such as task-list
  markers and pipe tables.
- Markanto recognition/validation/semantics/canonicalization wins on conflict.
- Block and inline inventories are closed.

## 3. Block recognition

After outer structural context has been resolved, use this priority:

1. active closer for current literal/fenced context
2. blank line
3. legal context-dependent postfix for the completed construct (attribution,
   caption, or ID)
4. confirmed lined container (`___` or typed header + one-line lookahead)
5. fenced container (`:::`)
6. code/math fence or HTML-comment construct
7. ATX heading
8. thematic break
9. quote/list/footnote structural openers
10. confirmed table (only when step 9 did not claim the line)
11. standalone block resource
12. paragraph

Recognition operates on logical lines after structural indentation and quote
prefixes are removed. Tables and typed lined container headers require at most one
logical line of buffered lookahead. A separator is checked on characters.
The row above it and each body row cut on exposed pipes by backslash
parity before parsing any cell. A body row first yields to the enclosing
boundary or a well-formed block start other than a table on its own baseline. The parser and the
formatter's paragraph and tight-list guards use `tableHeader` to confirm a header
and its separator together.
Rendered lines use the classifier's `closer` and `grid` in their enclosing scope.

A sequence keeps one `lineStart` value per logical line for steps 1 to 9.
The classifier charges its character scans to the parser's work budget.
Dispatch passes the measured marker and content offsets to the selected
reader. Paragraph continuation and text-range lookahead use the same
value. Both treat an underline after paragraph text as the Setext error.
A prefix-stripped child has its own baseline and scope. List items reuse the
classifier for their siblings. An item projects its prefix on demand, including
the next line requested by an open literal. A trailing
blank separates the list from an ID. The marker line needs content after
its spaces. Tabs alone cannot supply it. An attached character after an
ordered delimiter is checked before the numeric range, so a long numeric TYPE
remains a lined-header candidate. A quote postfix takes its content start
from the classifier after the active boundary check and ends at the line end. A typed lined start
carries the parsed header. Its canonical spelling must pass the same
introducer check used in validation. The quote prefix applies before every
literal line (§3.15.3). Validation checks the direct placement of code, math and
comments for a leading `>` that would change the level. The comment opener
protects its first line.

The writer asks the classifier as each paragraph line finishes in its
right-to-left sweep. It checks the line and its successor with the reader's
table and resource queries. Text-owned escapes enter the growing run before
the preceding line is written. The block writer supplies the structural
prefix for the table check across a tight nested list boundary.

Each table cell has its own inline sequence. On an inline error, a
row-wide lookup can identify a token cut by a cell delimiter. A heading
with its ID and a resource with its wrapper and caption each have one piece
sequence. The heading suffix lookup sees the final brace and any explicit ID.
The resource's primary and caption have separate inline scopes.

## 4. Containers

Two semantic forms share `type: 'container'`:

- `form: 'lined'`
- `form: 'fenced'`

`quiet` / `loud` are design-rationale vocabulary only, not grammar labels.

Both must contain at least one child. The blank line immediately after a
lined opener is surface-only: normal mode accepts zero or multiple blank lines,
while canonical output and strict input use exactly one. No AST field stores
this spacing.

Containment:

- Lined -> Fenced: allowed in any number, direct children only
- Lined -> Lined: forbidden
- Fenced -> Lined: forbidden
- Fenced -> Fenced: forbidden

Multiple fenced siblings inside one lined container are allowed. TYPE never changes
containment.

TYPE:

- Unicode, case-sensitive
- normalize to NFC before AST storage/comparison
- first non-empty whitespace-free token
- exclude Unicode whitespace, controls, `< > [ ] { } | \\ \``

TITLE is a non-empty literal remainder after TYPE + one ASCII space and cannot
exist without TYPE. No title-specific escaping or quoting.

## 5. Quotes

Every physical quote line carries its full prefix. No lazy continuation.
Canonical prefix uses `> ` per non-empty level; empty quote lines omit the final
trailing space. Depth may increase by at most one.

Normative semantic representation is a `QuoteRegion` containing flat
`QuoteBlock { level, block }` records with absolute levels. Renderer derives a
nested presentation tree.

Containers are not allowed inside quotes.

## 6. Lists

- unordered canonical marker: `- `
- ordered canonical marker: decimal + `. `
- ordered values: 0..999,999,999
- normal mode reads a nested list marker on exactly three columns, measured
  from the innermost open item's marker: two spaces, that item's content
  column, or four spaces (spec 0.3.0 §9.4); each nested marker on its own; no
  implementation-specific tolerant aliases
- normal mode reads more than one space after a marker as one (§9.3), and
  after a task marker (§9.3.2); the first content line is classified after
  all of them
- after a blank line a block belongs to an item from the item's base (§9.8):
  two spaces, or the column of its first nested marker; surplus of four or
  more spaces keeps the line in the item with the indentation advisory
- definition-list canonical marker: `: `
- canonical indentation: two ASCII spaces per level
- task markers: `[ ]`, `[x]`; `[X]` tolerated only in normal mode
- list level may rise by at most one
- no tight/loose semantic distinction

Lists and quote regions use their ordinary recursive grammars at every permitted
level. The language defines no small fixed list, quote, or mixed-nesting depth.
Implementations must bound source-controlled complexity with resource limits and
should prefer explicit stacks/frames to call-stack recursion. Exhausting such a
limit is a resource diagnostic, not a syntax error.

## 7. Resources and MIB

Reserved wrappers are exactly `<m>`, `<i>`, `<b>`.

`<i>` maps to `Em`, `<b>` maps to `Strong`; formatter prefers ordinary Markdown
star delimiters whenever safe.

`<m>`:

- kindless inline metadata span requires at least one attribute;
- image identity comes from native `![...](...)`;
- `video`, `audio`, `embed` are block-only and contain exactly one Markdown link;
- `download` may be inline or block;
- typed-content mismatches are errors;
- block captions use mandatory trailing hard break + one full emphasis carrier line.

A primary with a multiline label fills no physical line. After reading the
paragraph, the parser applies the validator's block-resource rule, including
inside multiline labels and spans. A paragraph line containing only Unicode
whitespace is a syntax error. Paragraphs, headings and cells strip Unicode
edge whitespace from decoded Text (§7.7). The inline reader also strips it
beside a break inside a label or span.

Attribute matrix:

- metadata span: `lang`, `data-*`
- image: `group`, `lang`, `data-*`
- video/audio/embed: `group`, `lang`, `preview`, `data-*`
- download: `lang`, `data-*`

`group` is NFC-normalized. `lang` is syntactically well-formed BCP 47 and stored
lowercase canonically; no mutable registry controls Core validity.

## 8. Links

Reference-style links and link-reference definitions do not exist.

Direct links remain standard:

`[text](destination "optional title")`

Internal forms explicitly retained:

- `#identifier` — concrete document anchor; `{#identifier}` defines the durable
  block anchor and `[text](#identifier)` refers to it.
- `$identifier` — symbolic tooling target, preserved literally in `Link.href`;
  Core does not resolve it.

Identifiers use `[A-Za-z0-9_-]+`.

An unresolved `#identifier` can produce a warning; it is not a syntax error.

## 9. Inline scanner

Use deterministic longest/specific recognition. Priority classes:

1. escapes and code spans
2. complete Markdown links/images and autolinks
3. MIB wrappers
4. footnote references and structured bracketed forms
5. multi-character inline delimiters
6. single-character emphasis/sup/sub delimiters
7. text

Inline delimiter state (an open `*`/`_`/`**`/`__`/`~~` run, an open `<m>`/`<i>`/
`<b>`, an open backtick run) may carry forward across a `SoftBreak` of the same
open block — the scanner keeps its stack, it does not backtrack (spec §10.7).
It never crosses a `HardBreak`, a blank line, a block boundary, or into a
single-line owning context (heading, table cell, caption, attribution).
`Obsolete`/`Insert`/`Mark` (`--`/`++`/`==`) and `Sup`/`Sub` stay strictly
line-local. Inline code collapses each crossed line ending to one space.

One reader advances through an inline run. Each open label or wrapper owns a
scope with a known end, its delimiter frames and its children. Closing the
scope attaches one node to its parent and advances past the carrier.

The [bracket pass](PARSER.md#link-label-boundaries) supplies label boundaries.
Run-wide tables supply the end of a destination, code span or wrapper.
The first query builds the corresponding table from right to left. A scope
compares the returned position with its own end. The canonical writer fills the same
tables from the end of the run and asks the reader's dispatch what begins
at each position.

At its permitted boundary, an unmatched `*`, `_`, `~~`, `--`, `++`, or `==`
delimiter frame is resolved left-to-right into literal `Text` in normal mode.
Canonical formatting escapes the effective opener, so the original unescaped
surface remains invalid in strict mode. Atomic `^` / single-`~` precedence is
unchanged.

## 10. Canonical file surface

- UTF-8 without BOM; normal mode may strip one initial BOM, strict rejects it
- LF line endings; normal mode may normalize CRLF, strict rejects CRLF
- exactly one final LF
- no tabs in structural indentation
- hard breaks use trailing `\\`
- canonical table rows use outer pipes and one space of padding on each side of a cell
- all rows have the same cell count after the [row cut](PARSER.md#table-row-boundaries).
  Each cell is positional. A lone `^` or `<` in a cell is ordinary content
- explicit IDs preserved
- comments preserve their exact interior value

## 11. Valid AST / formatter domain

`src/ast.ts` gives the structural shape. The
[formatter domain](INVARIANTS.md#valid-semantic-ast--formatter-domain)
specifies which trees the implementation accepts.

Valid ASTs are already in semantic normal form; the formatter is not a repair
or normalization pass. This includes coalesced non-empty `Text` nodes,
canonical footnote-array order, removal of tolerated pre-reference footnote
whitespace, and canonical representability of every atomic value and lined
header.

## 12. Diagnostics

Diagnostics have two independent dimensions:

Category:

- `syntax`
- `semantic`
- `resource`
- `noncanonical`
- `advisory`

Severity:

- `error`
- `warning`

Source ranges live only in parser/tooling sidecars or diagnostics; semantic AST
nodes do not carry them. Diagnostics, recovery nodes, renderer hints, and concrete
resource limits are non-semantic. Resource exhaustion has its own operational result
and must not be converted to invalidity.

`Diagnostic` lives in `src/diagnostics.ts` (not `src/ast.ts`). Its optional
`range` is a `Span` with mandatory `line`/`column`/`offset`, in the coordinate
space declared by the `ParseResult.offsetUnit` that carries it — the public raw
space (BOM removed, CRLF/CR preserved). Formatter and pure-AST-validator
diagnostics have no source and carry no `range`.

The operational surface — `ParseResult` / `CanonicalFormatResult` /
`ValidationResult`, `ParserOptions`, and the `SourceAnnotations` sidecar that
gives consumers a per-node source range without a `range` field on any semantic
node — is defined in `src/parser-contract.ts` and documented in
`docs/PARSER_CONTRACT.md`.


## Fenced-container Grid recognition

A fenced body starts as ordinary blocks with a possible Grid boundary on its
baseline (§2.7.7). Its sequence reads to the first visible `::`, `--`, `==`
or matching closer. A separator on the baseline ends the paragraph above it
like the closer, whatever inline content stands open there: only a code or
math fence, a comment, a quote prefix or a list item's indentation hides a
separator-shaped line. A text range and its tables therefore end before a
separator, and each cell reads its own. Reaching the closer first yields
ordinary fenced content.
Reaching a separator commits the blocks already read as the first cell and
decides any pending ID fault at its original line (§5.3). If another block
fails before this decision, the slot retains the readings in source order.
Recovery can then emit both faults with their own ranges. Each subsequent
sequence reads one cell. A slot whose only line with content is a lone `^`
or `<` continues an anchor. The slot reader decides this with a preview of
one line. It takes the blank lines at the start of the slot. A marker line
that a blank line or a boundary follows is then taken without a reading,
together with the blank lines after it. Before a boundary it is a
continuation. Before anything else the block sequence reads that one line
as its paragraph, and then the rest of the slot. A headerless 1×1 Grid has
no Grid-triggering canonical surface.

Which of several faults is reported is this reader's choice (§7.8). A faulty
child ends the reading at its line. After the closer come a second `::`,
whose diagnostic points at its line, an empty slot, unequal widths and the
spans, in that order. With valid cells the matrix budget applies before span
resolution. `docs/PARSER_CONTRACT.md` states what a failed container claims
in recovery.

`::` occurs at most once and partitions a non-empty header from a non-empty body.
Header and body are independent matrices, so rowspan cannot cross the boundary.
Within either group, `--` advances one column and `==` starts a new row. Resolve
continuation-only slots in row-major order (`^` above, `<` left). Reject ragged rows,
missing neighbours, overlap, uncovered slots, and non-rectangular anchor ownership.
Convert to semantic anchor cells with one-based `column` plus optional `rowSpan` /
`colSpan`. A Grid is the sole child of its fenced container.

Formatting performs the inverse transformation. Reconstruct occupancy from anchor
rectangles; emit `<` when only the left neighbour represents the same anchor and
otherwise `^` when above does. Thus `^` wins ambiguous continuation slots.
A cell whose one written line would read as a marker gets a backslash from
the paragraph line guard.

Two tests model the procedures of §2.7.7 without code from `src/`:
`grid-partition` for classification and partition, `grid-spans` for span
resolution and canonical writing. They cross-check the parser on generated
bodies. The partition reference has a fixed domain, which its header states,
and gives no verdict on a body outside it. Such a body that matters is a
case of the corpus. Inside the domain the references give the set of fault
categories of a body, and the tests require every error of the parser to
have one of them. They do not count the faults and do not certify that a
published example has one. Its repair is the evidence for that
(`docs/CONFORMANCE.md`). `grid-oracle` is a probe: it reads cell contents
with `parse`.
