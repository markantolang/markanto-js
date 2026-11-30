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
when it consumes a line. A table that takes a row beginning with `~~~` or
`<!--` makes no such request. Failure to match the prefix leaves the first
outside line for the parent. A trailing blank separates the list from an ID.
Consecutive blank lines match the same open item prefixes. A literal keeps
their content after the structural spaces have been removed. The quote reader requests a
postfix at the end of its region. An active cell boundary takes priority
over an attribution. Attribution text extends to the physical line end.

## Inline scanner

A run can cross the soft breaks of one paragraph. The cursor advances through
all its scopes. At a complete link opener the reader pushes a scope for the
label. At the end of that scope it attaches the link or image, then continues
after its destination. Each scope owns its delimiter stack and recovery state.

The run builds each requested boundary table in one descending sweep. The
terminal cell supplies the answer at the end of input. Where ordinary text
inherits the next closer, a bitmap selects the next relevant cell. A backtick
opener also checks adjacency when computing its length.

After structural starts, block recognition tests the next line for separator
characters. Only a separator can confirm a header. `rowCells` finds the
delimiting pipes outside complete atomic tokens for both headers and body
rows (§12.3). `resourceLine` compares the leading primary and wrapper closer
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
recognised table or resource. The next reader uses those facts directly. A
table cell shares the row's marker index and uses its own end when matching
labels and metadata wrappers. A destination or quoted opener can otherwise
finish beyond the delimiting pipe. Resource labels use the tables of their
line. A paragraph with intervening quote or list prefixes reads a projected
run and maps its annotations back to the physical source.

| Lookup at a position | Cell contents |
| --- | --- |
| Backtick | Remaining opener length and start of the next full run of that length |
| Label body | First closing bracket after skipping escapes, footnote references and complete nested groups |
| Bare destination | Stop position, parenthesis balance and last escaped control |
| Angle value or title | Stop position and last control, for each of `>`, `"`, `'` and `)` |
| Blanks | First position after spaces and tabs |
| Literal parenthesis | Bare balance and stop with whitespace permitted, for the writer |
| Wrapper body | Matching closer start, separately for `<i>`, `<b>` and `<m>` |
| Bracket autolink | Next `>` before another `<` |
| Tag-like advisory | Next unescaped `>` |
| Inline math | Next backtick-dollar closer |

A bare `]` ends every open label whose nested group is incomplete. A code
span inside a label or wrapper leaves the raw closer visible. Wrapper openers
of the same kind nest. The wrapper table judges metadata openers on the run, even
when a scope ends inside a quoted attribute. A cut, committed destination can
need one scan of its prefix to choose the terminal diagnostic.

The formatter also asks for label ends with Text-owned opening brackets masked.
That table shares the run's destination stops. A kindless metadata body takes
image attributes when one complete image fills it. Other bodies enter the
ordinary inline scope.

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
three.

## Recovery

Recovery must be opt-in operational behavior. A valid `Document` never contains
`ErrorBlock`. Recovery should advance monotonically to a safe local boundary and
attach diagnostics out-of-band/in a `RecoveryDocument`.


## Grid subgrammar of fenced containers

Grid markers are context-local exact complete lines on the fenced-container content
baseline: `::` (header/body), `--` (next column), `==` (next row), `^` (continue
above), `<` (continue left). The body begins `undecided`; `::`, `--`, or `==` commits
it to Grid, while `^`/`<` alone do not.

A container's body ends where its own sequence meets the closer: the classifier
tests the fence by its character and run as step 1 of §15.1, for the sequence,
paragraph continuation and quote postfix recognition. A line inside a
code fence or a comment is read by that literal alone and is never asked. A
fenced body is read once, cell by cell. Its sequence stops at a `::`, `--` or
`==` line of its baseline, and a body in which it met none is ordinary content.
Only a baseline paragraph can carry inline code across a separator: it asks the
inline reader's bounded code-span lookup, over the tables of its text range,
whether the reader stands inside a span at that line. The text range of a
fenced body reaches across its separators, so each cell reads a part of one
table set. A complete single-line carrier can be skipped. A multiline carrier
exposes its label or wrapper body and resumes after its closing syntax.

Before a body is read, an opener may know only whether any later line can
close it. With none, the opener alone is the error and the lines after it are
read as what they are. A body that then ends without its closer, because every
such line stood in a literal, is an error from its opener to the end.

The nested lined-header lookahead still pairs code fences and comments on physical
lines. A table row that resembles a literal opener can affect which nesting
error is reported when this lookahead tests for adjacent lined fences (§2.7.6).

The first separator gives the blocks already read their Grid-cell scope. At
that point a recorded block ID raises the §5.3 error at its original range.
When a later block fails in that slot, the reader keeps the fault and
continues to the boundary to decide the ID's scope. Recovery preserves each
fault's diagnostic and consumed source. If the closer comes first, ordinary
fenced-body ID rules apply. After the
closer, check the cell matrix budget before resolving spans. A geometry
error consumes the closer and recovery keeps the entire container as one
error block. `::` occurs at most once and creates independent
non-empty header/body groups. Each group must resolve to one rectangular width, all
continuation ownership must be rectangular, and rowspan cannot cross `::`. A
headerless semantic Grid must have more than one column or more than one body row.
