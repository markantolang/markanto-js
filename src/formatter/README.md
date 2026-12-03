# Formatter

The block writer plans the units the reader consumes. A heading includes its
marker and final ID, and a block resource includes its primary, wrapper and
caption carrier. Each unit is a sequence of pieces. Atom and delimiter pieces
carry the node they must read as. Boundaries delimit the inline scopes inside the unit.

Before the sweep, `bracket-plan.ts` walks the pieces from the left with
the reader's open-bracket stack (§10.8). A literal close takes a backslash
when it would close a real label, commit a bracket to a destination, or
complete a definition-like label at the start of paragraph or footnote content.
An escaped close leaves the stack intact. At a real label closer, pending
Text openers above its opener take backslashes. At a script with unpaired
brackets, pending Text openers in its sequence do likewise. A second walk
with those openers escaped settles the closes again. Each wrapper body and
each table cell starts its own sequence. A wrapper remembers if an outer
bracket is open, including through another wrapper.

The sweep checks the written prefix with the reader's raw definition-label
recognizer. Each time a Text close would finish the label, the plan escapes it
and continues through the colon. The added backslash counts towards the
999-character limit. If a token owns a later close, the writer drops the
definition escapes on the closes and escapes the initial Text bracket. When
a link owns the opener too, the writer preserves the link and the reader
reports the definition-like label.

The sweep escapes the caret of Text that would otherwise read as a
footnote reference in the written suffix. Thus it writes `[\^n]` for Text
`[^n]`, and `[^n\]: b` for Text `[^n]: b` at a paragraph start.

The sweep prepends pieces to a UTF-16 buffer. Positions in the written suffix
keep their indices as the buffer grows. The inline reader's lookahead tables
fill on demand back to the position being queried. The writer asks `beginsAt`
with the intended scope and open frames. A query on the other side of a
delimiter crosses it on the active stack, then crosses it back. A shared
run walks the same stack in each direction. The reader indexes the stop
of a cut destination, so asking whether Text begins one takes bounded work. A literal character stays plain when
the reader takes it as text. Otherwise the writer tries an escape, then a
reference. Ordinary text is copied in slices. A delimiter is checked again
when its left neighbour has been spelled.

For a run of one delimiter character, the reader takes one or two characters
at a time and may take an entire escaped underscore run. Text and structural
pieces that share a run are decided together. The writer keeps the smallest
number of escapes for that run, choosing the leftmost when several spellings work.
Each opener and each run is decided independently (§10.8).
Emphasis and strong beside a word use their tag carriers. The writer selects
the carrier for the pair before the sweep reaches its closer. Both flanking
tests come from the reader.

The reader's raw tag recognizer identifies markers even inside inline
literals. The writer balances the markers in the planned pieces, since a
closer to the right can depend on an opener still to the left. Only a
Text-owned angle bracket can be hidden with a reference. Before hiding a
planned marker the sweep checks whether its spelling still forms a tag.
One limitation arises when an escape inside a quoted attribute breaks an
opener that was paired in the plan. For example, the reader accepts
`<m lang=en>\<m data-x="\*a">&lt;/m></m>`, but the writer can refuse
its tree because it has already written the paired closer.

Each table cell is a separate unit. Its sweep writes every literal pipe as
`\|`, including pipes in code, math, scripts, autolinks, destinations,
titles and attribute values. For an attribute, the writer first chooses the
bare or quoted spelling and escapes its pipes in either form. The row
writer joins the finished cells with padding and delimiters.

The heading sweep asks about closing hashes and ID
introducers with the final suffix in place. The caption and primary remain
separate inline scopes of one resource.

As the sweep completes each paragraph line it asks the block classifiers
about that line and its successor. A guard can insert a backslash only in
Text. Its edit goes back into the buffer before the sweep continues. A
tight nested item's prefix becomes available to the block writer when it
emits the next item. At that boundary it settles the two lines together.
The final reader check compares the entire written document with its tree.
