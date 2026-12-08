# Parser and Scanner Architecture

## Goal

A small deterministic parser whose control flow can later be ported to Rust
without redesigning the algorithm.

## Forward-only rule

Maintain one monotonic source cursor. A parser may inspect bounded lookahead but
must not commit consumption until the construct is confirmed. Once committed,
consumed input is never reparsed by a competing complete parser.

Prefer this shape:

```text
peek -> classify -> confirm with bounded lookahead -> consume -> emit
```

Never this shape:

```text
parse A deeply -> fail -> rewind -> parse B deeply
```

## Line layer

Use a line reader that exposes physical lines without copying when practical.
The structural layer derives a logical-line view:

```text
physical line
 -> active outer indentation
 -> list child indentation
 -> quote prefix/depth
 -> logical content baseline
```

The logical view should carry source spans back to the original source.

## Explicit buffer

Use a tiny explicit logical-line buffer. Initial target: current + one next line.
This supports:

- typed lined confirmation with one-line lookahead
- lined-opener spacing: tolerate zero/multiple blank lines in normal mode, require exactly one in strict mode
- table header + separator confirmation

Do not generalize this into arbitrary parser backtracking.

A literal reader consumes through its own matching closer. A container reader
runs its child sequence until that sequence encounters a boundary on its
baseline. It retains the blocks it has already read.

## Block parser

The sequence classifies each logical line in its current scope. `lineStart`
selects the structural start by its first marker character (§15.1, steps
1–9). The value carries the measured heading level, fence character and
length, list or quote prefix, footnote content offset, or suffix ID. A reader
consumes that value and returns a block or a diagnostic. A Setext underline
has a distinct interpretation on a paragraph continuation (§2.1).

The text-range scan, paragraph continuation and block dispatch reuse the
classification. Stripping a prefix creates a new logical line in the child
sequence. At a possible typed lined header, one following fence confirms the
header if the current line can introduce a type (§2.7.1). A list marker keeps
its list errors here, including an empty item or an out-of-range number.
An attached character in `-x` or `1764460800.log` lets that token introduce
a type. The ordered range check applies after testing the delimiter's spacing. A leading tab is off the structural baseline. Normal mode
accepts a tab separating TYPE and TITLE when their composed canonical header
also passes the introducer test. A spelling such as `#⇥h` (⇥ is a tab)
reports `ambiguous lined header` because `# h` introduces a heading. Inside a lined body a shorter fence and the
header candidate above it remain text.

A list item shares the cursor with its child sequence. At each advance the
cursor matches open item prefixes from the outside in. The child can preview
one logical successor. A code fence or comment requests its own continuation
when it consumes a line. A pipe-bearing literal opener after a table starts
a sibling on that baseline. Failure to match the prefix leaves the first
outside line for the parent. A trailing blank separates the list from an ID.
Consecutive blank lines match the same open item prefixes. A literal keeps
their content after the structural spaces have been removed. The quote reader requests a
postfix at the end of its region. An active cell boundary takes priority
over an attribution. Attribution text extends to the physical line end.

After a valid quote prefix, a remainder made up of ASCII spaces and tabs
counts as empty for depth checking. The reader retains the remainder for literal
blocks. The first content must be at level one. Each run of lines at one
level contributes to the same sequence of quote blocks. When appending a
list, the reader checks the preceding block and its level, including across
an empty run at an outer level. At document scope the preceding block
survives extraction of a footnote definition. Both checks use the validator's
list-boundary predicate, which accounts for an ID on the preceding list.

## Inline scanner

A run can cross the soft breaks of one paragraph. The cursor advances through
all its scopes. At a complete link opener the reader pushes a scope for the
label. At the end of that scope it attaches the link or image, then continues
after its destination. Each scope owns its delimiter stack and recovery state.
When an unmatched delimiter becomes Text, its children belong to the enclosing
frame. The reader checks the exposed openers for direct same-kind nesting there.

The run builds each requested boundary table in one descending sweep. The
terminal cell supplies the answer at the end of input. Where ordinary text
inherits the next closer, a bitmap selects the next relevant cell. A backtick
opener also checks adjacency when computing its length.

`resourceLine` compares the leading primary and wrapper closer
with the logical line end (§4.4). It reads Unicode whitespace and whitespace
entities forwards from the primary or wrapper. Padding at an outer edge
makes a standalone primary an error. Padding between an image and the hard
break or before the caption carrier leaves the image inline. A block-only opener commits
even inside a paragraph. A caption needs both the trailing backslash and its
carrier on the following line.

Each reader takes the current logical line with its text range's inline tables.
Consecutive text lines share these tables until a structural boundary, blank,
suffix or physical gap. A table passes the first line it declines back to
block dispatch. A paragraph passes back the interrupting line and its already
recognised table or resource. The next reader uses those facts directly.
Resource labels use the tables of their line. A paragraph with intervening
quote or list prefixes reads a projected run and maps its annotations back
to the physical source.

| Lookup at a position | Cell contents |
| --- | --- |
| Backtick | Remaining opener length and start of the next full run of that length |
| Bare URL | Stop with and without an open bracket, and excess closing parentheses in the suffix |
| Bare destination | Stop position, parenthesis balance and last escaped control |
| Angle value or title | Stop position and last control, for each of `>`, `"`, `'` and `)` |
| Blanks | First position after spaces and tabs |
| Wrapper body | Matching closer start, separately for `<i>`, `<b>` and `<m>` |
| Bracket autolink | Next `>` before another `<` |
| Tag-like advisory | Next unescaped `>` |
| Inline math | Next backtick-dollar closer |

### Table row boundaries

After structural starts, block recognition tests the next line for separator
characters. Only a separator can confirm a header. For headers and body
rows, `rowCells` walks the characters from the left. A backslash pairs with
the next character. Each pipe outside a pair delimits a cell (§12.3).
Thus `\|` keeps the pipe, while `\\|` ends the cell after an escaped
backslash. Each trimmed cell has its own inline tables and empty bracket list.

Code, math and wrappers cut by a delimiter are unclosed. A `<` whose `>`
falls outside the cell is Text. When reporting an error, the row can check
the failed opener against the remaining line to explain which pipe to escape.

Within a cell, `\|` spells a pipe throughout. Text, link text, destinations,
titles and quoted attributes read `\\` as one backslash, so `\\\|` spells
a backslash and a pipe. Code spans, math, autolinks, superscripts and
subscripts preserve their backslashes. A backslash directly before a pipe
in any of those values has no cell spelling (§12.3).

### Link label boundaries

Bracket ownership lives in `src/parser/inline/brackets.ts`. For each block,
cell or wrapper body, `BracketPass` reads from the left with an initially empty
`OpenBrackets` stack. The walk resumes when the reader asks for an opener's
fate or whether a bracket is open at a position (§10.5.1).

1. Pass a backslash escape, entity, code span, inline math, bracketed autolink
   or complete MIB wrapper whole. A wrapper body has its own sequence.
2. Pass a footnote reference whole when its closing bracket has no immediate `(`.
3. Push a `[` or `![` opener when its `[` does not begin a footnote reference.
4. At `]`, pop one opener. With none, the bracket is text. With an opener and
   an immediate `(`, read the destination and optional title. A malformed
   group is an error. Without `(`, both brackets are text.
5. While a bracket is open, a superscript or subscript can consume only
   brackets paired within its payload. Each unescaped `]` must answer an
   earlier unescaped `[` and all opens must be answered.
6. While a bracket is open, a bare URL stops before either bracket.
7. Other positions use ordinary inline recognition.

Openers left at the end of the sequence are text.

A wrapper's closing tag bounds every token in its content. A `](` in the body with
no local opener and a bracket open around the wrapper raises a syntax error
because the label would cross that boundary.
Paired delimiters close within their label or outside it. The reader applies
the nested-anchor and nonempty-link restrictions to the resulting label.

The standalone resource recognizer asks the pass for the primary opener's
fate. Grid separator recognition uses the same bracket step while it follows
multiline code spans.

At the start of paragraph or footnote content, `definitionLabelClose` reads
the raw reference label before inline recognition (§10.5). It admits up to
999 characters including line endings, with some non-whitespace content
and no unescaped brackets. An immediate colon triggers the advisory unless
the label is a footnote identifier preceded by a caret.

Wrapper openers of the same kind nest. The wrapper table judges metadata
openers on the run, even when a scope ends inside a quoted attribute. For a
bare destination cut by the scope end, its indexed stop establishes the
fault. Only a reader reporting the diagnostic scans the visible prefix to
distinguish unbalanced parentheses, a control character and a missing closer.

The formatter uses these operations in its [bracket plan](../src/formatter/README.md).

A kindless metadata body takes image attributes when one complete image
fills it. Other bodies enter the ordinary inline scope.

## RE2 compatibility

Permitted regex design subset:

- literals
- character classes
- alternation
- ordinary capturing/noncapturing groups
- bounded/unbounded repetition
- anchors where locally useful

Avoid even if JavaScript supports them:

- lookbehind
- backreferences
- engine-specific Unicode/property behavior unless mirrored explicitly in Rust
- catastrophic ambiguous alternation/repetition patterns

Lookahead is best avoided in regex too; express context in scanner code so a
Rust port can use the same state machine.

## Recognition vs validation

Parser answers: "what construct is this and what does it contain?"

Validator answers: "is this recognized structure permitted in this context and
does its semantic AST satisfy invariants?"

Canonical checker answers: "was the accepted source already canonical?"

Keep these concerns distinct even when one pass can cheaply collect data for all
three. A normal parse with `readBack: true` ends with the formatter's checked
spelling. It accepts a tolerated input whose canonical spelling reads back
to its tree. Strict parsing also compares the spelling to the input.

## Recovery

Recovery must be opt-in operational behavior. A valid `Document` never contains
`ErrorBlock`. Recovery should advance monotonically to a safe local boundary and
attach diagnostics out-of-band/in a `RecoveryDocument`.


## Grid subgrammar of fenced containers

Grid markers are context-local exact complete lines on the fenced-container content
baseline: `::` (header/body), `--` (next column), `==` (next row), `^` (continue
above), `<` (continue left). The body begins `undecided`; `::`, `--`, or `==` commits
it to Grid, while `^`/`<` alone do not. A separator tolerates trailing ASCII
spaces and tabs. So does a continuation marker, which is the only line with
content of its slot: blank lines beside it do not count (§2.7.7).

A container's body ends where its own sequence meets the closer: the classifier
tests the fence by its character and run as step 1 of §15.1, for the sequence,
paragraph continuation and quote postfix recognition. A line inside a
code fence or a comment is read by that literal alone and is never asked. A
fenced body is read once, cell by cell. Its sequence stops at a `::`, `--` or
`==` line of its baseline, and a body in which it met none is ordinary content.
Only a baseline paragraph can carry inline code across a separator: it asks the
inline reader's bounded code-span lookup, over the tables of its text range,
whether the reader stands inside a span at that line. The paragraph then
confirms that no hard break, table or resource ends its inline sequence
before the span's closing run. The text range of a
fenced body reaches across its separators, so each cell reads a part of one
table set. A complete single-line carrier can be skipped. A multiline carrier
exposes its label or wrapper body and resumes after its closing syntax.

Before a body is read, an opener may know only whether any later line can
close it. With none, the opener alone is the error and the lines after it are
read as what they are. A body that then ends without its closer, because every
such line stood in a literal, is an error from its opener to the end.

The nested lined-header lookahead still pairs code fences and comments on physical
lines. This lookahead tests for adjacent lined fences (§2.7.6).

The first separator gives the blocks already read their Grid-cell scope. At
that point a recorded block ID raises the §5.3 error at its original range.
When a later block fails in that slot, the reader keeps the fault and
continues to the boundary to decide the ID's scope. Recovery preserves each
fault's diagnostic and consumed source. If the closer comes first, ordinary
fenced-body ID rules apply. A second `::` is an error at its own line. After the
closer, check for an empty slot, then the width, then the cell matrix budget
before resolving spans. A geometry
error consumes the closer and recovery keeps the entire container as one
error block. `::` creates independent
non-empty header/body groups. Each group must resolve to one rectangular width, all
continuation ownership must be rectangular, and rowspan cannot cross `::`. A
headerless semantic Grid must have more than one column or more than one body row.
