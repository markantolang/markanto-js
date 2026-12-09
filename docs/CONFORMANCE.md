# Conformance corpus format

The corpus has two authoring sources. Published examples live beside their
rules in the [specification draft](../prototype/spec-pilot/spec.md).
The [manifest](../test/fixtures/manifest.json) lists one UTF-8 JSON file per
family and includes every directory under `test/fixtures/` exactly once.
Each file has a `schemaVersion`, a `group` and an ordered `cases` array.
Each element follows the [case schema](../test/fixtures/case.schema.json)
(JSON Schema draft 2020-12).

## Complete records and supplements

A case without a published example has a complete family record.

```json
{
  "id": "block.heading.h6",
  "section": "2.1",
  "input": "###### Heading\n",
  "expect": {
    "normal": { "valid": true, "canonical": "###### Heading\n" },
    "strict": { "valid": true, "canonical": "###### Heading\n" }
  }
}
```

For a published case, the draft supplies the input, the validity in each mode
and the exact formatter bytes for each mode that accepts. The family supplies
a supplement keyed by the same id.

```json
{
  "id": "block.setext.dash-long-indented-invalid",
  "section": "2.1",
  "expect": {
    "normal": { "diagnostics": [{ "category": "syntax", "severity": "error" }] },
    "strict": { "diagnostics": [{ "category": "syntax", "severity": "error" }] }
  },
  "repair": { "line": 2, "from": "----", "to": "---- x" }
}
```

Both forms require the stable `id`, a `section` string naming the deciding
sections (separated by a comma and one space), and `expect.normal` and
`expect.strict` objects.
The family owns the exact ordered diagnostic pairs for each mode, including
duplicates. An omitted `diagnostics` list means an empty list. The family also
owns optional `notes` and `semanticAst`. Accepting published examples and
accepting tolerance cases require a snapshot. A case that rejects in both
modes must omit it.

A published example that rejects in both modes requires a `repair`, and no
other record takes one. It is one replacement: `from` occurs exactly once in
line `line` of the input, counted from one, and gives way to `to`. Both are
text without a lone surrogate, and neither holds a line break. Only where
the draft gives the input as bytes may either be a byte array, and text
there stands for its UTF-8 bytes. The loader rejects a repair that breaks
one of these rules, so that the runner tests the replacement as it is
written. The replacement may rewrite a line and may not remove or empty it.
The example runner requires normal mode to accept the repaired input and to
report no error for it. This is evidence that one edit fixes the input, not
a proof that the input holds one fault (§1.5), and review reads each repair.

## Rule identifiers

Either record form may cite a nonempty array of unique `rules`. Cite a rule
when its decision changes an observable outcome of the case.

The [physical-line reader](../test/helpers/spec-rules.ts) classifies each
procedure, EBNF fence and table in the draft. A production uses
`section/name`. A numbered step uses `section/step-N/opening`. A table row
uses `section/header-N/opening`, with the first header word lowercased and the
one-based row ordinal. The opening is the first four ASCII alphanumeric runs,
lowercased and hyphenated, from the step or first cell (the description for
a numeric first cell).

## Assembling the corpus

A runner in any language can implement the procedure used by the
[corpus loader](../test/helpers/corpus.ts).

1. Scan the UTF-8 draft by physical line using §1.5. Index examples by id,
   retaining fence lines, the decoded input, each mode's outcome and any
   diagnostic pairs that the outcome requires. An unreadable example or
   duplicate example id is an error.
2. Visit the family files in manifest order and the records in file order.
   Validate each authored record against the case schema. Presence of
   `input` identifies a complete record. Keep it as written.
3. For each supplement, take `input` from the example with the same id.
   For each mode, take `valid` and any `canonical` bytes from its outcome,
   and take the exact diagnostic list from the supplement. Keep the
   supplement's `section`, `rules`, `semanticAst`, `repair` and `notes`.
   Validate the joined case against the complete-record schema.
4. Reject a repeated family record id, a complete record with an example,
   a supplement without an example, an example without a record, an
   accepting example without a snapshot, an example that rejects in both
   modes without a repair, or a complete record with one. Reject a repair
   whose text holds a lone surrogate and a byte fragment for an input that
   the draft gives as text. Check manifest
   groups, versions and counts. The section audit checks each citation
   against the numbered headings in the same specification draft that
   supplied the examples.
5. Derive the rule identifiers from that draft. Every form must match a
   classification entry and every entry must match a form. Each cited rule
   must exist and its section must appear in the case's `section` field.
   Reject any rule without a citing case. When adding a rule, reuse a case
   that exercises its decision or add one with the expected outcome. For a
   new accepting case, write its semantic snapshot from the rule.

Section 1.5 constrains diagnostic *presence*. The example runner checks
each required pair against the implementation and checks that accepted
parses, including strict reparses, report only warnings. The corpus sweep
compares the whole ordered diagnostic list for every case and mode. These
exact lists are regression data for this implementation, because which of
several faults a parser reports is no rule of the language (§7.8).

## Transport inputs

Canonical output in every group uses LF-only line endings and ends in LF.
Text inputs outside the transport group use LF line endings and end in LF.
Transport strings preserve the input's exact spelling, including a BOM,
CRLF, a lone CR, missing or repeated terminal LFs and the empty document.
The lone UTF-16 surrogate case exercises the string API and has a complete
JSON record.

Only the transport group may use a byte array as input. Each element is
an integer from 0 through 255 and the bytes represent ill-formed UTF-8.
A byte-array case without a published example has a complete family
record. For a published case such as
`transport.utf8.encoded-surrogate`, the draft supplies the bytes and mode
outcomes, and the supplement supplies the exact diagnostic lists. Pass
the bytes to the strict decoder and compare its diagnostic when decoding fails.

## Semantic snapshots and publication checks

A `semanticAst` is the expected document meaning. The corpus validator checks
its structure and serializability. Source locations belong to tooling
metadata. In each accepting mode, the parsed document must match the
snapshot and format to the expected canonical bytes. See the
[writer closure law](INVARIANTS.md#valid-semantic-ast--formatter-domain).

For each accepting published mode, compare the parsed document with the
snapshot, check its formatter bytes, parse those bytes in strict mode and
check semantic equality and byte stability. A failed implementation
comparison reports the example id, preceding section heading, one-based
opening and closing fence lines, applicable mode and expected and actual
results.

The publication check compares scanner ids and fence lines with the draft's
top-level example blocks and checks reserved fence language tokens against
§1.5. Each id in the §7.3.1 collision index must identify an example
somewhere in the draft and cite a deciding section shared with the row.

Fixture changes must be justified against the specification and recorded in
review history.
