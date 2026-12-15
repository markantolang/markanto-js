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
modes must omit it. The family also owns the source positions of a case, as
the next section describes.

Only a published example that rejects in both modes takes a `repair`.
A repair makes one replacement. Its `from` occurs exactly once in
line `line` of the input, counted from one, and gives way to `to`. Both are
text without a lone surrogate, and neither holds a line break. Only where
the draft gives the input as bytes may either be a byte array, and text
there stands for its UTF-8 bytes. The loader rejects a repair that breaks
one of these rules, so that the runner tests the replacement as it is
written. The replacement may rewrite a line and may not remove or empty it.
The example runner requires normal mode to accept the repaired input and to
report no error for it. This is evidence that one edit fixes the input, not
a proof that the input holds one fault (§1.5), and review reads each repair.

During the rebuild a supplement may carry a `pending` object with a `step`
of `blocks`, `inline` or `writer` and a nonempty `fails` list, for example
`["normal: canonical bytes", "strict: parse status"]`. The list names the
expected failing checks in each mode. Every other executed check must pass.
At least one failed check must concern the published outcome, including
its required diagnostics and round trip. A snapshot, range, exact diagnostic
list, error position or repair difference alone cannot keep it pending.
The test name shows the expectation. A change reports the expected and
observed checks and their mismatches.

A pending supplement may omit an unrepresentable snapshot or a repair
the reader cannot yet accept. The joined record still forbids a repair
on acceptance and a snapshot on rejection. Remove the marker and supply
the omitted field when the published outcome passes.

## Source positions

Section 7.9 of the draft requires a conforming parser to report a range for
every block and a start for every `syntax` and `semantic` error. A record
states them as positions: a
`line` and a `column`, both counted from one, the column in Unicode scalar
values. It states no offset.

```json
{
  "id": "position.block.id-suffix",
  "section": "5.1, 7.9",
  "rules": ["7.9/rule-18/id-suffix"],
  "expect": { "normal": {}, "strict": {} },
  "semanticAst": {
    "type": "document",
    "children": [{ "type": "paragraph", "id": "p1", "children": [{ "type": "text", "value": "Paragraph." }] }],
    "footnotes": []
  },
  "ranges": {
    "": { "start": { "line": 1, "column": 1 }, "end": { "line": 3, "column": 1 } },
    "/children/0": { "start": { "line": 1, "column": 1 }, "end": { "line": 2, "column": 6 } }
  }
}
```

`ranges` maps a JSON Pointer (RFC 6901) to the range of the block that the
pointer names in `semanticAst`. The empty pointer names the document. A range
runs from `start` up to `end`, which it does not include. A record states the
ranges that its rules decide, and need not state every range. A block is the
document, a block that stands in the document or in another block, a list
item, a table row or cell, a Grid, a Grid row or cell, a `QuoteBlock` record
or a footnote definition. An inline node has no specified range, so a pointer
to one is refused.

A diagnostic with category `syntax` or `semantic` and severity `error` can
state its `start`, and no other diagnostic can.

```json
{ "category": "syntax", "severity": "error", "start": { "line": 2, "column": 1 } }
```

A published example that rejects in both modes states the start of its
required error in each mode. A complete record states a start where its case
is about one.

Write a range or a start from the rule tables of §7.9 by counting lines and
columns in the source, and then compare it with the parser. A position copied
from the parser's output tests nothing.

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
   supplement's `section`, `rules`, `semanticAst`, `ranges`, `repair`, `notes`
   and `pending`. Validate the joined case against the complete-record
   schema with the supplement-only marker set aside.
4. Reject a repeated family record id, a complete record with an example,
   a supplement without an example, an example without a record, or a
   complete record with a repair or pending marker. For a published example
   require the snapshot on acceptance or the repair on rejection, subject
   to the pending exception above. Reject a repair whose text holds a lone
   surrogate and a byte fragment for an input that the draft gives as text.
   Reject an example that rejects in both modes
   when its record does not state, for each mode, the start of the error
   that the outcome requires. Check manifest
   groups, versions and counts. The section audit checks each citation
   against the numbered headings in the same specification draft that
   supplied the examples.
5. Check the stated positions of each case. Count the lines of the input as
   §7.9 does: drop one leading byte order mark, end a line at CRLF, at CR
   and at LF, and count the scalar values of each line. For an input given
   as bytes, decode with replacement characters first. Reject a range whose
   pointer names no block of the snapshot, a range that ends before it
   starts, and a range end, a range start or an error start that lies
   outside the input. A position lies in the input when its line exists and
   its column is at most one more than the length of that line.
6. Derive the rule identifiers from that draft. Every form must match a
   classification entry and every entry must match a form. Each cited rule
   must exist and its section must appear in the case's `section` field.
   Reject any rule without a citing case. When adding a rule, reuse a case
   that exercises its decision or add one with the expected outcome. For a
   new accepting case, write its semantic snapshot from the rule.

Section 1.5 constrains diagnostic *presence*. The example runner checks
each required pair against the implementation and checks that accepted
parses, including strict reparses, report only warnings. Where the record
states the start of an error, the runner requires a reported error of that
category at that start. The corpus sweep compares the whole ordered
diagnostic list for every case and mode, with each stated start. These
exact lists are regression data for this implementation, because which of
several faults a parser reports is no rule of the language (§7.8).

In each mode that accepts, the example runner and the corpus sweep compare
every stated range with the range the parser gives the block at that pointer
of the parsed document. The sweep also runs the laws of §7.9 over every
accepted document, whether its record states a range or not:

- every block has a range, and both ends of it are positions of the input: a
  line the input has, and a column from 1 to one after the length of that
  line. The sweep counts the lines and their lengths itself;
- the range of the document runs from line 1, column 1 to the end of the
  input;
- the range of a block lies inside the range of the block that holds it;
- the blocks that one block holds stand in source order and do not overlap,
  where footnote definitions only do not overlap.

For a rejected text the sweep parses again with error recovery and runs the
same laws over the recovery tree, where an error block only must not
overlap. It also requires every reported `syntax` and `semantic` error to
start at a position of the input, in the first reading and in the reading
with recovery.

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
its structure and serializability. Source positions are no part of it: a
record states them beside it, in `ranges`. In each accepting mode, the parsed
document must match the snapshot and format to the expected canonical bytes.
See the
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
Each row of the three tables of §7.9 names examples in the draft. The record
of each cites the rule of that row and states what the row describes: for a
term a range, and for a fault the start of the error. For a boundary rule
the check names the blocks the row is about: the kinds of block, or the
field that the row adds to a block, such as `id` or `caption`. An example of
the row holds at least one such block, and its record states the range of
each of them.

Fixture changes must be justified against the specification and recorded in
review history.
