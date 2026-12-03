# Performance Contract

Performance is a design constraint, not a license to obscure the code.

## Parser

- target O(n) time
- monotonic cursor
- bounded lookahead for grammar disambiguation
- explicit stack for source-controlled nesting
- no whole-document regex parser
- no recursive regex behavior
- no speculative full-branch parsing

The inline reader takes ordinary text up to the next possible token or paragraph
break in one slice. A run consisting entirely of ordinary text needs no delimiter
frames. Paragraphs supply their soft breaks in line order. One index follows
them through nested scopes and multiline code. The frame and bracket loops
charge the first unit on entering a run and charge the rest together.
Inline runs build tables on first use. A shared bitmap records the positions
of punctuation and controls in groups of 32 UTF-16 units. A closer table
writes cells for its possible markers and keeps the suffix answer at each
group boundary. Masking out the positions before a query finds its next cell
in constant time. Bare destinations, blank runs and bare URL suffixes use
dense tables. The URL suffix includes its first bracket, so schemes queried
by the writer share the stop even when they occur in one long URL.

The [bracket pass](PARSER.md#link-label-boundaries) pushes and pops each
opener once. It records opener fates and the intervals with an open bracket.
Passing a matched wrapper in its parent sequence costs one closer lookup.
Only the wrapper's own pass walks its content. Bracket balance in a script
takes one counter and at most one more scan between successive matching
delimiters or whitespace. Backtick runs use the position of the
next full run of each length, following the backtick-table pattern used by
cmark and pulldown-cmark. Scope depth adds stack storage and constant work per
entry and exit.

The operational inline limit is `128 × input units + 4096`. Parsing uses
UTF-16 source length. Each reading uses its own source length. Strict parsing and
canonical checking run the same bounded writing as formatting.
The family tests measure the normal parse at three doubling sizes against
`32 × input units + 256` and a marginal ceiling of 32 steps per added unit.
They also count the table sets covering each logical line, including the
projected paragraph behind list or quote prefixes. Strict measurements include
canonical writing. The block-family measurements and the limits observed in
recovery and strict mode are in [the lookahead audit](audits/inline-lookahead.md).

## Memory

- AST/output storage may naturally be O(n)
- line buffering should remain small and explicit
- avoid copying entire source substrings merely to classify them
- preserve ranges/slices where useful, materialize strings when the semantic AST
  requires ownership

## Formatter

- append to chunks/builder and join once
- avoid repeated concatenation of growing strings
- iterative traversal for source-controlled depth where practical

The shape walk sizes the writer's work budget from 64 units of syntax per
node and eight units per string payload unit. A data attribute contributes
its key, value and punctuation. Each Grid slot contributes one unit. Line
prefixes contribute their written length, including those on blank literal
lines. The writer charges the emitted UTF-16 units, including list and quote
prefixes, line separators, definitions and the final LF.

Read-back uses the parser's work allowance for the actual source length.
Strict comparison reuses the input reading when its
bytes match the spelling. Semantic comparison uses the two trees already bounded
by the shape walk and the reader. The writer family tests bound total and
marginal steps per written unit at increasing sizes, including lists
and quotes whose prefixes grow with depth.

An inline sequence of ordinary Text and fixed block punctuation goes directly
to the line guards or output. The path that writes the Text charges its units.
Other sequences use the growing run.
The bracket plan takes at most two linear walks of the pieces and uses space
linear in their length. The definition-label scan advances alongside the bracket
plan and stops at the 999-character label limit. The sweep checks the prefix
again if its spelling changes. Cutting a table row takes one pass over its characters.
Each cell then has the same bracket costs as any other inline sequence.

The writer's run tables grow over the written suffix. Rolling back a trial
spelling also invalidates its table cells. Each table cell builds lookups over
its own length. The work tests count native string probes, reads of the writer's UTF-16 buffer and array
elements copied by `slice` or visited by iterators, including spread. They
bound total and marginal steps by 32 per written unit, with 256 setup steps
for the total. Families include adjacent bare URLs, 100,000 identical
delimiter characters, a long autolink followed by Text, brackets in a link
label, and many spans sharing a delimiter run.

A bare destination whose stop falls beyond the scope already has a known
fault. Only reporting its diagnostic needs a scan of the cut value. The gate measures this family across a hard break,
in a caption, in metadata and in emphasis. It also measures shared delimiter
runs at increasing depths. The sweep moves between members on the active frame stack. The prefix measure precedes writing and
checks the entire document against its prefix budget.

### Document expansion

The per-Grid and frame limits bound a single expansion. Document totals bound
their sum, as archive and image decoders bound total expanded output. Across
the 784 conformance cases, accepted trees used at most six slots and 52 prefix
units. The 14 realistic documents used at most eight and 54. Seeded source and
tree streams reached ten and 60. The [resource defaults](PARSER_CONTRACT.md#resource-budgets)
allow a Grid at the default per-Grid limit or a staircase of 1,000 quote levels
with room for literal content. In measurements on a 2 GB host, 32 such Grids took
about 1 GB before the total limit, and 64 exhausted the heap. At quote level
1,000, each extra literal line adds about 2,000 output units.

Source ranges retain their offsets. The first request for a line and column builds
the public source position index, shared by diagnostics and annotations.

The parser keeps physical line boundaries and the container fence indexes in packed
arrays. Adjacent boundaries and the number of LF-terminated lines give the range
of each line. Readers materialize records on demand and retain prefix projections
for child cursors.
The writer emits expanded Grid slots and prefixed lines through an explicit
stack and checks the output budget before retaining each chunk.

## Validation

- the shape walk stores one identity per visited object and stops on a repeat,
  so its work is bounded by the supplied graph size
- no renderer-dependent validation

## Benchmarks

Do not optimize before correctness. Once the conformance corpus is stable, add
benchmarks for:

- large running-text document
- many short blocks
- deeply nested lists/quotes up to configured resource policy
- large tables
- delimiter-heavy adversarial inline text
- long balanced link destinations

`scripts/bench.mjs` (`bun run bench` / `bench:bun`) compares `parse` against
`marked.lexer` under Node and Bun — a stable external reference point. The 0.1.0
freeze numbers are recorded in `docs/benchmarks/0.1.0-baseline.md`; a per-release
regression is a scenario whose MB/s falls against `marked` on the same runtime.
`bun run soak` (audit #6) is the volume gate: 100 000 seeded documents per
stream through the four §7.2 laws, plus a coarse parser-linearity probe (per-byte
`parse` cost must stay within 3x over a 16x input-size increase). A heavier
gate, run before a release, not part of `verify`.

Benchmark inputs must also be valid conformance inputs or explicitly labeled
resource/adversarial fixtures.
