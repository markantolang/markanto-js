# Parser / formatter / validator contract

Operational API surface. **Not language semantics** — nothing here is read by
`semanticDocumentEquals`, affects canonical output, or is part of spec
conformance. Types live in `src/parser-contract.ts`.

The semantic AST (`src/ast.ts`) carries no source locations by design
(`docs/PORTABILITY.md`, "Source-location policy"). Consumers that need
source-addressable blocks get them from the **source-annotation sidecar**
returned with the document.

## Reading bytes

`parse` takes decoded text. A host that reads bytes must decode them strictly
as UTF-8. Section 7.4 of the draft specification classifies ill-formed UTF-8
as `syntax`/`error` in both modes. Preserve an initial BOM so strict mode
can reject it. In JavaScript, use `new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })`.
Pass CR and CRLF to `parse` untouched, with no newline translation.
If the supplied string contains a lone surrogate, `parse` rejects it as
`syntax`/`error` in both modes. The error starts at the surrogate, which
counts as one column: `parse("x\uD800")` reports line 1, column 2. This
start belongs to this API alone. Bytes cannot hold a lone surrogate, so
§7.9 of the draft specification states no start for one.

## Coordinate space

Every offset, line, and column the sidecar reports is in **one** space:

> the raw input with a leading BOM removed and CRLF / lone CR preserved.

The parser works internally on normalised text (BOM stripped, CRLF/CR → LF) and
**projects offsets back** into that space before recording an annotation
(`Source.toSourceOffset`, `rawOffsetProjector`). So a consumer's editor
positions line up with the source the user actually edits, and a document that
uses CRLF is not silently shifted.

- `ParseResult.offsetUnit` declares the unit **once per result**, on every
  variant — it applies to any `Diagnostic.range` and, where present, to the
  sidecar (`SourceAnnotations.offsetUnit`, always equal). `utf16-code-unit` for
  the TypeScript reference implementation; a Rust port may declare `utf8-byte`.
  Never repeated on an individual point, never mixed within a result.
- A leading BOM is excluded from the space. A consumer that keeps the BOM in
  its own buffer must compensate: **every** absolute `offset` needs `+1`, a
  line-1 UTF-16 `column` needs `+1`, and `source.slice(range…)` needs the same
  `+1` base shift. `hadBom` is on `TransportReport` but not on `ParseResult`;
  a consumer detects a BOM in its own input.
- The formatter and pure-AST validator have no source, so their diagnostics
  carry no `range` and their results have no `offsetUnit`.

## Range type

`NodeAnnotation.range` is `AnnotatedRange` — a half-open span of `AnnotatedPoint`
(`src/source/position.ts` `Span` / `Point`). **Every field is mandatory**:

```ts
interface AnnotatedPoint { readonly line: number; readonly column: number; readonly offset: number }
interface AnnotatedRange { readonly start: AnnotatedPoint; readonly end: AnnotatedPoint }
```

`line`/`column` are 1-based; `column` counts Unicode scalar values. There is no
per-point `offsetUnit` (it is on `SourceAnnotations`), so start and end can
never disagree on the unit.

### Range boundary rule

`range` is **half-open `[start, end)`**.

**What the specification fixes.** Section 7.9 of the
[draft specification](../prototype/spec-pilot/spec.md) defines line, column
and the coordinate space, and fixes the line and column of both ends of every
block's range: the document, every `DocumentBlock` and every nested block,
`ListItem`, `TableRow`, `TableCell`, `Grid`, `GridRow`, `GridCell`,
`QuoteBlock` and `FootnoteDefinition`. Its rule table has an example for each
rule, and the conformance corpus holds every implementation to them
([CONFORMANCE.md](CONFORMANCE.md#source-positions)). The table also settles
the four boundaries this document used to leave open: the delimiter row of a
table, the blank lines in a `ListItem`, the `>` prefixes in a `QuoteBlock`
and the marker lines of a Grid. Section 7.9 fixes the line and column where
a `syntax` or `semantic` error starts as well.

**What stays this API's contract.**

- Every `offset`, and its unit (`offsetUnit`, above).
- The range of an **inline node**. It covers the node's own syntactic
  carriers, such as its delimiters and the `<m>`/`<i>`/`<b>` wrapper tags,
  and no whitespace or line terminator outside them.
- The **end** of a `Diagnostic.range`, and the range of a warning. A
  `noncanonical` or `resource` error carries no range.
- `RecoveryDocument.range` = `[0, sourceLength)`, the entire coordinate
  space, as `Document.range` is by §7.9, and the range of each `ErrorBlock`.

## Which nodes are annotated

`AnnotatableNode`: `Document`, `RecoveryDocument`, every block
(`DocumentBlock` and every nested block, including `Grid`), `ListItem`,
`TableRow`, `TableCell`, `FootnoteDefinition`, every `Inline` node, the helper
records `QuoteBlock` / `GridRow` / `GridCell`, and `ErrorBlock` in a recovery
tree.

A required node without an annotation is an implementation bug, not a valid
state — but consumers must still handle `undefined` defensively and fall back
to the nearest annotated ancestor (which bottoms out at `Document` /
`RecoveryDocument`, always annotated).

`ListItem`, `TableRow`, `TableCell`, `GridRow`, `GridCell` are annotated for
precise diagnostics, future structured editor operations, and range fallbacks —
**not** because the current Hadley `editorBlocks()` treats them as editor
blocks (it does not; it uses top-level blocks plus footnotes).

## Nodes whose source and semantic form are not one-to-one

`range` is the node's source extent, per §7.9 for a block and per the rule
above for an inline node. It is **not** required to reproduce the node
byte-for-byte. Important cases (**not an
exhaustive list** — any lossy surface→AST step behaves this way):

| Case | Rule |
|---|---|
| coalesced `Text` | span from the first source run's start to the last run's end; if the runs were separated by removed source, the span covers the gap and `source.slice(range) !== Text.value` |
| discarded pre-`[^id]` whitespace | the `FootnoteReference` range starts at `[`; the tolerated whitespace is in the range of neither adjacent inline leaf, the `Text` before it or the reference. A node around both holds it: in `*x [^n]*` the `Em` and the `Paragraph` span it |
| reordered `Document.footnotes` | each entry's annotation points at its own definition's source position, so ranges need not increase with array index |
| normal-mode aliases (`* * *`→`---`, `~~~`→```` ``` ````, `## h ##`→`# h`) | `range` covers the accepted source, not the canonical form |
| carriers (fences, markers, `{#id}`, caption/attribution lines) | inside the owning node's range (§7.9), not the node's semantic content |
| trivia (spaces and tabs before a block on its first line, separating blank lines, terminating LF) | outside the range of the node they indent, separate or end (§7.9) |
| table cell padding | inside the range of the `TableCell`, which holds what stands between its pipes (§7.9); the cell's inline nodes start after it |
| transport (BOM, CRLF, lone CR) | already resolved by the coordinate-space projection — annotations are always in raw space |
| entity / escape decoding, inline delimiters, Grid geometry reconstruction | `range` is the source extent; the decoded/normalised value differs |

## Tagged results

The result reports expected failures through `status`. A violated scanner, annotation or writer range invariant throws the exported `InternalRangeError`.

### `ParseResult`

Every variant carries `offsetUnit: OffsetUnit` and `diagnostics: readonly
Diagnostic[]`.

| `status` | extra payload | meaning |
|---|---|---|
| `ok` | `document: Document`, `annotations: SourceAnnotations` | a parsed semantic document. `readBack` or `strict` also verifies its canonical spelling. Any diagnostics are warnings. |
| `invalid` (recovered) | `recovery: RecoveryDocument`, `annotations` | no valid semantic document; `ParserOptions.errorRecovery` was set. `recovery` may contain `ErrorBlock`s; `annotations` annotates the recovery tree. |
| `invalid` (bare) | — | no valid semantic document. Recovery was disabled, or strict checking rejected the surface after parsing. |
| `resource` | — | a declared budget was exhausted before a verdict. No tree, not a validity judgement. |

`document` / `recovery` / `annotations` are each pinned to `never` on the
variants that must not carry them, so an over-shaped object (`resource` with a
`document`, `ok` with a `recovery`, …) is not assignable to `ParseResult` even
from a pre-bound variable. The type still cannot couple `recovery`'s *presence*
to the `errorRecovery` *option value*.

A valid `Document` is returned **only** on `ok`. `ErrorBlock` appears **only**
inside a `RecoveryDocument` and carries no `range` of its own — it is annotated
by the recovery result's sidecar.

Recovery returns no source line twice: each line belongs to at most one child
of the recovery tree. An error block holds lines that its reader consumed and
ends before the line that recovery reads next. A diagnostic that looked ahead
past that line retains its full range. The children stand in source order,
except that the error block of a duplicate footnote definition follows them.
Every line with content is kept, in a child or a footnote definition of the
recovery document, with one known loss: a `{#id}` line directly after a
duplicate footnote definition.

What a failed fenced container claims depends on how far it was read:

- No later line can close the opener. It claims its own line, and the lines
  after it are read as what they are.
- A block of the body fails. The error block runs from the opener through
  that block, as far as it was read. Recovery resumes inside the body, and
  each fenced opener there reports an unclosed container, up to and
  including the first fence long enough to close the failed one.
- The body reaches its closer and is empty. The error block ends before the
  closer, which reports an unclosed container as above.
- The body reaches its closer and its Grid geometry fails. The error block
  runs through the closer.
- The body reaches the end of input, because every line that could close it
  stood in a code fence or a comment. The error block runs through the end.

### `CanonicalFormatResult`, `ValidationResult`

`ok` / `invalid` / `resource`, `diagnostics: readonly Diagnostic[]` throughout.
The formatter's `ok` adds `source: string`. Neither carries annotations or
`offsetUnit`: they operate on a semantic AST, which has no source, so their
diagnostics point at an AST node/path, never a source span, and carry no
`Diagnostic.range`.

With Core options, `validate(document)` and `format(document)` share the
[formatter domain and closure law](INVARIANTS.md#valid-semantic-ast--formatter-domain).
Validation includes document advisories and applies the requested identity
profile even when a spelling fails. A successful format returns just the
source and an empty diagnostic list.

A [label crossing a wrapper](PARSER.md#link-label-boundaries) reports
`syntax` / `error` in both modes. The diagnostic suggests closing the
wrapper first or escaping the closing bracket. An incomplete token inside
the wrapper receives its own diagnostic according to its grammar.

See [Upgrading from 0.4.1 to 0.5.0](../README.md#upgrading-from-041-to-050) for migration steps.

### Resource budgets

Parsing, validation and formatting allow `DEFAULT_MAX_FRAMES` (1,000) open structural frames by default.
Each open list, container and quote level contributes one frame. A Grid cell
belongs to its enclosing fenced container. There is no default node limit.
An explicit `maxNodes` limits the document's contents. Parsing checks
`maxSourceBytes` on the raw UTF-8 input before indexing it.
Writing charges UTF-8 bytes as it appends the candidate source, including line
separators, definitions and the final LF.

Inline nesting uses explicit stacks and the work budget in normal parsing,
strict canonical comparison, validation and formatting. Only structural
nesting counts toward `maxFrames`. Exhaustion in any pass returns `resource`.

`maxMatrixSlots` bounds a Grid's transient occupancy matrix
(`columns × (header + body rows)`). A compact AST can name a huge matrix
through a large `columns` / `colSpan` with no matching source size, so `parse`,
`validate`, and `format` all apply a default of **100 000** slots when the
caller passes no `maxMatrixSlots` — well above any hand-authored Grid. An
explicit budget raises or lowers `DEFAULT_MAX_MATRIX_SLOTS`.

A second, **non-negotiable** bound sits above it: `HARD_MAX_MATRIX_SLOTS`
(**1 000 000**, in `src/ast.ts`). No `maxMatrixSlots` can lift it — a matrix
past this ceiling, or one whose slot count is not a usable finite number, is
`resource` before any array is allocated, whatever the caller passes. An
unusable `maxMatrixSlots` value (NaN, Infinity, negative, non-number) is
ignored and the default applies; it never disables the gate.

Two fields bound expansion across the whole document on both sides.
`maxTotalMatrixSlots` sums the per-Grid slot counts. Its default is the
greater of `DEFAULT_MAX_TOTAL_MATRIX_SLOTS` (100,000) and a usable explicit
`maxMatrixSlots`. An explicit usable total takes precedence even when smaller
than the per-Grid limit. A Grid resource diagnostic names the exhausted field.
`maxPrefixUnits` defaults to `DEFAULT_MAX_PREFIX_UNITS` (2,000,000) and sums the ASCII units
used for canonical list markers, task markers, indentation and quote prefixes
on written lines. This includes literal lines and inserted block separators.
A blank list line drops its indent. A blank quoted line ends at its final
`>`. Tolerated marker widths and spacing use their canonical costs. Finite
nonnegative overrides raise or lower each total independently. All named constants in this section are package exports. See the
[measurements behind these defaults](PERFORMANCE.md#document-expansion).

### Diagnostics

`{ category, severity }` is the machine contract (`docs/IMPLEMENTATION.md` §12).
`category` ∈ `syntax | semantic | resource | noncanonical | advisory`;
`severity` ∈ `error | warning`. `resource` is a category, not a severity. There
is exactly **one** diagnostic list per operation — the one on the result.
`RecoveryDocument` carries none of its own.

`Diagnostic.range`, when present, is a `Span` (mandatory `line`/`column`/
`offset`) in the `ParseResult.offsetUnit` coordinate space — the same public
raw space as the sidecar. Every `syntax` and `semantic` error of `parse` has
one, in normal mode, in strict mode, with `readBack` and with recovery, and
§7.9 fixes the line and column of its start. A tree without a canonical
spelling is no exception: its error has the range of one block, as
[`readBack` and the formatter domain](#readback-and-the-formatter-domain)
states. `Diagnostic` lives in `src/diagnostics.ts`, not `src/ast.ts`.

## The sidecar: read-only view vs. builder

- **`SourceAnnotations`** (interface) is the stable consumer contract:
  `offsetUnit`, `forNode(node)`, `has(node)`. Read-only.
- **`SourceAnnotationBuilder`** (class) is parser-internal. It is currently
  exported (a future parser module in another file needs it) but is **not**
  part of the package's supported API and will be internalised at package
  freeze. Build it with `createSourceAnnotationBuilder(source)` — the factory
  takes one `Source`, so map, projector and length can never be mismatched.
  `set(node, normStart, normEnd)` takes normalised parser offsets, validates
  them (integer, in `[0, normalizedLength]`, `start ≤ end` — a bad offset
  throws, it is never silently clamped) and projects them. `seal()` returns a
  frozen `SourceAnnotations` view (`Object.freeze`d, so even `offsetUnit` is
  runtime-immutable) and makes further `set` throw; every stored
  `NodeAnnotation` and its points are already frozen.

`ParseResult.offsetUnit` and `SourceAnnotations.offsetUnit` are always equal
(the parser derives both from one `Source`); the type does not prove it, so
code that constructs a `ParseResult` by hand must keep them in sync.

### Association mechanism is not the contract

The contract is behavioural: *for every traversable object of this result's
`document` / `recovery`, its annotation is deterministically retrievable.* The
TypeScript reference implementation uses a `WeakMap` keyed by object identity.
A Rust port has no cheap identity map and owns the tree, so it builds a parallel
annotation structure during the AST-building traversal (an arena-index table,
or a shape-parallel tree). A port satisfies the contract by making annotations
retrievable per result object — it need not expose a `forNode(node)` method
with this exact signature, and its retrieval API may depend on ownership /
arena ids / borrowing.

### Semantic-equality guarantee

`SourceAnnotations` is never consulted by `semanticDocumentEquals`. Two results
with structurally equal documents and different (or absent) annotations are
semantically equal. Enforced by `test/unit/parser-contract.test.ts` and
`test/unit/semantic-equality.test.ts`.

## Options

`ParserOptions { strict?, readBack?, errorRecovery?, resourceBudget? }` —
`errorRecovery` only affects invalid input.
`ValidationOptions { identity?, canonical?, resourceBudget? }`.

Annotations are always built (the `WeakMap` cost is negligible); there is no
opt-out flag in the contract.

### `readBack` and the formatter domain

Normal parsing checks the tree rules as it builds blocks. Set `readBack: true`
to require a tree the formatter can write at the same resource budget. The
parser writes the document once. If the bytes equal the raw input, that input
already witnesses the reading. Otherwise it parses the candidate in normal
mode and compares the two semantic trees. Success returns the original tree,
annotations and advisories, including for tolerated input.

A failed spelling reports a semantic error with the reason the writer or its
reader gave: `source has no canonical form: …` with `readBack`, and the
reason alone in strict mode. Both give the error the range of the block that
holds the fault (§7.9, “Any other fault”). That block is the first one that
has no spelling when it stands alone, with the footnote definitions it
refers to. The footnote definitions are tried first, then the blocks of the
document, of a container and of a Grid cell in source order, a block inside
a container or a cell before the block around it. In
``"prefix\n\n# `a {#b`&#125;"`` the error starts at the heading, at line 3,
column 1. When every block has a spelling alone, the fault lies between
blocks and the error has the range of the document. With recovery enabled,
one error block owns the document, whatever the range of the error. Earlier
block errors keep their own diagnostics and recovery boundaries. Budget
exhaustion in any pass returns `resource`.

The option defaults to false. Strict mode already checks the spelling and
also requires byte equality. Setting both options performs that check once
and preserves strict diagnostics.

### `identity` and the durable-identity tooling profile

`§5`/`§6` say only that an explicit block ID, when present, is durable, unique,
and grammar-conforming, and that tooling *may* generate or adopt IDs. The
`identity` option is a **tooling policy on top of Core**, not a Core validity
rule:

- `identity` absent / `'optional'` — the default. A block with no `id` is valid.
- `identity: 'required'` — the *durable-identity profile*: every ID-eligible
  position must carry an explicit `id`. ID-eligible = a document-level block, a
  direct child of a lined/fenced container (recursing through `lined -> fenced`
  nesting), or a footnote definition; **not** `commentBlock` (no identity slot),
  and never a block inside a list item, quote region, or Grid cell. This is
  the set `adoptDocument(doc, createId)` fills. Its result satisfies the
  identity requirement and undergoes the ordinary Core spelling check.

`adoptDocument(doc, createId)` returns `{ document, addedIds }`. A third
`ResourceBudget` argument requests the validator's shape check and its node
and block-frame limits before copying the tree or generating IDs. This call
returns `status: 'ok'` with the adopted document and count, or `'resource'` or
`'invalid'` with the shape diagnostic.

`canonical` is **reserved and currently ignored** — a source-free semantic AST
has nothing to check surface canonicality against. Use the source-level
`checkCanonical(source)` API instead.

### Canonicality

`checkCanonical(source)` parses in normal mode and returns one of four tagged
results: `canonical`, `noncanonical`, `invalid`, or `resource`. A
`noncanonical` result includes the exact canonical target in `canonical` and
specific diagnostics for transport differences (BOM, CRLF, and terminal-LF
count); other surface differences use a general diagnostic and are exposed by
diffing the target. The input itself witnesses an identical spelling.
When the bytes differ the checker verifies the target with the formatter's
normal reading. A failed spelling returns its diagnostics with no target.
Invalid syntax or semantics remain `invalid` rather than
being relabelled as noncanonical. A lone CR is invalid transport in both modes.

Strict parsing uses the same canonicality comparison and diagnostics, but keeps
the established `ParseResult` contract: noncanonical input is returned in the
bare `status: 'invalid'` envelope with `category: 'noncanonical'` diagnostics.

## Consumer obligations (Hadley and others)

See `docs/MIGRATION.md` for the full adapter obligations: source ordering and
editor blocks come from the sidecar, not `node.range`; footnote definitions are
canonically ordered so a `document.children` walk must be merged with
`document.footnotes` and sorted by annotated start offset; `parse()` returns a
`ParseResult`, not a bare `Document`; obsolete semantic fields (`heading.slug`,
`Span`, `Strike`, old wrappers, `lineBreaks`) are gone; destination-URL safety
is the host's responsibility and needs a renderer-side allowlist.
