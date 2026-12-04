# Notes for publishing the revised specification

A Markanto document is UTF-8. Section 7.4 assigns ill-formed input, including a
byte sequence encoding a surrogate, one language-level classification in both
modes, `syntax`/`error`. This is the language change to announce.

Section 1.5 specifies the example format. Publish the matching conformance
records with the specification, or identify their immutable revision in the
release. The ids refer to records under `test/fixtures/` in markanto-js. Each
accepted example depends on the record's semantic AST. The malformed UTF-8
record uses an array of octets for its source. Markanto-js maintains the
executable runner and its tests.

Section 7.3.1 indexes collisions and ties each row to local examples by id.
Section 10.5.1 presents the 18 source, reading and rule triples from 0.3.2 in
order, with the five normalisations written out. Two further examples cover
the code span containing a reference spelling and the caret inside a wrapper.

## Text retired or redirected since 0.3.2

The following four sentences leave the paragraph after the list in §15.1.

| Sentence in 0.3.2 | Where the decision lives |
| --- | --- |
| “Escapes are accounted for before a candidate marker run is accepted as a container fence.” | §§2.7.3 and 10.8 cover the fence run and the escaped character. |
| “A paragraph in progress checks a Setext underline (2.1) before it lets a thematic break (step 8) or a list marker (step 9) end it.” | §2.1 gives the paragraph check, including the whitespace boundary. |
| “Table and typed-lined confirmation each use at most one logical line of lookahead.” | §§12.3 and 2.7.1 give each confirmation procedure and its first-line conditions. |
| “A later table separator never retroactively overrides a structural opener recognised at step 8.” | The list in §15.1 places thematic breaks at step 8, structural openers at step 9 and tables at step 10. Section 12.3 gives the structural-opener and context checks. |

The following sentence on active closers stays in §15.1, alongside the block
order. Chapter 15 retains its description as a summary. Section 10.4 keeps
its direct reference to §10.11. In §10.11 the sentence beginning “Block
recognition wins over inline” changes its reference from §15.1 to §7.3.1.
The remainder of that sentence is unchanged.

Section 10.5.1 retains the sentence describing the label in
``[`[^n]` syntax](u)`` as “a link whose text is a code span”. Its snapshot
contains both the code span and the following text ` syntax`. The original
sentence singles out the span, while the example records the entire label.

For publication, replace the draft banner with the release version, status and
previous-version link. It replaces the 0.3.2 banner “Version 0.3.2 · frozen ·
English (normative edition)” and the three sentences “The normative
specification for Markanto 0.3.2.”, “It does not change; later versions may
evolve the language, and there is no 1.0 compatibility freeze yet.” and
“Markanto 0.3.1 keeps its own specification, `v0.3.1`.”

In markanto-js, set the runner's `specification` URL in
`test/helpers/run-examples.ts` to the released vendored file before removing
the prototype directory.
