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
  }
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

## Rule identifiers

A complete record or a supplement can carry a `rules` field beside `section`.
When present it contains a nonempty array of unique identifiers. Cite a rule
when changing its effect would change the case's validity, diagnostics,
semantic AST or canonical bytes. A case decided by prose can omit the field.

| Source in the draft | Identifier | Example |
| --- | --- | --- |
| Numbered procedure | Section, printed step number and opening words | `12.3.1/step-5/for-each-further-line` |
| Production in a selected `ebnf` fence | Section and case-sensitive left-hand name | `4.1/mOpen` |
| Decision in a table | Section, first header word in lowercase, one-based data row and opening words of its first cell | `12.3.1/colons-2/left` |

Read the first four runs of ASCII letters or digits from the original wording
(or all runs for a shorter opening), lowercase them and join them with hyphens.
For a table, take the first whitespace-delimited word of the first column
header, including any punctuation (`No.` gives `no.`). Duplicate identifiers
and repeated openings within a section and group are errors. When steps or
rows change places, their citations must follow both the ordinal and the words.

The [rule reader](../test/helpers/spec-rules.ts) selects Core procedures,
grammar fences and decision tables by section. Section 11.7's ordering of
footnote definitions is a procedure nested in a list. In §7.8 the `Surface`
table assigns a warning to each input condition. The category and severity
tables define vocabulary. Examples printed inside fences have no rules of
their own.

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
   supplement's `section`, `rules`, `semanticAst` and `notes`. Validate the joined
   case against the complete-record schema.
4. Reject a repeated family record id, a complete record with an example,
   a supplement without an example, an example without a record, or an
   accepting example without a snapshot. Check manifest groups, versions
   and counts. The section audit checks each citation against the numbered
   headings in the same specification draft that supplied the examples.
5. Derive the rule identifiers from that draft. Reject any case citing an
   unknown rule and any rule without a citing case. When adding a rule,
   reuse an existing case that exercises its decision or add a case with the
   expected outcome. For a new accepting case, write its semantic snapshot
   from the rule.

Section 1.5 constrains diagnostic *presence*. The example runner checks
each required pair against the implementation and checks that accepted
parses, including strict reparses, report only warnings. The corpus sweep
compares the whole ordered diagnostic list for every case and mode.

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
metadata. Each accepting parse of the input must produce the snapshot, and
formatting it must produce the expected canonical bytes. See the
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

## Initial rule coverage

At adoption, 129 cases cited all 146 selected rules. The eight additions brought
the corpus to 921 cases. Comparing the assembled families in order preserved
the original 913 cases apart from their citations, including all 114 published
example inputs and outcomes. The tables below record the selection and one
deciding case for each identifier at that revision. The loader computes current
coverage directly from the draft and family records.

### Selection

| Form | Sections selected | What the entries decide |
| --- | --- | --- |
| 64 procedure steps | 3.17, 4.7, 7.3, 10.4, 10.5.1, 10.8, 11.7, 12.3.1, 12.3.2, 13.2a, 15.1 | Quote credit attachment, opener-field order, processing of logical lines, inline priority, bracket recognition and escaping, definition order, table recognition and cell processing, URL trimming, and block priority. The two steps in 11.7 occur inside a list item. |
| 36 productions | 2.7.3, 3.3, 4.1, 4.7, 10.9, 15.2, 15.3, 15.4 | Container fence and header syntax, quote prefixes, wrapper and attribute syntax, and inline code. The chapter 15 summaries contain actual named grammar, including the only productions named `linedHead` and `fencedOpen`. |
| 46 table rows | 3.16, 4.6, 7.8 (Surface), 9.8, 9.13, 9.18.5, 10.12, 12.3.1, 12.3.2 | Specific errors and ordinary readings, permitted resource attributes, required warnings, ownership after indentation, alignment, and carrier-specific pipe handling. In 9.8 the three row outcomes are outside the list, inside the parent, and inside the child. In 10.12 even the two retired error numbers specify the current literal readings. |

In §3.17 the enclosing item determines which indentation to remove before
testing the credit marker. After consuming one credit, the paragraph fallback
applies to a further marker.

#### Exclusions

| Location and form | Reason |
| --- | --- |
| Changes from 0.3.1, list | Release history enumerates edits. |
| Reserved wrapper tags, table | Front-matter catalogue points to the resource and emphasis constructs. |
| 1.2, table | Compares the language with its Markdown baselines. |
| 1.4, EBNF | The explicitly labelled example teaches the notation for repetition. |
| 1.5, list | Describes the fields of a published example and governs the corpus reader. |
| 2.6, table | Classifies block families and their closers. |
| 2.7.7 | Grid has no numbered procedure, EBNF fence or rule table in this draft. |
| 3.3, table | Depths one through three illustrate repetition of one quote unit. The EBNF specifies it. |
| 3.15.1, list | Enumerates the three fields measured on a quote line. |
| 7.2, list | Four independent laws apply to every accepted source. |
| 7.3.1, table | The collision index points to decisions made in other sections. |
| 7.7, list | Distinguishes semantic data, annotations and recovery data. |
| 7.8, Category and Severity tables | Define diagnostic vocabulary. The separate Surface table assigns warnings to inputs. |
| 9.4, table | Examples and a formula express the single two-spaces-per-level rule. |
| 9.12, list | Enumerates the measurements available to the list parser. |
| 10.2, table | Token overview summarises spellings, status and semantic node names. |
| 10.3, two lists | Opener and closer each require a conjunction of conditions. Evaluation order has no effect. |
| 13.4, table | Compares the features of autolinks and direct links. |
| 16.2, list | Specifies the external CommonMark import pipeline. Core corpus records exercise Markanto input. |
| 16.3, table | Each row is a transform on CommonMark input with import-specific outputs and diagnostics. Citing it on a Core parse would exercise a different operation. |
| 16.4, table | Defines the import diagnostic categories. |
| Fenced samples throughout | Their contents are sample input, output or illustration. Printed headings, lists and tables inside a fence do not define additional rules. |

### Draft changes

Section 1.5 identifies the supplement as the source of sections, rule citations, exact diagnostic lists and the semantic AST of an accepting example. Section 10.3 uses bullets for the independent delimiter conditions. Section 10.8 step 3 now begins “Write the closing bracket”. Its previous opening reduced to `a-of-text-is`, the same as step 2.

### Added complete records

| Case | Expected outcome |
| --- | --- |
| `quote.attribution.in-list` | Both modes accept. The list item contains a paragraph and a quote with its own attribution. |
| `quote.attribution.second-marker` | The prefixed marker is quote content, the first credit attaches, and the second credit forms a paragraph. Canonical output inserts a blank before that paragraph. |
| `list.structured.unindented-fence-closer` | Both modes reject the item whose code fence loses its closing line to a dedent. |
| `list.definition.missing-space-invalid` | Both modes reject a definition marker touching its term. |
| `resource.attr.tab-separator` | Both modes reject a tab separating opener fields. |
| `resource.kind.after-attribute-invalid` | Both modes reject a discriminator following an attribute. |
| `resource.attr.missing-equals` | Both modes reject the missing equals sign between key and value. |
| `resource.attr.empty-bare-invalid` | Both modes reject an empty unquoted value. |

### One deciding case per rule

Each heading supplies the section prefix for the identifiers in its table. The cases pin observable outcomes. For §7.3 step 4, the observable outcome is the content exposed after prefix removal. Source positions belong to the annotation contract.

#### Section 2.7.3

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `linedFence` | `container.lined.long-normalizes` | Four underscores open and close a lined container. |
| `fencedFence` | `container.fenced.long-normalizes` | Four colons open and close a fenced container. |

#### Section 3.3

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `quoteLine` | `list.structured.quote` | The outer item indentation permits a quote line inside the item. |
| `nonEmptyQuoteLine` | `quote.basic` | Content after the prefix becomes the level-one paragraph. |
| `emptyQuoteLine` | `quotes.empty-after-depth-change-ok` | The empty depth-two prefix separates paragraphs at that depth. |
| `quoteUnit` | `quote.no-space-normalizes` | The missing space needs repair and strict mode rejects it. |
| `quotePrefix` | `quotes.depth-rise-one-at-a-time` | Repeated units give four distinct levels. |

#### Section 3.16

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `no.-1/3-1` | `quote.starts-depth-two-invalid` | A region cannot start at level two. |
| `no.-2/3-2` | `quotes.depth-jump-two-invalid` | A jump from one to three rejects. |
| `no.-3/3-3` | `quote.no-space-normalizes` | Strict mode rejects the unspaced prefix. |
| `no.-4/3-4` | `quotes.compact-depth-two-normalizes` | Compact adjacent markers require expansion in strict input. |
| `no.-5/3-5` | `quotes.lazy-continuation-not-quote` | The unmarked line becomes a sibling with a normal-mode warning. |
| `no.-6/3-6` | `quote.empty-deeper-invalid` | An empty line cannot open a deeper level. |
| `no.-7/3-7` | `quote.container-invalid` | The quote cannot own the container. |
| `no.-8/3-8` | `quote.code-missing-prefix-invalid` | Losing the prefix leaves the quoted code fence unclosed. |
| `no.-9/3-9` | `quote.tab-prefix-invalid` | A tab in the quote prefix rejects. |

#### Section 3.17

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `step-1/the-previous-logical-line` | `quotes.attribution.after-depth-two` | The credit attaches to the region that just ended at level two. |
| `step-2/if-the-quoteregion-itself` | `quote.attribution.in-list` | The matching indentation keeps the credit inside the item's quote. |
| `step-3/there-must-be-no` | `quote.attribution.blank-separated-not-attribution` | A blank separates the marker from the region. |
| `step-4/the-attribution-line-itself` | `quote.attribution.second-marker` | The prefixed marker is quote content. |
| `step-5/the-attribution-line-begins` | `quotes.lazy.attribution-no-warning` | Two hyphens and a space introduce the credit without a lazy-line warning. |
| `step-6/exactly-one-attribution-line` | `quote.attribution.second-marker` | Only the first unprefixed credit attaches. |
| `step-7/without-an-immediately-preceding` | `quote.attribution.blank-separated-not-attribution` | The detached credit is an ordinary paragraph. |

#### Section 4.1

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `mOpen` | `resource.video.all-attrs-canonical` | The opener admits a kind followed by several attributes. |
| `mKind` | `resource.kind.case-invalid` | Capitalized Video fails the lowercase alternatives. |
| `S` | `resource.attr.tab-separator` | A tab cannot separate two opener fields. |

#### Section 4.6

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `context-1/generic-kindless-m` | `resource.attr.generic-group-invalid` | A generic metadata span cannot have a group. |
| `context-2/image-in-kindless-m` | `resource.attr.image-preview-invalid` | The image context excludes preview. |
| `context-3/video-audio-embed` | `resources.attr.preview-quoted-space` | Video admits a preview target. |
| `context-4/download` | `resource.attr.download-group-invalid` | Download excludes group. |

#### Section 4.7

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `attribute` | `resource.attr.missing-equals` | A key and value require the equals sign between them. |
| `key` | `resource.attr.unknown-invalid` | Width fits neither key alternative. |
| `coreKey` | `resource.video.all-attrs-canonical` | Group, lang and preview each pass as Core keys. |
| `dataKey` | `resources.attr.lang-data-mix` | The data-prefixed key coexists with the Core key. |
| `name` | `resource.metadata.data-underscore-key` | The name consumes a suffix after its initial letter. |
| `nameStart` | `resource.metadata.data-digit-start-invalid` | A digit cannot begin the extension name. |
| `nameChar` | `resource.metadata.data-digit-after-start` | A digit can follow its first letter. |
| `value` | `resource.attr.quote-removal` | A quoted value can be read and rewritten bare. |
| `bareValue` | `resource.attr.empty-bare-invalid` | The bare alternative requires at least one character. |
| `quotedValue` | `resource.attr.empty-quoted` | Empty content between double quotes supplies a value. |
| `escape` | `resource.attr.quoted-quote-escape` | The escaped quote belongs to the value. |
| `bareChar` | `resources.attr.bare-value-equals` | The second equals sign is a legal bare character. |
| `quotedChar` | `resources.attr.preview-quoted-space` | The space inside the quoted target is preserved. |
| `step-1/mkind-if-present` | `resource.kind.after-attribute-invalid` | A kind cannot follow an attribute. |
| `step-2/bare-core-attributes-sorted` | `resource.attr.order-normalizes` | The writer puts group before lang and preview. |
| `step-3/data-attributes-sorted-by` | `resources.attr.data-order-normalizes` | The writer moves data-a before data-z. |

#### Section 7.3

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `step-1/read-the-physical-line` | `block.code.final-blank-line-preserved` | Reading individual physical lines retains the blank content line before the closer. |
| `step-2/determine-current-container-list` | `table.owner.quote-level` | The level change ends the header's owner before the prospective separator. |
| `step-3/remove-structural-indentation-and` | `quotes.list-inside-nested` | Removing the quote prefix exposes both list markers and their relative indentation. |
| `step-4/expose-a-logical-line` | `quotes.math-inside` | The fenced math reader receives logical content without quote markers. |
| `step-5/recognise-the-leaf-block` | `quotes.heading-inside` | The exposed heading marker produces a heading inside the quote. |
| `step-6/parse-inline-content-where` | `quotes.emphasis-inside` | Inline parsing gives the quoted paragraph both emphasis and strong nodes. |
| `step-7/validate-semantics-separately-from` | `footnote.missing-definition-invalid` | A syntactically complete reference fails semantic validation in both modes. |

#### Section 7.8

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `surface-1/an-ordinary-paragraph-s` | `tolerance.tab.paragraph-advisory` | Discarding the paragraph's initial tab requires an advisory. |
| `surface-2/a-non-blank-line` | `quotes.lazy-continuation-not-quote` | The nonblank unprefixed successor requires an advisory. |
| `surface-3/tag-like-spelling-in` | `inline.tag-like.warns` | The tag-like spelling inside text triggers the advisory. |
| `surface-4/a-paragraph-that-begins` | `inline.definition-like.warns` | The definition-like paragraph start triggers the advisory. |
| `surface-5/a-footnote-definition-that` | `footnote.unused-definition-warning` | Keeping the unused definition requires a warning. |

#### Section 9.8

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `after-1/text-two-spaces` | `tolerance.base.ordered.child-3.text-2` | Two spaces put the paragraph outside both items. |
| `after-2/text-three` | `tolerance.base.ordered.child-3.text-3` | Three spaces place the paragraph in the parent. |
| `after-3/text-five` | `tolerance.base.ordered.child-3.text-5` | Five spaces place the paragraph in the nested item. |

#### Section 9.13

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `no.-1/9-1` | `list.multi-space.no-space-invalid` | The dash touches the item text and rejects. |
| `no.-2/9-2` | `list.multi-space.only-spaces-invalid` | Spaces alone cannot supply item content. |
| `no.-3/9-3` | `tolerance.child.ordered-5-invalid` | Five spaces match no permitted column under this marker. |
| `no.-4/9-4` | `list.level-jump-invalid` | The child skips an openable level. |
| `no.-5/9-5` | `tolerance.tab.list-marker-invalid` | A tab indents the marker and rejects. |
| `no.-6/9-6` | `list.structured.unindented-fence-closer` | The unindented closer falls outside the item and leaves its child fence open. |
| `no.-7/9-7` | `list.container-child-invalid` | A fenced container cannot be an item child. |

#### Section 9.18.5

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `no.-1/9-18-1` | `list.definition.missing-space-invalid` | The colon touches the term and rejects. |
| `no.-2/9-18-2` | `list.definition.kind-switch` | The switch to a dash starts a separate list. |

#### Section 10.4

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `step-1/escapes-and-code-spans` | `inline.code.priority-over-em` | The code span absorbs both stars. |
| `step-2/complete-markdown-links-images` | `inline.label.note-shaped-link` | The committing parenthesis gives the note-shaped label a link reading. |
| `step-3/mib-wrappers-m-i` | `inline.label.wrapper-hides-close` | The wrapper owns the internal closing bracket. |
| `step-4/footnote-references-and-other` | `footnotes.reference.after-exclamation` | The bracket after the exclamation begins a reference. |
| `step-5/defined-multi-character-inline` | `inline.deletion-sub.stack-aware` | The double tilde opens deletion around the inner subscript. |
| `step-6/single-character-emphasis-sup` | `inline.label.script-outside` | The single caret opens a superscript containing link-shaped text. |
| `step-7/ordinary-text` | `inline.underscore-intraword-literal` | Intra-word underscores fall through to ordinary text. |

#### Section 10.5.1

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `step-1/a-token-that-binds` | `inline.label.code-close` | A closing bracket in code cannot close the label. |
| `step-2/identifier-not-directly-followed` | `footnotes.reference.after-exclamation` | A footnote reference leaves the exclamation as text. |
| `step-3/or-whose-does-not` | `inline.label.complete-nested-image` | The image opener stacks inside the outer link opener. |
| `step-4/if-the-list-is` | `inline.label.last-opener-commits` | The close commits the most recent opener. |
| `step-5/or-begins-a-superscript` | `inline.label.carets-in-links` | Unpaired brackets prevent a superscript spanning the links. |
| `step-6/http-or-https-begins` | `inline.label.bare-url-stop` | The bare URL stops before the open sequence's closing bracket. |
| `step-7/anything-else-is-read` | `inline.label.emphasis-across-close` | The remaining star follows ordinary inline fallback within the label. |

#### Section 10.8

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `step-1/the-opening-bracket-of` | `inline.label.bracket-in-strong-wrapper` | The outer link opener requires protection of the closing bracket in its formatted label. |
| `step-2/a-of-text-is` | `inline.escape.several-openers` | Pending text openers require an escape at the eventual close. |
| `step-3/write-the-closing-bracket` | `inline.escape.one-close` | The writer moves the escape to the bracket before the parenthesis. |
| `step-4/a-of-text-that` | `inline.escape.before-unpaired-script` | The writer protects the opener before an unpaired script bracket. |
| `step-5/a-identifier-of-text` | `inline.escape.footnote-caret` | The caret escape protects literal reference-shaped text. |

#### Section 10.9

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `inlineCode` | `inline.code.priority-over-em` | Matching runs delimit literal inline code. |
| `backtickRun` | `inline.code.backtick-content` | A two-backtick run protects a single content backtick. |
| `codeContent` | `inline.code.double-empty-invalid` | A space is nonempty code content and survives formatting. |
| `codeChar` | `containers.fenced.grid-marker-in-multiline-inline-code-literal` | A line ending inside the containing paragraph belongs to the span. |

#### Section 10.12

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `no.-1/10-1` | `inline.unclosed-em-literal` | Strict mode rejects the unmatched emphasis opener. |
| `no.-2/10-2` | `inline.em.overlapping-invalid` | A closer cannot cross an open inner delimiter. |
| `no.-3/10-3` | `inline.link.empty-label-invalid` | The committed link lacks label content. |
| `no.-4/10-4` | `inline.unclosed-code-invalid` | No matching backtick run closes the code. |
| `no.-5/10-5` | `inline.escape.unknown-backslash-literal` | The backslash before q stays literal. |
| `no.-6/10-6` | `math.inline.cross-line-invalid` | The inline math token crosses a forbidden line boundary. |
| `no.-7/10-7` | `inline.same-kind-direct-nesting-invalid` | A second strong opener inside strong rejects. |
| `no.-8/10-9` | `inline.unclosed.insert-preincrement-literal` | Unclosed insertion falls back in normal mode and fails strict input. |

#### Section 11.7

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `step-1/referenced-definitions-in-order` | `footnotes.order.referenced-first` | The references require b's definition before a's. |
| `step-2/unreferenced-definitions-ascending-lexicographic` | `footnote.unused-ascii-order-normalizes` | Unused identifiers sort in ASCII order. |

#### Section 12.3.1

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `step-1/establish-the-owner-and` | `table.owner.quote-level` | A deeper quote cannot supply the separator. |
| `step-2/apply-steps-1-through` | `table.confirmation.heading` | The heading claims the proposed header first. |
| `step-3/inspect-only-the-next` | `table.confirmation.list-like-separator` | The next line confirms the table even though it resembles a list. |
| `step-4/if-either-line-fails` | `table.confirmation.malformed-marker` | A malformed separator leaves both lines to paragraph dispatch. |
| `step-5/for-each-further-line` | `table.body.separator-as-data` | A further separator-shaped line becomes an ordinary body row. |
| `step-6/leave-the-first-declined` | `table.owner.attribution` | The quote owner still receives the credit after the table stops. |
| `colons-1/neither` | `table.confirmation.empty-header` | A colon-free separator writes three plain hyphens. |
| `colons-2/left` | `table.align-left` | A leading colon gives left alignment. |
| `colons-3/right` | `table.align-right` | A trailing colon gives right alignment. |
| `colons-4/both` | `table.align-center` | Colons at both ends give centre alignment. |

#### Section 12.3.2

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `step-1/discard-trailing-ascii-spaces` | `table.indent.four-spaces` | Four spaces keep the leading field and cause a width error. |
| `step-2/cut-at-each-exposed` | `table.delimiter.paired-backslashes` | An even backslash run exposes the pipe as a delimiter. |
| `step-3/trim-unicode-edge-whitespace` | `table.cell.entities` | Entity decoding happens after cutting and produces a content pipe. |
| `step-4/end-all-inline-state` | `table.delimiter.cut-code-in-header` | Code cannot carry its open state into a second cell. |
| `step-5/to-write-first-spell` | `table.cell.paired-backslash-in-target-and-title` | Ordinary field escaping precedes protection of each content pipe. |
| `carrier-1/text-including-labels-and` | `table.cell.paired-backslash-in-link-text` | Paired backslashes and a protected pipe survive together in label text. |
| `carrier-2/direct-destination-and-title` | `table.cell.paired-backslash-in-target-and-title` | Both destination and title retain their backslash and pipe. |
| `carrier-3/bare-mib-attribute` | `tables.cell.escaped-pipe-in-bare-attribute` | A protected pipe belongs to the bare attribute value. |
| `carrier-4/code-inline-math-url` | `table.cell.backslash-before-pipe-code` | The literal code carrier forbids a backslash immediately before a content pipe. |

#### Section 13.2a

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `step-1/trailing-punctuation-repeatedly-split` | `inline.autolink.bare-trailing-dot` | The period stays outside the URL. |
| `step-2/parentheses-if-the-remaining` | `inline.autolink.bare-extra-paren` | Only the unmatched final parenthesis splits off. |
| `step-3/entity-like-semicolon-if` | `inline.autolink.bare-entitylike-semicolon` | The entity-shaped suffix stays outside the URL. |

#### Section 15.1

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `step-1/active-literal-fenced-closer` | `container.lined.body-last-line-adjacent-to-closer` | The active closer cannot confirm the preceding line as another header. |
| `step-2/blank-line` | `block.setext.dash-after-blank-is-break` | The intervening blank ends the paragraph before the thematic break. |
| `step-3/a-legal-context-dependent` | `block.priority.block-id-after-list` | The postfix attaches an ID to the completed list. |
| `step-4/confirmed-lined-container-anonymous` | `table.confirmation.lined-title` | The following fence confirms the pipe-bearing title. |
| `step-5/fenced-container` | `table.body.container` | The fenced opener interrupts the table despite the pipe in its title. |
| `step-6/code-math-fence-or` | `inline.deletion-sub.line-start-is-fence` | The tilde run opens a block fence and requires a closer. |
| `step-7/atx-heading` | `table.confirmation.heading` | A pipe-bearing ATX heading takes precedence over table confirmation. |
| `step-8/thematic-break` | `block.priority.hr-vs-list-item` | Spaced dashes form a thematic break before list dispatch. |
| `step-9/quote-list-footnote-structural` | `table.confirmation.list-before-alignment` | The list marker claims a candidate table header. |
| `step-10/confirmed-table-only-when` | `table.confirmation.resource` | Table confirmation takes precedence over the standalone image. |
| `step-11/standalone-block-resource` | `table.body.resource` | A standalone image interrupts the body despite a pipe in its alt text. |
| `step-12/paragraph` | `table.confirmation.pipe-free-header` | Failed confirmation leaves the two lines in a paragraph. |

#### Section 15.2

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `linedFence` | `container.lined.long-normalizes` | The extra underscore is legal in the lined fence. |
| `fencedFence` | `container.fenced.long-normalizes` | The extra colon is legal in the fenced fence. |
| `linedHead` | `container.lined.titled` | The header separates TYPE from its literal title. |
| `fencedOpen` | `container.fenced.titled` | The single opening line carries both TYPE and TITLE. |

#### Section 15.3

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `mKind` | `resource.kind.case-invalid` | The mixed-case kind fails the discriminator grammar. |
| `mOpen` | `resource.video.all-attrs-canonical` | The opener combines a kind with multiple space-separated attributes. |

#### Section 15.4

| Identifier within section | Citing case | Deciding effect |
| --- | --- | --- |
| `attribute` | `resource.attr.missing-equals` | The missing equals sign prevents an attribute from forming. |
| `value` | `resource.attr.quote-removal` | The two value alternatives permit removing unnecessary quotes. |
| `quotedValue` | `resource.attr.quoted-backslash-escape` | The doubled backslash inside quotes yields one backslash. |
