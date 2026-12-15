# Design decisions

This file records the rationale for language and API decisions. Chapter 1 of
the [0.6.0 draft](../prototype/spec-pilot/spec.md) defines the rebuild target.

## Inherited constraints

Diagnostics share the same dimensions across parsing, validation and
formatting. The corpus stores language-neutral semantic snapshots. Strict
mode checks the canonical byte surface. Core owns the versioned Unicode and
character-reference data on which its answers depend.

## Language decisions

1. **Table spans belong to Grid.** Pipe tables use the pinned GFM reader.
   A caret or less-than sign in a pipe-table cell is ordinary content.
2. **`Deletion` and `Obsolete` are distinct.** `~~…~~` lowers to `Deletion`
   (editorial removal, `<del>`); `--…--` lowers to `Obsolete` (retained but
   no-longer-accurate content, `<s>`). The name `Strike` is retired.
3. **Fenced containers follow block ownership.** A list item or quote can
   contain the same fenced aside as the document can. Nested fenced
   containers preserve that grouping in the tree.
4. **Lined headings identify their container.** The two-line opener keeps
   the title readable with ordinary Markdown tools. Requiring a named TYPE
   leaves a standalone underscore rule available for a thematic break.
   A lined container cannot contain another lined container, so its closer
   is unambiguous and dissolving an unclosed one never reparses its children.
5. **Grid is explicit.** The opener declares the layout before the body is
   read. Ordinary container bodies can therefore hold Setext headings.
6. **Fences preserve nesting.** A nested fenced container needs a closer
   matching rule that preserves ownership. Equal-length fences and anonymous
   nesting are open for step 1 (§1.2 of the draft).
7. **A container TITLE requires a TYPE.** TYPE and TITLE, when present, are
   non-empty; TYPE must also satisfy the normalised TYPE grammar.
8. **Lists preserve CommonMark structure.** Item boundaries and tightness
   affect how paragraph content is displayed. An ordered list stores the
   first marker’s number as `start` when it differs from one.
9. **Quotes preserve their tree.** Nested and empty quotes have meaning even
   when a level has no paragraph of its own.
10. **An ID belongs to one block.** Each eligible block has one attachment
    point (§1.2 of the draft). In particular a locator before a table cannot
    be absorbed as its last row. IDs inside quotes, list items and Grid
    cells are listed under “Open for step 1” in §1.2 of the draft. Attribution
    and caption still use a postfix phase because they name the preceding block.
11. **Task state is list-kind constrained.** `task` is valid only on ordered
    and unordered list items, never definition-list items. Definition lists
    remain in 0.1.0.
12. **Canonical escape placement is unique.** When one escape can neutralise a
    multi-character structural marker, canonical output escapes the leftmost
    effective character. Other effective placements may be normal-valid but are
    strict-noncanonical.
13. **Delimiter precedence follows the baseline.** The emphasis tree must
    survive ordinary CommonMark reading. The single tilde stays available
    for literal text. An unmatched baseline delimiter reads as text in normal mode.
14. **Table recognition has a deployed reference.** One pinned reader
    decides opening, interruption and cell boundaries throughout a table.
15. **Resource exhaustion is not invalidity.** Parser, validator, formatter,
    semantic-equality and every other source-controlled traversal distinguish
    an operational `resource` result from syntax / semantic invalidity. The
    grammar has no small fixed list / quote depth limit.
16. **Source locations are not part of the semantic AST.** Ranges / offsets are
    optional parser / tooling sidecar metadata. Core does not normatively pick
    UTF-16, UTF-8-byte, or another offset unit. The draft specification
    changes the first half: its section 7.9 requires a conforming parser to
    report the range of every block and the start of every `syntax` and
    `semantic` error as lines and columns. They stay outside the AST, and
    the offset unit stays each implementation's choice.
17. **Terminology.** `lined` and `fenced` are normative grammar / AST terms.
    `quiet` and `loud` are design-rationale metaphors only and confer no
    semantics.
18. **A valid semantic AST is already in canonical normal form.** The formatter
    accepts only normalised, canonically representable ASTs and never repairs
    nearly-valid input — scalar-only strings, coalesced non-empty `Text` nodes,
    representable lined headers, block-vs-inline resource placement.
19. **Footnote binding is document-wide.** The lossless label rule in §1.2 decides
    whether the footnote profile or CommonMark reference binding applies. An
    unbound use remains readable in the text.
20. **Number notes in reading order.** The first reference determines the
    number even when the definitions occur in a different order.
21. **Editorial delimiters have distinct line boundaries.** Insertion and
    obsolete spans expire at a physical line ending. This limits unintended
    matches in prose containing flags or increments. Highlight survives
    reflow. The `<m>` opening tag and its attributes fit on one physical
    line so that its content can begin at a known boundary. Shared inline
    constructs take their boundaries from CommonMark.
22. **A resource `group` is non-empty.** Attribute syntax may express empty
    strings in general, but an empty `group` value is semantically invalid.
23. **Autolinks follow their source grammar.** CommonMark decides angle
    autolinks and the pinned GFM extension decides additional bare forms.

## Baseline forms in Core and import

Core reads full, shortcut and collapsed references, including definitions
that follow their uses. The first matching definition wins. The semantic tree
stores the destination directly, so the writer needs no definition table.
Chapter 16 also resolves references when converting Markdown.

Setext headings, indented code, lazy continuation and the three thematic-break
markers likewise have normal-mode readings. The writer emits ATX headings,
fenced code, explicit quote prefixes and `***` breaks.

## Package identity

Nothing was ever published under `@markantolang/parser` or bare `markanto`. The
name is chosen freely and fixed: the npm package is **`@markantolang/parser`**,
version-aligned to the language spec. Project home is `markanto.org`; source is
the `@markantolang` GitHub org.

## Deliberately not redesigned in 0.1.0

Each of these was reviewed and left unchanged; the spec stays normative until a
later version explicitly revisits them:

- the positional definition-list representation beyond the invariants above;
- whether `SoftBreak` remains part of semantic identity;
- any Core document-metadata / front-matter facility.
