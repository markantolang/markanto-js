# Notes for publishing the revised specification

## Language changes against 0.3.2

- An open table ends at the next block start on its baseline, including a
  pipe-bearing heading, list, quote, literal, container, confirmed table or
  standalone resource. When a later data row would confirm the previous
  data row as a new header, the formatter escapes the later row's first marker.
- One to three ASCII spaces may indent the leading outer pipe in any row.
  A lone pipe supplies zero cells and ends an open table. Two adjacent outer
  pipes enclose one empty cell. Both opening lines still require an exposed pipe.
- Markanto input is UTF-8. Both modes report `syntax`/`error` for
  ill-formed bytes, including an encoded surrogate (7.4).

Section 1.2 and the CommonMark divergence catalogue record the table and
encoding differences. The parser contract tells byte-reading hosts to decode strictly before
calling `parse`. The CLI, import and migration scripts, and conformance
tests share that decoder.

Section 1.5 specifies a top-level fence that a physical-line scanner can
read before an implementation has a Markanto parser. Each example states
mode validity, formatter bytes for accepted input and any required diagnostic
pairs. An example can require an advisory warning in normal mode. An accepting
mode may report only warnings. The normal-only outcome requires strict rejection.
Further diagnostics in a rejecting mode and the order in every mode are free.
Each accepted reading round-trips through strict parsing and formatting.

Markanto-js checks the scanner against the draft's parsed blocks. Its corpus
keeps exact diagnostic lists and semantic snapshots, with the runner's checks
and failure reports documented in `docs/CONFORMANCE.md`. The examples stand
alone for other implementations. For readers who also want the reference
snapshots, publish the matching records or identify their immutable revision.

Section 7.3.1 indexes collisions and ties each row to examples in the draft by id.
Its opening sentence assigns decisions to the cited sections. The postfix
row cites §5.1 for block-ID placement, and the tilde row cites §§2.4, 10.11
and 15.1 for fence recognition, the unclosed-fence error and block priority.
Section 10.5.1 supplies the token list for the label-bracket row. Section 2.1
keeps the Setext check beside its paragraph rule and cites §2.5 for the
exception to the usual thematic-break boundary.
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
its direct reference to §10.11, and §10.11 keeps its reference to §15.1 for
the rule that block recognition wins over inline: §7.3.1 is an index and
decides nothing of its own.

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

Update these version references in `spec.md` at publication.

- Line 16 calls the document “normative for Markanto 0.3.2”. Name the release version.
- Qualify “The language does not change” on line 21 as a statement about 0.3.2.
  Add the language changes listed above.
- Line 117 labels the §1.2 column “Markanto 0.3.2”. Use the release version above
  the encoding row.

In markanto-js, point the corpus loader in
`test/helpers/corpus.ts` to the released vendored file before removing
the prototype directory.
