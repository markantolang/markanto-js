# Two forms for an executable example

The pilot turns the 18 rows of the *Source / Reading / Rule* table of section 10.5.1 into examples that a runner
executes, in two forms, so that the choice between them can be made by looking at both.

- **Dot form**, after the examples of CommonMark's `spec.txt`: the source, a line with `.`, and one outcome line
  that states what both modes do. It stands in the draft, `spec.md`, which describes it in its section 1.5.
- **JSON form**: one record in the shape of a conformance fixture (`docs/CONFORMANCE.md`). It stands in
  `section-10.5.1.json-form.md`, the same section with the same prose around the same examples.

Both use a fenced block with the info string `markanto-example`; only the body differs. Both files are canonical
Markanto, and both extractors pass all 18 examples in normal and in strict mode.

## The same rows in both forms

Five of the 18 rows, each as 0.3.2 has it, as the draft has it and as the JSON counterpart has it, with the line that
gives the reading in front, as it stands in the section.

### Row 1, a valid case: canonical in both modes

In 0.3.2:

```text
| ``[a `]` b](u)`` | a link whose text holds the code span `` `]` `` | 1 |
```

Dot form, as it stands in the draft:

````text
A link whose text holds the code span `` `]` `` (rule 1):

```markanto-example
inline.label.code-close
[a `]` b](u)
.
canonical
```
````

JSON form, as it stands in the counterpart:

````text
A link whose text holds the code span `` `]` `` (rule 1):

```markanto-example
{
  "id": "inline.label.code-close",
  "spec": "10.5.1",
  "source": "[a `]` b](u)\n",
  "expect": {
    "normal": {"valid":true,"canonical":"[a `]` b](u)\n"},
    "strict": {"valid":true,"canonical":"[a `]` b](u)\n"}
  },
  "semanticAst": {"type":"document","children":[{"type":"paragraph","children":[{"type":"link","href":"u","children":[{"type":"text","value":"a "},{"type":"inlineCode","value":"]"},{"type":"text","value":" b"}]}]}],"footnotes":[]}
}
```
````

### Row 9, a valid case with backslashes in its source

In 0.3.2:

```text
| `[x^\[1\]^](u)` | a link whose text holds the superscript `\[1\]` | 5 |
```

Dot form, as it stands in the draft:

````text
A link whose text holds the superscript `\[1\]` (rule 5):

```markanto-example
inline.label.escaped-superscript-brackets
[x^\[1\]^](u)
.
canonical
```
````

JSON form, as it stands in the counterpart:

````text
A link whose text holds the superscript `\[1\]` (rule 5):

```markanto-example
{
  "id": "inline.label.escaped-superscript-brackets",
  "spec": "10.5.1",
  "source": "[x^\\[1\\]^](u)\n",
  "expect": {
    "normal": {"valid":true,"canonical":"[x^\\[1\\]^](u)\n"},
    "strict": {"valid":true,"canonical":"[x^\\[1\\]^](u)\n"}
  },
  "semanticAst": {"type":"document","children":[{"type":"paragraph","children":[{"type":"link","href":"u","children":[{"type":"text","value":"x"},{"type":"sup","value":"\\[1\\]"}]}]}],"footnotes":[]}
}
```
````

### Row 13, a normal-only case

In 0.3.2:

```text
| `[see https://x.org/a]` | text, the bare URL `https://x.org/a`, text | 6 |
```

Dot form, as it stands in the draft:

````text
Text, the bare URL `https://x.org/a`, text (rule 6):

```markanto-example
inline.label.bare-url-stop
[see https://x.org/a]
.
normal mode only, written:
[see <https://x.org/a>]
```
````

JSON form, as it stands in the counterpart:

````text
Text, the bare URL `https://x.org/a`, text (rule 6):

```markanto-example
{
  "id": "inline.label.bare-url-stop",
  "spec": "10.5.1",
  "source": "[see https://x.org/a]\n",
  "expect": {
    "normal": {"valid":true,"canonical":"[see <https://x.org/a>]\n"},
    "strict": {"valid":false,"diagnostics":[{"category":"noncanonical","severity":"error"}]}
  },
  "semanticAst": {"type":"document","children":[{"type":"paragraph","children":[{"type":"text","value":"[see "},{"type":"autolink","kind":"url","value":"https://x.org/a"},{"type":"text","value":"]"}]}],"footnotes":[]}
}
```
````

### Row 17, a normal-only case whose canonical form needs an escape

In 0.3.2:

```text
| `[a <i>b] c</i> d](u)` | a link to `u`; the `]` in the wrapper is text | wrapper |
```

Dot form, as it stands in the draft:

````text
A link to `u`; the `]` in the wrapper is text (a wrapper's content):

```markanto-example
inline.label.wrapper-hides-close
[a <i>b] c</i> d](u)
.
normal mode only, written:
[a *b\] c* d](u)
```
````

JSON form, as it stands in the counterpart:

````text
A link to `u`; the `]` in the wrapper is text (a wrapper's content):

```markanto-example
{
  "id": "inline.label.wrapper-hides-close",
  "spec": "10.5.1",
  "source": "[a <i>b] c</i> d](u)\n",
  "expect": {
    "normal": {"valid":true,"canonical":"[a *b\\] c* d](u)\n"},
    "strict": {"valid":false,"diagnostics":[{"category":"noncanonical","severity":"error"}]}
  },
  "semanticAst": {"type":"document","children":[{"type":"paragraph","children":[{"type":"link","href":"u","children":[{"type":"text","value":"a "},{"type":"em","children":[{"type":"text","value":"b] c"}]},{"type":"text","value":" d"}]}]}],"footnotes":[]}
}
```
````

### Row 18, an error case

In 0.3.2:

```text
| `[a <i>b](u) c</i>` | a syntax error: the label would cross the wrapper | wrapper |
```

Dot form, as it stands in the draft:

````text
A syntax error: the label would cross the wrapper (a wrapper's content):

```markanto-example
inline.label.wrapper-crossing
[a <i>b](u) c</i>
.
syntax error
```
````

JSON form, as it stands in the counterpart:

````text
A syntax error: the label would cross the wrapper (a wrapper's content):

```markanto-example
{
  "id": "inline.label.wrapper-crossing",
  "spec": "10.5.1",
  "source": "[a <i>b](u) c</i>\n",
  "expect": {
    "normal": {"valid":false,"diagnostics":[{"category":"syntax","severity":"error"}]},
    "strict": {"valid":false,"diagnostics":[{"category":"syntax","severity":"error"}]}
  }
}
```
````

## Measured size

What stands at the place of the table, for all 18 rows, in UTF-8 bytes and lines. "The fences alone" counts the
example blocks with one blank line between two; "the passage" is everything that replaces the table, the reading
before each example included. The JSON record is measured in three layouts: a key on each line, as the counterpart
has it, and the two `JSON.stringify` writes, on one line and indented by two spaces.

| At the place of the table | Bytes | Lines |
| --- | ---: | ---: |
| 0.3.2: the table | 1,459 | 20 |
| dot form: the fences alone | 1,764 | 130 |
| dot form: the passage of the draft, a reading before each fence | 2,989 | 169 |
| JSON form: the fences alone, a key on each line | 8,583 | 230 |
| JSON form: the passage of the counterpart, a reading before each fence | 9,808 | 269 |
| JSON form: the fences alone, the record on one line | 7,947 | 71 |
| JSON form: the fences alone, the record pretty-printed | 14,891 | 812 |
| JSON form: the fences alone, a key on each line, without `semanticAst` | 5,138 | 215 |

The executable form costs lines in either form: a table row becomes a sentence and a block. Against the table the
passage is about twice the bytes in the dot form and nearly seven times in the JSON form. In lines the dot form is
the shorter of the two as soon as the JSON record is laid out for reading; on one line the record takes fewer lines
and is no longer readable, one line of several hundred characters for each example.

## What each form states

| | Dot form | JSON form |
| --- | --- | --- |
| Source | the lines as written | a JSON string: `\` and `"` escaped, the line end as `\n` |
| The two modes | one outcome line; strict mode follows from 7.2 and 7.8 | each mode on its own |
| The reading as a tree | not in the specification: the fixture of the same id holds it | in the record, as one long line |
| A warning of an accepted source | no outcome line yet | stated |
| Bytes that are not lines of text: no final LF, a CR, a lone surrogate | cannot stand | stated |
| A tab, a space before a line end, a BOM | stand, and the raw text does not show them | stated visibly |
| Extraction | a reader of its own, to be written once per implementation language | a JSON parser and a check of the record's shape |
| What a check has to keep in step | the example and the fixture that holds its tree: source and outcome stand in both | the record's `spec` and the section it stands in; and the corpus, if it keeps a copy of the case |

The dot form was measured against the whole corpus by writing every fixture in it and reading it back:

| Of the 858 cases of the conformance corpus | Cases |
| --- | ---: |
| the dot form states | 786 |
| of these, with bytes the raw text does not show: a tab, a space before a line end, a BOM, an empty last line | 25 |
| it cannot state: a warning for an accepted source, which no outcome line states | 62 |
| it cannot state: bytes that do not end in LF | 3 |
| it cannot state: a CR or a lone surrogate, which no line of a specification holds | 7 |

## Recommendation

**The dot form**, for the examples of the specification, with the conformance corpus staying JSON.

The reason is what it costs to read the raw specification. In the dot form the source stands as the author writes
it, and the reader compares two lines of Markanto. In the JSON form the same source is a string
literal, so that the row whose point is a backslash reads `"[x^\\[1\\]^](u)\n"`, and the outcome is spread over
keys that say the same for most examples. The size table shows the price: the passage in the JSON form is more than
three times the passage in the dot form.

The dot form also states one thing the table of 0.3.2 did not: five of its 18 rows are spellings that only normal
mode reads, and the example shows what the formatter writes instead.

What the dot form costs, and the JSON form would not have:

- **The tree stays outside the specification.** An example names a fixture, and the fixture holds the semantic AST.
  Source and outcome then stand in two places, and the runner compares them on every run. The JSON form holds the
  tree itself, so a record could replace its fixture.
- **It is a small format of its own**: three outcome lines and a separator, described in section 1.5 of the draft,
  with a reader to write for every implementation language.
- **It does not reach every case**, as the table above counts. A warning needs an outcome line, which is a decision
  about the form and not a limit of it; bytes that no line of text holds stay fixtures in either choice.

What the JSON form would have cost: every example of the specification in a form its readers have to decode, and a
specification whose largest part by size, in the sections that get examples, is JSON.

## What is here

| File | What it is |
| --- | --- |
| `spec.md` | the draft: `vendor/spec/0.3.2/spec.md` with the pilot's edits |
| `section-10.5.1.json-form.md` | section 10.5.1 of the draft in the JSON form, written by `write-forms.ts` |
| `examples.ts` | the record both forms are read into, and the line scan that finds the marked fences |
| `dot-form.ts`, `json-form.ts` | one extractor per form |
| `run-examples.ts` | the runner: each example in both modes, against the parser and against its fixture |
| `forms.ts`, `write-forms.ts` | the JSON counterpart and the tables of this file |
| `check-examples.ts` | runs the examples of a file from the command line |

The tests are in `test/prototype/spec-pilot.test.ts`, because the gate runs test files below `test/` only.

```sh
bun prototype/spec-pilot/check-examples.ts dot prototype/spec-pilot/spec.md
bun prototype/spec-pilot/check-examples.ts json prototype/spec-pilot/section-10.5.1.json-form.md
```

Change an outcome line or a record by hand and run it again: the failure names the example, its section and lines,
the mode, and what was expected against what the parser did.
