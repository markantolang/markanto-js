# CommonMark / GFM divergence catalogue

This is the expanded, reviewable form of spec §1.2. It exists so that:

1. an independent reviewer can check every intentional deviation in one place;
2. the conformance harness (`test/compat/`) has a machine-checkable expectation
   for each CommonMark 0.31.2 / GFM 0.29-gfm construct instead of a hand-wave.

Baseline: **CommonMark 0.31.2 (2024-01-28)** + **GFM 0.29-gfm (2019-04-06)**,
frozen (spec §1.1). Where this table and the detailed Markanto chapters
disagree, the chapters win.

## Harness expectation legend

| Code | Meaning for the compat run |
|---|---|
| `same` | Markanto parses it; block structure matches the reference |
| `reject` | Reference accepts; Markanto **must** emit a syntax/semantic diagnostic (by design) |
| `structural` | Both parse; block structure differs **by design** (indentation model, nesting rules) — not a bug, but flagged for human review |
| `import-only` | Not recognised by the parser; the CommonMark import path (spec ch. 16) rewrites it |
| `n/a` | Reference testsuite case not structurally comparable (isolated link-reference-definition lines, raw-HTML carriers) |

## Catalogue

### File encoding

| Construct | Markanto draft | Spec | Harness |
|---|---|---|---|
| Character encoding | CommonMark 0.31.2 specifies no encoding. Markanto requires UTF-8 and rejects ill-formed input in both modes, so authors learn of encoding errors when a file is read. | §7.4 | `n/a` (CommonMark examples are character sequences). The Markanto transport corpus checks the input bytes. |

### Blocks

| Construct | Markanto 0.3.2 | Spec | Harness |
|---|---|---|---|
| Tabs | retained as ordinary literal / inline content; the CommonMark contextual tab-to-indentation expansion is narrowed — tabs are forbidden in Markanto list / container structural indentation, and the logical-line layer (§7.3) owns any remaining stripping; since 0.3.0 a tab in the leading whitespace of an ordinary paragraph's first line gets the indentation advisory of *Indented code blocks*, while a tab before a list marker stays error 9.5 | §2, §7.3, §7.4, §9.4 | `same` / `structural` / `import-only` / `reject` |
| Backslash escapes | retained in ordinary inline content and in the delegated direct-link destination / title. Literal contexts (code, code blocks) keep the backslash. Where the escaped source sits inside an excluded or changed outer construct the outer construct's row and precedence rules decide | §10.4, §10.5.1 | `same` / `structural` / `import-only` / `reject` |
| ATX headings | retained; ≤3 leading spaces and optional closing `#` accepted in normal mode, stripped canonically; an empty heading is a syntax error (`Heading.children` non-empty, §2.1); 4-space indentation is routed through *Indented code blocks* | §2.1 | `same` / `reject` (empty) |
| Setext headings | not recognised by the parser: a paragraph line directly followed by a line of only `=`, or (since 0.3.0) of three or more `-`, with up to three leading spaces, is a syntax error in both modes (fixtures `block.heading.setext-rejected`, `block.boundary.setext-dash-after-paragraph-invalid`); in 0.2.0 a `---` underline was silently a thematic break after the paragraph. `x` over `--` stays a two-line paragraph (`--` is the Grid column separator), and a spaced `- - -` stays a thematic break. The CommonMark import path (16) may convert a Setext heading to ATX; competing outer list / quote / indented-code contexts classify by the outer construct | §2.1, §2.2, §1.2 | `reject` (committed candidate) / `import-only` (import conversion) / `structural` (competing outer block) / `same` (not a Setext heading for CommonMark either) |
| Thematic break `-`/`*` | retained; `---` canonical; padded/spaced forms accepted in normal mode; malformed delimiter-looking lines (`+++`, `*-*`, mixed runs) that reach inline parsing follow the normal-mode literal-delimiter fallback and canonical escaping rule | §2.2, §10.10 | `same` / `structural` / `reject` (committed malformed block candidate) |
| Thematic break `_` form | excluded — `_` is the quiet lined-container fence; a standalone `_` run that is not a valid lined-container opener is a diagnostic in the parser, and the import path (16) converts a genuine CommonMark `_` break to `---` | §2.2 | `import-only` (import → `---`) / `reject` (parser) |
| Thematic break context collisions | excluded Setext / indented-code carriers and retained list ownership take precedence over a break candidate on the same lines | §1.2, §2.2, §7.3 | `structural` / `import-only` / `reject` |
| Indented code blocks | excluded as their own construct; a four-or-more-space-indented line is not indented code. Leading spaces on a paragraph *continuation* line are skipped as soft-wrap (§7.7); where CommonMark also keeps the line in the paragraph, `same`. Where CommonMark would form a code block — a new block's first line indented four or more spaces, including a blank-line-separated indented paragraph CommonMark would attach to a list item — Markanto keeps the prose, drops the indentation, and **emits an advisory** (normal mode) so the discarded surface is not silent; strict mode rejects it as noncanonical; the chapter-16 import path rewrites real indented code to a fenced block (`import-only`). In a composite Setext / thematic / quote context the outer construct classifies it (`structural`); an invalid outer structure is `reject` | §2.4, §1.2, §7.7, §9.6 | `same` (continuation soft-wrap) / `import-only` (indented code → fenced, or the advisory surface) / `structural` (composite context) / `reject` (invalid outer structure) |
| Fenced code blocks | Markanto requires a closer and writes the shortest safe backtick fence. Four spaces of indentation leave the line to paragraph parsing. A backtick anywhere after an opening backtick run leaves the line to inline parsing (an unclosed inline run is a syntax error). | §2.4, §10.9 | `same` / `structural` / `reject` |
| Fence info strings | CommonMark decodes escapes and character references. Markanto keeps the language and meta literal so consumers receive the author's spelling. It rejects a backtick in tilde-fence info and Unicode whitespace in the language so every accepted fence has a canonical spelling with backticks and one ASCII space before meta. It rejects meta on `math` because `MathBlock` cannot store it. Authors learn when text would be lost and math meta can be added later without breaking a file. The harness compares block kinds. | §2.4 | `same` / `reject` |
| HTML blocks / raw inline HTML | excluded; tag-like text (`<br>`, `<div class="x">`, `</div>`) stays text and, since 0.3.0, gets an advisory warning in ordinary inline text in normal mode — not inside code, math, a superscript or subscript, a link destination or an escaped `\<` | §1.2, §8.2, §10.4 | `reject` / `n/a` (carriers) |
| HTML comments | only the dedicated `CommentBlock` syntax; visible text after `-->` on the closing line is a syntax error; a 4-space-indented comment carrier is *Indented code blocks* | §2.4.1 | `same` / `reject` (visible closing-line suffix) / `structural` (indented carrier) |
| Block quotes | retained; explicit `>` prefix on **every** belonging line; no lazy continuation — a line without `>` ends the quote, and since 0.3.0 normal mode reports a non-blank one with an advisory warning unless it is an attribution, a block-ID line, or the boundary that ends the owning sequence (a container closer, a Grid marker line); malformed or empty CommonMark quote shapes outside Markanto's QuoteRegion invariants are rejected | §3, §3.7 | `same` / `structural` (lazy lines) / `reject` |
| Block quote starting at depth > 1 | invalid — a QuoteRegion starts at level 1 | §3.6 | `reject` |
| Paragraphs and blank separation | retained; blank / whitespace-only lines separate blocks and otherwise produce no node; leading (≤3) and continuation indentation and the Markanto break canonicalisation are applied by the logical-line layer | §2.5, §7.3, §10.7 | `same` / `structural` (indentation, break delta) / `reject` (invalid committed outer structure) |
| Block/inline precedence | outer block recognition precedes line-local inline token recognition; composition is classified by the established outer block | §7.3, §10.9 | `structural` / `reject` |
| Link reference definitions | not recognised: a `[label]: target` line and any `[text][label]` / `[text]` reference stay literal text where CommonMark also leaves the candidate literal, become an import-path rewrite where CommonMark forms a definition or resolves a reference, and classify by the outer construct when nested in an excluded / changed block; since 0.3.0 a paragraph that begins with `[label]:` gets an advisory warning that names the direct form | §1.2, §10.5, ch. 16 | `same` / `import-only` / `structural` |
| Lists | retained; Strict/canonical uses **exactly 2 ASCII spaces per semantic level** and one space after the marker, and level may rise by at most 1; since 0.3.0 normal mode reads a nested list marker on exactly three columns measured from the innermost open item's marker — two spaces, the item's content column, or four spaces — each nested marker on its own, and more than one space after any marker; a block after a blank line belongs to the item from its base (§9.8), so a line four or more spaces past the base stays in the item with the indentation advisory instead of ending the list. Accepted surfaces normalise to 2 spaces per level. Empty items, markers without a space (since 0.2.0 a digit after an ordered marker's delimiter is text, as in CommonMark: `3.14`, `2.0`), ordered markers outside the supported range, tab indentation, and a nested marker on any other column are rejected | §9.3, §9.4–§9.9 | `same` for the explicitly retained normal-mode surfaces / `structural` otherwise / `reject` only for the enumerated invalid forms |
| List marker leading spaces | not accepted as a free-standing alias; noncanonical indentation before a marker is accepted in normal mode only on the three columns of §9.4 (two, the content column, four) under an open item; Strict accepts only the 2-space-per-level form. A list outside a list item starts without indentation; tab indentation and any other column are rejected, with a diagnostic that names the columns read there | §9.4 | `same` for the explicitly retained normal-mode surfaces / `structural` otherwise / `reject` only for the enumerated invalid forms |
| Tight/loose lists and the bullet character | not adopted: `-` / `+` / `*` are one unordered kind (`+` / `*` normalised to `-`, a diagnostic in strict), and a blank line between simple-list items does not split the list — it is a normal-mode surface removed in the always-tight canonical form (strict rejects it as noncanonical). CommonMark's `- a\n\n- b` (one loose list) and `- a\n\n* b` / `- a\n\n<!-- -->\n\n- b` (two lists) all become one Markanto list unless a different-kind list or a real intervening block separates them | §9.3, §9.9, §9.14, §9.15 | `same` where CommonMark also yields one list / `structural` where CommonMark splits on the blank line or bullet change |
| GFM task-list markers | retained with Markanto canonicalisation; ordered/unordered only, not definition lists | §9.3.2 | `same` |

### Inline

| Construct | Markanto | Spec | Harness |
|---|---|---|---|
| Inline links/images (direct) | retained; CommonMark destination/title grammar is the baseline; destination breaks only on ASCII space/tab/LF (not all Unicode whitespace); backslash escapes and entity/numeric references are resolved inside the destination and title (CommonMark 0.31.2), subject to the §10.8.1 scalar/control filter; an empty destination is permitted (`[x]()` / `[x](<>)` → empty `href`/`src`, canonical `<>`), as is a present empty title (`[x](u "")` → `title: ""`, distinct from no title). A kindless `<m>` may add `group`, `lang`, and `data-*` to an image. A whole-line image is structurally promoted from CommonMark's paragraph to Markanto `ImageBlock` by §4.4 | §4, §10, §10.5.1 | `same` / `structural` |
| Bracket ownership | Since 0.3.1 an exposed closing bracket answers the innermost opener, as in CommonMark. Markanto gives each MIB wrapper its own sequence and reports a label crossing its boundary. Superscripts, subscripts and bare URLs follow the [inline bracket procedure](PARSER.md#link-label-boundaries). | §10.5.1 | `same` / `reject` |
| Direct link/image — Markanto context restrictions | a syntax error, not a literal fallback, for: an empty link label (`[](dest)`, error 10.3); a malformed parenthesised group once `](` (or `![…](`) has committed — unescaped space / line break in a bare destination, unbalanced parentheses, an ill-formed title (CommonMark reparses these as text; Markanto does not); a nested anchor (`Link`, `Autolink`, or `FootnoteReference`) in a label or image alt. The label / alt may cross a `SoftBreak` in multiline-capable block content (see the *Multiline CommonMark inline constructs* row); the committing `](` and the destination / title stay on one line. A nested `InlineImage` (linked image) is allowed | §10.5.1, §10.7, INVARIANTS | `same` / `structural` / `reject` |
| Reference-style links/images + `[label]: url` definitions | **not recognised**; `[text][label]`, `[text][]`, `[text]`, `[label]: url` are ordinary text, never an error, never promoted to a link | §1.2, ch. 16 | `import-only` (resolve to direct form) / `same` (CommonMark also leaves it literal) |
| Unicode delimiter flanking classes | Markanto's Unicode-15.1.0 word class is `L*` ∪ `Nd` ∪ `_`; `White_Space` is whitespace and every other code point is punctuation for flanking. Unlike CommonMark 0.31.2's `P*` ∪ `S*` punctuation model, Markanto therefore treats `Nl`/`No` numbers, combining/format characters, and other non-letter/non-decimal characters as punctuation | §10.3 | `same` / `structural` |
| Emphasis / strong | retained; Markanto delimiter + canonical-fallback rules; `<i>`/`<b>` (MIB) are the escape-hatch surfaces for `Em`/`Strong` | §10.6, wrapper-tags | `same` |
| Same-kind direct nesting (`**a**b**c**`) | rejected — no same-kind direct nesting; the diagnostic names the escape that writes the opener as text (`\*\*`, `\<i>`) | §10.6, §7.8 | `reject` |
| Unclosed paired delimiter | an unmatched `*`, `_`, `~~`, `--`, `++`, or `==` opener becomes literal text at its permitted boundary in normal mode; canonical output escapes the opener and the unescaped surface is rejected in strict mode. Other unclosed committed inline tokens remain syntax errors. A lone `^`/`~` with no valid atomic partner stays literal even in strict mode | §10.10 | `same` / `structural` / `reject` |
| Empty token content | syntax error | §10.10 | `reject` |
| Inline code, variable backticks | retained; opener without a same-length closer is a syntax error; an unmatched backtick arrangement with no confirmed opener stays literal | §10.9, §10.10 | `same` / `reject` |
| Hard/soft breaks | single semantic line-break model; canonical hard break is trailing `\`; two-trailing-spaces accepted in normal mode | §7.1, §10.7 | `same` (normalised) |
| Multiline CommonMark inline constructs | in multiline-capable block content, `Em` / `Strong` (and `<i>`/`<b>`), generic `<m>`, direct-link label / image alt, and GFM `Deletion` preserve `SoftBreak`. Markanto applies the same boundary to `Mark` so wrapping preserves a highlight. Inline-code line endings collapse to spaces. A hard break or single-line owner bounds the run. `Insert`, `Obsolete`, `Sup` and `Sub` stay single-line | §7.7, §10.3, §10.5.1, §10.7, §10.9, §10.11 | `same` / `structural` / `reject` |
| Heading `\n` escape | does not exist — no line breaks inside a heading at all | §2.1 | `reject` / literal |
| Autolinks | replaced/extended by chapter 13 (bracketed + bare); one URL value domain, trailing-punctuation trim on bare | §13 | `same` |
| Entity & numeric character references | semicolon-terminated named refs per vendored `data/…v0.1.0.json`; decimal/hex per Unicode 15.1; also resolved inside a direct-link destination / title | §10.8.1, §10.5.1 | `same` |
| Plain textual content | retained; punctuation, Unicode, and internal whitespace are ordinary text | §10.8 | `same` |

### GFM extensions

| Construct | Markanto 0.3.2 | Spec | Harness |
|---|---|---|---|
| Pipe tables | [Row boundaries](PARSER.md#table-row-boundaries) pair backslashes as micromark, marked and comrak do. cmark-gfm can retain the pipe after an even run. Every pipe within canonical cell content has an odd run of preceding backslashes. As in GFM §4.10 example 201, a well-formed block opener interrupts the table. Confirmation of a new table requires a free header line. Up to three ASCII spaces may indent the leading outer pipe, and a lone pipe supplies zero cells. Markanto requires an exposed pipe on both opening lines to distinguish a one-column table from prose and underlines. A line with no exposed pipe ends the table, so prose can follow immediately. Exact widths expose missing or excess cells in a committed table (compare examples 202–204). A lone `^` or `<` in a cell is ordinary content. | §12 | `same` / `structural` |
| List-like table separator | cmark-gfm and micromark read a list for `a\|b` over `- \| -`. pulldown-cmark and Markanto read a table. This keeps 0.3.2's reading where implementations differ (GFM §4.10, compare example 199). | §12.3.1 | `structural` |
| Indentation before the first pipe | With four or more spaces or a tab, micromark reads an indented header as code and pulldown-cmark skips indentation on body rows. Markanto keeps 0.3.2's empty first field in these positions. On the separator that field cannot hold an alignment marker (GFM §4.10, compare examples 198–199). | §12.3.2 | `structural` |
| Strikethrough `~~x~~` | retained as `Deletion` → `<del>`; may preserve a `SoftBreak` in multiline-capable block content, not a `HardBreak` (see the *Multiline CommonMark inline constructs* row) | §10.7, §10.11 | `same` / `structural` |
| `--x--` | Markanto addition: `Obsolete` → `<s>` (not GFM) | §10.11 | n/a (not in baseline) |
| Autolink extension (bare URLs) | superseded by chapter 13 rules | §13.2a | `same` / `structural` (trim differences) |
| Task lists | see Blocks table | §9.3.2 | `same` |

## Harness precedence rules

These are comparison rules for `test/compat/`, not language deltas. No §1.2 row
corresponds to them.

- **Outer construct wins.** A reference case is classified by its outermost
  block construct before any inline-section label. An example filed under
  *Entity references* or *Backslash escapes* whose outer block is raw HTML, a
  reference definition, indented code, or a list composes as `n/a` /
  `import-only` / `structural` accordingly; the inline behaviour itself stays
  `same`.
- **Block recognition precedes line-local inline tokens** (§7.3, §10.9): a
  case that depends on inline parsing crossing a physical line or on a
  block/inline precedence that Markanto resolves at the block layer is
  `structural` when the outer block structure is retained.
- **Deferred sections.** Nothing is deferred any more — neither a whole
  reference section nor a construct branch. Every vendored CommonMark 0.31.2 /
  GFM 0.29-gfm case classifies against a catalogue row. The former
  `Indented code blocks` and `Thematic break _ form` phase gates are gone: the
  no-indented-code rule (§1.2), the paragraph / list-continuation leading-space
  handling, and the lined-container recogniser are all settled, so those cases
  now land as `same` (ordinary continuation), `import-only` (an actual code
  block / `_` break that only the chapter-16 import path forms), `structural`
  (a composite Setext / thematic / quote context), or `reject` (an invalid
  outer structure).

## Maintenance rule

Every row here must correspond to a `| … | Markanto 0.3.2 |` row in spec §1.2
or to an explicit chapter statement. When §1.2 changes, this file changes in
the same commit. The `test/compat/` harness loads this catalogue; a CommonMark
testsuite section with no matching expectation is a harness failure, not a
silent pass.
