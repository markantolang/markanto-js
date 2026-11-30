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

Inline runs build tables on first use. A shared bitmap records the positions
of punctuation and controls in groups of 32 UTF-16 units. A closer table
writes cells for its possible markers and keeps the suffix answer at each
group boundary. Masking out the positions before a query finds its next cell
in constant time. Bare destinations and blank runs use dense tables.
The label sweep jumps from a nested label to the end of its complete
destination. A wrapper sweep jumps over a matched same-kind wrapper. Neither
jump visits the intervening cells again. Backtick runs use the position of the
next full run of each length, following the backtick-table pattern used by
cmark and pulldown-cmark. Scope depth adds stack storage and constant work per
entry and exit.

The operational inline limit is `128 × input units + 4096`. Parsing uses
UTF-16 source length. Strict parsing and canonical checking share the parse
counter with the writer. For an AST operation, the shape walk allows 64 units of carrier and wrapper syntax per
node and eight units per payload unit for escaping and fences. Each data attribute
contributes its key, its value and a unit for its punctuation. Exhaustion produces a `resource` diagnostic.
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

## Validation

- one or a small fixed number of AST passes
- use maps/sets for document-wide identity checks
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
