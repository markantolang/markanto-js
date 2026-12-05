# Conformance Corpus Format

The corpus should be data-first and portable to a later Rust test runner.
Avoid TypeScript-only fixture logic.

Recommended fixture representation: UTF-8 JSON files using only JSON data.

Example shape:

```json
{
  "name": "normal hr converges",
  "mode": "normal",
  "source": "* * *\n",
  "valid": true,
  "canonical": "---\n"
}
```

For invalid input:

```json
{
  "name": "empty fenced container",
  "mode": "normal",
  "source": ":::\n:::\n",
  "valid": false,
  "diagnostics": [
    { "category": "semantic", "severity": "error" }
  ]
}
```

AST snapshots may be separate JSON documents if direct TypeScript AST literals
become noisy. Semantic snapshots never contain `range`; source-mapping tests use
separate parser/tooling metadata fixtures.

### Transport group

`test/fixtures/transport/cases.json` (group `transport`) is the byte / transport
channel (spec §7, §7.4). Its `source` is the **byte-exact** input and may carry
a leading BOM, CRLF or lone-CR endings, a missing / doubled terminal LF, or be
the empty document — `validate-corpus.mjs` exempts the group from the LF-only
and trailing-LF shape checks. Every other group's `source` still must be
LF-only and end in exactly one LF.

Coverage: single / absent / doubled / tripled terminal LF, the empty document
and the lone `\n`, a stripped BOM (with content and empty), CRLF normalisation
(with and without a blank line), a lone CR (mid-line and trailing — invalid in
both modes), and a lone UTF-16 surrogate (invalid). A transport case whose
input is ill-formed UTF-8 uses a JSON array of byte values (0 through 255) for
`source`. These cases exercise the strict UTF-8 decoder shared with the CLI.
A string containing a lone surrogate exercises the JavaScript string API
and has no corresponding UTF-8 file.

`test/conformance/transport.test.ts` runs the group under `bun test` and under
Node, both part of `bun run verify`: parse in both modes against
the expected validity, the canonical surface via `format`, and — for each
normalising case — that the canonical form is strict-valid and byte-idempotent.
`validate-corpus.mjs` validates the fixture shapes under both `bun` and `node`,
as for every other conformance group.

Fixture IDs/names should remain stable across the TypeScript and Rust runners.

## Executable specification examples

Section 1.5 defines how to read an example and check its outcome. The
markanto-js runner also looks up the corpus record with the example's id.
The source bytes, validity in each mode and canonical output must agree.
The runner checks each diagnostic pair named by the example for presence
in the parser's result for the applicable mode. An accepted parse,
including the strict reparse, may report only warnings.

`test/unit/corpus-law-sweep.test.ts` compares the parser's ordered list of
category and severity pairs exactly with the record in both modes, for
every corpus case. An omitted list is empty. A byte-array source that
fails UTF-8 decoding contributes the decoder's diagnostic.

An accepting example requires a `semanticAst` in its record. Compare the
document from each accepting mode with that snapshot. Check the strict
reparse and byte stability against the document and bytes from that mode.
Report a failed comparison with the id, preceding section heading, one-based
opening and closing fence lines, applicable mode or modes, and expected and
actual results. A missing record reports `fixture id` with actual value
`null`. A missing `expect` or mode reports `fixture expectation` at the
same fence for each missing mode.

The publication check compares the line scanner's ids and fence lines with
the draft's top-level example blocks. Any code fence whose language token
starts with `markanto-` regardless of case must use the exact token
`markanto-example`. The check also matches the example ids in §7.3.1 to its index.

## Semantic AST snapshot requirements

When `semanticAst` is present it is normative expected document meaning, not an
illustrative example. `scripts/validate-corpus.mjs` recursively validates the
snapshot against the structural shape and major serializability/context
invariants. Every snapshot case must satisfy the
[writer closure law](INVARIANTS.md#valid-semantic-ast--formatter-domain).
Normal parsing of `source` must produce `semanticAst`, and formatting that
snapshot must produce the fixture's `canonical` bytes.

A fixture may not be changed merely to make an implementation pass; changes
must be justified against the specification and recorded in review history.
