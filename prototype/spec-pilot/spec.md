# Markanto — Specification

> **0.6.0 draft** · English
>
> Chapter 1 defines the target for the rebuild. Chapters 2 through 16 retain
> the 0.3.2 rules and examples until their corresponding implementation step.

## Changes from 0.3.2

Normal mode now reads the CommonMark and GFM baselines by default. Chapter 1
identifies the exceptions and gives the canonical spelling of shared forms.
The conformance corpus includes the baselines' own examples and the draft
can publish an example before its implementation is ready.

## 1. Core principles

Markanto is CommonMark 0.31.2 plus the GFM and footnote profiles below and
the exceptions in §1.2. As in MyST and Pandoc, the specification describes
extensions over a base grammar. A construct this text does not name reads as
in the baseline. Each revised chapter names the baseline section it extends.

Normal mode reads every baseline form subject to the exceptions. Strict mode
accepts only canonical Markanto. Both modes give identical source the same
meaning. Formatting writes one canonical spelling for that meaning (§7.2).
The recommended file extension is `.md`.

### 1.1 Baselines and oracle precedence

Every example in CommonMark 0.31.2 and in cmark-gfm 0.29.0.gfm.14's
`test/spec.txt` and `test/extensions.txt` is part of conformance, including
task-list examples 279 and 280, disabled by the upstream driver. Run
cmark-gfm on every input with the GFM and footnote profiles of step 3.
For the CommonMark suite, compare with cmark 0.31.2 plus the profile’s
additions. The `profileBase.commonmark` inventory lists cases where
cmark-gfm uses an older reading of shared syntax. For the GFM suites,
compare with the pinned profile under the same precedence.

Read the generated trees with `-t xml`. The XML writer emits footnote
nodes as `<<unknown>` without labels. Use cmark-gfm’s generated HTML to
match reference targets and numbers to definition IDs, bodies and
backreferences. Resolve differences in this order.

1. Apply the named exception when its conditions hold. Compare the baseline
  reader's result with the fallback in §1.2.
2. For shared syntax use the CommonMark 0.31.2 text. Check its examples with
  cmark and commonmark.js. If readers disagree, the text decides. Classify
  punctuation by Unicode P and S over scalar values, and whitespace by Zs,
  tab, LF, form feed and CR (§2.1 of CommonMark). Use Unicode 18.0.0 and
  Markanto's own normalisation data for Core operations. In
  `contract.punctuation`, cmark recognizes emphasis after the supplementary
  symbol and cmark-gfm leaves the underscores in the text.
3. For a GFM extension use cmark-gfm 0.29.0.gfm.14 with table, tasklist,
  strikethrough and autolink enabled, with the double-tilde option off.
  This profile recognizes bare links. The writer uses the angle form for
  e-mail and scheme addresses. The footnote profile adds footnotes to
  those four extensions.
4. Record each known disagreement with its witness. In the footnote-label
  example of cmark-gfm's extension suite the fixture expects a reference to
  a note whose label contains markup. The pinned reader emits no reference.
  Apply the non-text label fallback in §1.2.

Front matter is outside the language: an initial `---` is a thematic break,
and markanto-js may offer an opt-in split before reading as specified by
the Lima specification’s [Front matter fences](https://limaformat.dev/docs/front-matter-fences/).

#### 1.1.1 Rebuild acceptance

1. From step 1 on, read canonical output back with the CommonMark and GFM
  readers. Compare their trees with the shared reading or the stated fallback.
2. Verify the baseline example lists in §1.2 and require every difference
  in the frozen corpus to have an explanation.
3. Show linear work on the implemented rules.
4. Use the comparison with old Markanto for migration only.

### 1.2 Exceptions

Each row names the baseline construct and section, the two readings, the gain
and what the example shows in a baseline reader. CM denotes CommonMark
0.31.2. The corpus file `test/fixtures/baseline-exceptions.json` lists the
affected example numbers by exception ID under `exceptions`. Its separate
`profileChanges.commonmark` list names the CommonMark examples that acquire
bare autolinks under the GFM profile. Each suite numbers its examples
independently, starting at one: `commonmark` indexes the CommonMark spec,
`gfm` the cmark-gfm spec and `extensions` the cmark-gfm extension tests.
An empty list means the suite has no tree changed by that exception.

| Exception | Baseline section | Baseline reading | Markanto reading | Gain | Baseline fallback | Example |
| --- | --- | --- | --- | --- | --- | --- |
| footnote-label | GFM footnote profile, reference labels | The reader copies an initial run of text nodes and can discard the rest of the label. | When a candidate use contains a non-text token, read the construct as CommonMark with the footnote extension disabled. | Keep the content and ordinary link reading of a label containing markup. | The pinned reader drops the non-text token and everything after it. | `contract.label-code` |
| encoding | CM §2.1 Characters | Encoding unspecified | Require UTF-8. Reject ill-formed bytes in both modes. | Locate damaged text when reading the file. | Decoder-dependent text or error. | `contract.utf8` |
| html | CM §§4.6, 6.6 HTML | Raw HTML forms one inline token or a whole block. | Apart from comments and the reserved wrappers, read the characters as ordinary Markdown, including delimiters inside apparent tags. Recognize each CM inline raw-HTML start and all seven HTML block starts only to give an advisory warning in normal mode, reject in strict mode and escape the opening angle as `\<` when writing. | Authors can show markup and use emphasis and links across its characters. | A baseline reader consumes the original raw HTML. The escape lets it read the written Markdown tree. | `contract.html` |
| metadata | CM §§4.6, 6.6 HTML | Raw tags | Read the reserved `<m>` wrapper as metadata or an explicitly typed resource (§4). | Authors can attach language or media type to content. | Text, link or image between tags when parsed inline. | `contract.metadata` |
| emphasis-wrappers | CM §6.6 Raw HTML | Raw tags | Read `<i>` and `<b>` as emphasis and strong fallback wrappers (§10.6). | This writer fallback preserves the author’s emphasis when delimiter runs cannot spell it. | Italic or bold content in an HTML reader that retains the tags. | `contract.fallback` |
| single-tilde | GFM §6.5 Strikethrough | Default cmark-gfm also strikes a single pair. | Only `~~` marks deletion. Single tildes are text. | Tildes in prose can be read literally. | Default GFM strikes all three spans, including the emphasized middle word. | `contract.strike` |
| superscript | CM §6.9 Text | Carets around text | `^^x^^` holds literal superscript text on one physical line. | Write exponents in plain text. | Visible carets and exponent. | `contract.sup` |
| subscript | CM §6.9 Text | Commas around text | `,,x,,` holds literal subscript text on one physical line. | Write indices without using a deletion marker. | Visible commas and index. | `contract.sub` |
| highlight | CM §§6.8–6.9 Soft breaks and text | Equals signs in prose | `==` highlights text and may span a soft break. | Highlight survives a wrapped line. | Words between visible equals signs. | `contract.mark` |
| insertion | CM §6.9 Text | Plus signs in prose | `++` marks an insertion on one physical line. | Identify newly inserted wording. | Words between visible plus signs. | `contract.insert` |
| obsolete | CM §6.9 Text | Hyphens in prose | `--` marks obsolete wording on one physical line. | Distinguish superseded wording from a deletion. | Words between visible hyphens. | `contract.obsolete` |
| lined | CM §§4.1, 4.8 Breaks and paragraphs | Paragraph and thematic breaks | Three consecutive underscores can open or close a typed lined container at document level (§1.3.1). The TYPE begins with a Unicode letter and may have a free title. An unclosed opener becomes a break. | Group related blocks under a readable heading. | Header paragraph and rules around the body. | `contract.lined` |
| fenced | CM §4.8 Paragraphs | Colon lines in ordinary text | `::: TYPE TITLE` and anonymous `:::` open a container wherever a block may stand. Fenced containers nest. An unclosed fence extends to the end of its owner with an advisory warning in normal mode. The writer supplies the closer. | Group blocks inside lists, quotes and other containers. | Fence text around the Markdown body. | `contract.fenced` |
| grid | CM §§4.3, 4.8 Headings and paragraphs | Ordinary blocks between colon lines | Only `::: TYPE {layout=grid}` selects Grid geometry. | Declare rows and cells without taking Setext headings from other bodies. | Fence text and ordinary blocks, including underlined headings. | `contract.grid` |
| container-attributes | CM §4.8 Paragraphs | Braces in text | Opener braces take `#id` and `key=value` as in the Pandoc/Djot subset. TYPE supplies the class. A `.class` field is invalid. | Address and configure a container without encoding metadata in its title. | Visible braces and fields. | `contract.container-id` |
| heading-id | CM §4.2 ATX headings | Braces in heading text | Use the suffix in `## T {#id}` for a heading ID. | Keep a stable target when a heading changes. | Heading with visible locator. | `contract.heading-id` |
| block-id | CM §§4–5 Blocks and GFM §4.10 Tables | Ordinary brace text before a block | A `{#id}` line directly before a table, break, quote, list, code block or image block names it. Paragraphs have no ID. | Name a block without changing its marker or appending a table row. | Visible locator followed by the block. | `contract.table-id` |
| attribution | CM §5.1 Block quotes | Lazy continuation of quoted prose | Read `-- source` directly below a quote as its attribution. | Keep the credit attached to the quotation. | Hyphens and credit in the quoted paragraph. | `contract.attribution` |
| caption | CM §§6.4, 6.7 Images and breaks | Image, hard break and emphasized text | Attach the caption of §4.5 to its block resource. | Keep the description with the resource it explains. | Image followed by an emphasized caption on the next line. | `contract.caption` |
| definition-list | CM §4.8 Paragraphs | Colon text followed by a paragraph | At a paragraph boundary, `: TERM` alone makes a simple definition-list item. An item can also hold an indented definition (§9.18). A term marker cannot interrupt a paragraph. | Associate a term with its definition. | Visible term and definition paragraphs. | `contract.definition` |
| inline-math | CM §6.1 Code spans | Dollar signs around code | Read dollar-wrapped inline code as math (§14.2). | Typeset an inline formula. | Formula in code between dollar signs. | `contract.inline-math` |
| block-math | CM §4.5 Fenced code | Code with info string `math` | Read the math fence as display math (§14.3). | Typeset a displayed formula. | Code block containing the formula. | `contract.block-math` |
| cjk-emphasis | CM §6.2 Emphasis and GFM §6.5 Strikethrough | Punctuation can prevent a delimiter from flanking. | Apply comrak 1.2.0’s `cjk_friendly_emphasis` flanking rules by character for emphasis, strong emphasis and double-tilde deletion. | Emphasize text beside CJK punctuation without adding spaces. | Visible delimiter runs at this boundary. | `contract.cjk` |
| wide-break | CM §6.8 Soft line breaks | A soft break can render as a space. | Keep the soft break in the tree. When rendering between two East Asian wide characters, neither Hangul, it contributes no space. Decide from its neighbours in every document. | Wrap a source line without inserting a word space. | A newline or space between the characters. | `contract.wide-break` |
| footnote-definition | GFM footnote profile, definition binding | Unreferenced definitions and later definitions of the same label disappear. | Bind the first definition. Keep each unused or duplicate definition in the tree with an advisory warning in normal mode and write it at the end (§11.7). | Authors keep the text of every note. | GitHub omits the unused and duplicate bodies. | `contract.footnote-duplicate` |

**Open for step 1.** The block-ID line against a Setext underline, list
marker or indented code, IDs inside quotes, list items and Grid cells, the
matching of closers for nested fences of equal length or anonymous inside
anonymous, `{wide}` in an opener, a lone `<b>` (CommonMark 494), text after
a comment’s closing `-->` on its line and an unclosed `<!--` remain open.
The writer in step 3 settles the canonical spelling of a bare `www.` link.

Read footnotes under the pinned profile in this order.

1. At a block start with up to three spaces of indentation, a candidate
  definition begins with literal `[^`, a nonempty label and `]:`. The
  label ends at the first `]` and contains no space, tab or line ending.
  Skip spaces and tabs after the colon and read the block body under the
  footnote profile.
2. Before considering a footnote use, resolve CommonMark images, inline
  links and references to ordinary link definitions. In a GFM table this
  inline reading follows cell splitting and unescaping of escaped pipes.
3. At the closing bracket, inspect the pinned profile’s tokens before
  pairing emphasis delimiters. An active, unescaped opening `[` starts
  a candidate use if its first token is text beginning with a caret and
  there is label content after the caret. Escapes and character references
  contribute their decoded text, including the initial caret. If the
  candidate contains a code span, raw HTML, link, autolink, line ending
  or other non-text token, read the construct as CommonMark with footnotes
  disabled, including ordinary link reference resolution.
4. Match the concatenated text values after removing the initial caret
  against the definition’s source label, using the profile’s case folding
  and whitespace normalisation. The first matching footnote definition
  binds. An unresolved use remains literal.

A resolved reference stores a direct link or image. A paragraph containing
only an image can be represented as an image block. HTML comments retain
their invisible content as `CommentBlock` at block level and as an inline
comment node inside a paragraph. These mappings preserve the baseline reading.

```markanto-example
contract.utf8
⟨FF⟩
.
syntax error
```

```markanto-example
contract.html
A <br> line.
.
normal mode only with advisory warning, written:
A \<br> line.
```

```markanto-example
contract.html-block
<section>
.
normal mode only with advisory warning, written:
\<section>
```

```markanto-example
contract.html-emphasis
<div>
*a*
</div>
.
normal mode only with advisory warning, written:
\<div>
*a*
\</div>
```

```markanto-example
contract.html-tag-emphasis
*<img src="foo" title="*"/>
.
normal mode only with advisory warning, written:
*\<img src="foo" title="*"/>
```

```markanto-example
contract.html-tag-link
[foo <bar attr="](baz)">
.
normal mode only with advisory warning, written:
[foo \<bar attr="](baz)">
```

```markanto-example
contract.html-open-div
<div
*a*
.
normal mode only with advisory warning, written:
\<div
*a*
```

```markanto-example
contract.html-open-script
<script
*a*
.
normal mode only with advisory warning, written:
\<script
*a*
```

```markanto-example
contract.html-open-cdata
<![CDATA[
*a*
.
normal mode only with advisory warning, written:
\<![CDATA[
*a*
```

```markanto-example
contract.metadata
A <m lang=en>word</m>.
.
canonical
```

```markanto-example
contract.fallback
<i>ice</i> and <b>snow</b>
.
normal mode only, written:
*ice* and **snow**
```

```markanto-example
contract.block-comment
<!--draft-->
.
canonical
```

```markanto-example
contract.inline-comment
A<!-- ` -->B
.
canonical
```

```markanto-example
contract.strike
~a~ and ~_x_~ and ~~b~~
.
normal mode only, written:
~a~ and ~*x*~ and ~~b~~
```

```markanto-example
contract.sup
x^^2^^ and x^_n_^
.
normal mode only, written:
x^^2^^ and x^*n*^
```

```markanto-example
contract.sub
H,,2,,O
.
canonical
```

```markanto-example
contract.script-literal
^^*x*^^ and ,,*y*,,
.
canonical
```

```markanto-example
contract.sup-line
^^one
two^^_n_^.
.
normal mode only, written:
^^one
two^^*n*^.
```

```markanto-example
contract.mark
==soft
edge==
.
canonical
```

```markanto-example
contract.insert
++new++
.
canonical
```

```markanto-example
contract.obsolete
--old--
.
canonical
```

```markanto-example
contract.line-local
a ++one
two++ and --three
four--
.
normal mode only, written:
a \++one
two++ and \--three
four--
```

```markanto-example
contract.lined
Note Small hours
___

Dark.
___
.
canonical
```

```markanto-example
contract.nonletter
9note
___
.
normal mode only with advisory warning, written:
9note

***
```

```markanto-example
contract.one-line
___ Title
.
canonical
```

```markanto-example
contract.long-rule
Note
____

_ _ _
.
normal mode only, written:
Note

***

***
```

```markanto-example
contract.fenced
::: Note Night sky
Stars.
:::
.
canonical
```

```markanto-example
contract.fenced-unclosed
::: Note
Body.
.
normal mode only with advisory warning, written:
::: Note
Body.
:::
```

```markanto-example
contract.fenced-owner-end
> ::: Note
> Body.

After.
.
normal mode only with advisory warning, written:
> ::: Note
> Body.
> :::

After.
```

```markanto-example
contract.anonymous
:::
Dawn.
:::
.
canonical
```

```markanto-example
contract.nested
> :::: Outer
> ::: Inner
> x
> :::
> ::::
.
canonical
```

```markanto-example
contract.grid
::: Sheet {layout=grid}
left
--
right
:::
.
canonical
```

```markanto-example
contract.ordinary-fence
::: Sheet
left
--
right
:::
.
normal mode only, written:
::: Sheet
## left

right
:::
```

```markanto-example
contract.container-id
::: Note A title {#d}
x
:::
.
canonical
```

```markanto-example
contract.class
::: Note {.wide}
x
:::
.
syntax error
```

```markanto-example
contract.heading-id
## T {#h}
.
canonical
```

```markanto-example
contract.table-id
{#t}
| A |
| --- |
.
canonical
```

````markanto-example
contract.block-ids
{#b}
***

{#q}
> Q

{#l}
- L

{#c}
```
C
```

{#i}
![I](i)
.
canonical
````

```markanto-example
contract.detached-id
{#t}

A paragraph.
.
canonical
```

```markanto-example
contract.paragraph-id
A paragraph.
{#t}
.
canonical
```

```markanto-example
contract.paragraph-id-continuation
A paragraph.
{#t}
last.
.
canonical
```

```markanto-example
contract.attribution
> q
-- source
.
canonical
```

```markanto-example
contract.caption
![Sun](sun.svg)\
*Sunrise*
.
canonical
```

```markanto-example
contract.definition
: Dew

  Drops.
.
canonical
```

```markanto-example
contract.definition-boundary
Term
: Definition
.
canonical
```

```markanto-example
contract.simple-term
: Dew
.
canonical
```

```markanto-example
contract.inline-math
Use $`2x`$ here.
.
canonical
```

````markanto-example
contract.block-math
```math
2x
```
.
canonical
````

```markanto-example
contract.cjk-strike
甲~~「光」~~乙
.
canonical
```

```markanto-example
contract.cjk
甲**「光」**乙
.
canonical
```

When soft breaks render as spaces, the first two lines below must render
as 春風. The next two breaks touch Hangul and take the ordinary soft-break
treatment. This example checks the nodes and written line endings; step 3
needs a rendered-text check to observe the spacing.

```markanto-example
contract.wide-break
春
風
한
글
.
canonical
```

### 1.3 Reading and canonical writing

The semantic AST must hold every CommonMark tree and the named extensions.
The rules below specify both the structure to preserve and, where several
surfaces have that structure, the spelling to write. The current semantic
model cannot represent arbitrary nested quotes, empty headings and quote
bodies, empty lined containers, list tightness or block-valued footnote
bodies. It requires a first paragraph in each list item and excludes
headings and thematic breaks as item children. Step 1 extends it for
those cases. An inline image already fits in a paragraph. Step 1 also
preserves that membership when the image occupies its own source line.

| Rule | Reading and writing | Example |
| --- | --- | --- |
| Headings | Read both Setext and ATX headings, including empty headings. Write ATX. | `contract.setext` |
| Indented code | Read indented code blocks. Write a fence. | `contract.indented` |
| Quotes | Read nested and empty quotes and CommonMark lazy paragraph continuation (§5.1, Laziness). Write every belonging line with its quote prefix. | `contract.empty-nested` |
| Lists | Preserve tightness and block ownership, including items starting with a list, heading or quote and items containing a thematic break. | `contract.loose` |
| Images | Preserve an image inside its surrounding paragraph, including across physical line breaks. | `contract.image-paragraph` |
| Reference forms | Resolve full, collapsed and shortcut references against the first matching definition. Definitions are invisible and duplicates are legal. Normal mode gives no warning. Strict mode reports the reference surface as noncanonical. Write a direct link. | `contract.references` |
| Link destinations | In a bare destination an ASCII space or ASCII control character ends the run. Unicode whitespace outside that set can belong to the destination (CM §6.3). | `contract.destination` |
| Thematic breaks | Read CommonMark breaks, subject to §1.3.1 for a three-underscore fence line. Normal mode warns when that line is a break. Write `***` for every break. Strict mode accepts only that spelling. | `contract.breaks` |
| Tables | Follow the pinned GFM reader for the whole table, including a list-like separator and four spaces or a tab before a leading pipe. | `contract.table-separator` |
| Task list items | Keep the checked state of each GFM task item. | `contract.tasks` |
| Footnotes | Use the cmark-gfm footnote extension with the label and definition exceptions in §1.2. Preserve block bodies, number in first-reference order and leave unresolved uses literal. | `contract.footnote-body` |
| Character properties | Determine flanking from the scalar classes of §1.1. Use Markanto-owned Unicode 18.0.0 data for normalisation. | `contract.punctuation` |
| Source positions | Report the range of every block and the start of every syntax and semantic error in the coordinates of §7.9. | `contract.position` |

```markanto-example
contract.setext
North
=====
.
normal mode only, written:
# North
```

```markanto-example
contract.empty-heading
##
.
canonical
```

````markanto-example
contract.indented
    let n = 2
.
normal mode only, written:
```
let n = 2
```
````

```markanto-example
contract.empty-nested
> >
.
canonical
```

```markanto-example
contract.lazy
> q
more
.
normal mode only, written:
> q
> more
```

```markanto-example
contract.loose
- One

- Two
.
canonical
```

```markanto-example
contract.tight
- One
- Two
.
canonical
```

```markanto-example
contract.item-empty-line
-
  - a
.
canonical
```

```markanto-example
contract.item-heading
- # Noon
.
canonical
```

```markanto-example
contract.item-quote
- > Salt
.
canonical
```

```markanto-example
contract.item-break
- Alpha

  ***
.
canonical
```

```markanto-example
contract.image-paragraph
First
![dot](dot.svg)
last.
.
canonical
```

```markanto-example
contract.singleton
![Ice](ice.svg)
.
canonical
```

```markanto-example
contract.references
[Visit][Port], [Port][] and [Port].

[port]: /first
[PORT]: /second
.
normal mode only, written:
[Visit](/first), [Port](/first) and [Port](/first).
```

The space inside the destination is U+00A0.

```markanto-example
contract.destination
[room](east wing)
.
canonical
```

```markanto-example
contract.breaks
---

___

***
.
normal mode only with advisory warning, written:
***

***

***
```

```markanto-example
contract.canonical-break
***
.
canonical
```

```markanto-example
contract.table-separator
a|b
- | -
.
normal mode only, written:
a|b

- | -
```

````markanto-example
contract.table-indented
| A | B |
| --- | --- |
→| C | D |
.
normal mode only, written:
| A | B |
| --- | --- |

```
| C | D |
```
````

````markanto-example
contract.table-four-spaces
    | A |
    | - |
.
normal mode only, written:
```
| A |
| - |
```
````

```markanto-example
contract.tasks
- [x] Done
- [ ] Next
.
canonical
```

```markanto-example
contract.autolink
Mail team@example.org today.
.
normal mode only, written:
Mail <team@example.org> today.
```

```markanto-example
contract.footnote-body
See[^m].

[^m]: First.

    > Next.
.
canonical
```

```markanto-example
contract.footnote-order
See[^newword] then[^a].

[^a]: One.
[^newword]: Two.
.
normal mode only, written:
See[^newword] then[^a].

[^newword]: Two.
[^a]: One.
```

```markanto-example
contract.footnote-unused
Shelf.

[^a]: leftover
.
canonical with advisory warning
```

```markanto-example
contract.footnote-duplicate
See[^a] and[^b].

[^a]: first
[^a]: second
[^b]: third
.
normal mode only with advisory warning, written:
See[^a] and[^b].

[^a]: first
[^b]: third
[^a]: second
```

```markanto-example
contract.unresolved
See[^absent].
.
canonical
```

```markanto-example
contract.label-code
Read[^a`b`].

[^a`b`]: /note
.
normal mode only, written:
Read[^a`b`](/note).
```

```markanto-example
contract.label-witness
Use[^n\+].

[^n+]: body
.
normal mode only, written:
Use[^n+].

[^n+]: body
```

```markanto-example
contract.label-definition-spelling
Use[^n\+].

[^n\+]: body
.
normal mode only with advisory warning, written:
Use[^n+].

[^n\+]: body
```

```markanto-example
contract.label-escaped-caret
See[\^a].

[^a]: note
.
normal mode only, written:
See[^a].

[^a]: note
```

```markanto-example
contract.label-entity-caret
[&Hat;a]

[^a]: note
.
normal mode only, written:
[^a]

[^a]: note
```

```markanto-example
contract.label-image
See ![^alt](pic.png).
.
canonical
```

```markanto-example
contract.label-table
| Label |
| --- |
| x[^a\|b] |

[^a|b]: note
.
canonical
```

```markanto-example
contract.label-definition-boundary
See[^two words], [^two→tabs] and [^a\]b].

[^two words]: /words
[^two→tabs]: /tabs
[^a\]b]: /end
.
normal mode only, written:
See[^two words](/words), [^two→tabs](/tabs) and [^a\]b](/end).
```

```markanto-example
contract.punctuation
Orb🪐_red_
.
normal mode only, written:
Orb🪐*red*
```

The next three examples put a combining mark (U+0301), an unassigned
scalar (U+0378) and a private-use scalar (U+E000) before the underscore.

```markanto-example
contract.combining-mark
ź_red_
.
canonical
```

```markanto-example
contract.unassigned
z͸_red_
.
canonical
```

```markanto-example
contract.private-use
z_red_
.
canonical
```

```markanto-example
contract.unicode
x⃂_red_
.
normal mode only, written:
x⃂*red*
```

U+20C2 in the preceding example is a currency symbol in Unicode 18.0.0.
The next example places U+0085 after the opening underscore. CommonMark does
not include that scalar in its whitespace class.

```markanto-example
contract.whitespace
⟨61 2E 5F C2 85 62 5F 0A⟩
.
normal mode only, written:
⟨61 2E 2A C2 85 62 2A 0A⟩
```

U+105D2 and U+0307 compose to U+105C9 starting in Unicode 16.0.
This witness distinguishes older data. Unicode 17.0 and 18.0.0 give
the same result here.

```markanto-example
contract.nfc
::: N𐗉
x
:::
.
normal mode only, written:
::: N𐗉
x
:::
```

```markanto-example
contract.position
A🪐B
.
canonical
```

Container TYPE remains opaque author vocabulary. Applications may use
`data-*` annotations. Core meaning is independent of those annotations
and of mutable registries. The `lang` attribute in §4.6 uses well-formed
BCP 47 syntax and ASCII lowercase in the tree. A code fence’s info string
follows CommonMark §4.5. Source ranges, diagnostics and recovery
records are outside semantic equality.

#### 1.3.1 Lined containers and underscore breaks

A lined container can stand only at the top level. Visit logical lines in
order at block recognition time. A fence line has exactly three consecutive
underscores with up to three leading spaces and any trailing spaces or tabs.
Normal mode accepts this padding. Strict mode requires the bare `___` for
a container fence. A TYPE line stays paragraph content until its underline.

1. Close the open lined container on a fence line belonging to its owner,
  the document. This closer takes precedence over the last paragraph and
  can immediately follow the opener, leaving an empty body.
2. Open a lined container when a fence line and the open paragraph directly
  above it have the same owner, the document. The paragraph must be exactly
  one line, begun after a blank line or at the start of the document. Its
  first word must be a valid lined TYPE. Take that paragraph as the header
  and the rest of the line after TYPE as its title.
3. Read any remaining fence line as a thematic break, including at a block
  start inside a quote, list item or fenced container. Give an advisory
  warning in normal mode. Preserve a multiline paragraph whole.
4. Dissolve an open lined container once at the end of its owner. Restore
  the header paragraph and turn the opener into a thematic break with an
  advisory warning in normal mode. Move its children into the owner in
  order, preserving their reading and source positions.
5. Read longer or spaced CommonMark underscore rules, including `____`
  and `_ _ _`, as ordinary thematic breaks without an advisory warning.

Recognition takes one pass with no lookahead. Dissolving an unclosed
container costs one splice in which each child moves once. A lined
header can open only at document level and a colon fence keeps its children
until its closer or the end of its owner, so dissolution never reparses a child.

```markanto-example
contract.lined-empty
Note
___
___
.
canonical
```

```markanto-example
contract.lined-padding
Note
⟨20 20 20 5F 5F 5F 09 0A⟩

Body.
⟨5F 5F 5F 20 0A⟩
.
normal mode only, written:
Note
___

Body.
___
```

```markanto-example
contract.lined-inside-fenced
::: Box
Note
___
Body.
___
:::
.
normal mode only with advisory warning, written:
::: Box
Note

***

Body.

***
:::
```

```markanto-example
contract.lined-unclosed
First section text
___
Second section text
.
normal mode only with advisory warning, written:
First section text

***

Second section text
```

```markanto-example
contract.lined-continuation
Opening prose.
Note Title
___

Body.

___
.
normal mode only with advisory warning, written:
Opening prose.
Note Title

***

Body.

***
```

```markanto-example
contract.lined-two-lines
One line
Another line
___
.
normal mode only with advisory warning, written:
One line
Another line

***
```

```markanto-example
contract.lined-after-blank
Earlier.

___
.
normal mode only with advisory warning, written:
Earlier.

***
```

```markanto-example
contract.lined-after-heading
# Header
Note Title
___
Body.
.
normal mode only with advisory warning, written:
# Header

Note Title

***

Body.
```

### 1.4 EBNF metasyntax

The grammar fragments in this specification use the following ISO 14977-style
metasyntax throughout:

```text
"…"       literal
A , B     sequence
A | B     alternative
[ A ]     optional
{ A }     zero or more repetitions
( A )     grouping
(* … *)   comment
```

Where the comma between sequence elements is omitted for readability, a
sequence is still meant. Braces denote repetition only, never alternatives.

Example:

````ebnf
backtickFence = "```", { "`" };
tildeFence    = "~~~", { "~" };
````

Both productions mean at least three, followed by any number of further
identical fence characters.

### 1.5 Executable examples

The specification is UTF-8. Read it one physical line at a time, ending
each line at LF. An example opens in column one with a run of three or
more backticks immediately followed by
`markanto-example` and the end of the line. The next line consisting of
exactly the same backtick run closes it. These opening lines are reserved
for examples at the top level of the specification. A fence language in
this specification beginning with `markanto-` in any letter case must be
spelled exactly `markanto-example`. Section 2.4 determines
the canonical fence length. To show an opening line inside an example's
source or written output, use a byte line.

Read the lines between the fences in order, preserving whitespace.

1. The first line holds the stable example id. It matches
  `[A-Za-z0-9][A-Za-z0-9._-]*` in full and occurs as an example id exactly once
  in the specification.
2. Zero or more source lines follow, then a line containing only `.`.
3. One outcome line follows. Only an outcome ending in `, written:` takes
  further lines. It requires one or more written lines. The dot separator
  occurs exactly once in the block.

Report every unreadable block as an error in the specification, never
skipping a block that is unclosed, contains another example opener, lacks
the dot separator, has an unknown outcome or malformed byte line, or repeats
an id.

Read source and written lines alike. An ordinary line contributes its UTF-8
bytes followed by one LF, with each `→` standing for a tab (U+0009). A line
starting with `⟨` has the form `⟨HH HH …⟩`, with one or more bytes, each two
uppercase hexadecimal digits, separated by single ASCII spaces. It
contributes exactly those bytes, with no added LF. Concatenate the results
before decoding. Written output must be valid UTF-8.
For example, `⟨EF BB BF⟩` contributes a BOM, `⟨0D⟩` a CR,
and `⟨61⟩` states the one-byte source `a` without a final LF. Zero source
lines state the empty source. A blank ordinary line contributes one LF.

Use a byte line for a literal stand-in. For example, `⟨E2 86 92 0A⟩`
states an arrow and LF, `⟨E2 9F A8 0A⟩` a left angle bracket and LF, and
`⟨2E 0A⟩` a line containing just a period in the source or the written text.

The outcome forms use exactly the spacing and case shown here.

- `canonical` and `canonical with advisory warning` mean both modes accept.
  Formatting the document parsed in either mode gives exactly the source bytes.
- `normal mode only, written:` and `normal mode only with advisory warning, written:`
  mean normal mode accepts and strict mode rejects. Formatting the document
  parsed in normal mode gives exactly the bytes of the written lines.
- `syntax error` and `semantic error` mean both modes reject. Each mode's
  diagnostics include the named category with severity `error`. Every
  published example with outcome `syntax error` or `semantic error` contains
  exactly one fault.

`with advisory warning` requires normal mode's diagnostics
to include category `advisory` with severity `warning`. A mode that accepts
reports only warnings, since severity `error` means the operation cannot
accept or complete the input (7.8). A mode that rejects may report any
further diagnostics. Subject to the required pairs, all outcomes leave the
number and order of diagnostics free.

For each mode that accepts, parse the formatter's output in strict mode.
It must have the same semantic AST as the original parse and format again
to the same bytes (7.2). These checks assume operations complete within their
resource budgets (7.5).

The conformance corpus pairs each published example with a record keyed by
its id. This supplement supplies the deciding sections, any rule identifiers,
the exact diagnostics in each mode and the semantic AST for an accepted input.
It can state ranges of the blocks of that AST, and it states where the error
of a rejected input starts (7.9).

A draft `pending` record names the step and the exact mode/check pairs
expected to fail, and may omit an AST the current model cannot express or
a repair the reader cannot yet accept. Any change in the set of failures
fails the gate, including an unexpected pass. Remove all markers before 0.6.0.

These two examples of the outcome notation retain their 0.3.2 readings
during the rebuild. For visible tags see §1.2; for indented lines see §1.3.

```markanto-example
inline.tag-like.warns
A <br> break.
.
canonical with advisory warning
```

```markanto-example
tolerance.tab.paragraph-advisory
→Prose.
.
normal mode only with advisory warning, written:
Prose.
```

## 2. Block elements

### 2.1 Headings

For the 0.6.0 target, see §1.3. Step 1 revises this section.

ATX syntax only. Setext headings are not permitted. A heading occupies one
physical source line and contains non-empty inline content without line breaks.

Normal mode retains the CommonMark 0.31.2 ATX surface where it is representable
in Markanto: zero to three leading ASCII spaces are accepted and removed, and
an optional CommonMark closing `#` sequence is accepted and removed. Strict
mode and canonical output use no leading indentation and no closing `#`
sequence. Unlike CommonMark, an empty ATX heading (for example `##` or
`## ##`) is invalid because `Heading.children` is non-empty in the semantic
AST. The opening marker consists of one to six `#` characters followed by at
least one ASCII space before the first content character.

```text
# Level 1
## Level 2
### Level 3
```

There is no heading-specific `\\n` escape. Visual wrapping is renderer or
editor behaviour, not heading syntax.

A Setext underline is rejected after Markanto's own paragraph and context
assignment: a line of only `=` characters, or of only three or more `-`
characters, with up to three leading spaces and trailing blanks, directly after
a line of the paragraph being read is a syntax error, "setext heading not
permitted", in both modes — the author most likely meant a heading, and a
silent paragraph with a thematic break would hide that. The paragraph makes
this check where it decides whether a line continues it, before the line is
tried as a thematic break (see the exception in 2.5) or list marker. The rule is not
CommonMark's: `x` over `--` stays a two-line paragraph (`--` is also the Grid
column separator, 2.7.7), and a first line indented four or more spaces is a
paragraph line here, not indented code. Standalone (including after a blank
line) an equals-only line is literal paragraph text and a hyphen-only line is
a thematic break (2.2). The import path (16) converts a Setext heading to an
ATX heading.

### 2.2 Thematic break (HR)

For the 0.6.0 target, see §1.3 for canonical breaks and §1.3.1 for underscore fences. Step 1 revises this section.

The canonical form is `---` on its own line. Optionally followed by exactly
one space and an ID suffix `{#id}`.

```text
---
--- {#divider-01}
```

In normal parser mode the classic CommonMark forms are accepted:

- at least three identical characters from `-` or `*`,
- optional ASCII spaces or tabs between the characters,
- in normal mode, optional ASCII spaces or tabs after the last character,
- any number more than three characters,
- no other content except an optional ID suffix.

```text
---
------
- - -
- - - - -
***
* * * *
```

Formally, for the content before an optional ID suffix:

```regex
^(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,})$
```

All characters must be identical; mixed forms such as `-*-` are invalid.
Trailing ASCII whitespace is permitted only in normal mode and is removed.
In strict mode only `---` or `--- {#id}` is valid. The formatter normalises
every accepted form to `---`. Setext headings are not permitted, so `---` on a
line of its own is not ambiguous; a hyphen-only form directly after a paragraph
line is the Setext error of 2.1, not a thematic break.

**`_` is not an HR character:** a run of
underscores (`___` etc.) is no longer recognised as a thematic break — the
character is now exclusively the fence of the quiet lined container
(2.7.1). `_` thus has no double meaning within Markanto. It was rarely used
as an HR character anyway; `-` (canonical) and `*` cover the need
completely.

### 2.3 Lists

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Unordered lists canonically use `-`. `*` and `+` are accepted in normal
parser mode and normalised to `-`; in strict mode they are not permitted. After
any list marker, normal mode accepts more than one space and normalises it to
one.

Ordered lists canonically use a decimal number followed by `.` and exactly
one space, e.g. `1. Item`. The alternative Markdown form `1)` is accepted in
normal parser mode and normalised to `1.`. The actual start and follow-on
numbers are preserved.

GFM-compatible task markers `[ ]`, `[x]`, and tolerantly `[X]` are permitted
as an optional property of a list item; `[X]` is normalised to `[x]`.

Lists use a canonical simple form but may, in clearly delimited cases,
contain block elements. Lists and quote regions may recursively contain one
another according to their ordinary block grammar; the language defines no
small fixed nesting-depth limit.

Full specification: see section 9.

### 2.4 Code fence

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Canonically, backtick fences with at least three backticks are used. The
formatter chooses a fence length longer than any contiguous backtick
sequence occurring in the content.

In normal parser mode, longer backtick fences and tilde fences of at least
three characters are also accepted. Zero to three leading ASCII spaces before
the opener/closer are accepted as the retained CommonMark surface and removed
by canonical formatting. Tilde fences are always normalised to a sufficiently
long backtick form. Opener and closer use the same character; the closer is at
least as long as the opener.

The info string is the rest of the opening line after the fence run. An
error in it starts at the opener or, in a list or quote, at the owner
as defined by §7.9. Read the info string in four steps.

1. Inspect the whole info string for a backtick. After a backtick run, a
  backtick there makes the line ordinary inline content (10.4). After a tilde
  run, a backtick there is a syntax error in both modes.
2. Skip leading ASCII spaces and tabs. Read the language token up to the
  next ASCII space or tab or the end of the line. An empty token leaves
  both language and meta absent. Unicode whitespace in the token is a
  syntax error in both modes.
3. Skip ASCII spaces and tabs after the token. Take the rest of the line as
  meta, removing trailing ASCII spaces and tabs. Empty meta is absent.
  Preserve all whitespace inside meta, including interior ASCII tabs and
  Unicode whitespace.
  The exact token `math` denotes a `MathBlock`. Meta on a math fence is a
  syntax error in both modes (7.8).
4. Store the language and meta of a `CodeBlock` as written, including
  backslashes and character references. A suffix such as `{#x}` in meta is
  literal text. A code block's ID stands on its own line after the closer
  (5.1).

Canonical output places the language immediately after the fence run and,
when meta is present, one ASCII space between language and meta. Normal mode
accepts the surrounding spaces and tabs described above. Strict mode
requires the canonical spelling (7.4).

A present `CodeBlock.lang` is non-empty, contains no backtick or Unicode
whitespace, and differs from the reserved token `math`.
A present `CodeBlock.meta` requires `CodeBlock.lang`. Its value is non-empty,
contains no backtick, CR or LF, and begins and ends with a character other
than ASCII space or tab.

The CommonMark import (16) trims ASCII spaces and tabs from both ends of
the CommonMark reader's decoded meta. An empty result is absent, with no
diagnostic. For an unrepresentable language, as in `` ~~~a`b c ``, import
preserves the entire fenced source as literal code and reports
`unrepresentable`. Otherwise it drops non-empty meta with a `content-dropped`
diagnostic if the fence language is `math` or the meta contains a backtick,
CR or LF. It keeps all other trimmed meta.

Fence-line indentation is syntactic tolerance only: it does not strip or
rebase indentation from literal content lines. After outer list/quote/container
structural prefixes are removed, `CodeBlock.value` stores content bytes exactly
as specified below.

In strict mode, only backtick fences in the formatter-produced **shortest
safe length** are valid: at least three backticks, and exactly as many as
needed so the fence is longer than any contiguous backtick run in the
content. Tilde fences and arbitrarily overlong backtick fences are not
canonical in strict mode.

`CodeBlock.value` stores the literal content between the opener and closer,
after removal of the fence lines themselves. The physical line terminator
immediately preceding the closing fence is **structural** and is not part of
`value`. Earlier line terminators between content lines remain part of the
value. Thus ```` ```js\nconst x = 1;\n``` ```` has semantic value
`"const x = 1;"`, not `"const x = 1;\n"`. A trailing LF in `value` therefore
represents an actual final blank content line, not the separator before the
closing fence.

````text
```javascript
const value = 42;
```
````

````markanto-example
block.code.literal-meta
```js title="a.js" \* &amp; {#x}
x
```
{#code}
.
canonical
````

````markanto-example
block.code.meta-spacing
~~~→go  →{linenos=true}→
x
~~~
.
normal mode only, written:
```go {linenos=true}
x
```
````

````markanto-example
block.code.language-whitespace
⟨60 60 60 6A 73 C2 A0 78 0A⟩
```
.
syntax error
````

```markanto-example
block.code.tilde-language-backtick
~~~a`b
~~~
.
syntax error
```

```markanto-example
block.code.tilde-meta-backtick
~~~js a`b
~~~
.
syntax error
```

````markanto-example
block.code.math-meta
```math x
```
.
syntax error
````

#### 2.4.1 HTML comment

For the 0.6.0 target, see the comment mappings and open comment boundaries in §1.2. Step 1 revises this section.

`<!-- … -->` is recognised as a standalone fenced literal — content literal,
no inline parsing, never visible output:

```markdown
Text before.

<!-- Draft, not finished yet.
Second draft paragraph. -->

Text after.
```

This is not a raw-HTML passthrough in the sense of 8.2: the comment content
is never rendered, regardless of the renderer — hence no need for a
renderer-policy mechanism (`reject`/`escape`/`sanitize`/`trusted`) of the
kind that otherwise motivates rejecting raw HTML as a block. Deliberately
**not** a general raw-HTML escape hatch: only the exact marker `<!--`/`-->`
is recognised, no other HTML constructs.

Rules:

- Normal mode accepts zero to three leading ASCII spaces before `<!--`;
  canonical output and strict mode place the opener at column 0.
- Opener `<!--`, may continue with content on the same line.
- Closer `-->` may be on the same line as the opener or a later line; after
  it, only optional whitespace is permitted on that line — no visible
  content after the closer on the same line (no `<!-- x --> text`; that
  would be a syntax error, and `text` would not be recognised as its own
  block; Markanto's block model has no mixed lines).
- Content between opener and closer is literal, including line breaks — no
  inline parsing, no escaping. It is stored as a semantic `CommentBlock.value`
  exactly as the character sequence between the markers. Because the first
  literal `-->` closes the construct and no escape exists, a valid semantic
  `CommentBlock.value` itself never contains `-->`.
- Canonical serialisation writes `<!--` + that exact value + `-->`; it adds or
  removes no whitespace or line breaks inside the comment. Comments are thus
  renderer-invisible but round-trip-preserved semantic source nodes.
- Unclosed comments produce a syntax error, as with code/math fences (2.4).
- No block ID — an invisible block has no meaningful link target.
- Permitted everywhere code/math fences are permitted (document level, quote
  regions, structured list items, lined/fenced containers).

Motivation: Markdown otherwise has no comment syntax. `<!-- … -->` is the
universally known, cross-platform convention for it — not a neologism
authors would have to learn.

### 2.5 Blank lines, semantic separation, and local syntax boundaries

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Blank lines are mandatory in Markanto only where they carry meaning. In
particular they separate two paragraphs, including paragraphs in a list item.

Before an unambiguously marked block start, a blank line is optional in
normal parser mode. The current leaf block ends there through a **local
syntax boundary**. In the canonical form the formatter places exactly one
blank line between sibling blocks unless a more specific rule applies.

More precisely:

- Two consecutive text lines with no recognisable block marker belong to the
  same paragraph. Two paragraphs require a blank line.
- Unambiguous block starts such as heading, HR, code/math fence, list,
  quote, fenced container, block media, and confirmed table may follow a
  previous block directly in normal mode. Table confirmation needs a free
  header line. An open table already owns its data rows, so a separator
  below one cannot turn it into a new header (12.3.1). A hyphen-only line
  of three or more directly after a paragraph line is the Setext error of 2.1,
  not a thematic break.
- In strict mode, exactly one canonical blank line is required between
  sibling blocks in their owning sequence, subject to its specific rules
  (for example the tight nested list of 9.7). A boundary or a postfix of
  the owner does not introduce a sibling. A Grid separator is such a
  boundary for the blocks of its slot (2.7.7).
- A blank line closes the current leaf block. It never closes a fenced
  container; that ends only at its closer. Nor does it end a Grid slot.
- An unprefixed blank line ends a quote region. An empty line within the
  quote carries the full quote prefix.
- Within a list item, a further paragraph needs a blank line. In normal
  mode a recognised child-block start at the item baseline, including a
  confirmed table, may follow the introductory paragraph immediately
  (9.8, 9.12.2). An ordinary continuation line remains in the paragraph
  (9.6).
- Several consecutive blank lines are semantically equivalent to one in
  normal mode; the formatter normalises them.
- In a Grid slot, blank lines before the first block and after the last
  separate nothing. Normal mode ignores them, also beside a continuation
  marker, and the canonical form has none (2.7.7).
- An immediate block-ID suffix `{#id}` must never be separated from its
  block by a blank line.

Examples:

```text
Paragraph.
# Heading
```

is valid in normal mode and canonically becomes:

```text
Paragraph.

# Heading
```

By contrast:

```text
First line.
Second line.
```

denotes a single paragraph. Two paragraphs still require a blank line.

On completing a paragraph, check whether its inline structure would open a
fence when written (2.4, 10.11).

1. Consider the first inline node on each written line, after the outer block
  prefixes. A break inside a multiline span or label also starts a line. An
  opening delimiter before the first child of a span occupies that line start.
2. If the line starts with a deletion whose first child is a subscript, its
  three opening tildes would start a fence. This is a semantic error in both
  modes. A tilde belonging to literal text can be escaped (10.8).

This applies in the document, a quote, a list item, a lined or fenced container
body and a Grid cell.

```markanto-example
block.paragraph.structural-tilde-fence
p
    ~~~q~~~
.
semantic error
```

### 2.6 Structural taxonomy

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Markanto distinguishes six categories of block construct:

| Category | Examples | Closer |
| --- | --- | --- |
| **Lined container** | `Exkurs` + `___`, anonymous `___` | `___` |
| **Fenced container** | `::: Warning`, `::: Warning Read this` | `:::` |
| **Prefix container** | block quote `> …` | first line without required quote prefix |
| **Fenced literal** | code/math fence, `<!--` | matching fence, `-->` |
| **Implicit container** | list | indentation or local syntax boundary |
| **Leaf block** | paragraph, heading | blank line or unambiguous marked block start |

Container nesting is deliberately asymmetric: lined containers may have
fenced containers as direct children; no other Markanto-container nesting is
permitted. Quote/list interactions are defined by their respective chapters.

### 2.7 Containers

Markanto provides two normative container forms, **lined** and **fenced**. Their
`form` is semantic and is preserved by canonical serialization. The terms
**quiet register** and **loud register** describe the authoring rationale only;
they are not grammar terms and confer no independent semantics.

#### 2.7.1 Lined container

For the 0.6.0 target, see §1.3.1. Step 1 revises this section.

A typed lined container consists of a header line immediately followed by an
underscore fence. The first whitespace-free token is `TYPE`; the remainder
of the header after one ASCII space is the optional `TITLE`.

```text
Exkurs
___

Content
___
```

```text
Exkurs Es geht um Sprache
___

Content
___
```

An anonymous lined container has no header line:

```text
___

Content
___
```

In canonical form, the lined opener is followed by exactly **one blank line**
before the first content block. For a typed lined container, the opener is the
two-line `TYPE [TITLE]` + `___` construct; for an anonymous lined container it
is the opening `___` line itself. The blank line is **surface syntax only** and
does not create a paragraph or other semantic-AST node.

Normal mode also accepts a missing blank line after a lined opener and
canonicalises it by inserting one. Strict mode requires the canonical blank
line. More than one blank line at this position is semantically equivalent in
normal mode but canonicalises to exactly one.

Recognition of a typed lined container uses exactly one logical line of lookahead:
a candidate header becomes a lined header only when the immediately
following logical line is a valid lined fence. A candidate header must not
itself begin with a recognised block-level introducer on the current logical
baseline (for example an ATX heading, list/quote marker, fenced container,
code/math fence, thematic break, table/footnote structure, or standalone block
resource). Such a line keeps its ordinary block meaning even when followed by
`___`.

The same restriction is a semantic representability condition. A valid
`lined` container AST must have a canonical `TYPE [TITLE]` header which remains
a lined-header candidate under this test. The formatter rejects a lined
container whose composed canonical header would instead begin another
recognised block construct.

After footnote definitions are taken out, a lined container whose TYPE begins
with U+FEFF cannot be the first block of the document. Its written header
would begin with a byte order mark (7.4). Both modes report a semantic error
at the document start (7.9). A preceding block permits the header.

```markanto-example
containers.lined.initial-byte-order-mark

⟨EF BB BF 54 0A⟩
___

x
___
.
semantic error
```

#### 2.7.2 Fenced container

For the 0.6.0 target, see the exception table in §1.2. Step 1 revises this section.

A fenced container places its optional header on the opener:

```text
::: Exkurs
Content
:::
```

```text
::: Exkurs Es geht um Sprache
Content
:::
```

Anonymous form:

```text
:::
Content
:::
```

#### 2.7.3 Fence grammar and baseline

For the 0.6.0 target, see §1.2 for colon fences, §1.3 for breaks and §1.3.1 for lined fences. Step 1 revises this section.

Both container fence characters use runs of **three or more** characters in
normal input:

```ebnf
linedFence = "_", "_", "_", { "_" } ;
fencedFence    = ":", ":", ":", { ":" } ;
```

An opening fence establishes its run length `n >= 3`. A closing fence of the
same character closes that container only when it begins on the same logical
content baseline and has run length `m >= n`. A shorter run does not close the
container. This rule applies to both lined and fenced containers.

Canonical output always uses exactly three characters for both opener and closer:
`___` and `:::`. For a lined opener, canonical output additionally emits exactly
one blank line after the opening fence before the first content block. Fence
length and opener spacing are surface properties and are not stored in the
semantic AST.

A fence begins exactly on the current logical content baseline. Markanto does
not add CommonMark-style 0–3-space tolerance to container fences. Outer list,
quote, or container indentation is resolved before fence recognition.

A lined fence requires an uninterrupted candidate run of unescaped `_`.
Escaping any underscore in the candidate prevents fence recognition. Thus
all of the following produce literal `___` rather than a lined fence:

```text
\___
_\__
__\_
```

This follows from the ordinary character escape rule; no special block-wide
escape is introduced.

#### 2.7.4 TYPE

For the 0.6.0 target, see the exception table in §1.2. Step 1 revises this section.

`TYPE` is the first non-empty whitespace-free token of a non-empty container
header. It is Unicode and case-sensitive. Normalisation applies only to TYPE
in the header. There is no transliteration, ASCII projection or case folding.

`TYPE` may contain any Unicode scalar value except:

- Unicode whitespace,
- control characters,
- `<` or `>`,
- `[` or `]`,
- `{` or `}`,
- `|`,
- `\`,
- `` ` ``.

These exclusions deliberately keep Markdown's strongest structural characters
out of the author-defined TYPE token, including the inline-code delimiter. Quotation marks remain ordinary TYPE
characters. Container headers are parsed before inline escaping; inline
backslash escaping is not applied to `TITLE`. A backslash cannot occur in
`TYPE` at all.

1. Check the characters of the TYPE as written against these exclusions.
2. Normalise the TYPE to NFC and check the same exclusions before storing it.

A forbidden character at either step is a syntax error at the container start
in both modes. For example, U+1FEF GREEK VARIA normalises to the backtick.

```markanto-example
containers.type.forbidden-after-nfc
::: `
x
:::
.
syntax error
```

Examples:

```text
Exkurs
TL;DR
RFC:9110
Q&A
C++
Überblick
Résumé
日本語
注意:重要
```

#### 2.7.5 TITLE

For the 0.6.0 target, see the exception table in §1.2. Step 1 revises this section.

`TITLE` is the non-empty literal remainder of a non-empty header after `TYPE`
and one ASCII space. A title therefore exists only together with a `TYPE`;
`TITLE` without `TYPE` is not a representable semantic state. There is no title
separator and no title-specific quoting or escaping syntax. Quotation marks and
colons are ordinary title characters and remain part of the title.

Canonical header spacing is exactly one ASCII space between the fenced opener
and `TYPE`, and exactly one ASCII space between `TYPE` and `TITLE` when a
title exists. A lined header has no fence prefix.

#### 2.7.6 Containment

For the 0.6.0 target, see the exception table in §1.2. Step 1 revises this section.

Containment depends on `form`, never on `TYPE`:

```text
Lined → Fenced    allowed, direct child only
Lined → Lined     forbidden
Fenced → Lined    forbidden
Fenced → Fenced   forbidden
```

A Markanto container may occur only as a direct child of the document, except
for the single containment relation `Lined → Fenced` shown above. A container
therefore may not be a descendant of a list item, quote region, grid cell,
footnote definition, or any other block structure. The permitted fenced child
of a lined container must itself be a direct child of that lined container;
intervening block structure does not inherit the exception.

A lined container may contain multiple fenced-container siblings. Ordinary
Markdown blocks may occur in either container form. No TYPE receives special
nesting privileges. Both container forms must contain at least one block. An
empty container is recognised container syntax but violates the non-empty
semantic-AST invariant and is therefore a **semantic error**. A purely empty
structural wrapper carries no Core meaning and is not representable in a valid
semantic AST.

A fenced child counts as a direct child only when its opener begins on the
lined-container content baseline after outer structural prefixes have been
resolved. The child must close with its own matching fenced closer before
the surrounding lined container closes.

#### 2.7.7 Grid composition inside fenced containers

For the 0.6.0 target, see the exception table in §1.2. Step 1 revises this section.

A fenced container may use a compact two-dimensional **Grid** composition.
Grid syntax exists only inside fenced containers; it is not recognised in lined
containers or at document level. This is an intentional exception to graceful
degradation: the fenced form is already explicit Markanto syntax and may
therefore host denser Markanto-specific structure.

A Grid has five markers. Each is a complete logical line on the content
baseline of the fenced body (7.3). The three separators divide the body
into **slots**, one for each position of a row. A slot holds the blocks of
one cell and is then the **anchor** of that cell, or it holds a continuation
marker that joins it to a neighbouring cell.

| Marker | Line | Role by step 2 | Effect by steps 4, 5 and 8 |
| --- | --- | --- | --- |
| Header divider `::` | `::` at the baseline, then any ASCII spaces or tabs | Trigger | Ends the current slot, its row and the header region |
| Row separator `==` | `==` at the baseline, then any ASCII spaces or tabs | Trigger | Ends the current slot and its row |
| Column separator `--` | `--` at the baseline, then any ASCII spaces or tabs | Trigger | Ends the current slot |
| Rowspan continuation `^` | `^` at the baseline, then any ASCII spaces or tabs | Never a trigger | Fills its slot and joins the cell above |
| Colspan continuation `<` | `<` at the baseline, then any ASCII spaces or tabs | Never a trigger | Fills its slot and joins the cell to its left |

The table decides the line of each marker. Its last two columns repeat the
steps named in their headings, which decide role and effect. A marker
tolerates trailing ASCII spaces and tabs and nothing else. A marker-shaped
line with leading space, with further content or with another character
after the marker, such as a nonbreaking space, is no marker. Neither is a
marker written as an escape or a character reference. Such a line keeps its
ordinary reading (15.1).

The marker vocabulary follows a deliberate visual weight hierarchy:

```text
:::   outer fenced-container boundary    3 characters
::    major internal boundary            2 characters
== -- grid subdivision                   2 characters
^  <  cell continuation                  1 character
```

This **3:2:1** progression is design rationale, not a numeric grammar rule.
Structural depth is reflected by decreasing syntactic weight.

Grid cells contain one or more ordinary
container blocks; they are not restricted to inline-only table-cell content. A
Grid cell may therefore contain paragraphs, headings, lists, block resources,
quotes, tables, code, and other ordinary non-container blocks permitted in a
fenced container. A Grid cell may not contain a Markanto container or another
Grid.

**Classification and partition.** A fenced body starts as one sequence of
ordinary blocks with its classification undecided. Read it once, by logical
line. This is deferred commitment, not general parser backtracking: an
implementation may retain uncommitted lines or candidate blocks until the
decision, but it must not read the same lines as two competing constructs.

1. Find the owner of each line before testing it for a marker. Only a
  block owns a line. An open code or math fence or comment owns every line
  up to its own closer, including one with the form of a marker or of
  this container's closer (2.4, 2.4.1, 14.3). A quote prefix or the
  indentation of a list item gives the line to that quote or item (3.9,
  9.6). Inline content owns no line, because block structure takes
  precedence over inline structure (15.1). A code span, a link label or
  any other inline construct that seems to run across a separator or the
  closer ends there with its paragraph. Of the remaining lines, the
  matching closer ends the body (2.7.3).
2. Call a line exposed when step 1 leaves it to the body's own sequence.
  Test an exposed line for a separator together with the closer, before
  any other reading of the line (15.1). An exposed separator is a
  trigger. A `^` or `<` line is never a trigger. When the closer comes
  before any trigger, the body is ordinary content: its blocks are the
  container's children, and the remaining steps do not apply.
3. Commit the whole body to a Grid at the first trigger, including the
  lines before it. Those lines are the first slot. Read every slot with
  Grid-cell scope. A block ID that the same lines carry in an ordinary
  fenced body is a semantic error in the first slot, as in any other
  (5.1). A committed body has no ordinary reading, so an error in it
  stays an error.
4. End the current slot at each exposed separator and begin the next one.
  `--` ends the slot. `==` ends the slot and its row. `::` ends the slot,
  its row and the header region. The closer ends the last slot. A slot
  holds the lines between two of these boundaries, read once as one
  sequence of ordinary blocks. The end of the slot is a boundary of that
  sequence, so a block ends there without a blank line in both modes
  (2.5).
5. Classify each complete slot. A slot whose only non-blank line is a `^`
  or `<` marker is a continuation slot, whatever blank lines stand before
  or after that line within the slot. Every other slot is an anchor
  slot, and a marker-shaped line in it is ordinary content. A second
  non-blank line in the slot, leading space, an escape, a character
  reference or a nonbreaking space each prevent the continuation. The
  first slot is classified like any other, so a lone `^` before the first
  trigger is a continuation once the body commits.
6. Check the divider and the slots. A second `::` is a syntax error, since
  the grammar admits the divider at most once. An anchor slot without a
  block is a semantic error, whether it has no line or only blank lines,
  as for an empty container (2.7.6). A header or body region that the
  divider leaves empty is such a slot.

`--` ends the current cell and begins the next column in the same row. `==` ends
the current cell and begins the first column of the next row. This body has
two rows of two columns:

```markanto-example
container.fenced.grid.basic-2x2
::: Vergleich
Alpha
--
Beta
==
Gamma
--
Delta
:::
.
canonical
```

`::` may occur at most once. It ends the optional Grid header and begins the body.
A header may use the same row, column, and continuation syntax as the body:

```markanto-example
container.fenced.grid.header-2x2
::: Vergleich
Name
--
Plattform
::
Bun
--
Linux
==
Node.js
--
Linux
:::
.
canonical
```

A Grid created only by `::` is valid; the trivial case is a 1x1 header plus a
1x1 body. A `^` or `<` line alone leaves the body ordinary.

```markanto-example
container.fenced.grid.header-1x1
::: Karte
Header
::
Body
:::
.
canonical
```

```markanto-example
containers.fenced.grid-caret-only-no-trigger
::: X
A
^
:::
.
canonical
```

A code block and a list item own their lines. In the third example the
first `--` belongs to the code block and the second one is exposed. In the
fourth the code block holds a line with the form of the closer.

````markanto-example
containers.fenced.grid-marker-in-code-literal
::: X
```
::
--
```
:::
.
canonical
````

```markanto-example
container.fenced.grid-marker-in-list
::: Box
- first
  --
  second
:::
.
canonical
```

````markanto-example
grid.owner.hidden-then-exposed
:::
```
--
```
--
B
:::
.
canonical
````

````markanto-example
grid.owner.closer-in-code-block
:::
```
:::
```
:::
.
canonical
````

Inline content holds no line. In the first example below a code span
would run from the backtick of the first cell to that of the second. The
separator ends the first cell with the span unclosed (10.9). The second
cell is read on its own, where the backslash makes its backtick text
(10.8). In the second example the closer ends a container in the same way,
and the three lines after it are a second container. In the third the span
stands on one line, and its two hyphens are content. In the fourth the
brackets of a would-be link label are text in two cells.

```markanto-example
grid.owner.span-cut
:::
`a
--
b\`
:::
.
syntax error
```

```markanto-example
grid.owner.span-cut-by-closer
:::
`a
:::
:::
b\`
:::
.
syntax error
```

```markanto-example
grid.owner.span-one-line
:::
`a -- b`
:::
.
canonical
```

```markanto-example
grid.owner.label-cut
:::
[a
--
b](u)
:::
.
canonical
```

An exposed separator is tested before the other readings of its line (15.1).
In the first example below, `==` under a paragraph line is a row separator.
Outside a fenced body it would be the Setext error (2.1). The lines above
and below it go on after the same two characters, so they are no markers.
They keep their ordinary reading, which the inline grammar decides: here
mark and obsolete markup (10.3). In the second example an exposed `::`
follows a definition list. Section 9.18 decides the list, and this section
the divider.

```markanto-example
grid.boundary.inline-delimiters
:::
==a==
==
--b--
:::
.
canonical
```

```markanto-example
grid.boundary.definition-list
:::
: Term
::
Body
:::
.
canonical
```

Two hyphens under a paragraph line outside a fenced body are paragraph text.

```markanto-example
block.setext.two-dashes-stay-paragraph
Para.
--
.
canonical
```

After a quote, a line of `--` and blanks is a column separator. The first
example below has a space and a tab after its two hyphens. An attribution
has content after `-- ` (3.17). The separator also ends the quote without
the warning of 3.7.

```markanto-example
grid.boundary.attribution-shaped
:::
> Quote.
-- →
Cell.
:::
.
normal mode only, written:
:::
> Quote.
--
Cell.
:::
```

```markanto-example
grid.boundary.attribution
:::
> Quote.
-- Author
--
Cell.
:::
.
canonical
```

```markanto-example
quotes.lazy.grid-marker-no-warning
:::
> Quote.
--
Cell.
:::
.
canonical
```

An ordinary fenced body gives its blocks their IDs, standalone or as the
child of a lined container. The first trigger withdraws that eligibility
from the lines already read.

```markanto-example
grid.commitment.id-ordinary
:::
# Title {#top}
:::
.
canonical
```

```markanto-example
grid.commitment.id-committed
:::
# Title {#top}
--
Cell.
:::
.
semantic error
```

```markanto-example
grid.commitment.id-contained-ordinary
___

:::
# Title {#top}
:::
___
.
canonical
```

```markanto-example
grid.commitment.id-contained-committed
___

:::
# Title {#top}
--
Cell.
:::
___
.
semantic error
```

Commitment also reclassifies a lone `^` that came before the trigger. It
is then a continuation in the first row, which step 8 rejects.

```markanto-example
container.fenced.grid.deferred-caret-first-cell-invalid
::: X
^
--
B
:::
.
semantic error
```

Blank lines beside a continuation marker do not count. The first of these
three examples has a blank line before its marker, the second one after it.
In the third the blank line follows a `^` in the first slot, which is still
a continuation.

```markanto-example
grid.slot.blank-before-marker
:::
A
==

^
:::
.
normal mode only, written:
:::
A
==
^
:::
```

```markanto-example
grid.slot.blank-after-marker
:::
A
--
<

:::
.
normal mode only, written:
:::
A
--
<
:::
```

```markanto-example
grid.slot.blank-after-first-marker
:::
^

--
B
:::
.
semantic error
```

A marker with other content in its slot is the text of an anchor. So is an
escaped marker, with or without blank lines beside it, and a marker written
as a character reference.

```markanto-example
grid.slot.marker-with-content
:::
A
==
^
more
:::
.
canonical
```

```markanto-example
grid.slot.escaped-marker
:::
A
==
\^
:::
.
canonical
```

```markanto-example
grid.slot.escaped-marker-blank-lines
:::
A
==

\^

:::
.
normal mode only, written:
:::
A
==
\^
:::
```

```markanto-example
grid.slot.entity-marker
:::
A
--
&lt;
:::
.
normal mode only, written:
:::
A
--
\<
:::
```

Trailing ASCII spaces and tabs are tolerated after each of the five markers.
In the next example the first `--` is followed by a space and a tab, and
`<`, `::`, `==` and `^` by a tab.

```markanto-example
grid.marker.trailing-blanks
:::
A
-- →
<→
::→
B
--
C
==→
^→
--
D
:::
.
normal mode only, written:
:::
A
--
<
::
B
--
C
==
^
--
D
:::
```

A marker-shaped line with leading space keeps its ordinary reading, and the
section of that reading decides the outcome. Under a paragraph line an
indented `--` is paragraph text. An `==` there is the Setext error with at
most three leading spaces and paragraph text with four or more (2.1). An
indented `::` is a definition-list marker without its space (9.18.5). Under
a paragraph line the indentation of that list is a second fault (9.13), so
its example nests the line in a list item. An indented `^` alone in its slot
is the text of a paragraph (10.11).

```markanto-example
grid.marker.indented-separator
:::
A
 --
B
:::
.
normal mode only, written:
:::
A
\--
B
:::
```

```markanto-example
grid.marker.indented-row-separator
:::
A
 ==
B
:::
.
syntax error
```

```markanto-example
grid.marker.indented-four-spaces
:::
A
    ==
B
:::
.
normal mode only, written:
:::
A
\==
B
:::
```

```markanto-example
grid.marker.indented-divider
:::
- item
  ::
:::
.
syntax error
```

```markanto-example
grid.marker.indented-continuation
:::
A
==
 ^
:::
.
normal mode only, written:
:::
A
==
\^
:::
```

A nonbreaking space after the marker likewise leaves the line its ordinary
reading. In these two examples it follows `--` and `^`. Both lines are
paragraph text, and the space is stripped at the edge of that text (7.7).

```markanto-example
grid.marker.nbsp-separator
:::
A
⟨2D 2D C2 A0 0A⟩
B
:::
.
normal mode only, written:
:::
A
\--
B
:::
```

```markanto-example
grid.marker.nbsp-continuation
:::
A
==
⟨5E C2 A0 0A⟩
:::
.
normal mode only, written:
:::
A
==
\^
:::
```

A separator repeats one character. Under a paragraph line `=-` is paragraph
text, and `-:` and `:=` are list markers without their space (9.13, 9.18.5).

```markanto-example
grid.marker.mixed-row-separator
:::
A
=-
B
:::
.
canonical
```

```markanto-example
grid.marker.mixed-column-separator
:::
A
-:
B
:::
.
syntax error
```

```markanto-example
grid.marker.mixed-divider
:::
A
:=
B
:::
.
syntax error
```

A second divider is a syntax error. A region that the divider leaves empty
is a semantic error, whether it has no line or only blank lines. So is any
slot left empty between two separators.

```markanto-example
container.fenced.grid.header-duplicate-separator-invalid
::: Vergleich
A
::
B
::
C
:::
.
syntax error
```

```markanto-example
container.fenced.grid.header-empty-invalid
::: Vergleich
::
Body
:::
.
semantic error
```

```markanto-example
grid.region.blank-header
:::

::
Body
:::
.
semantic error
```

```markanto-example
container.fenced.grid.body-empty-invalid
::: Vergleich
Header
::
:::
.
semantic error
```

```markanto-example
grid.region.empty-slot
:::
A
--
--
B
:::
.
semantic error
```

**Span resolution and canonical writing.** The partition gives rows of
slots. The following steps turn them into cells and back into source.

7. Take the number of slots in the first row as the Grid's width. A row
  with another number of slots is a semantic error. The divider does not
  change the width. The rows before `::` form the header region and the
  rows after it the body region. Without a divider all rows form the
  body.
8. Resolve each region on its own in row-major order, starting with no
  owner. An anchor slot owns itself. A `^` slot takes the owner of the
  slot directly above it in its region, and a `<` slot the owner of the
  slot directly to its left. A `^` in the first row of a region or a `<`
  in the first column is a semantic error, so no span crosses the
  divider.
9. Require the slots of each owner to fill one rectangle. The anchor is
  its top-left corner, and every slot of the smallest rectangle around
  the owner's slots belongs to that owner. An L-shaped or otherwise
  incomplete set is a semantic error. Combined rowspan and colspan
  therefore need no numeric source syntax.
10. Store each anchor as a cell of its row, in column order, with its
  one-based `column`. Store `rowSpan` and `colSpan` only for values
  greater than one. A row all of whose slots continue cells from above
  stays in place with no cells. `header` is present exactly when the
  source has a divider.
11. Write the regions, rows and slots in order, with a bare `::`, `==` or
  `--` line between them. Write an anchor slot as its blocks, with no
  blank line at either end. Write a covered slot as `^` when the slot
  above it in its region has the same owner, and as `<` otherwise. So
  `^` wins where both neighbours share the owner, and every Grid has one
  canonical form. A cell holding only the text `^` or `<` is written
  `\^` or `\<` (10.8).

For a Grid read from source, each invariant below is a consequence of the
steps named in its row, and those steps decide it. The table adds no rule
for source text. It states what a Grid supplied as a tree must satisfy as
well (2.7.8).

| Invariant | Holds for every Grid | Consequence of |
| --- | --- | --- |
| Equal widths | Every row of the header and the body covers exactly `columns` slots. | Step 7 |
| Rectangular coverage | Each slot of a region belongs to exactly one cell, and each cell covers one filled rectangle inside its region. | Steps 8 and 9 |
| Nonempty regions | The body has at least one row, and so has a header when present. Every cell has at least one block. | Steps 4 and 6 |
| Placement | A Grid is the sole child of a fenced container. Its cells hold ordinary blocks: no container, no Grid and no block with an ID. | Steps 3 and 4, and 2.7.6 |
| Omitted unit spans | `rowSpan` and `colSpan` are stored only for values of two or more. An omitted field means one. | Step 10 |

A headerless one-column, one-body-row value is **not** a semantic Grid: it would
require none of the three Grid-trigger markers and therefore has no canonical Grid
surface distinct from ordinary fenced-container content. Consequently every valid
headerless Grid has either `columns > 1` or more than one body row.

A cell spanning two rows and two columns is written canonically with `<`
in the first row and `^` below. The bottom-right slot could name either
neighbour, and the second example writes its `<` as `^`.

```markanto-example
container.fenced.grid.combined-span
::: Vergleich
Alpha
--
<
==
^
--
^
:::
.
canonical
```

```markanto-example
grid.span.combined-left
::: Vergleich
Alpha
--
<
==
^
--
<
:::
.
normal mode only, written:
::: Vergleich
Alpha
--
<
==
^
--
^
:::
```

An owner's slots must fill their rectangle. Here `A` would own three slots
of a square whose fourth holds `B`.

```markanto-example
container.fenced.grid.nonrectangular-span-invalid
::: Vergleich
A
--
<
==
^
--
B
:::
.
semantic error
```

A `^` in the first row has no slot above it. Each region starts with no
owner, so a `^` in the first body row cannot continue a header cell.

```markanto-example
container.fenced.grid.rowspan-first-row-invalid
::: Vergleich
^
--
B
:::
.
semantic error
```

```markanto-example
container.fenced.grid.header-rowspan-crosses-boundary-invalid
::: Vergleich
A
::
^
:::
.
semantic error
```

A pipe table in a cell keeps its own cells: `^` and `<` are text there
(12.3.2). The table ends at the row separator without a blank line, and the
`^` below it continues the cell that holds the table.

```markanto-example
grid.cell.table
:::
| A | B |
| --- | --- |
| ^ | < |
==
^
:::
.
canonical
```

The separator and continuation markers are surface syntax only. The semantic AST
stores rectangular cell geometry (`column`, `rowSpan`, `colSpan`) rather than the
marker lines themselves.

#### 2.7.8 Semantic model

For the 0.6.0 target, see the exception table in §1.2. Step 1 revises this section.

```text
Container {
  form: "lined" | "fenced"
  containerType: string | null
  title: string | null
  children: NonEmptyArray<Block | Grid>
  id?: BlockId
}

Grid {
  columns: positive integer
  header?: NonEmptyArray<GridRow>
  rows: NonEmptyArray<GridRow>       // body rows, or all rows when no header exists
}

GridRow {
  cells: Array<GridCell>
}

GridCell {
  column: positive integer       // one-based anchor column
  rowSpan?: integer >= 2
  colSpan?: integer >= 2
  children: NonEmptyArray<ordinary container block>
}
```

Every `Grid` satisfies the invariants of 2.7.7, whether it was read from source or
supplied as a tree. Lined containers never contain a Grid directly.
`header` is present if and only if the source Grid
contains `::`; header and body span geometry are independent and no anchor may span
across their boundary. A valid Grid is canonically triggerable: `header` is present,
or `columns > 1`, or the body has more than one row. `fenceLength`, Grid
separator/continuation marker spelling, HTML element names, CSS classes,
`data-container`, and quiet/loud presentation vocabulary are not Core AST semantics. An HTML renderer may, for example, expose the
type as `data-container="Überblick"`; that is a renderer convention, not Markanto
source syntax.

## 3. Quote syntax

### 3.1 Purpose

For the 0.6.0 target, see §1.3. Step 1 revises this section.

This specification defines a Markdown-compatible, fully line-local,
deterministically parsable syntax for block quotes.

A block quote uses the greater-than sign `>` as a prefix on **every**
belonging source line. Markanto adopts the ordinary Markdown base form but
forgoes lazy continuation lines and other implicit membership rules.

The syntax specifically avoids:

- a proprietary quote closer,
- unmarked continuation lines,
- implicitly continued quote paragraphs,
- ambiguous indentation rules,
- backtracking to determine quote membership.

### 3.2 Base form

For the 0.6.0 target, see §1.3. Step 1 revises this section.

```text
> Text of the first quote level.
> Continuation of the same paragraph.
```

Multiple paragraphs within the same quote are separated by an empty quote
line:

```text
> First paragraph.
>
> Second paragraph.
```

A line without a quote prefix ends the block quote. There is no explicit
closer.

### 3.3 Canonical quote prefix

Each quote level is canonically expressed by the string `> `.

| Depth | Prefix | Example |
| ---: | --- | --- |
| 1 | `> ` | `> Text` |
| 2 | `> > ` | `> > Text` |
| 3 | `> > > ` | `> > > Text` |

Formally:

```ebnf
quoteLine           = outerIndent? (nonEmptyQuoteLine | emptyQuoteLine)
nonEmptyQuoteLine   = quotePrefix content
emptyQuoteLine      = ">" (" >")*
quoteUnit           = ">" " "
quotePrefix         = quoteUnit+
```

`emptyQuoteLine` covers the canonical empty quote lines `>`, `> >`,
`> > >`, etc. Non-empty quote lines use exactly one ASCII space after
each `>`.

The depth equals the number of `>` characters in the prefix.

Canonically there is exactly one ASCII space after each `>`. The compact
Markdown form `>> Text` or `>>> Text` may be accepted in normal parser mode
but is normalised to `> > Text` or `> > > Text` respectively. In strict mode
only the canonical form is valid.

### 3.4 Start and end of a quote

For the 0.6.0 target, see §1.3. Step 1 revises this section.

A block quote begins at a line with a valid quote prefix of depth 1.

```text
> Start of the quote.
```

A document or container block may not begin directly at depth 2 or greater:

```text
> > Invalid start at depth 2.
```

The quote ends before the first line that carries no valid quote prefix at
the same outer structural level.

```text
> Quote.

Normal paragraph.
```

The empty source line without a prefix does not belong to the quote. An
empty line **within** the quote does carry the prefix:

```text
> First paragraph.
>
> Second paragraph.
```

### 3.5 Empty quote lines

For the 0.6.0 target, see §1.3. Step 1 revises this section.

A line that has no content after removal of the canonical quote prefix is an
empty quote line. So is a line whose remainder after the quote prefix holds
only spaces or tabs; it is not canonical (strict mode rejects the trailing
blanks), and normal mode reads it as the empty quote line of its depth.

```text
>
> >
> > >
```

It separates leaf blocks at its quote level but does not automatically end
all outer quote levels.

A lone `>` is therefore **never a closer**. It represents an empty quote
line at depth 1.

Canonically an empty quote line contains no trailing space. Lexical analysis
therefore distinguishes both canonical forms:

```regex
^>$
^(> )+[^\r\n]*$
```

The formatter serialises empty prefixes without a trailing space:

```text
>
> >
> > >
```

### 3.6 Quote levels

For the 0.6.0 target, see §1.3. Step 1 revises this section.

The quote level of each line is fully determined by its prefix.

```text
> Level 1.
> > Level 2.
> > > Level 3.
> > Level 2 again.
> Level 1 again.
```

The depth may rise by at most one relative to the previous non-empty quote
line:

```text
nextDepth <= previousDepth + 1
```

Valid:

```text
> Level 1.
> > Level 2.
> > > Level 3.
```

Invalid:

```text
> Level 1.
> > > Level 3.
```

When going back, multiple levels may be closed at once.

### 3.7 No lazy continuation

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Every non-empty source line belonging to a block quote carries its full
quote prefix.

Valid:

```text
> This is a longer paragraph,
> continued on the next source line.
```

Ends the quote:

```text
> This is a longer paragraph,
continued without a marker.
```

The second line does not belong to the quote in Markanto. If it follows
without a separating blank line, it begins a new block outside the quote or
produces an error there per the general block grammar.

Because a Markdown reader may continue the quote on such a line, normal mode
reports it: a non-blank line directly after the last line of a quote region,
in the block sequence that owns the quote, that carries no quote prefix and is
neither an attribution line (3.17) nor a block-ID line (3.22) gets an
`advisory`/`warning` diagnostic, "a line without `>` ends the quote" (7.8). A
line that ends the owning sequence itself is not reported: the closer of a
container, or a Grid marker line (2.7.7). Nor is a line after an attribution
line, which ends the quote visibly. The sequence checks that boundary
before every block, and the quote applies the same check to the line it
already reads for the attribution; a line past the end of the list item that
holds the quote never reaches it (9.8). The check costs no further read.
Within the owning sequence the canonical form puts a blank line after the
quote, so strict mode rejects the reported surface anyway; the diagnostic
makes no document invalid.

CommonMark lazy continuation may be recognised only during an explicit
CommonMark import through a preceding CommonMark parser, and then converted
into canonical Markanto syntax.

### 3.8 Paragraph and block boundaries

After removal of the quote prefix, the normal Markanto rules for leaf blocks
apply.

Directly consecutive text lines at the same quote level form the same
paragraph:

```text
> First line,
> second line.
```

An empty quote line separates paragraphs:

```text
> First paragraph.
>
> Second paragraph.
```

A change of quote level ends the current leaf block and begins a new block
at the given depth.

### 3.9 Processing order

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Quote prefixes are processed from the outside in:

```text
outer indentation
→ determine quote prefix and quote level
→ remove quote prefix
→ hand the remaining line to the normal block parser
```

Lists, tables, code fences, and other block elements therefore need no
special rules for unmarked follow-on lines.

### 3.10 Other block elements

For the 0.6.0 target, see §1.3. Step 1 revises this section.

A block quote may contain the ordinary block elements of the language,
provided every belonging source line carries the full quote prefix.

Neither lined nor fenced containers remain permitted within block quotes
(see 2.6).

#### 3.10.1 Heading

```text
> > ## Heading at quote level 2
```

After removal of `> > `, the rest is parsed as a normal heading.

#### 3.10.2 List

```text
> > - First list item
> > - Second list item
> >   - Sub-item
```

After removal of the quote prefix, the normal list grammar from chapter 9 is
applied.

#### 3.10.3 Code fence

````text
> > ```javascript
> > const value = 42;
> > ```
````

The quote layer first removes the prefix `> > ` from each line. Only then
does the block parser recognise the opening fence, the literal content, and
the closing fence.

The quote prefix is not part of the code content.

#### 3.10.4 Table

```text
> | A | B |
> |---|---|
> | 1 | 2 |
```

After removal of the prefix, the table is parsed per chapter 12.

#### 3.10.5 Block media

```text
> <m video>[Video](film.mp4)\
> *Recording of the experiment*</m>
```

The resource line is recognised as an ordinary block-media node after
removal of the quote prefix. Every physical line still carries the full
quote prefix — the hard break lies within the (prefixed) resource line, so
the quote region is not interrupted by an unprefixed blank line.

### 3.11 Lists within a quote

Lists may be nested normally within a block quote:

```text
> - First item
>   - Sub-item
>     - Further level
```

Quote depth and list depth are independent:

- the number of `>` characters determines the quote level,
- the indentation after removal of the quote prefix determines the list
  depth.

Lists within quotes use the same recursive list grammar regardless of whether
the quote itself occurs inside a list item. Resource exhaustion is an
implementation concern rather than a language-level nesting error.

### 3.12 Quotes within lists

A quote may occur as a block element in a structured list item:

```text
- Statement

  > Justification.
  >
  > - Nested item A
  > - Nested item B
```

The canonical order on each line is:

```text
list indentation → quote prefix → block content
```

Before quote processing, the list parser removes the child base indentation.
The quote layer then processes the full quote prefix of each line.

### 3.13 No standalone nested quote regions

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Multiple quote levels are not modelled by separately opened or closed quote
containers, but exclusively by the prefix depth of each line.

```text
> Level 1
> > Level 2
> > > Level 3
```

Semantically the levels correspond to nested `<blockquote>` elements.
Syntactically the membership of each line remains fully local.

### 3.14 Semantic model

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Parser internals may represent quote structure in any convenient form, including
a flat sequence of source lines with absolute depth. After line-by-line prefix
removal, the cleaned lines are handed per depth to the block parser.

The **normative semantic AST** represents each contiguous quote region as a
flat, non-empty sequence of `QuoteBlock` records carrying absolute levels:

```text
QuoteRegion [
  QuoteBlock { level: 1, block: Paragraph }
  QuoteBlock { level: 2, block: Paragraph }
  QuoteBlock { level: 3, block: Paragraph }
  QuoteBlock { level: 1, block: Paragraph }
]
```

The renderer derives the nested HTML tree from this.

A `QuoteRegion` covers a contiguous sequence of quote lines. It has no
syntactic closer.

### 3.15 Parser model

The syntax is parsable with a linear line-by-line state machine.

#### 3.15.1 Recognition

For the 0.6.0 target, see §1.3. Step 1 revises this section.

At document level a quote begins at a valid prefix of depth 1.

For each following line the parser determines:

1. outer base indentation,
2. quote prefix depth,
3. remaining content after removal of the prefix.

A line without a valid quote prefix ends the current `QuoteRegion` before
that line; a non-blank one is reported as in 3.7.

#### 3.15.2 Prefix normalisation

In normal parser mode, unambiguous Markdown variants are accepted:

```text
>> Text
>>> Text
>Text
```

They are canonically serialised as:

```text
> > Text
> > > Text
> Text
```

The tolerated form must not create ambiguity with outer list indentation or
other block introducers. In strict mode only canonical prefixes are
permitted.

#### 3.15.3 Line handover

For the 0.6.0 target, see §1.3. Step 1 revises this section.

After removal of the quote prefix, each cleaned line together with its
absolute depth is handed to an ordinary block parser.

Multi-line block elements are not consumed as a special case by the quote
parser. Instead every physical source line must first pass through the quote
layer.

#### 3.15.4 Level validation

For the 0.6.0 target, see §1.3. Step 1 revises this section.

For each new non-empty quote line:

```text
nextDepth <= previousDepth + 1
```

The first non-empty line of a `QuoteRegion` must have depth 1.

Empty quote lines may state a depth at most equal to the currently open
depth. They may not open a new deeper level.

### 3.16 Error cases

For the 0.6.0 target, see §1.3. Step 1 revises this section.

| No. | Description | Example |
| --- | --- | --- |
| 3.1 | Quote begins at depth greater than 1 | `> > Level 2.` |
| 3.2 | Upward level jump greater than 1 | `> L1.\n> > > L3.` |
| 3.3 | Missing space in canonical form (strict mode) | `>Text` |
| 3.4 | Compact prefix in strict mode | `>> Text` |
| 3.5 | *(not an error — an unmarked line ends the quote, and normal mode reports it as a warning, 3.7)* | `> Line.\nContinuation.` |
| 3.6 | Deeper empty quote line opens a new level | `> Text\n> >` |
| 3.7 | Container within a quote | `> ::: Warning` or `> Exkurs` followed by `> ___` |
| 3.8 | Quote prefix missing on a line of a code fence | ```` > ```js\ncode\n> ``` ```` |
| 3.9 | Tab within the canonical prefix | `>\tText` |

A line without a quote prefix is not itself a quote syntax error; it ends
the `QuoteRegion`, with the warning of 3.7 when it is not blank. An error
arises only if an already-begun multi-line block element becomes incomplete
as a result, e.g. a code fence without a prefixed closer.

### 3.17 Attribution line

For the 0.6.0 target, see the exception table in §1.2. Step 1 revises this section.

A `QuoteRegion` may be followed immediately by exactly one attribution line
— a structured source credit:

```text
> Kill two birds with one stone.
-- proverb
```

The attribution is recognised as a context-dependent postfix, structurally
following the same base pattern as the caption for block media (4.5) — a
reserved marker that requires an immediately preceding, exactly-once
structure. Unlike the caption (a hard break `\` + a full
emphasis line, no marker string of its own), the attribution remains its own
literal line marker `-- ` (two ASCII hyphens, one space) — both mechanisms
stay unambiguously distinguishable through their different carrier syntax:

1. The previous logical line must be the last line of a `QuoteRegion`.
2. If the `QuoteRegion` itself is a structured block of a list item (3.12),
  the attribution line must carry the same list indentation as the
  `QuoteRegion` — it thereby stays associated with the same list item
  rather than ending it (see example below).
3. There must be no blank line between the `QuoteRegion` and the attribution
  line.
4. The attribution line itself carries **no** quote prefix (`>`) — that
  structurally distinguishes it from the quote content and is exactly what
  ends the `QuoteRegion` at that point (3.4).
5. The attribution line begins, after any list indentation per rule 2,
  exactly with `-- ` (two ASCII hyphens, one space).
6. Exactly one attribution line is permitted.
7. Without an immediately preceding `QuoteRegion`, `-- Text` is treated as
  ordinary paragraph content — analogous to rule 6 for captions.

Attribution content is parsed inline content, as with `Paragraph`/`Heading`
— non-empty, single-line, without `HardBreak`/`SoftBreak` (analogous to
`TableCell`, chapter 12). Authors can thereby italicise a work title or link
to a source:

```text
> A quote.
-- *Goethe*, from [Faust](https://example.org/faust)
```

The attribution is part of the same `QuoteRegion` — not its own block node,
no ID of its own — and is serialised canonically without a blank line
directly after the last quote line. This follows from the node model rather
than being an exception to sibling-block separation: the
attribution is not a sibling block, it is part of the same node.

**Interaction with list items (3.12):** an attribution line within a list
item is permitted, provided it carries the same list indentation as the
associated `QuoteRegion` (rule 2) — it then stays part of the same list
item, exactly like other structured blocks after a quote (9.8):

```text
- Item

  > Quote.
  -- Author
```

Without this indentation the list ends there as usual, and `-- Author`
becomes ordinary text outside the list (rule 7).

### 3.18 Canonical formatting

For the 0.6.0 target, see §1.3. Step 1 revises this section.

- Every belonging source line carries the full quote prefix.
- Each level is serialised as `> `.
- There is therefore exactly one ASCII space between levels.
- Empty quote lines are written as `>`, `> >`, `> > >` without a trailing
  space.
- No lazy continuation.
- No tabs in the prefix or in structural indentation.
- No proprietary closing line.
- No upward level jumps by more than one.
- The first block begins at depth 1.
- Multi-line block elements carry the full quote prefix on every physical
  line.

### 3.19 Full example

````text
> Quote level 1
> and continuation.
>
> > Level 2.
> >
> > - First list item
> > - Second list item
> >   - Sub-item
> >
> > > Level 3
> > > and continuation.
> > >
> > > ```javascript
> > > console.log("Quote at level 3");
> > > ```
> >
> > Level 2 again.
>
> Level 1 again.
````

### 3.20 Conversion to CommonMark/GFM

The canonical Markanto quote syntax is already largely CommonMark-compatible.

```text
> First level
> and continuation.
>
> > Second level.
>
> First level again.
```

On export no structural changes are generally required. Markanto-specific
contained block elements are converted per their respective export rules.

Since Markanto produces no lazy continuation and every source line is fully
prefixed, the export is deterministic.

### 3.21 Import from CommonMark/GFM

For the 0.6.0 target, see §1.3. Step 1 revises this section.

On import, CommonMark/GFM is first converted into an AST with a
standards-conforming parser.

The nested block-quote tree is then serialised into canonical Markanto lines:

- every physical line gets the full prefix for its depth,
- `>>` is serialised as `> >`,
- lazy continuation lines are explicitly prefixed,
- empty quote lines are emitted with their full depth,
- a block that cannot stand in a quote follows 16.3,
- list/quote recursion is preserved subject only to the ordinary structural grammar;

A direct Markanto parse attempt reconstructs no CommonMark lazy
continuation. That normalisation is the job of the explicit CommonMark
import path.

### 3.22 Open extension points

For the 0.6.0 target, see the exception table in §1.2. Step 1 revises this section.

Not part of this version — no parsed syntax of its own, no AST field, no
validation:

- attributes on individual quote levels.

Source credits / quote captions are fully specified as the attribution line (3.17, `QuoteRegion.attribution`,
including parser, validator, and formatter). Epigraphs and pull quotes also
need no dedicated syntax and are already expressible through existing
mechanisms (lined or fenced container as deliberately manual
duplication, see 2.7).

**Part of this version:**

- IDs for the entire contiguous `QuoteRegion` via `{#id}` on the immediately
  following line,
- contained leaf blocks receive no IDs of their own within a `QuoteRegion`.

Since the `QuoteRegion` has no closer, its ID follows immediately after its
last quote line (or after the attribution line, if present) with no blank
line. Order when both are present: attribution line first (content), block-ID
suffix after (metadata) — analogous to the existing "content before
metadata" rule for other multi-line blocks:

```text
> Quote.
-- Author
{#quote-01}
```

Without an attribution line it remains as before:

```text
> Quote.
{#quote-01}
```

## 4. Resources and the `<m>` wrapper

### 4.1 Principle

Native Markdown continues to identify links and images:

```text
[Link](target)
![Alt](image.jpg)
```

Markanto uses `<m>` only when additional semantics or metadata are required,
or when the resource kind is not expressible by native Markdown alone.

The optional resource discriminator is a dedicated grammar slot, not an
attribute:

```ebnf
mOpen = "<m", [ S, mKind ], { S, attribute }, ">" ;
mKind = "video" | "audio" | "embed" | "download" ;
S     = " " ;
```

All four kinds are lowercase-only in normal and strict mode. If present,
`mKind` must be the first token after `<m>`; it may not occur among
attributes.

### 4.2 Generic metadata span

A kindless `<m>` around ordinary inline content is an inline metadata span
and requires at least one attribute:

```text
<m lang=de>Text</m>
<m data-role=term>Text</m>
```

`<m>Text</m>` is invalid because it adds no semantics.

The `<m` opener through its closing `>` and every attribute are confined to
one physical line. In multiline-capable block content, the ordinary inline
content between that opener and the exact `</m>` closer may contain
`SoftBreak`; it may not cross a `HardBreak`, blank line, or block boundary.

### 4.3 Images

For the 0.6.0 target, see §1.3. Step 1 revises this section.

The Markdown image marker remains the resource discriminator:

```text
![Alt](image.jpg)
```

A kindless `<m>` may attach image metadata:

```text
<m group=trip lang=de>![Alt](image.jpg)</m>
```

The image may be inline or block according to its structural position.
Explicit `mKind` plus an image is a type conflict and is invalid:

```text
<m video>![Alt](image.jpg)</m>
```

### 4.4 Typed resources

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Video, audio, embed, and download use one Markdown link as their primary
content:

```text
<m video>[Video](film.mp4)</m>
<m audio>[Audio](sound.mp3)</m>
<m embed>[Demo](https://example.org)</m>
<m download>[Whitepaper](paper.pdf)</m>
```

Rules:

- `video`, `audio`, and `embed` are block-only.
- `download` may be inline or block according to structural position.
- Each typed wrapper contains exactly one Markdown link as its primary
  resource.
- Free ordinary text is invalid inside a typed resource except for the
  defined block caption.
- The parser does not reinterpret mismatched content heuristically.
- An inline/block-capable resource is a **block resource** exactly when, after
  removal of outer structural prefixes, its primary resource occupies the
  complete logical line apart from its optional `<m>` wrapper and an optional
  immediately following caption as defined in 4.5. Otherwise it is inline.
- Consequently a valid `Paragraph` never consists solely of a single
  `InlineImage`, or a single `Link` with `download: true`, or the kindless /
  typed `<m>` wrapper form of either: that state is representable in neither
  normal-mode parsing (it would be recognised as the block node) nor a valid
  semantic AST. The block node (`ImageBlock` / `DownloadBlock`) is used instead.
- An embed target must satisfy the security requirements of the renderer or
  host application; Core resource typing itself does not infer kinds from
  file extensions.

### 4.5 Captions

Captions exist only for block resources. The canonical carrier is an
explicit Markdown hard break (`\`) after the primary resource, followed by
one complete emphasis line:

```text
![Alt](image.jpg)\
*Caption*
```

A bare block image therefore does not require `<m>` merely to carry a
caption. With metadata:

```text
<m group=trip>![Alt](image.jpg)\
*Caption*</m>
```

Typed block resource:

```text
<m video>[Talk](talk.mp4)\
*Recorded at the **2026** conference*</m>
```

The caption is one inline sequence. The outer `*...*` delimiters are the
**caption carrier** and are not represented as an `Em` node. Their enclosed
content is parsed with the ordinary inline grammar, so nested emphasis, strong
emphasis, code, and links remain available. Soft breaks, hard breaks, and block
elements inside the caption are not permitted. Inline resources have no
caption.

The hard break is mandatory; a merely adjacent emphasis line is not treated
as a caption.

### 4.6 Resource attribute matrix

Core attributes are intentionally small:

| Context | Core attributes | Extensions |
| --- | --- | --- |
| generic kindless `<m>` | `lang` | `data-*` |
| image in kindless `<m>` | `group`, `lang` | `data-*` |
| `video` / `audio` / `embed` | `group`, `lang`, `preview` | `data-*` |
| `download` | `lang` | `data-*` |

Unknown bare attributes are errors. Private or experimental metadata must use
`data-*`, preserving the bare namespace for future Markanto Core additions.

Presentation-oriented names including `style`, `class`, `width`, `height`,
`size`, `profile`, `autoplay`, `srcset`, and `sizes` are not Core attributes.
If an application needs private metadata with such meaning it may use a
`data-*` name, subject to its own profile.

`lang` annotates the natural language of the wrapped content or resource. Its
value must be a **well-formed BCP 47 language tag**. Core validation is
syntactic and does not depend on the current contents of the IANA Language
Subtag Registry; registry-aware tooling may issue non-Core warnings. Before
semantic AST storage and comparison, the complete tag is ASCII-lowercased
(`de-DE` → `de-de`, `zh-Hant-TW` → `zh-hant-tw`). Canonical serialization uses
that lowercase spelling. The annotation does not change parsing semantics.

`group` is an opaque document-local group identifier for logically related
resources. Its value is normalised to Unicode NFC before AST storage and
comparison. Equal NFC-normalised values denote membership in the same group;
Core assigns no ordering, layout, or presentation semantics to the group.

`preview` denotes a resource target / URI string, not free descriptive text.
Its value uses the same destination semantics and validation as a Markdown
link/image destination.

### 4.7 Attribute grammar

```ebnf
attribute   = key, "=", value ;
key         = coreKey | dataKey ;
coreKey     = "group" | "lang" | "preview" ;
dataKey     = "data-", name ;
name        = nameStart, { nameChar } ;
nameStart   = ASCII_LOWER ;
nameChar    = ASCII_LOWER | DIGIT | "_" | "-" ;
value       = bareValue | quotedValue ;
bareValue   = bareChar, { bareChar } ;
quotedValue = '"', { quotedChar | escape }, '"' ;
escape      = '\\"' | '\\\\' ;
bareChar    = ? any Unicode scalar except whitespace, '"', "'", '\\', '<', '>' ? ;
quotedChar  = ? any Unicode scalar except '"', '\\', CR, LF ? ;
```

A bare value is non-empty and may contain any character except Unicode
whitespace, `"`, `'`, `\`, `<`, or `>`. Quoted values may not span physical
lines. Complex values use double quotes:

```text
lang=en
group=trip-2026
preview=poster.jpg
data-ref=RFC:9110
data-url=https://example.org/x
data-label="My custom value"
preview="images/poster large.jpg"
```

Single-quoted values are not supported. Inside a double-quoted value only
`\"` and `\\` are escapes. HTML entities are not an attribute escape
mechanism.

An empty string is written explicitly as `key=""`; `key=` is invalid.
Duplicate attribute keys are always an error, even if their values are
identical. `data-*` names are lowercase-only in both normal and strict mode;
case variants are not tolerated aliases. The `data-*` namespace carries
application annotations only and must never be necessary to reconstruct Core
semantics.

Canonical opener order is:

1. `mKind`, if present;
2. bare Core attributes sorted by ascending ASCII byte order of the key;
3. `data-*` attributes sorted by ascending ASCII byte order of the full key.

Because all attribute keys are ASCII, this ordering is equivalent to ascending
Unicode scalar-value order and is independent of locale/collation settings.

Normal mode accepts any order among valid unique attributes; the formatter
normalises it. Strict mode accepts only canonical order. The formatter removes
unnecessary quotes and adds quotes exactly where the bare-value grammar
requires them.

### 4.8 CommonMark/GFM degradation

MIB wrappers are chosen so their contents remain visible in generic Markdown
processors that preserve or ignore unknown inline tags. A Markanto parser
must nevertheless treat them as Markanto syntax, not raw HTML. Degradation is
not semantic equivalence: notably `<i>`/`<b>` may degrade with HTML-style
semantics while Markanto maps them to `Em`/`Strong` and an HTML renderer
emits semantic `<em>`/`<strong>`.

## 5. Block IDs — suffix syntax

### 5.1 Block suffix `{#identifier}`

For the 0.6.0 target, see the exception table in §1.2. Step 1 revises this section.

Block IDs are assigned as a suffix immediately after the block — with no
blank line in between. There are no block prefixes.

**Single-line blocks — heading and HR** — ID on the same line (canonical):

```text
## Introduction {#introduction}

--- {#divider-01}
```

**All other blocks** — ID on the immediately following line (canonical):

```text
A short paragraph.
{#abc1234}
```

**Multi-line blocks** — ID on its own immediately following line after the
block ends (canonical):

````text
A paragraph that runs across
several lines.
{#def5678}

```javascript
const x = 1;
```
{#code-01}

::: warning
Content.
:::
{#note-01}

Exkurs All about language
___

Content.

___
{#aside-01}

> Quote.
{#quote-01}
````

**Canonical rule per block class:**

- Heading, HR → suffix on the same line: `## Title {#id}`, `--- {#id}`
- All other blocks (paragraph, code fence, lined container, fenced
  container, resource block, quote region, list, table, footnote
  definition) → suffix on its own immediately following line
- `{#identifier}` after a blank line → syntax error

**Placement / addressability rule:** ID eligibility belongs to the nearest
structural ownership boundary. ID-capable blocks that are direct children of the
document or direct ordinary children of a lined/fenced container may carry their
own IDs; a direct fenced child of a lined container may likewise carry its own
container ID. Once content is inside a list item, a `QuoteRegion`, or a Grid cell,
contained blocks do **not** carry independent IDs, including nested lists, quotes,
tables, paragraphs, code blocks, or resources at deeper positions. The owning
list/quote/container remains the addressable structural unit. Table cells are
inline-only and never carry block IDs. `CommentBlock` and `Grid` have no block-ID
field of their own.

This rule is semantic, not merely formatter style: an AST that stores an ID on a
block in a non-addressable contained position is invalid.

### 5.1.1 Canonical block-ID syntax

For the 0.6.0 target, see the exception table in §1.2. Step 1 revises this section.

The canonical block-ID syntax is:

```text
{#identifier}
```

It defines exclusively the ID of the immediately preceding block. Block
suffixes are restricted to exactly this one ID.

The previously tolerated explicit long form `{id: identifier}` is **not
supported** — not even in normal mode. Only
`{#identifier}` exists. It is not migrated to `{id=identifier}`; the long
form is removed with no replacement, since it offered no additional
semantics over the already compact, unambiguous `{#id}` form.

Further keys or combinations are not permitted in block suffixes:

```text
{#conclusion data-status=draft}  → syntax error
{lang=en}                        → syntax error
{id: conclusion}                 → syntax error (removed long form)
```

Block identity and general inline/resource attributes thus stay clearly
separate.

### 5.2 Identifier format

```regex
`{#identifier}` — identifier: `[A-Za-z0-9_-]+`
```

- Alphanumeric, `-` and `_` permitted
- No spaces
- Case-sensitive
- Manual IDs: meaningful identifiers (`introduction`, `conclusion`)

### 5.3 Block ID and shortlink — shortlink removed

For the 0.6.0 target, see the exception table in §1.2. Step 1 revises this section.

The shortlink `[/identifier]` is **not supported**.
Instead of

```md
[/conclusion]
```

a direct Markdown fragment link is used:

```md
[Conclusion](#conclusion)
```

Rationale: Markdown and URI fragment syntax already express this semantics
fully; the shortlink was only an abbreviation, produced additional scanner,
escape, and disambiguation logic, and degraded poorly in foreign Markdown
renderers (visible square brackets instead of a link). All parser, formatter,
scanner, escape, AST, and test specifics for `[/...]` are removed.

Definition and reference thus remain unambiguous through different syntax:

- `{#identifier}` immediately after an ID-capable block → **durable block ID / anchor definition**
- `{#identifier}` at the end of a heading or HR line → **durable block ID / anchor definition**
- `[Text](#identifier)` → **direct reference to that document anchor**

For a fragment destination of the exact form `#identifier`, `identifier` uses
the same `[A-Za-z0-9_-]+` grammar as block IDs. The destination is stored
literally as `Link.href`. When a block with that explicit ID exists in the
same document, the fragment denotes that block. A missing target does not make
the Markdown link syntactically invalid; validation tooling may report an
unresolved internal anchor as a warning.

This Core anchor mechanism is distinct from symbolic `$identifier` destinations
(10.5): `#identifier` is an ordinary concrete URI fragment whose target is an
explicit document ID, whereas `$identifier` is an opaque symbol whose resolution
is application/tooling policy.

**Identifier regex for block IDs:** `^\{#[A-Za-z0-9_-]+\}$` — no spaces, no
additional content.

### 5.4 Shared attribute grammar

For the 0.6.0 target, see §1.2. Step 1 revises this section.

The normative `<m>` attribute grammar, namespace policy, value quoting,
duplicate handling, and canonical ordering are defined in 4.6–4.7. Block-ID
syntax does not reuse `<m>` attributes; `{#identifier}` remains its own
compact suffix grammar.

## 6. Block IDs — format

### 6.1 Core semantics

For the 0.6.0 target, see the exception table in §1.2. Step 1 revises this section.

Explicit block IDs are durable document semantics. Their syntax, uniqueness,
preservation, and attachment to supported block nodes are part of Markanto
Core.

The canonical explicit suffix remains:

```text
{#identifier}
```

where the surrounding block grammar defines the permitted attachment point.
An ID must be unique within the document.

### 6.2 Generation and adoption

Markanto Core does **not** prescribe a random-ID algorithm, epoch, timestamp
layout, bit width, or command-line workflow. Reference tooling may generate
or adopt IDs, but generated IDs are ordinary explicit block IDs once written
into the document.

A conforming formatter preserves explicit IDs. A conforming parser does not
generate IDs as a side effect of parsing.

### 6.3 Heading anchors

Automatic heading slugs are renderer/tooling behaviour, not Core semantics.
When a durable anchor must travel with the document, use an explicit block ID
such as:

```text
## Introduction {#introduction}
```

## 7. Parser and canonicalisation

### 7.1 Line breaks

Markanto has one Markdown-compatible semantic line-break model. A normal
physical line break inside a paragraph is a soft break. An explicit trailing
backslash produces `HardBreak`. Two or more trailing ASCII spaces are
accepted as a hard break in normal mode and normalised to the trailing
backslash form.

There is no semantic `lineBreaks` / `line-breaks` parser option. Applications
may offer editing or import transformations, but identical Markanto source
must parse to identical line-break semantics.

### 7.2 Accepted syntax vs. canonical serialisation

For the 0.6.0 target, see chapter 1. Step 1 revises this section.

Normal mode accepts only explicitly documented tolerant forms. Strict mode
accepts exactly canonical Markanto. Formatting an accepted document produces
canonical source.

The following laws apply:

1. **Semantic round-trip:** parsing formatted AST output reproduces the same
  semantic AST.
2. **Formatter idempotence:** formatting canonical output again is byte-stable.
3. **Normal-form convergence:** all tolerated surfaces for the same AST
  converge on the same canonical surface, except semantic surface choices
  represented in the AST such as container `form`.
4. **Recognisability:** canonical output is valid strict input.

### 7.3 Parser phases and logical lines

For the 0.6.0 target, see chapter 1. Step 1 revises this section.

Normative order:

1. read the physical line;
2. determine current container, list, and quote context;
3. remove structural indentation and quote prefixes belonging to that context;
4. expose a logical line while preserving source positions;
5. recognise the leaf/block construct;
6. parse inline content where applicable;
7. validate semantics separately from canonicity.

This ordering defines the **logical content baseline** used by container
fence recognition. Fenced-container Grid recognition uses the explicit deferred
commitment rule of 2.7.7: the outer fenced body may be structurally classified
before its ordinary block/cell slices are deeply parsed. That one deferred
classification is part of fenced-container recognition and is not permission for
general parser rewind/backtracking.

#### 7.3.1 Precedence

For the 0.6.0 target, see chapter 1. Step 1 revises this section.

Each row of this index names the competing readings in a collision, the
sections that decide it and examples, without adding a rule of its own.

| Scope or phase | Competing readings | Deciding sections | Examples |
| --- | --- | --- | --- |
| Logical lines | Enclosed block or a different quote level, lost prefix, list sibling or dedent | 7.3, 3.9, 3.10.1, 3.10.4, 9.4, 9.6, 9.8, 12.3.1 | `quotes.heading-inside`, `tables.context.list-table`, `table.owner.quote-level`, `table.owner.list-dedent` |
| Block dispatch | Lined closer and typed lined opener | 15.1, 2.7.1 | `container.lined.body-last-line-adjacent-to-closer` |
| Postfix | Attribution, caption or block ID and an ordinary block | 15.1, 3.17, 4.5, 5.1 | `quotes.lazy.attribution-no-warning` |
| Paragraph continuation | Setext underline, thematic break and paragraph text | 2.1 | `block.setext.dash-long-indented-invalid` |
| Block dispatch | Thematic break and list item | 2.2, 15.1 | `block.setext.spaced-dashes-are-break` |
| Lined header | Typed header and ATX heading | 2.7.1 | `containers.lined.typed-header-collision-heading` |
| Lined header | Pipe in TYPE or TITLE over a lined fence | 2.7.1, 2.7.4, 2.7.5, 12.3.1 | `containers.lined.typed-header-collision-table`, `table.confirmation.lined-title` |
| Table header | Heading, quote, list or document footnote before confirmation, resource or paragraph after it | 3, 4.3, 4.4, 9, 11.2, 11.3, 12.3.1, 15.1 | `table.confirmation.heading`, `table.owner.lost-prefix`, `table.confirmation.list-before-alignment`, `table.confirmation.footnote`, `table.confirmation.resource` |
| Table separator | Alignment marker or list opener on line two | 9.3, 12.3.1 | `table.confirmation.list-like-separator` |
| Open table | Data row with a malformed marker or interruption by a block opener or ID | 2.5, 5.1, 12.3.1, 15.1 | `table.body.malformed-markers`, `table.body.heading`, `table.body.resource`, `table.with-id` |
| Fenced body | Grid separator or closer and a line owned by a literal or a list item, or inline content that seems to run across it | 2.7.7, 2.4, 2.4.1, 14.3, 3.9, 9.6, 10.9, 15.1 | `containers.fenced.grid-marker-in-code-literal`, `container.fenced.grid-marker-in-list`, `grid.owner.hidden-then-exposed`, `grid.owner.span-cut`, `grid.owner.span-cut-by-closer`, `grid.owner.span-one-line`, `grid.owner.label-cut` |
| Grid boundary | Separator and container closer, definition list, Setext underline, inline markup, paragraph text, quote attribution or lazy-quote warning, and a table ending in a cell | 2.7.7, 2.1, 2.7.3, 3.7, 3.17, 9.18, 10.2, 10.11, 12.3.1, 15.1 | `container.fenced.grid.header-1x1`, `grid.boundary.definition-list`, `grid.boundary.inline-delimiters`, `block.setext.two-dashes-stay-paragraph`, `grid.boundary.attribution-shaped`, `grid.boundary.attribution`, `quotes.lazy.grid-marker-no-warning`, `table.owner.grid-cell` |
| Grid cell | No trigger, continuation, anchor text or table cell text, the owner above or to the left, a fresh owner per region, and a block ID before commitment | 2.7.7, 2.7.8, 5.1, 10.8, 12.3.2, 12.5 | `containers.fenced.grid-caret-only-no-trigger`, `grid.slot.blank-before-marker`, `grid.slot.marker-with-content`, `grid.slot.escaped-marker`, `grid.cell.table`, `grid.span.combined-left`, `container.fenced.grid.header-rowspan-crosses-boundary-invalid`, `grid.commitment.id-committed` |
| Block and paragraph | Standalone resource and inline resource | 4.3, 4.4, 15.1 | `inline.tag-like.image-block-alt`, `inline.tag-like.image-paragraph-once` |
| Block and inline | Tilde fence, deletion and subscript | 2.4, 10.11, 15.1 | `inline.deletion-sub.line-start-is-fence` |
| Container fence | Underscore fence and escaped text | 2.7.3, 10.8 | `containers.lined.escaped-first-underscore-literal` |
| Inline delimiters | Escaped star and emphasis opener | 10.8 | `inline.escape.star-before-emphasis` |
| Row tokenisation | Pipe parity, entity and independent cell scopes | 10.5.1, 10.8, 10.8.1, 12.3.2 | `table.delimiter.paired-backslashes`, `table.cell.entities`, `table.delimiter.before-label-pairing` |
| Cell end | Cut committed token, literal delimiter or script, bracketed or bare URL | 4.7, 10.5.1, 10.9, 10.10, 10.11, 12.3.2, 13.2, 13.2a, 14.2 | `table.delimiter.cut-destination`, `table.span-shaped-markers-literal`, `tables.delimiter.raw-pipe-in-sup-splits`, `table.delimiter.cut-url-angle` |
| Writing | Paragraph over a separator, apparent link close across cells | 10.5.1, 10.8, 12.3.2, 12.4 | `table.paragraph.separator-after-paired-backslashes`, `table.escape.independent-cell-close` |
| Wrapper content | Bracket in a wrapper and surrounding label | 10.5.1 | `inline.label.bracket-in-strong-wrapper` |
| Inline opening | Strong and emphasis openers | 10.4 | `inline.strong-em.stack-aware` |
| Inline closing | Subscript and deletion closers | 10.4, 10.11 | `inline.deletion-sub.stack-aware` |
| Inline nesting | Outer closer and unmatched inner delimiter | 10.4, 10.12 | `inline.em.overlapping-invalid` |
| Label or alt | Inner and outer opening brackets | 10.5.1 | `inline.link.linked-image` |
| Link destination | Malformed destination and literal bracket text | 10.5.1 | `inline.link.committed-space` |
| Label or alt | Label brackets and structured tokens | 10.5.1 | `inline.link.label-bracket-escaped` |
| Label or alt | Footnote reference and direct label | 10.5.1, 11.4 | `inline.label.note-shaped-link` |
| Label or alt | Script content and label brackets | 10.5.1, 10.11 | `inline.label.script-escaped-close` |
| Bare URL | URL endpoint, punctuation and label brackets | 10.5.1, 13.2a | `inline.label.url-before-punctuation` |
| Delimiter scope | Emphasis span and link label | 10.5, 10.10 | `inline.label.emphasis-across-close` |
| Entity decoding | Decoded brackets and source brackets | 10.8.1, 10.5.1 | `inline.label.decoded-bracket-pair` |

```markanto-example
quotes.heading-inside
> # Heading
.
canonical
```

```markanto-example
container.lined.body-last-line-adjacent-to-closer
note
___

First line
second line
third line
___
.
canonical
```

```markanto-example
quotes.lazy.attribution-no-warning
> Quote.
-- Author
.
canonical
```

The underline in the next example has three spaces on each side of its four
hyphens.

```markanto-example
block.setext.dash-long-indented-invalid
Para.
⟨20 20 20 2D 2D 2D 2D 20 20 20 0A⟩
.
syntax error
```

```markanto-example
block.setext.spaced-dashes-are-break
Para.
- - -
.
normal mode only, written:
Para.

---
```

```markanto-example
containers.lined.typed-header-collision-heading
# Header
___

Content
___
.
normal mode only, written:
# Header

___

Content
___
```

```markanto-example
inline.tag-like.image-block-alt
![<br>](u)
.
canonical with advisory warning
```

```markanto-example
inline.tag-like.image-paragraph-once
![<br>](u) tail
.
canonical with advisory warning
```

```markanto-example
inline.deletion-sub.line-start-is-fence
~~~x~~~
.
syntax error
```

```markanto-example
containers.lined.escaped-first-underscore-literal
\___

Content
___
.
syntax error
```

```markanto-example
inline.escape.star-before-emphasis
One \**two*
.
canonical
```

```markanto-example
inline.label.bracket-in-strong-wrapper
[<b>left ] right</b>](page)
.
normal mode only, written:
[**left \] right**](page)
```

```markanto-example
inline.strong-em.stack-aware
***x***
.
canonical
```

```markanto-example
inline.deletion-sub.stack-aware
p ~~~q~~~ r
.
canonical
```

```markanto-example
inline.em.overlapping-invalid
**a *b** c*
.
syntax error
```

```markanto-example
inline.link.linked-image
[![alt](img.png)](https://example.org)
.
canonical
```

```markanto-example
inline.link.committed-space
[pair](left right)
.
syntax error
```

```markanto-example
inline.link.label-bracket-escaped
[a\]b](y)
.
canonical
```

```markanto-example
inline.label.note-shaped-link
[^part](notes)
.
canonical
```

```markanto-example
inline.label.script-escaped-close
[cm^x\]y^](unit)
.
canonical
```

```markanto-example
inline.label.url-before-punctuation
[https://example.org/end.,]
.
normal mode only, written:
[<https://example.org/end>.,]
```

```markanto-example
inline.label.emphasis-across-close
[*open](page)*
.
normal mode only, written:
[\*open](page)*
```

```markanto-example
inline.label.decoded-bracket-pair
[&#91;name&#93;](page)
.
normal mode only, written:
[[name]](page)
```

### 7.4 File format and whitespace

For the 0.6.0 target, see chapter 1. Step 1 revises this section.

- A Markanto document is encoded in UTF-8. Ill-formed UTF-8, including a
  byte sequence encoding a surrogate, is invalid in both modes
  (`syntax`/`error`).
- UTF-8 without BOM is canonical. Normal mode accepts one initial UTF-8 BOM
  and removes it before parsing; strict mode rejects a BOM as
  `noncanonical`/`error` for otherwise valid input. If the first block after
  definition extraction is a lined container, its TYPE is read after that
  initial BOM removal. A U+FEFF still at the start of the TYPE is the
  document-boundary error of 2.7.1.
- LF is canonical. Normal mode normalises CRLF to LF before syntax parsing;
  strict mode rejects CRLF as `noncanonical`/`error`. A lone CR is invalid in
  both modes.
- Tabs are not permitted as structural indentation. Tabs may occur as literal
  running-text characters where the inline grammar permits them. A tab in the
  leading whitespace of an ordinary paragraph's first line, after valid outer
  prefixes are removed, is dropped with the indentation advisory of 1.2, as
  four or more spaces are: CommonMark reads either as indented code. The
  structural errors come first — `\t- item` stays error 9.5, not a
  paragraph — and a continuation line or literal content gets no advisory.
- Canonical output ends in exactly one LF — with no exception for the empty
  document, whose canonical surface is a single LF (`"\n"`). Normal mode accepts
  input that ends in no LF or in several consecutive trailing LFs and normalises
  the terminal newline to exactly one; strict mode rejects a missing or repeated
  terminal LF as `noncanonical`/`error`. Trailing blank lines before end of
  input are terminal-newline surface, not empty paragraphs, and carry no
  semantic AST node.
- Trailing structural whitespace is removed except where it would change
  semantics; canonical hard breaks use a trailing `\`, not trailing spaces.

```markanto-example
transport.utf8.encoded-surrogate
⟨ED A0 80 0A⟩
.
syntax error
```

### 7.5 Error recovery and resource limits

Syntax errors, semantic validation errors, non-canonicity, and implementation
resource exhaustion are distinct conditions. A parser may recover to report
multiple diagnostics, but recovery must not silently reinterpret invalid
Markanto as another valid semantic construct.

Implementations **must** impose safe resource limits. Concrete limits such as
maximum frame count, token length, node/work budget, matrix size, or document size
are implementation or reference-tool policy, not language validity rules. Reaching
such a limit is resource exhaustion, not proof that the source is syntactically or
semantically invalid.

Parser, semantic validator, canonical formatter, semantic equality, and other
source-controlled AST traversals must preserve this distinction. An operation that
stops solely because its declared budget is exhausted reports a `resource` result
(or an error diagnostic whose category is `resource`); it must not report `invalid`
on that basis. Round-trip/canonicalisation laws quantify over operations that
complete within their declared resource budgets. Implementations should use
explicit frames/stacks rather than relying on source-controlled call-stack depth.

### 7.6 Validator profiles

A validator may expose operational profiles such as normal vs. strict input,
but profiles may not change Core meaning. Strictness controls accepted
surface forms, not the semantic interpretation of an otherwise accepted
construct.

### 7.7 Normative semantic AST contract

For the 0.6.0 target, see chapter 1. Step 1 revises this section.

Markanto's canonicalisation laws refer to a **semantic AST**, not to a
particular parser's internal representation. The companion TypeScript schema `src/ast.ts` is the machine-readable reference
shape for that semantic model. The TypeScript structure is intentionally not
a substitute for semantic validation: a structurally constructible object is a
**valid semantic AST** only when it also satisfies every invariant in this
specification and `docs/INVARIANTS.md`.

Conformance distinguishes three layers:

1. **semantic AST** — normative document meaning; its nodes contain no source
  ranges/offsets;
2. **source annotations** — parser/tooling sidecar metadata, never semantic
  fields. A conforming parser reports the range of each block as section 7.9
  fixes its lines and columns, in a representation of its own; the ranges of
  inline nodes and the unit of offsets are implementation/API policy;
3. **recovery/tooling data** — diagnostics and `ErrorBlock`-like recovery
  records for invalid input, never nodes of the semantic AST of a valid
  document. A conforming parser reports where each `syntax` and each
  `semantic` error starts, as section 7.9 fixes it.

Implementations may use arbitrary internal parser stacks, temporary nodes, or
more convenient data structures. Before semantic comparison or canonical
formatting they must project valid input to the normative semantic AST. A
formatter MUST reject an invalid semantic AST rather than emit ambiguous or
unparseable Markanto, and MUST NOT trim, pad, or otherwise alter a semantic
value to make it serialisable. In particular, validity includes
context-sensitive and serialisability constraints such as: no soft/hard breaks
anywhere inside a single-line context; no nested `Link` inside link label
content; no `-->` in `CommentBlock.value`; non-empty single-line
`InlineMath.value` without the literal closing sequence `` `$ ``; `Sup.value`
without `^`; `Sub.value` without `~`; in a table cell, neither value with a `\`
directly before a `|`; context-correct resource attribute sets;
exact table row widths; normalised ordered-list `start`/`value` fields;
representable container TYPE/TITLE and Grid states; context-correct block-ID
placement; and non-empty container children.

**Inline edge whitespace.** The inline sequence of a `Paragraph`, a `Heading`,
or a `TableCell` MUST NOT begin or end with a `Text` node whose value carries
leading or trailing Unicode whitespace respectively, and no `Text` immediately
before a `SoftBreak` / `HardBreak` (in any context) ends with Unicode
whitespace, nor does a `Text` immediately after one begin with it. Normal-mode
parsing strips exactly this whitespace and there is no canonical surface that
would restore it, so a differently-shaped AST is not a valid semantic document.
Interior whitespace is unaffected — a whitespace-only `Text` between two
non-`Text` inline nodes on one logical line (`*a* *b*` → `Em, Text(" "), Em`)
is valid and canonical. A `FootnoteDefinition` and a `QuoteRegion` attribution
keep the whitespace that follows their `]: ` / `-- ` marker verbatim (§11.7,
§3.17): only their nested sequences and break-adjacent positions are
constrained, not the outer edge.

`CommentBlock` is part of that semantic AST even though renderers emit no
visible content for it. This is required so parsing and formatting do not lose
source comments.

### 7.8 Diagnostic taxonomy

For the 0.6.0 target, see chapter 1. Step 1 revises this section.

Conforming tooling should describe each diagnostic with two independent axes:
a stable **category** and a **severity**. Exact human-readable wording is
implementation-defined; machine-readable diagnostic codes should remain stable
within a tool's compatibility line.

| Category | Meaning |
| --- | --- |
| `syntax` | source cannot be recognised as valid Markanto syntax |
| `semantic` | recognised syntax violates an AST/context invariant |
| `resource` | implementation safety/resource limit reached; not proof of syntax invalidity |
| `noncanonical` | valid normal-mode Markanto that strict mode/canonical output rejects |
| `advisory` | valid Markanto with noteworthy non-Core/tooling information |

Severity is orthogonal:

| Severity | Meaning |
| --- | --- |
| `error` | the requested operation/profile cannot accept or complete the input |
| `warning` | the input remains acceptable for the requested operation/profile |

For example, non-canonical normal-mode input may be `noncanonical`/`warning`,
while the same surface checked as strict input may be `noncanonical`/`error`.
An unreferenced footnote or registry-aware language-tag advice is typically
`advisory`/`warning`. Resource exhaustion is `resource` and normally `error`,
but it is never evidence that the document is syntactically invalid.

Neither category nor severity becomes document semantics or is stored in the
semantic AST.

An input with several faults is rejected, and which of its faults a parser
reports is not specified.

**Warnings normal mode reports.** Besides syntax and semantic errors, a
conforming parser reports these tolerated surfaces, each `advisory`/`warning`,
at the place where it already reads the construct. None of them makes the
document invalid, and strict mode is unaffected by them: it rejects each
surface as noncanonical or accepts it as before.

| Surface | Section |
| --- | --- |
| an ordinary paragraph's first line indented four or more spaces, or with a tab in its leading whitespace | 1.2, 7.4 |
| a non-blank line without `>` directly after a quote region, in the sequence that owns the quote and not the boundary that ends that sequence | 3.7 |
| tag-like spelling in ordinary inline text | 10.4 |
| a paragraph that begins with a definition-like `[label]:` | 10.5 |
| a footnote definition that no reference uses | 11.3 |

**What a diagnostic says.** The wording stays implementation-defined, but a
diagnostic for a surface the author can repair names the construct as written
and the form to write instead, in the words of a Markdown writer rather than
of the grammar. In particular:

- a second opener of the same kind inside an open emphasis or strong emphasis
  (10.6, error 10.7) names the opener found and the escape that writes it as
  text by the leftmost-effective rule of 10.8: `\*` for `*`, `\*\*` for `**`,
  `\_` for `_`, `\__` for `__`; for a wrapper it says that `<i>` (or `<b>`) is
  open already and that `\<i>` writes the tag as text;
- a malformed destination after `](` (10.5.1, error 10.1) says what is wrong
  with it — a space, an unbalanced parenthesis, a malformed title — and, for a
  space, that `<…>` around the destination or `%20` writes it;
- a list marker at an indentation Markanto does not read (9.4, errors 9.3 and
  9.4) says how many spaces the line has and which indentations are read there:
  none for a new list, or two, the parent's content column, or four for a
  nested one;
- a character forbidden after normalisation of a container name (2.7.4)
  calls for a different name;
- a lined container name that would start the document with U+FEFF (2.7.1)
  explains its reading as a byte order mark and suggests placing a block
  before the container;
- a deletion beginning with a subscript at a paragraph line start (2.5)
  explains that the tildes would open a fence and suggests placing text
  before the deletion on that line;
- a backtick in a tilde fence's language or meta (2.4) names the field and
  tells the author to remove the backtick from it;
- Unicode whitespace in the fence language (2.4) names the code point, such
  as `U+00A0`, and says to separate language and meta with an ASCII space;
- meta after the language `math` (2.4) says that a math fence cannot have meta;
- for an unclosed backtick run (10.9, error 10.4), if a table delimiter
  cuts the span before its closing run, give the cell spelling `\|` for the
  pipe (12.3). Otherwise say that `` \` `` writes a literal backtick.

### 7.9 Source positions

For the 0.6.0 target, see chapter 1. Step 1 revises this section.

A conforming parser reports the range of every block and the start of every
`syntax` and every `semantic` error, as this section defines them. How its
API represents them is its own. They belong to the source annotations and
the diagnostics of 7.7: no position is a field of the semantic AST, and none
takes part in semantic equality or in canonical output.

**Coordinates.** A position is a line and a column in the coordinate space
of the input, and a range is a pair of positions. The conformance record of
each example in this section states the ranges or the error start that its
row describes (1.5).

| Term | Definition | Examples |
| --- | --- | --- |
| Coordinate space | The characters of the input (7.4) without one leading byte order mark (U+FEFF). The character after that mark has the first position. | `position.space.byte-order-mark` |
| Line | The input is a sequence of lines, counted from 1. LF, CRLF and a CR that no LF follows each end one line. The characters after the last of them are a line, also when there are none. | `position.line.terminators` |
| Column | The place of a character in its line, counted from 1 in Unicode scalar values. A tab is one column, whatever indentation it stands for, and so is a character outside the Basic Multilingual Plane. A line terminator stands in the column after the last character of the line it ends, and a CRLF stands there whole: in `a` before a CRLF the CR is at line 1, column 2, and no position lies between the CR and the LF. | `position.column.tab`, `position.column.supplementary`, `position.line.terminators` |
| Position | A line and a column. The end of the input is the position on its last line in the column one after the number of scalar values of that line: column 1 when that line is empty. | `position.block.end`, `position.document.blank-edges` |
| Range | A start position and an end position. The range holds the characters from its start up to its end, and not the character at its end. A range whose start is its end holds no character. | `position.column.supplementary`, `position.table.edges` |

```markanto-example
position.space.byte-order-mark
⟨EF BB BF⟩
Text.
.
normal mode only, written:
Text.
```

```markanto-example
position.line.terminators
⟨46 69 72 73 74 0D 0A⟩
⟨0D 0A⟩
Second
⟨54 68 69 72 64 0D 0A⟩
.
normal mode only, written:
First

Second
Third
```

```markanto-example
position.column.tab
→a→b
.
normal mode only with advisory warning, written:
a→b
```

```markanto-example
position.column.supplementary
A😀B
.
canonical
```

**What has a position.** Every block has a range: the document, each block
that stands in the document or in another block, each list item, each table
row and table cell, each Grid with its rows and cells, each `QuoteBlock`
record of a quote region (3.14) and each footnote definition. Every `syntax`
and every `semantic` error has a start position. This specification does not
fix the range of an inline node, the end of an error, the position of a
warning or of a `noncanonical` or `resource` error, or an offset in bytes or
code units. The API of a parser states those, with the unit of its offsets.

**Ranges of blocks.** A block's range holds what makes the block: its fences
and markers, the prefixes and separators on the lines inside it, and the
postfix lines that attach to it. It does not hold the spaces and tabs before
the block on its first line, the blank lines that separate the block from
its neighbours, nor the terminator of its last line.

**How the rules combine.** The rules “Block start” and “Block end” hold for
every block for which no other row says otherwise. The row of a kind of
block fixes the extent of such a block. A table cell lies on one line, and
the rule “Table cell” gives both of its ends on that line, in place of the
two general rules. A block-ID line that attaches to a block then extends the
extent that the block's own row fixes (rule “ID suffix”): a quote region
with an attribution line and an ID line ends with the ID line, and so does a
container or a code block that has one. The **source extent** of a Grid slot
(2.7.7) is the range of the cell that the slot anchors or, for a
continuation slot, the line of its `^` or `<` from that character to the
last character of the line. The slot of 2.7.7 holds every line between its
separators; its source extent leaves out the blank lines at its edges.

| Rule | Range | Examples |
| --- | --- | --- |
| Block start | A block starts at the first character of its first line that is neither a prefix of a block around it nor a space or tab before the block. The prefixes are the base indentation of each list item (9.8) and the quote prefix of each quote level (3.3) that holds the block. Spaces and tabs that indent a further line of the block are inside its range. | `position.block.start`, `position.column.tab` |
| Block end | A block ends after the last character of its last line, at the terminator of that line. Spaces and tabs at the end of that line are inside its range. The blank lines after it are outside. | `position.block.end` |
| Document | The document's range is the whole coordinate space, from line 1, column 1 to the end of the input, with the blank lines before its first block and after its last one. | `position.document.blank-edges`, `position.block.end` |
| Heading | The `#` run of a heading is inside its range, and so is a closing `#` run that normal mode reads (2.1). | `position.block.heading` |
| Literal block | A code block and a math block run from the opening fence to the last character of the line of the closing fence. A comment runs from its `<!--` to the last character of the line of its `-->`. | `position.block.fences` |
| Container | A container runs from its first line to its closing fence. Its first line is the header line of a typed lined container and the opening fence of any other. | `position.container.nested` |
| Quote region | A quote region runs from the `>` of its first line to the end of its last quote line or, when it has one, of its attribution line. Every quote prefix on its lines is inside it. | `position.quote.prefixes`, `position.quote.id-after-attribution` |
| Quote block | A `QuoteBlock` record has the range of its block. It starts where that block starts, after the quote prefix of its first line, and the prefixes of its further lines are inside it. | `position.quote.prefixes` |
| List | A list runs from the marker of its first item to the end of its last item. The blank lines between its items are inside the list and in no item. | `position.list.items` |
| List item | An item starts at its marker and ends with its last block. The blank lines between its blocks are inside it, and the blank lines after its last block are not. Its first paragraph starts at the first character after the marker, a task marker and the spaces that follow them. | `position.list.items` |
| Table | A table runs from the start of its header row to the end of its last body row, or of its delimiter row when it has no body row. The delimiter row is inside the table and in no row. | `position.table.cells`, `position.table.empty-body` |
| Table row | A header row or a body row holds its line of the table, from where a block starts on that line by the rule “Block start” to the last character of the line, with the outer pipes. | `position.table.cells` |
| Table cell | A cell holds what stands between the pipes that delimit it (12.3.2), with the whitespace around its content: it starts after the pipe before it and ends at the pipe that ends it. In a row without a leading outer pipe the first cell starts where the row starts, and in a row without a trailing outer pipe the last cell ends where the row ends. A cell with nothing between its pipes has the empty range at the pipe that ends it, and so has a first cell with nothing between the start of its row and that pipe. | `position.table.cells`, `position.table.edges` |
| Grid | A Grid runs from the start of its first row to the end of its last row. The `::` and `==` lines between its rows, and the blank lines beside those lines, are inside the Grid and in no row. The fences of its container are outside it, and so are the blank lines beside the fences. | `position.grid.spans`, `position.grid.blank-lines` |
| Grid row | A row runs from the start of the source extent of its first slot to the end of the source extent of its last slot. The `--` lines between its slots, and the blank lines beside those lines, are inside the row and in no cell. The source extent of a continuation slot is inside the row and in no cell. | `position.grid.spans` |
| Grid cell | A cell runs from the start of its first block to the end of its last block. The blank lines between its blocks are inside it. Blank lines between the cell and a separator or a fence are outside it. | `position.grid.spans`, `position.grid.blank-lines` |
| Footnote definition | A footnote definition holds its line from `[^` to the last character. | `position.footnote.definitions` |
| ID suffix | A block-ID line that attaches to a block or to a footnote definition (5.1) is inside the range of that block or definition, which ends with that line. | `position.block.id-suffix`, `position.container.nested`, `position.footnote.definitions`, `position.quote.id-after-attribution` |
| Attribution | The attribution line of a quote region (3.17) is inside the range of the region and in none of its `QuoteBlock` records. | `position.quote.prefixes` |
| Caption | The caption line of a block resource (4.5) is inside the range of the resource. | `position.block.caption` |

```markanto-example
position.block.start
  # Title
.
normal mode only, written:
# Title
```

```markanto-example
position.block.end
⟨41 20 20 0A⟩

⟨42⟩
.
normal mode only, written:
A

B
```

```markanto-example
position.document.blank-edges

A


.
normal mode only, written:
A
```

```markanto-example
position.block.heading
## Title ##
.
normal mode only, written:
## Title
```

````markanto-example
position.block.fences
```js
code
```

```math
x^2
```

<!--
note
-->
.
canonical
````

```markanto-example
position.container.nested
note Title
___

A

::: Box
x
:::
{#box}
___
.
canonical
```

```markanto-example
position.quote.prefixes
> One
> two
>
> Three
> > Deeper
-- Author
.
canonical
```

```markanto-example
position.quote.id-after-attribution
> Quote
-- Author
{#q1}
.
canonical
```

```markanto-example
position.list.items
- A

  B

- C
.
normal mode only, written:
- A

  B
- C
```

```markanto-example
position.table.cells
| A | B |
| --- | :---: |
| 1 |  |
.
canonical
```

```markanto-example
position.table.empty-body
| A |
| --- |
.
canonical
```

```markanto-example
position.table.edges
A | B
--- | ---
1 | 2
|| 3 |
.
normal mode only, written:
| A | B |
| --- | --- |
| 1 | 2 |
|  | 3 |
```

```markanto-example
position.grid.spans
:::
H
--
<
::
A
--
B
==
^
--
C
:::
.
canonical
```

```markanto-example
position.grid.blank-lines
:::

A

--

B

:::
.
normal mode only, written:
:::
A
--
B
:::
```

```markanto-example
position.footnote.definitions
Text.[^a] More.[^b]

[^a]: First.
[^b]: Second.
{#fn-b}
.
canonical
```

```markanto-example
position.block.id-suffix
Paragraph.
{#p1}
.
canonical
```

```markanto-example
position.block.caption
![Alt](image.png)\
*Caption.*
.
canonical
```

**Laws.** These hold in every accepted document:

- the document's range is the whole coordinate space;
- the range of a block lies inside the range of the block that holds it;
- the blocks that one block holds stand in source order and do not overlap.
  Footnote definitions are listed in the order of 11.7, so they only do not
  overlap one another or a block of the document.

A tree with ranges that a parser returns for a rejected input (7.5) keeps
these laws too, except that the record of an error only does not overlap the
blocks beside it: its place among them is not specified.

**Where an error starts.** The fault of most errors lies in one block that
stands in the document, in a container or in a Grid cell, and the error
starts where that block starts. A fault in a list item, in a block or the
attribution of a quote region, in a table row or cell, or in inline content
is a fault of the list, the quote region, the table or the block that holds
it. A block-ID line that is malformed or attaches to no block is such a
block of its own. Six kinds of fault start elsewhere. Each published
example with the outcome `syntax error` or `semantic error` has one fault
(1.5), so its error has one start.

| Fault | Start | Examples |
| --- | --- | --- |
| Ill-formed UTF-8 or a lone CR | The first byte that belongs to no well-formed sequence, at the position after the last character before it, or the CR that no LF follows. | `position.error.ill-formed-byte`, `transport.utf8.encoded-surrogate` |
| Footnote reference without a definition | The `[` of the reference (11.3). | `position.error.footnote-reference` |
| Quote line at a level it may not open | The first `>` of an empty quote line that opens a deeper level, or of a first non-empty quote line above level one (3.15.4). A quote line that rises by more than one level is a fault of its region. | `position.error.quote-line` |
| Second divider | The first character of the line of a second `::` in a fenced body (2.7.7, step 6). | `container.fenced.grid.header-duplicate-separator-invalid` |
| Grid shape | The start of the container that holds the Grid, when a slot, a region or a span of the Grid breaks 2.7.7. | `container.fenced.grid.rowspan-first-row-invalid`, `grid.region.empty-slot` |
| Document-initial lined container TYPE beginning with U+FEFF | The document start (line 1, column 1), including when a blank line or a footnote definition precedes the container in the source (2.7.1). | `containers.lined.initial-byte-order-mark` |
| Any other fault | The start of the block that holds the fault, by the rule “Block start”. | `grid.owner.span-cut`, `grid.marker.indented-divider`, `containers.lined.escaped-first-underscore-literal`, `position.error.id-line` |

```markanto-example
position.error.ill-formed-byte
⟨61 0D 0A 62 FF 0A⟩
.
syntax error
```

```markanto-example
position.error.footnote-reference
Text.[^missing]
.
semantic error
```

```markanto-example
position.error.quote-line
> Text.
> >
.
syntax error
```

```markanto-example
position.error.id-line
Paragraph.

{#p1}
.
syntax error
```

## 8. Scope boundaries and extension policy

### 8.1 Core vs. tooling

The language specification defines syntax, semantic AST meaning, validation,
and canonical serialization. CLI command names, automatic ID generation,
automatic heading slugs, renderer libraries, theme conventions, and concrete
resource-budget defaults belong to reference tooling or renderer documents.

### 8.2 Deliberate non-features

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Markanto 0.3.2 deliberately does not provide:

- raw HTML passthrough;
- Setext headings;
- presentation-specific Core attributes such as `style` or `class`;
- heuristic resource typing by file extension;
- recursive Markanto container nesting;
- semantic parser modes that change meaning without changing source;
- canonical table padding based on display-width heuristics.

### 8.3 Extension namespace

The `data-*` namespace on `<m>` is reserved for application/private
annotations. Unknown bare `<m>` attributes are errors so that future Core
attributes can be added without silently changing the meaning of old source.
`data-*` names are lowercase-only, and no `data-*` value may be required to
recover Markanto Core meaning. Applications that need indispensable private
semantics need an explicit external profile or a future dedicated extension
mechanism rather than hiding language semantics in `data-*`.

## 9. List syntax

### 9.1 Purpose

This specification defines a deterministically parsable, largely
Markdown-compatible syntax for unordered and ordered lists, including
GFM-compatible task markers.

The common case remains a **simple list**: a list item contains inline
content, continuation lines, and optionally sub-lists. For technical
documentation and structured texts, a list item may additionally contain
unambiguously indented block elements. This form is called a **structured
list**.

Lists and quote regions may recursively contain one another according to the
ordinary structured-list and quote grammars. Markanto defines no special
`List → Quote → List` termination rule and no small fixed nesting-depth limit.

### 9.2 Base forms

For the 0.6.0 target, see the fenced container rule in §1.2. Step 1 revises this section.

Simple list:

```text
- First item
- Second item
  - Sub-item
- Third item
```

Structured list item:

````text
- Installation:

  ```sh
  npm install @markantolang/parser
  ```

- Justification:

  > A quote.
````

Recursive mixed nesting remains ordinary syntax:

```text
- Outer item

  > Context.
  >
  > - Inner item
  >   - Nested list
  >
  >   > Nested quote.
```

Such nesting remains subject to the same list/quote ownership and indentation
rules as anywhere else. Lined and fenced containers remain forbidden inside
list items and quote regions by the independent container-containment rules.

### 9.3 List markers

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Canonically only `-` followed by exactly one ASCII space.

In normal parser mode, `*` and `+` are additionally accepted and normalised
to `-` by the formatter. In strict mode they are syntax errors. Normal mode also
accepts two or more ASCII spaces after the marker, as Markdown written in
columns has them (`-  item`, `1.  item`); the formatter writes exactly one, and
strict mode rejects more than one as noncanonical. A marker followed by nothing
or only by spaces is still an empty item (error 9.2). This holds for every list
marker of this chapter: `-`, `*`, `+`, `N.`, `N)` and `:`. The spaces after a
task marker are read in the same way (9.3.2).

Accepted input pattern:

```regex
^( *)([-*+]) +([^ ].*)$
```

Canonical pattern:

```regex
^( *)- ([^ ].*)$
```

Still invalid:

```text
-Item
*
```

### 9.3.1 Ordered lists

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Canonically the marker consists of a decimal number, a dot, and exactly one
ASCII space:

```text
1. First item
2. Second item
  1. Sub-item
```

In normal parser mode `1)` is also accepted and normalised to `1.`. The
numeric values are not blanket-rewritten to `1.`: the start number and
visible follow-on numbers are preserved. A switch between unordered and
ordered list opens a new list node at the same indentation level.

```regex
^( *)([0-9]+)([.)]) +([^ ].*)$
```

In strict mode only `.` is permitted as the delimiter. Leading zeros are not
canonical and are removed (`01.` → `1.`); the value must be an integer in
the inclusive range **0..999,999,999** (at most nine decimal digits after
normalisation).

Digits followed by the delimiter and then a decimal digit are no list marker,
but ordinary text: `3.14 is π`, `2.0 and later` and `1.2.3 Overview` start a
paragraph or continue one. Any other character where the space belongs remains
error 9.1 (`1.Item`, `2)Second`): a missing space must not silently turn a list
item into text.

The semantic AST stores ordered numbering in one normalized form. `List.start` is
permitted only on ordered lists and is present exactly when the first visible
marker is not `1`; `start: 1` is therefore invalid semantic AST. The first
`ListItem` never stores `value`, because its visible number is already represented
by `List.start` (or the implicit default 1). For every later item, let `expected` be
one greater than the preceding item's actual visible number. `ListItem.value` is
present **if and only if** the item's visible marker differs from `expected`; after
such a deviation, following implicit numbering continues from that actual value.
`start` and `value` never occur on unordered or definition lists.

### 9.3.2 Task markers

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Immediately after a valid list marker there may be a task marker:

```text
- [ ] open
- [x] done
1. [ ] ordered task
```

`[ ]`, `[x]`, and, in normal mode, `[X]` are accepted; the formatter writes
`[ ]` or `[x]`. Canonically the task marker is followed by exactly one ASCII
space and non-empty inline content. Normal mode accepts two or more ASCII
spaces after the task marker, as it does after a list marker (9.3); the
formatter writes exactly one, and strict mode rejects more than one as
noncanonical. The first content line is classified after all of these
spaces, as it is after the spaces of a list marker: `- [x]  > q` is the
syntax error that `- [x] > q` is. The task status is an optional property of the
`ListItem`, not a list type of its own; mixed normal and task items are
permitted. Task markers are also permitted in ordered/unordered sub-lists. They are **not**
recognised as task syntax on definition-list items: after the definition marker
`: `, a leading `[ ]`, `[x]`, or `[X]` is ordinary term inline content. Thus no
valid definition-list `ListItem` carries `task`. Interactivity is renderer /
application territory.

```markanto-example
list.task.multi-space
- [x]  a
.
normal mode only, written:
- [x] a
```

The content of a task item begins on its marker line. It can go on in
continuation lines, as the content of any item can (9.6): `- [x] a` with a
next line `  b` is one item in canonical form. A task marker with nothing
after it on its own line, or with only spaces and tabs, is a syntax error,
also when a further line of the item follows:

```markanto-example
list.task.blank-marker-line-invalid
⟨2D 20 5B 78 5D 20 20 0A⟩
  abc
.
syntax error
```

### 9.4 List levels and indentation

For the 0.6.0 target, see §1.3. Step 1 revises this section.

The canonical indentation is exactly **2 ASCII spaces per level**.

| Indentation | Level |
| --- | ---: |
| 0 spaces | 1 |
| 2 spaces | 2 |
| 4 spaces | 3 |
| 2n spaces | n+1 |

Normal mode also reads a nested list marker on two further columns, both
common in Markdown, measured from the marker of the innermost open item:

- the **content column** of that item — the column after its marker and the
  spaces that follow it: three under `1. `, four under `10. `, five under
  `100. `, three under `-  ` written with two spaces. A task marker is content
  and does not move it: three under `1. [x] `;
- **four spaces**, under every kind of marker.

The canonical column is assigned first, so `- A`, `  - B`, `    - C` nests C
under B — relative to B it stands at two spaces — and `10. A`, `  - B` nests B
under A although four is A's content column. The columns are not bound to
each other: after `1. A` with `   - B` on the content column, `  - C` at two
spaces is B's sibling, as it is today. No other column than these three is
read; a marker elsewhere is error 9.3 or 9.4, with a diagnostic that names the
columns read there (7.8). The rule assigns nested list markers only: a
continuation line belongs to an item by 9.6, and a paragraph, quote, fence or
table after a blank line by the item's base of 9.8, which the column of the
first nested marker sets. The formatter projects every accepted surface to
two spaces per semantic level. Strict mode accepts only canonical
indentation. Tabs are not permitted as indentation.

### 9.5 Level changes

For the 0.6.0 target, see §1.3. Step 1 revises this section.

The list level may rise by at most one level relative to the immediately
preceding item. When going back, levels may be skipped.

```text
- Level 1
  - Level 2
    - Level 3
- Level 1 again
```

A jump from level 1 directly to level 3 is a syntax error.

### 9.6 Inline content and continuation lines

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Every list item begins with at least one inline content. An item consisting
only of a marker is impermissible.

An inline paragraph may run across several physical lines. The canonical
continuation indentation is `(level - 1) * 2 + 2` spaces.

```text
- A longer item,
  continuing here.
  - A sub-item,
    likewise continuing.
```

Normal mode accepts a continuation line that reaches the item's base (9.8), at
any indentation from there on, as CommonMark 0.31.2 attaches it to that item's
paragraph. Markanto has no lazy continuation (3.7): a line below the base is no
continuation of that item; it closes the item, and 9.9 decides what takes it.
The formatter normalises the continuation to the canonical content baseline. A
continuation line opens no new paragraph and no new block element.

### 9.7 Simple lists

A simple list contains per item:

- exactly one inline paragraph,
- any number of continuation lines of this paragraph,
- optionally immediately following sub-lists.

It contains no blank line and no other block elements. This is the preferred
and fastest parsing form.

### 9.8 Structured list items

For the 0.6.0 target, see §1.3. Step 1 revises this section.

A list item becomes structured as soon as at least one indented block
element follows its introductory inline paragraph. Permitted are:

- further paragraphs,
- quote regions,
- fenced literals including code and math fences,
- tables,
- block media,
- sub-lists.

Neither lined nor fenced containers are permitted within list items;
they belong outside the list.

A subordinate block element must canonically be indented two spaces further
than the marker of the associated list item. Its full content, including the
closer, keeps this base indentation.

````text
- Example:

  A second paragraph.

  > Quote.

  ```js
  console.log('ok');
  ```
````

A blank line closes the current leaf block, not automatically the list item.
The next non-empty line belongs to the item when it is indented at least the
item's **base**. The base is two spaces; when the item's first nested list
marker stands on the content column or four spaces in (9.4), the base is that
column, and a nested marker at two spaces sets it back to two. The base is
removed from the line, and the item's block sequence reads the rest with the
ordinary grammar: a nested item claims it by the same rule, and a paragraph
that keeps four or more surplus spaces gets the advisory of 1.2 — the line is
the item's, not the list's end. A line indented less than the base closes the
item and every deeper level; whether an outer item takes it or a sibling
marker continues the list is decided by 9.9. At most one line of lookahead is
required for this; backtracking is not necessary.

| After `1. A` and `   - B` | After `- A` and `    - B` | Belongs to |
| --- | --- | --- |
| `  text` (two spaces) | `   text` (three) | no item: less than the base |
| `   text` (three) | `    text` (four) | A: on its base |
| `     text` (five) | `      text` (six) | B: two past A's base |

After `- A` and `  - B` the base is two: `  text` belongs to A, `    text` and
`      text` to B, and `        text` — four past B's base — to B as well,
with the advisory.

### 9.9 List end and siblings

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Without a blank line, a list marker at the same level begins a new sibling
item.

A blank line takes the list out of the simple form (9.7); it does **not** end
the list. The next non-empty line is then considered:

- indentation of at least the base of the current item (9.8) → a further
  block element of the same item (the list is now structured),
- list marker at an open list level → a new item of the **same** list,
- less than the base of every open item → list ended.

Because there is no tight/loose distinction (9.14, 9.15), a blank line between
items carries no meaning: the canonical form of a list is always tight
(`- a` then `- b` on the next line), and a blank-line-separated run of
same-level markers is a tolerated normal-mode surface that strict mode rejects
as noncanonical. The bullet character (`-` / `+` / `*`) is likewise not
semantic (9.3). One consequence: two adjacent lists of the same kind with
nothing between them have **no** distinct canonical surface — they are one
list. A different-kind list (ordered vs. unordered), or any intervening block,
separates them.

Two things are no intervening block. An empty quote line of an outer level
(§3.5) between two lists on an inner quote level, and a footnote definition
between two lists (§11.3: definitions are collected at the end of the
document), leave the lists without a separation of their own. When two lists of
the same kind would follow each other with only such a line between them, the
second list is an error; the empty line belongs at the level of the list items,
the definition before or after the list.

Several blank lines are semantically equivalent to one.

### 9.10 Lists and quote regions

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Quote regions may occur as block elements in structured list items. Every
quote line carries its full quote prefix after the child base indentation.
Before the quote parser is invoked, the child base indentation of the list
item is subtracted from each line.

Quote regions may in turn contain lists, and those lists may contain further
quote regions or sub-lists according to the ordinary grammar. After removal
of the full quote prefix, the normal list grammar is applied without a special
`List → Quote → List` termination rule.

For example:

```text
- Outer

  > Context.
  >
  > - Inner
  >   - Deeper list
  >
  >   > Deeper quote.
```

There is no language-level numeric maximum for list depth, quote depth, or
mixed list/quote depth. Implementations enforce resource limits separately as
described in 7.5 and 9.11. Reaching such a limit is resource exhaustion, not a
syntax error.

The independent Markanto-container rule still applies: lined and fenced
containers may not occur inside list items or quote regions.

### 9.11 Resource depth

The grammar does not define a small fixed maximum list or quote depth.
Implementations must enforce safe resource limits as described in 7.5.
Exhausting an implementation limit is not a syntax error.

### 9.12 Parser model

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Lists are processed with a linear stack parser.

For each non-empty line, at most the following characteristics are
determined:

1. indentation,
2. list marker,
3. block start token after subtraction of the base indentation,
4. current container position.

The stack contains exclusively open lists, list items, and, where
applicable, a subordinate block parser. Indentation less than the current
base closes stack entries until the line can be assigned again.

#### 9.12.0 Linearity contract

For the 0.6.0 target, see §1.3. Step 1 revises this section.

For all list and inline subparsers:

- A monotonic cursor moves forward only.
- A successful subparser returns AST nodes and an end position.
- Already-consumed characters are not re-examined by a competing full
  parser.
- Lookahead is local and bounded; it serves only to select an unambiguously
  recognisable construct. Tables use at most one already-normalised logical
  line of lookahead.
- Balanced parentheses in classic link targets are processed with a depth
  counter. Implementations apply safe resource limits per 7.5; exhausting such
  a limit is resource exhaustion, not a syntax error.
- There is no backtracking search over several complete parse variants.

The parse effort thus stays linear in the input length, apart from
constant-bounded safety checks. More exotic CommonMark edge cases are
processed via the AST-based import path.

#### 9.12.1 Fast path

For the 0.6.0 target, see §1.3. Step 1 revises this section.

As long as no blank line and no indented block start token occurs, the list
is parsed as a simple list. This path needs no lookahead and no general
block recognition.

#### 9.12.2 Structured path

For the 0.6.0 target, see §1.3. Step 1 revises this section.

After a blank line or a recognised child-block start token, only the current
list item switches to structured mode. The parser delegates the block to the
existing block parser with a fixed base indentation.

#### 9.12.3 Recursive mixed nesting

Lists and quote regions use the same ordinary parsers at every permitted
recursive level. Implementations should use explicit stacks/frames rather than
source-controlled call-stack recursion where practical, and must apply the
resource policy from 7.5. No parser path may reinterpret resource exhaustion as
a syntax error.

### 9.13 Error cases

For the 0.6.0 target, see §1.3. Step 1 revises this section.

| No. | Description |
| --- | --- |
| 9.1 | No space after the marker (a digit after an ordered marker's delimiter makes it text, 9.3.1) |
| 9.2 | Empty list item: a marker followed by nothing or only by spaces |
| 9.3 | Indentation Markanto does not read (9.4) or, in strict mode, non-canonical indentation |
| 9.4 | Upward level jump by more than one level |
| 9.5 | Tab in the indentation |
| 9.6 | Non-indented block element within a list item |
| 9.7 | Lined or fenced container within a list item |

### 9.14 Canonical formatting

For the 0.6.0 target, see §1.3. Step 1 revises this section.

- unordered lists use `-` exclusively,
- ordered lists use the actual decimal number followed by `.`,
- task markers optionally follow the unordered or ordered list marker,
- exactly one ASCII space after the marker, and one after a task marker,
- exactly two spaces per list level,
- exactly two additional spaces for child blocks,
- no tabs,
- simple lists without blank lines,
- structured items with exactly one blank line between sibling blocks,
- no semantic distinction between tight and loose lists,
- no upward level jump by more than one level; decreases may skip levels.

### 9.15 HTML model

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Unordered simple and structured lists are rendered as `<ul>` with `<li>`;
ordered lists as `<ol>` with `<li>`. A structured `<li>` may contain the
specified block elements. CommonMark's tight/loose distinction is not
adopted; the renderer follows the AST only.

For an ordered list, the first visible number determines the start value. If
it is not `1`, the renderer sets `start` on the `<ol>`. If a later visible
number deviates from the expected sequential number, the renderer sets
`value` on the relevant `<li>`. Sequential numbers need no `value`.

```html
<ol start="3">
  <li>A</li>
  <li value="7">B</li>
  <li>C</li>
</ol>
```

### 9.16 Import from CommonMark/GFM

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Import is AST-based.

Normalised:

- `*` and `+` → `-`,
- any valid list indentation → two spaces per level,
- lazy continuation → explicit continuation line,
- tight/loose lists → uniform Markanto list model.

Lists with supported block elements and recursive list/quote structure are
importable losslessly, subject only to the ordinary Markanto structural rules.

### 9.17 Export to CommonMark/GFM

Simple and structured lists can be serialised directly as CommonMark/GFM.
The export uses `-` and four spaces for complex child blocks where this is
required for maximum CommonMark compatibility.

### 9.18 Definition lists

For the 0.6.0 target, see the definition-list rule in §1.2. Step 1 revises this section.

Definition lists are a third variant of the list mechanism defined in this
chapter — not a node type of its own, but a `List` with `kind: 'definition'`.
All rules defined in 9.4–9.12 (indentation, level changes, continuation
lines, structured items, nesting with quote regions, resource limits, parser model)
apply unchanged. Only the marker, terminology, and HTML model differ.

Motivation and origin: broad ecosystem consensus (PHP Markdown Extra,
MultiMarkdown, kramdown, Pandoc, djot) alongside a non-neutral prior status
— `Term\n: Definition` (the older HMD/PHP-Markdown-Extra pattern,
deliberately not adopted here) silently merged into a paragraph before this
addition, or was wrongly read as a caption after an image. Markanto adopts
djot's prefix form instead, which fits structurally into the existing
`ListItem` model (`children: [Paragraph, ...ListItemBlock[]]` — the first
child is already the introductory paragraph, exactly the role of the term).

#### 9.18.1 Marker and base form

Canonically `: ` (colon, exactly one ASCII space) — analogous to `- ` and
`N. `, with no alias for the colon; more than one space after it is read in
normal mode as after every list marker (9.3):

```regex
^( *): +([^ ].*)$
```

```text
: Apple

  A fruit with a core.

: Orange

  A citrus fruit.
```

The first child of a `ListItem` with `kind: 'definition'` (the introductory
`Paragraph`) is semantically the **term**; all further children
(`children.slice(1)`) are the **definition**. As with simple and structured
list items generally: a term with no follow-on block is a simple list item,
with an indented definition it becomes structured (9.7/9.8).

The HMD/PHP-Markdown-Extra pattern `Term\n: Definition` (term on its own
line, colon only on the following line) is **not** supported — only the
prefix form, where marker and term are on the same line.

#### 9.18.2 Multiple terms per definition

Consecutive `: ` items without a definition of their own (no follow-on
block) are combined into a term group; the next item **with** a definition
closes the group:

```text
: HTML
: HyperText Markup Language

  A markup language for web pages.
```

No AST field of its own for this grouping — `ListItem.children` stays
unchanged per item (`[Paragraph]` without follow-on blocks for term-less
intermediate items). The grouping is a derivation rule of the HTML export:
consecutive items without a follow-on block belong to the term group of the
next item with a follow-on block (9.18.6). Rationale: the HTML5 content
model for `<dl>` explicitly sanctions "zero or more groups each consisting
of one or more `dt` elements followed by one or more `dd` elements".

#### 9.18.3 Nesting and marker-kind change

Nesting follows the existing chapter-9 rules with no special rule (9.10, 9.11) — a definition list may occur, like any other list, in a structured list item or a quote region, and its definitions may in turn contain lists (including further definition lists), bounded by resource-limit policy from 7.5.

A change of marker kind at the same indentation level (a `: ` item
immediately followed by a `- ` or `N. ` item without a blank line, or vice
versa) opens — analogous to the unordered↔ordered switch (9.3.1) — a new
`List` node, not an error.

#### 9.18.4 Caption collision

Definition-list markers and resource captions are structurally disjoint. A
definition begins with `: ` in list position; a block-resource caption is
recognised only after an immediately preceding resource hard break and a full
emphasis line (4.5). No special collision rule is required.

#### 9.18.5 Error cases

For the 0.6.0 target, see the containment and list rules in §§1.2 and 1.3. Step 1 revises this section.

| No. | Description |
| --- | --- |
| 9.18.1 | No space after `:` |
| 9.18.2 | Marker-kind change (`:` ↔ `-`/`N.`) at the same level → new `List` node, not an error (see 9.18.3) |

All further syntax/error cases from 9.13 (indentation, level jump, tab,
non-permitted child blocks) apply unchanged to definition lists. Resource
exhaustion remains implementation policy per 7.5 and 9.11.

#### 9.18.6 Canonical formatting

As 9.14, with one addition: definition lists use `: ` exclusively, with no
alias for the colon.

#### 9.18.7 HTML model

```html
<dl>
  <dt>Apple</dt>
  <dd><p>A fruit with a core.</p></dd>
</dl>
```

Multiple terms before a shared definition (9.18.2) render as multiple `<dt>`
before the `<dd>`(s):

```html
<dl>
  <dt>HTML</dt>
  <dt>HyperText Markup Language</dt>
  <dd><p>A markup language for web pages.</p></dd>
</dl>
```

As with lists (9.15), the renderer follows the AST only, no tight/loose
distinction.

**Term without a definition, when no later grouping applies:** a `ListItem`
without a follow-on block is valid per 9.18.1 — also as the last or only
item of the list, where the grouping rule from 9.18.2 does not apply (it
only resolves terms followed by an item WITH a definition). Such an item
renders as a `<dt>` **without** a `<dd>`:

```html
<dl>
  <dt>Apple</dt>
  <dd><p>A fruit.</p></dd>
  <dt>Orange</dt>
</dl>
```

Deliberately no synthetic empty `<dd></dd>`: the renderer invents no content
not requested in the source. This deviates from WHATWG's formal content-model
reading for `<dl>` but matches common practice — browsers and other tools
render an incomplete `<dt>`/`<dd>` pair without complaint.

#### 9.18.8 Import/export

CommonMark/GFM have no definition lists — no lossless import/export path
from/to plain CommonMark. The older HMD/PHP-Markdown-Extra pattern
`Term\n: Definition` is not an automatic 1:1 import (9.18.1) and would need
its own transformation rule, not specified here.

## 10. Inline grammar

### 10.1 Purpose

This specification defines the complete inline grammar of the language: token
recognition, delimiter rules, priority, nesting, escaping, and error
handling.

### 10.2 Token overview

For the 0.6.0 target, see §1.3. Step 2 revises this section.

| Syntax | Status | Semantic node |
| --- | --- | --- |
| `*…*` | canonical when round-trip-safe | `Em` |
| `_…_` | tolerated Markdown variant | `Em` |
| `**…**` | canonical when round-trip-safe | `Strong` |
| `__…__` | tolerated Markdown variant | `Strong` |
| `<i>…</i>` | Markanto fallback | `Em` |
| `<b>…</b>` | Markanto fallback | `Strong` |
| `` `…` `` | canonical | `Code` |
| `~~…~~` | canonical | `Deletion` |
| `--…--` | canonical Markanto extension | `Obsolete` |
| `++…++` | canonical insertion | `Insert` |
| `==…==` | canonical mark/highlight | `Mark` |
| `^…^` | canonical superscript | `Sup` |
| `~…~` | canonical subscript | `Sub` |
| `<m …>…</m>` | structured Markanto wrapper | see section 4 |

`<i>` and `<b>` are attribute-free and lowercase-only.

`Deletion` and `Obsolete` are deliberately distinct semantics, not aliases for a
single visual strikethrough. `~~…~~` means content deleted/removed by an editorial
revision and renders semantically as HTML `<del>`. `--…--` means content retained
in the document but no longer accurate or relevant and renders semantically as
HTML `<s>`. Parsing and canonical formatting never convert one node into the other.

### 10.3 Base rule: delimiter recognition

For the 0.6.0 target, see §1.3. Step 2 revises this section.

A token delimiter (opener or closer) is generally valid per the following
rules. The decisive distinction is not whitespace vs. non-whitespace, but
**word character vs. punctuation** — so `(*emphasised*)`, `(_emphasised_)`,
and `„**strong**"` work correctly. **Exception:** the single-character
sup/sub delimiters `^` and `~` use the Pandoc-style rule defined
separately below, without word-character flanking. The structured tag
alternatives `<i>`/`<b>` are not delimiters and are not subject to
this flanking rule; they deliberately enable **intra-word** emphasis
(`a<i>b</i>c`), which `*`/`_` cannot express. In multiline-capable block
content, `Em` and `Strong` may contain a `SoftBreak` at nested depth, whether
their surface is a delimiter pair or `<i>`/`<b>`. They never contain a
`HardBreak`, and their owning context may impose the stricter single-line rule.

Character classes:

- **W** (word character): code points whose Unicode 15.1.0
  `General_Category` is a letter (`L*`) or decimal digit (`Nd`), plus U+005F
  LOW LINE (`_`). “Digit” here means `Nd` only, not `Nl` or `No`.
- **S** (whitespace / line start/end): code points with the Unicode 15.1.0
  `White_Space` property, plus line start and line end.
- **P** (punctuation for delimiter recognition): every other code point. This
  class therefore also includes marks (`M*`), symbols (`S*`), format
  characters, and non-decimal numbers (`Nl`/`No`).

**Opener** — delimiter `D` at position `i` is a valid opener if:

1. The character *after* `D` is not S (no whitespace, not line end).
2. The character *before* `D` is S or P — **not** W. (Prevents `mc**2` as a
  strong opener.)

**Closer** — delimiter `D` at position `i` is a valid closer if:

1. The character *before* `D` is not S (no whitespace, not line start).
2. The character *after* `D` is S or P — **not** W. (Prevents `mc**2` as a
  strong closer.)
3. A matching opener exists.
4. The content between opener and closer is not empty.

Formally:

```
charClass(c):
  if c is Unicode15.1.White_Space or LineStart or LineEnd → S
  if c.General_Category is L* or Nd, or c is U+005F       → W
  else                                                     → P

isOpener(D, i):
  charClass(nextChar(i + |D|)) ≠ S   // not followed by whitespace
  AND charClass(prevChar(i)) ≠ W     // not immediately after a word character

isCloser(D, i):
  charClass(prevChar(i)) ≠ S         // not preceded by whitespace
  AND charClass(nextChar(i + |D|)) ≠ W  // not immediately before a word character
  AND matchingOpener exists
  AND content between opener and closer is not empty

isSupSubOpener(D, i):                 // D = "^" or a single "~"
  charClass(nextChar(i + 1)) ≠ S

isSupSubCloser(D, i):
  charClass(prevChar(i)) ≠ S
  AND matching atomic opener exists
  AND content between opener and closer is not empty
  AND content contains no UnicodeWhitespace
```

Examples:

```text
*em*            → Em      (opener: S before, W after ✓; closer: W before, S after ✓)
(*em*)          → Em      (opener: P before ✓; closer: P after ✓)
„*em*"          → Em      (opener: P before ✓; closer: P after ✓)
mc**2           → no Strong (opener: W before ✗)
x~y~            → Sub     (no word-character flanking for a single `~`)
mc^2^           → Sup     (no word-character flanking for `^`)
**strong**      → Strong  ✓
* no Em *       → no Em (opener: S after ✗)
```

### 10.4 Lexical scanner

For the 0.6.0 target, see the html row in §1.2. Step 2 revises this section.

At each inline position the scanner applies deterministic longest/specific
recognition for **opening** candidates. Structural constructs are recognised before
ordinary text. While delimiter nodes are open, closing is stack-aware: if the
current position can close the delimiter on top of the open-delimiter stack, that
closer is consumed before considering a longer competing delimiter at the same
position. This preserves proper nesting without backtracking. For example,
`***x***` opens `Strong` then `Em`, and closes `Em` then `Strong`; it yields
`Strong(Em("x"))`. The analogous mid-line `~~~q~~~` path closes the atomic `Sub`
before `Deletion` (a line-start `~~~` run is a block fence instead — see 10.11).
A candidate closer may never close through an unmatched inner node.

Relevant priority classes include:

1. escapes and code spans;
2. complete Markdown links/images and autolinks;
3. MIB wrappers `<m>`, `<i>`, `<b>`;
4. footnote references and other bracketed structured forms;
5. defined multi-character inline delimiters;
6. single-character emphasis/sup/sub delimiters;
7. ordinary text.

The list orders the candidates at one position; which tokens bind more tightly
than link brackets wherever they begin is stated in 10.5.1. See 7.3.1 for
examples of competing readings.

MIB tag names and closers are exact lowercase. `<i>` and `<b>` accept no
attributes. `<m>` uses the grammar in 4.7. Unknown `<...>` constructs are not
raw HTML and remain subject to Markanto's ordinary text/error rules. A
tag-like spelling in ordinary inline text — `<`, an optional `/`, an ASCII
letter, then ASCII letters, digits or `-`, followed by whitespace, `/` or `>`,
and a `>` later in the same inline content — is reported by normal mode as
`advisory`/`warning` (7.8). It gets no HTML meaning, and the ordinary inline
grammar stays active around and inside it: `<x *a*>` is still text, `Em`,
text. The check is made at the `<` that the scanner has already failed to read
as a wrapper or autolink, with the search for `>` the bracketed autolink
makes; nothing else is examined — not a code span, inline math, a `Sup` /
`Sub` value, a link destination or title, an escaped `\<`, or a decoded
entity. `a<b` without a later `>`, and `<irc://…>` or `<MAILTO:…>` with a form
chapter 13 does not link, are not reported.

### 10.5 Structured tokens — delimitation

For the 0.6.0 target, see §1.3. Step 2 revises this section.

Markdown links and images are recognised atomically before delimiter parsing
inside their labels. Their label/alt content is then parsed according to the
inline grammar permitted for that construct.

```markdown
[*emphasised link*](https://example.org "My site")
![An *important* image](image.jpg "View")
```

Direct link destinations include two deliberately distinct internal forms. A
**concrete document anchor** uses the ordinary URI-fragment form `#identifier`,
where `identifier` follows the block-ID grammar `[A-Za-z0-9_-]+` from 5.2. It
therefore pairs directly with an explicit `{#identifier}` block ID as defined
in 5.3.

A **symbolic internal target** uses `$identifier`, with the same identifier
grammar. The dollar sign and identifier are preserved literally in `Link.href`;
Core does not rewrite or resolve the symbol. This keeps tool-oriented internal
references such as Hadley-style links valid without reintroducing Markdown
reference-link definitions:

```markdown
[Introduction](#intro)
[$id]($id)
[$section-2]($section-2)
```

Both are still **direct Markdown link destinations** and are therefore unrelated
to the excluded reference-style forms `[text][id]` and `[id]: target`. Concrete
`#identifier` fragments use ordinary document-anchor semantics; applications may
resolve symbolic `$identifier` destinations against block IDs or another
application-level symbol table. Neither resolution mechanism changes the
Markanto AST.

A paragraph whose content begins with a definition-like label stays text, as
every bracket text does, and normal mode reports it once as
`advisory`/`warning` with the form to write instead, `[text](target)` (7.8). A
label is definition-like where a CommonMark reader would read the label of a
link reference definition (CommonMark 0.31.2, 4.7 and 6.3), before any inline
token: `[`, at most 999 characters, line endings included, of which at least
one is not whitespace and none is a `[` or `]` without a `\` before it, then
`]` and directly `:`. A code span or a wrapper in the label does not hide its
`]`: ``[`a]: b` `` is reported. A label that is `^` and a footnote identifier
(11.3) is not definition-like; at document level, `[^id]: …` is a footnote
definition (11). This is a hint on a surface, not a CommonMark definition
parser: `[r]:/u` without a space is reported too, and whether a target follows
is not checked. The content of a footnote definition is read the same way,
since a CommonMark reader reads it as blocks: `[^n]: [a]: b` is reported.

The MIB opener prefixes `<m`, `<i`, and `<b` are recognised before general
autolink handling. A wrapper opener is confirmed only by the complete wrapper
grammar: exact lowercase tag name, required boundary, and (for `<m>`) valid
kind/attribute syntax. Normal autolinks such as `<https://example.org>` and
`<user@example.org>` remain distinct.

`<i>` and `<b>` accept no attributes. `<m>` uses the grammar and context rules
of chapter 4. Unknown tag-like text does not enable raw HTML.

#### 10.5.1 Direct link and image domain

For the 0.6.0 target, see §1.3. Step 2 revises this section.

A direct Markdown link or image is an atomic token whose label / alt may cross
a `SoftBreak` in multiline-capable block content. The committing `](` and the
complete destination / optional title remain on one physical line. Label / alt
content never contains a `HardBreak`, and it contains **no nested `Link`, no `Autolink`, and no
`FootnoteReference`** at any depth — each would produce a nested anchor. A
nested `InlineImage` is permitted (the classic linked-image form
`[![alt](src)](href)` — an image is not an anchor). A `[…](` or `![…](` whose
parenthesised group is not closed before its line ends is a syntax error
(10.12, error 10.1); a `[` that no `](` commits stays text. An empty link label (`[](dest)`) is error 10.3; an empty image
alt (`![](src)`) is valid.

Which `[` a `]` belongs to is decided by reading each inline sequence once
from the left, with a list of open brackets, as the bracket stack of
CommonMark's reference implementations does. An **inline sequence** is the
inline content of a block or of a table cell, or the content of an MIB
wrapper. While reading one, keep a list of **open brackets**, empty at its
start. At each position the first of these rules that applies decides:

1. **A token that binds more tightly than link brackets begins here: read it
  whole.** These are a backslash escape, an entity, a code span, inline math,
  a bracketed autolink, and an MIB wrapper: its opening tag with its
  attributes, its content, and its closing tag. A `[` or `]` inside one of
  them is not seen by these rules; a wrapper's content is a sequence of its
  own (below).
2. **`[^identifier]` not directly followed by `(`** is a footnote reference
  (11); the list does not change.
3. **An opening square bracket**, alone or after an exclamation mark, is
  added to the list unless it begins a footnote reference by rule 2.
4. **A closing square bracket** is text if the list is empty. With a
  pending bracket and an immediately following `(`, it **commits**: the last
  bracket of the list and the closer enclose the label or alt of a link or image.
  The parenthesised group must be a destination with an optional title (below).
  Without `(`, the closing bracket and the last bracket of the list are text.
  In either case that last bracket leaves the list.
5. **A caret or tilde** begins a superscript or subscript by 10.11, except while
  the list is not empty: then one whose content holds a `[` or `]` that does
  not pair within it (each `]` answering an earlier `[` of the content; escaped
  brackets do not count) is none, and its `^` or `~` is text.
6. **`http://` or `https://`** begins a bare URL by 13.2a, except that while
  the list is not empty the URL ends before the next `[` or `]`.
7. **Anything else** is read by 10.4.

At the end of the sequence every bracket still in the list is text.

**A wrapper's content is a sequence of its own.** Nothing that begins in it
reaches past its closing tag, and its brackets do not see those around it: a
token of rule 1 that does not end within the content is unclosed (10.10), a
`^` or `~` whose partner is not in the content is text, a bracket still open
at the content's end is text, and a `]` in the content never answers a
bracket before the wrapper. A `](` in a wrapper's content while no bracket of
the content is open and one is open around it is a syntax error (10.12, error
10.2): the label would cross the wrapper.

Each example below is executable (1.5); the line before it gives its reading
and the rule that decides it.

A link whose text holds the code span `` `]` `` (rule 1):

```markanto-example
inline.label.code-close
[a `]` b](u)
.
canonical
```

Text holding the code span `` `](u)` `` (rule 1):

```markanto-example
inline.label.destination-in-code
[a `](u)` b
.
canonical
```

A syntax error: a label holds no autolink (rule 1):

```markanto-example
inline.label.autolink-bracket
[a <https://x/]> b](u)
.
syntax error
```

A link whose text is `a [b] c` (rules 3 and 4):

```markanto-example
inline.label.plain-bracket-pair
[a [b] c](u)
.
canonical
```

Text `[a `, then a link whose text is `b` (rule 4):

```markanto-example
inline.label.last-opener-commits
[a [b](u)
.
canonical
```

A link around an image (rule 4):

```markanto-example
inline.label.complete-nested-image
[![alt](src)](href)
.
canonical
```

Two links: `2](a),[x` holds brackets that do not pair (rule 5):

```markanto-example
inline.label.carets-in-links
[x^2](a),[x^3](b)
.
canonical
```

A link whose text holds the superscript `[n]` (rule 5):

```markanto-example
inline.label.paired-script-brackets
[x^[n]^](u)
.
canonical
```

A link whose text holds the superscript `\[1\]` (rule 5):

```markanto-example
inline.label.escaped-superscript-brackets
[x^\[1\]^](u)
.
canonical
```

The superscript `b[c](u)`: no bracket is open (rule 5):

```markanto-example
inline.label.script-outside
a^b[c](u)^
.
canonical
```

A link whose text holds the superscript ``a`b``, then a code span (rule 5):

```markanto-example
inline.label.superscript-literal-backtick
[x ^a`b^ c](u) `d`
.
canonical
```

A syntax error: the alt holds the footnote reference `[^n]` (rules 5 and 2):

```markanto-example
inline.label.script-and-reference
![^[^n]&](u)

[^n]: Note.
.
syntax error
```

Text, the bare URL `https://x.org/a`, text (rule 6):

```markanto-example
inline.label.bare-url-stop
[see https://x.org/a]
.
normal mode only, written:
[see <https://x.org/a>]
```

A link: the first `~` has no partner in the wrapper (a wrapper's content):

```markanto-example
inline.label.wrapper-bounds-tilde
[a <i>x~2</i>~ b](u)
.
normal mode only, written:
[a *x\~2*~ b](u)
```

A link to `u`, then text, a code span and text (a wrapper's content):

```markanto-example
inline.label.wrapper-bounds-subscript
[a <i>~x</i>`~`](u) `y` z](v)
.
normal mode only, written:
[a *\~x*`~`](u) `y` z](v)
```

A link to `u` whose text is the emphasis `[`, then text (a wrapper's content):

```markanto-example
inline.label.wrapper-bounds-opener
[<i>[</i>](u) b](v)
.
normal mode only, written:
[*\[*](u) b](v)
```

A link to `u`; the `]` in the wrapper is text (a wrapper's content):

```markanto-example
inline.label.wrapper-hides-close
[a <i>b] c</i> d](u)
.
normal mode only, written:
[a *b\] c* d](u)
```

A syntax error: the label would cross the wrapper (a wrapper's content):

```markanto-example
inline.label.wrapper-crossing
[a <i>b](u) c</i>
.
syntax error
```

``[`[^n]` syntax](u)`` stays a link whose text is a code span.

```markanto-example
inline.label.code-with-reference
[`[^n]` syntax](u)
.
canonical
```

The caret in the emphasis has no partner in that wrapper's content. The
following code span belongs to the link label.

```markanto-example
inline.label.wrapper-bounds-caret
[a <i>^x</i>`^ b] c` d](u)
.
normal mode only, written:
[a *\^x*`^ b] c` d](u)
```

A label bracket immediately followed by `(` **commits** to direct link / image
recognition: from a `](` (or `![…](`) on, the parenthesised group must be a
well-formed destination and optional title as defined below. A malformed group
— an unescaped space or line break in a bare destination, unbalanced
parentheses, a title that is neither `"…"`, `'…'`, nor `(…)`, or any other
deviation from the grammar — is a syntax error (10.12, error 10.1), **not** a
literal-text fallback. This is intentionally stricter than CommonMark, which
reparses such a sequence as plain text; the diagnostic therefore names the
fault and, for a space, the angle form or `%20` that writes it (7.8). A `]`
that is **not** immediately followed by `(` never commits and stays literal.

Destination and title are parsed with the CommonMark 0.31.2 grammar: the
destination is the angle form `<…>` or the bare form (non-space, non-control
characters with balanced or backslash-escaped parentheses); a title is
`"…"`, `'…'`, or `(…)`. Backslash escapes and entity / numeric character
references are resolved inside the destination and the title exactly as
CommonMark 0.31.2 resolves them there, **after** the token structure has been
established (10.4) and subject to the same scalar/control filter as text
(§10.8.1): a reference whose decoded value would fall outside the permitted
domain stays literal. The semantic `href` / `src` / `title` strings hold the
**unescaped, reference-decoded** value and must contain no CR, no LF, and no
other C0 or C1 control character (U+0000–U+001F, U+007F–U+009F) except tab; a
value outside that domain is invalid semantic AST. An **empty** destination is
permitted (`[label]()` and `[label](<>)` both yield an empty `href` / `src`);
`#identifier` and `$identifier` destinations (§5.3) are ordinary bare
destinations, stored verbatim.

Canonical serialisation:

- an **empty** destination is written as the angle form `<>`;
- a non-empty destination is written **bare** when it contains no `<` and no
  Unicode whitespace character — ASCII space, tab, and every other character
  with the Unicode `White_Space` property — and its parentheses are balanced;
  otherwise it is written in the angle form `<…>`. A destination value may
  legally contain a tab (it is the one C0/C1 character the domain admits) or
  another Unicode whitespace character; because the bare-destination scanner
  stops at every whitespace character, such a value has a canonical surface
  only in the angle form, where the scanner reads through to the closing `>`;
- a backslash escapes the minimum needed: in the bare form an unbalanced `)` or
  `(` and a literal `\`; in the angle form a literal `<`, `>`, or `\`; in either
  form an `&` **only** when it begins a sequence that would be decoded as an
  entity or numeric character reference on re-parse (a bare `&` not followed by
  such a reference is written unescaped);
- a `title`, when present, is written as `"…"` (double quotes,
  `\"` and `\\` escaped, and `&` escaped under the same reference-only rule)
  with one ASCII space before the opening quote. An empty-string title is valid
  and canonical (`[x](u "")`); it is a distinct AST state from an absent title.

### 10.6 Nesting and emphasis fallback

For the 0.6.0 target, see §1.3. Step 2 revises this section.

Inline nodes nest only where their individual grammars permit it; crossing
or overlapping delimiters are invalid. An opener of the same kind directly
inside an open node of that kind (`*a *b* c*`, `*(*foo)`, `<i>a <i>b</i> c</i>`)
is error 10.7; its diagnostic names the opener found and the escape of 10.8
that writes it as text — `\*\*` for `**`, not `\*` alone, which leaves an
overlapping `*` — or, for a wrapper, `\<i>` (7.8).

`<i>...</i>` and `<b>...</b>` map directly to the existing `Em` and `Strong`
semantic nodes. They are serialization fallbacks: the formatter uses
`*...*` / `**...**` whenever that delimiter form is unambiguous and
round-trip-safe, and retains/emits `<i>` / `<b>` only when needed to preserve
the AST.

Parser input may therefore contain:

```text
<i>simple</i>
```

while canonical output is normally:

```text
*simple*
```

The HTML renderer maps `Em` and `Strong` semantically to `<em>` and
`<strong>` regardless of which Markanto source surface produced the node.
Generic Markdown degradation of `<i>`/`<b>` is intentionally not identical
to Markanto's semantic renderer mapping.

Wrapper containment is explicit: `<i>` and `<b>` may contain ordinary inline
content and may contain each other where the resulting `Em`/`Strong` AST is
valid; kindless inline `<m>` may contain ordinary inline content including
`<i>`/`<b>`. Typed resource `<m>` contains exactly its primary Markdown link
and, for block resources, the optional caption from 4.5; it may not contain
other MIB wrappers around or beside that primary resource.

### 10.7 Line breaks

For the 0.6.0 target, see §1.3. Step 2 revises this section.

In multiline-capable block content, `Em`, `Strong`, `Deletion`, `Mark`,
kindless `MetadataSpan`, and direct-link label / image-alt content may
cross a paragraph line ending and preserve it as `SoftBreak`.
A blank line or block boundary ends the paragraph. Headings, table cells,
attributions, footnote definitions and block-resource labels, alts and
captions each own a single line, including their nested inline content.
Inline code folds each soft line ending to one ASCII space (10.9).
`Insert` and `Obsolete` are line-local at every nesting depth (10.10).
The atomic values of `Sup` and `Sub` stay on one line (10.3).

```markanto-example
inline.multiline.mark
==a
b==
.
canonical
```

With a soft break between the carets, the superscript scan leaves both as
text.

```markanto-example
inline.multiline.atomic-script
^a
b^
.
canonical
```

A soft line ending counts as whitespace for flanking (10.3). The runs in
`x == y` and `a -- b` can neither open nor close. An option prefix and a
later decrement on different lines stay literal. On one line the same runs
enclose obsolete text.

```markanto-example
inline.line-local.option-and-decrement
Use --flag here
and decrement i-- later

Use --flag here and decrement i-- later

x == y and a -- b
.
normal mode only, written:
Use \--flag here
and decrement i-- later

Use --flag here and decrement i-- later

x == y and a -- b
```

Write the option as inline code or escape its first hyphen for literal text.

```markanto-example
inline.line-local.literal-option
Use `--flag` here and decrement i-- later

Use \--flag here and decrement i-- later
.
canonical
```

A trailing backslash produces the canonical `HardBreak` under the conditions
below. No inline construct may cross it.
Two or more trailing ASCII spaces before LF are accepted as a hard break in
normal mode and normalised to `\`.

Spaces before the trailing backslash are tolerantly permitted but removed;
no space is permitted after the backslash.

A trailing backslash — or two or more trailing ASCII spaces, normalised to the
backslash form — is a `HardBreak` carrier **only** when the line has
non-whitespace content before it **and** is followed by another non-blank line
of the same paragraph. Otherwise the backslash is a **literal backslash** in
that line's text and the trailing spaces are trivia and are removed.
Consequently a `HardBreak`, like a `SoftBreak`, is never the first or last
inline child of a `Paragraph`, and two break nodes are never adjacent.

There is no alternate project-wide hard-line-break semantic mode.

### 10.8 Escaping

For the 0.6.0 target, see §1.3. Step 2 revises this section.

A backslash followed by escapable ASCII punctuation neutralises the immediate
following character and produces that literal character:

```text
! " # $ % & ' ( ) * + , - . / : ; < = > ? @ [ \ ] ^ _ ` { | } ~
```

The escape is local to exactly one character. Block recognition observes
escaped characters before deciding whether a marker run is structural. In
particular, any escaped `_` within a candidate `___` run prevents lined
fence recognition, so `\___`, `_\__`, and `__\_` all produce literal
`___`.

A backslash before a character outside the escapable set remains a literal
backslash. There is no heading-specific `\n` escape. `\\` produces a
literal backslash.

Canonical output writes a literal backslash as `\\` only before escapable
punctuation and where a single `\` would be read as a hard break (§10.7);
elsewhere it writes a single `\`. Text `\` alone is written `\`, `a\b` stays
`a\b`, and `\.` is written `\\.`.

The formatter inserts escapes only where needed to preserve the semantic AST.
When one escape is sufficient to neutralise a multi-character structural marker
run, canonical serialization escapes the **leftmost character whose escaping is
sufficient to prevent that structural recognition**. Thus `\___` is canonical
for a literal baseline `___`; `_\__` and `__\_` are tolerated normal-mode
surfaces for the same literal text but are noncanonical in strict mode. The same
leftmost-effective rule applies to other multi-character structural sequences,
**including a delimiter that would otherwise open a paired construct**: canonical
output escapes the fewest characters that stop the recognition, and among
equally few the set whose first escape stands furthest left. A run of one
delimiter character that Text shares with a structural delimiter is decided as
one run. The minimum is taken for each such run and for each opener by itself,
deciding the text from its end toward its start: an escape the rule places in
one run is not traded for fewer escapes in a neighbouring run or at a later
closing character.

Brackets are the exception: their escape stands where the reader decides them
(10.5.1), at the `]` wherever a `]` can carry it. The formatter walks the
brackets of each inline sequence of its output from the left, with the list of
open brackets of 10.5.1; a table cell is such a sequence (12.3).

1. The opening bracket of a link or image of the tree is added to the list;
  its `](` takes it out.
2. Each opening square bracket of Text is added to the list.
3. A closing square bracket of Text is written `\]` where, written plain,
  it would answer a bracket that it does not answer in the tree: where the
  last bracket of the list opens a link or image of the tree; and directly
  before `(` while a bracket is open in its sequence, or in a wrapper's
  content in one around it. Where the content of a paragraph or of a
  footnote definition would begin with a definition-like label (10.5) or
  with `[^id]:` (11), the `]` that ends the label is written `\]` and the
  label is read anew, as long as that `]` is a `]` of Text: Text
  `[a]: b]: c` is written `[a\]: b\]: c`. Where it is not, the `[` that
  begins the content is written `\[` instead, and none of those `]`. Where
  that `[` opens a link or image of the tree, as in a link whose text begins
  with the code span `` `a]: b` ``, no escape keeps the line from being read
  as a definition by CommonMark: it is written as it stands, and the reader
  reports it (10.5). A `\]` leaves the list as it is; any other `]` of Text
  takes out the last bracket of the list.
4. A pending opening bracket of Text that was added after the opener of a
  link or image of the tree and is still in the list at that link's or image's
  `](`, or any `[` of Text still in the list at a superscript or subscript
  whose brackets do not pair within it, is written `\[`. The walk is then
  made once more with those brackets escaped, and the `]` after them are
  decided anew.
5. A `[^identifier]` of Text that would be a footnote reference (10.5.1,
  rule 2) is written `[\^identifier]`, unless step 3 writes its `]` as `\]`.

Thus Text `[[[](` is written `[[[\](`, Text `x [a] [b](u)` is written
`x [a] [b\](u)`, a link whose text is `a [b] c` is written `[a [b] c](u)`, and
one whose text is `[a](b)` is written `[\[a\](b)](u)`. Text `[x](u)` before
the superscript `]` is written `\[x](u)^]^`: with its `[` escaped, no bracket
is open at its `](`. Text `[^n]` is written `[\^n]`, also in a link's text:
`[[\^n]](u)`. At the start of a paragraph, Text `[a]: b` is written `[a\]: b`,
Text `[`, the emphasis `a` and Text `]: b` are written `[*a*\]: b`, and Text
`[^n]: b` is written `[^n\]: b`; the footnote content Text `[a]: b` is written
`[^n]: [a\]: b`; Text `[` before the code span `` `a]: b` `` is written
``\[`a]: b` ``. In a table row each cell is a sequence of its own: Text `[` in
one cell and Text `](u)` in the next are written `| [ | ](u) |`.

- `*x*` → `\*x*` (not `\*x\*`): with the opener neutralised the trailing `*` is
  an unmatched delimiter and resolves to literal text.
- `--x--` → `\--x--`, `++x++` → `\++x++`, `==x==` → `\==x==`: a single `-` / `+`
  / `=` is not a delimiter, so neutralising one character of the opener is
  enough.
- `_x_` / `__x__` → `\_x_` / `\__x__`: `_` is a word character, so the trailing
  underscore cannot flank and re-open.
- `**x**` → `\*\*x**` and `~~x~~` → `\~\~x~~`: **both** characters of the opener
  are escaped. A lone `*` left after `\*` can still re-open by flanking, and a
  lone `~` is itself the subscript delimiter (`~x~`) — it would pair with a
  later `~` in the value or with the opener of an adjacent `Sub` / `Deletion`.

This holds regardless of how the literal text arose (a source escape, or an
entity that decoded to a delimiter character): the semantic AST carries no
entity/escape provenance, so a given `Text` value has exactly one canonical
surface.

### 10.8.1 HTML entities

For the 0.6.0 target, see §1.1. Step 2 revises this section.

Named, decimal, and hexadecimal HTML entities are recognised in normal text.
For named references, Markanto 0.3.2's exact normative mapping is committed as
`data/html-named-character-references-v0.1.0.json`; keys are entity names
without `&`/`;`, and source recognition uses `&NAME;`. Implementations may
compile that mapping into another representation but must accept exactly the
same names and decoded Unicode strings. Runtime HTML parsers or a mutable
network registry are not normative. Decimal/hexadecimal references do not
depend on that table.
The AST stores the decoded Unicode character. Canonical output prefers direct
Unicode unless an entity or escape is required for unambiguous serialization.
It uses a backslash escape (§10.8) where one keeps the character literal.
Otherwise — the character is not escapable punctuation, or the reader would
still see markup after the backslash — it writes a character reference: the
shortest name in the table that decodes to exactly that character, the last in
ASCII order among equally short names, and a decimal reference `&#N;` where no
name exists. Thus the reference for `<` is `&lt;` (not `&LT;`), for U+00A0
`&nbsp;` (not `&NonBreakingSpace;`), for `_` `&lowbar;`, and for `y` `&#121;`:
Text `é` before a `Mark` and Text `y` after it, where both would stop the
delimiters from flanking, are written `&eacute;==x==&#121;`.

Structure is recognised before entity decoding. A decoded entity never
retroactively opens Markanto markup.

A numeric reference is `&#` followed by one to seven decimal digits and `;`,
or `&#x` / `&#X` followed by one to six hexadecimal digits and `;`. Any other
spelling (no digits, too many digits, a missing `;`) is not a numeric reference
and stays literal text.

An entity — named or numeric — is decoded **only if** its decoded string is
composed of valid Unicode scalar values (no lone surrogate, nothing above
U+10FFFF) and contains **no C0 or C1 control character** (U+0000–U+001F,
U+007F–U+009F) **except tab** (U+0009). Otherwise it is **not** recognised as an
entity: its source characters remain literal text, exactly as an unknown entity
name does, **with no diagnostic**, and its literal form is canonical. This is
the one qualification to "accept exactly the same names and decoded strings"
above. In the committed table it affects only `&NewLine;`; among numeric
references it covers `&#0;`, surrogates, out-of-range values, and CR/LF
(`&#10;`, `&#13;` and their hexadecimal spellings). `&Tab;` (→ tab) and
`&#x1F600;` (→ an emoji) decode normally. Consistent with
structure-before-decoding, a decoded entity never becomes a physical
`SoftBreak` or `HardBreak`.

### 10.9 Inline code with variable backtick delimiters

For the 0.6.0 target, see §1.3. Step 2 revises this section.

Inline code is begun by an opener of one or more immediately consecutive
backticks and closed by a backtick run of **the same length** before the
containing block ends.

````text
`inline code`
``code with ` backtick``
```code with `` two backticks```
````

Formal model:

```ebnf
inlineCode    = backtickRun codeContent backtickRun
backtickRun   = "`" { "`" }
codeContent   = codeChar, { codeChar }
codeChar      = ? any character before the containing block boundary ?

(* Semantic condition: opener and closer must have exactly the same run length. *)
```

Rules:

- Opener and closer have exactly the same number of backticks.
- Content is non-empty; an empty `InlineCode.value` is not canonically representable.
- The content may contain shorter or longer backtick runs, as long as no run
  is recognised as exactly a matching closer.
- The content is treated verbatim — no token recognition and no backslash
  escaping.
- A physical line ending inside inline code is accepted only when it is a
  `SoftBreak` of the same open block, and collapses to one ASCII space in
  `InlineCode.value`; canonical output is therefore always one line.
- In a fenced body, an exposed Grid separator or the container's closer
  between the two delimiter runs ends the paragraph, and the opening run
  stays unclosed (2.7.7, step 1).
- An opener without a matching closer of the same length is a syntax error;
  the diagnostic says that `` \` `` writes a literal backtick (7.8).
- The scanner first determines the length of the opening run and then
  searches left to right for the next run of exactly the same length.
- The formatter chooses the **shortest** backtick run longer than any
  contiguous backtick run occurring in the content; at least one backtick.
- Boundary spaces use a reversible protection rule so every valid
  `InlineCode.value` has a unique canonical representation. If, after zero or
  more leading ASCII spaces in the AST value, the next character is a
  backtick, the formatter prepends **one additional protective ASCII space**.
  The symmetric rule applies at the end: if the last non-space boundary
  character after zero or more trailing ASCII spaces is a backtick, one
  additional protective ASCII space is appended.
- When parsing a code span, after locating the matching delimiter run, the
  parser removes exactly one leading protective ASCII space if the interior
  begins with one or more ASCII spaces followed by a backtick; it removes
  exactly one trailing protective ASCII space under the symmetric condition.
  No other boundary whitespace is removed.
- Consequently real leading/trailing spaces remain semantic. For example AST
  values `` `code` `` and ``  `code`  `` serialize with one and three boundary
  spaces respectively inside the delimiter pair and parse back distinctly.

Examples of the canonical choice:

````text
AST content: code
Canonical:   `code`

AST content: code with ` backtick
Canonical:   ``code with ` backtick``

AST content: `code`
Canonical:   `` `code` ``

AST content:  `code`  (one real leading and trailing space)
Canonical:   ``  `code`  ``

AST content: two backticks (``)
Canonical:   ``` `` ```
````

### 10.10 Unclosed tokens

For the 0.6.0 target, see §1.3. Step 2 revises this section.

For `*`, `_`, `**`, `__`, `~~`, `--`, `++`, and `==`, resolve an unmatched
opener by its permitted boundary.

1. Determine the boundary from the owning context and the token (10.7). In a
  multiline run, an open `++` or `--` expires at the physical line end even when
  that line ends inside a descendant span, link label, image alt or inline code.
  A multiline opener, including `==`, can remain open until the block
  boundary. A label, image alt or MIB wrapper bounds its own content. A hard
  break ends the run. In a single-line owning context the physical line end
  is the boundary for both.
2. At the boundary, resolve the unmatched openers that end there left to right
  as literal Text in normal mode. A matched multiline descendant keeps its
  SoftBreak, and inline code keeps the space it reads for the line end (10.9).
  Consumed input is never reconsidered.
3. Read a matching delimiter run on a later line as an ordinary run (10.3)
  after its line-local opener has expired. It can open a new span, and the
  overlap and direct-nesting rules of 10.6 apply in both modes.

For a valid inline sequence, the formatter escapes any resulting literal
opener, and strict mode rejects the original unescaped surface as
noncanonical. This holds for every literal delimiter that
could open its construct, also where another token comes next and no closer
follows: Text `*` before the code span `` `c` `` is written ``\*`c` ``. A
delimiter that cannot open stays plain: `2 * 3`, `a*b`, `snake_case_name`.

```markanto-example
inline.line-local.break-in-emphasis
++*a
b*++
.
normal mode only, written:
\++*a
b*++
```

```markanto-example
inline.line-local.break-in-code
--`a
b`--
.
normal mode only, written:
\--`a b`--
```

```markanto-example
inline.line-local.later-run-overlaps
*++`a
b`++*
.
syntax error
```

```markanto-example
inline.multiline.break-in-emphasis
==*a
b*==
.
canonical
```

```markanto-example
inline.multiline.break-in-code
*==`a
b`==*
.
normal mode only, written:
*==`a b`==*
```

```markanto-example
inline.multiline.hard-break
==a\
b==
.
normal mode only, written:
\==a\
b==
```

A heading ends before the following paragraph.

```markanto-example
inline.multiline.heading-boundary
# ==a
b==
.
normal mode only, written:
# \==a

b==
```

An open highlight obeys the same nesting and overlap rules across a soft
break as on one line (10.6).

```markanto-example
inline.multiline.crossing
==*a
b==*
.
syntax error
```

Other committed tokens — including inline code, inline math, direct-link
groups, and MIB wrappers — remain syntax errors when unclosed.

**Exception:** a single `^` or `~` for which the atomic sup/sub
scan finds no valid partner with non-empty, whitespace-free content is
treated as ordinary literal text — even in strict mode. This concerns e.g.
`~/.bashrc`, `5~10`, `Ctrl ^C`, and `a ~ b`. Longest-match precedence checks
`~~` before this single-`~` exception; an unmatched `~~` uses the paired-
delimiter fallback above.

### 10.11 Underscore, hyphen, caret, and tilde

For the 0.6.0 target, see the exception table in §1.2. Step 2 revises this section.

The em/strong wrappers from 10.6 change no meaning of these delimiter runs.
They are an additional, attribute-free surface only for the existing
`Em`/`Strong` nodes and become canonical in particular where a star delimiter
would not round-trip because of word-character flanking. In multiline-capable
block content they may span a `SoftBreak` under §10.7; their owning context and
the `HardBreak` rule remain authoritative.

`_…_` and `__…__` are accepted in normal parser mode with their classic
Markdown semantics:

- `_em_` → `Em` → canonical `*em*`
- `__strong__` → `Strong` → canonical `**strong**`

For underscores, the CommonMark flanking rules apply. In particular,
underscores within alphanumeric words open or close no markup:

```text
snake_case       → literal text
Version_2        → literal text
_em_             → Emphasis
__strong__       → Strong
```

In strict mode `_em_` and `__strong__` are not permitted, with exactly one
exception: `__…__` is canonical as an immediate `Strong` child of an `Em`
written with `*…*`, so that `Em → Strong` can be serialised unambiguously as
`*__…__*`. `Strong → Em` is still written as `***…***`.

**Special case em dash:** `--` is a valid `Obsolete` opener (`<s>`, 10.2)
only if the preceding and the immediately following character are not `-`.
Three or more consecutive hyphens (a common ASCII substitute for the em dash
in running text, e.g. "this is --- I think --- my opinion") are never a
struck opener and stay running text — otherwise every such em-dash pair
would otherwise look like paired-delimiter syntax.

**Special case caret — superscript:** `^sup^` is an atomically
scanned single-character token. Opener and closer are subject only to the
whitespace condition from 10.3, not to word-character flanking: `mc^2^`,
`10^6^`, and `1^st^` are therefore superscript. The content is non-empty, contains no `^`,
contains no Unicode whitespace at all, and is stored as plain text; nested
inline markup is not recognised within it. If the scanner finds no such
partner, the single `^` stays literal, even in strict mode. The double token
`^^…^^` is not part of Markanto; runs of
multiple carets have no double form of their own and are checked as a
sequence of single characters. `^` still does not collide with
`[^identifier]`, because the footnote reference is checked before this atomic scan
(10.4, 11.4).

**Special case tilde — subscript vs. strikethrough:** a single
`~sub~` follows the same atomic, word-character-independent, whitespace-free
content rule as caret and its value contains no `~`: `H~2~O` becomes subscript, `~/.bashrc` and `a ~ b`
stay literal. `~~deleted~~` by contrast stays fully within the general
word-character flanking and unmatched-delimiter fallback rule. The scanner rule "longest
match wins" still checks `~~` first at a position with at least two tildes.
Block recognition wins over inline (15.1): a line whose logical content **begins**
with a run of three or more tildes is a block code/math fence (2.4) — with or
without a following language token, and an unclosed one is a syntax error, never
an inline fallback. The inline `~~~q~~~` path applies only **within** paragraph
text (`p ~~~q~~~ r`), where the stack-aware longest/specific mechanism yields
`Deletion` wrapping an atomic `Sub`. The atomic content rule still applies to the
sub child there: `p ~~~a b~~~ r` is a syntax error and may not produce a
validator-invalid sub node.

`.` alone has no inline meaning; subscript uses `~sub~` and is not tolerated (see chapter head).

### 10.12 Error cases

For the 0.6.0 target, see §1.3. Step 2 revises this section.

| No. | Description | Example |
| --- | --- | --- |
| 10.1 | Unclosed committed non-delimiter token, or an unescaped unmatched paired delimiter in strict mode (10.10) | `` `no end `` / `*no end` (strict) |
| 10.2 | Overlapping tokens | `**a *b** c*` |
| 10.3 | Empty token content | `****` (closed directly) |
| 10.4 | Inline code without a matching backtick run | ``` ``no end` ``` |
| 10.5 | *(removed — `\q` is treated as a literal backslash, not an error, see 10.15)* |  |
| 10.6 | Token crosses a forbidden boundary (`HardBreak`, block end, or single-line owner) | `# *Line 1` followed by `Line 2*` |
| 10.7 | Same-kind direct nesting | `**a **b** c**` |
| 10.9 | *(removed — an unclosed `++` is literal text in normal mode and an error in strict mode only, see 10.1)* |  |

### 10.13 Canonical formatting

For the 0.6.0 target, see §1.3. Step 2 revises this section.

- Prefer `*...*` for `Em` and `**...**` for `Strong` whenever they round-trip
  safely.
- Use `<i>...</i>` and `<b>...</b>` only when the star form cannot preserve
  the AST unambiguously.
- Tolerated `_..._` / `__...__` input normalises to the preferred canonical
  surface subject to the same round-trip rule.
- `Deletion` serializes as `~~...~~`; `Obsolete` serializes as `--...--`.
- Canonical hard breaks use a trailing `\`.
- Escapes are emitted only where required, using the leftmost-effective rule of 10.8.

### 10.14 Conversion to CommonMark/GFM

Core Markdown delimiter surfaces degrade directly. `<i>`/`<b>` are retained
as HTML-like unknown/native inline tags by many Markdown processors and keep
their contents visible, but their generic HTML semantics (`i`/`b`) are not
identical to Markanto's semantic `Em`/`Strong` mapping. A semantic exporter
should therefore convert the AST to `<em>`/`<strong>` or safe Markdown
emphasis rather than relying on literal MIB fallback tags.

### 10.15 Inline design constraints

The inline grammar intentionally favours ordinary Markdown first, with MIB
fallbacks only where canonical round-trip requires them. Raw HTML is not an
escape hatch.

## 11. Footnotes

### 11.1 Purpose

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Footnotes allow notes and source credits that do not interrupt the reading
flow. The content of a footnote is exclusively inline — no blocks, no lists,
no containers.

### 11.2 Syntax

For the 0.6.0 target, see the footnote rules in §§1.2–1.3. Step 1 revises this section.

**Reference in the text:**

```text
This is a sentence with a footnote.[^1]
Or with a descriptive identifier.[^source]
```

**Definition:**

```text
[^1]: The footnote text as inline content.
[^source]: Inline markup is permitted: *italic*, **bold**, `code`.
```

Formally:

```regex
Reference:  \[\^([a-zA-Z0-9_-]+)\]
Definition: ^\[\^([a-zA-Z0-9_-]+)\]: (.+)$
```

### 11.3 Rules

For the 0.6.0 target, see the footnote rules in §§1.2–1.3. Step 1 revises this section.

- Identifiers consist of letters, digits, `-`, and `_`. No spaces.
- Identifiers are case-sensitive: `[^Source]` ≠ `[^source]`.
- Several references to the same identifier are permitted — the definition
  appears only once in the output.
- Exactly one definition per identifier is permitted. A second definition of
  the same case-sensitive identifier is recognised syntax but a **semantic
  error**; neither first-wins nor last-wins resolution exists.
- Definitions stand at the end of the document or directly after the
  paragraph that references them — the formatter normalises to the end of
  the document.
- A reference without a definition is a **semantic error**: the reference
  token is syntactically valid but the document-level relation is incomplete.
- A definition without a reference produces a warning (not an error).
- Content: inline-only. No blocks, no lists, no further footnotes.
- Footnotes may be referenced within quote regions, lists, and fenced
  containers. The definition always stands at document level.

### 11.4 Collision freedom

For the 0.6.0 target, see the footnote label rule in §1.2. Step 2 revises this section.

Collision freedom relies on scanner priority (10.4): the structured footnote
reference `[^…]` is recognised before generic `^` delimiter handling. Only
when the complete footnote-reference pattern fails does the scanner fall back
to ordinary inline parsing.

### 11.5 Numbering

Numbering in the output is in order of first occurrence in the text —
regardless of the identifier. The identifier is for the author, the number
for the reader.

### 11.6 Example

```text
Markanto[^markanto] is a semantic authoring superset of Markdown.

It was created by Michael Kortstiege[^mko].

[^markanto]: A semantic authoring superset of Markdown.
[^mko]: Creator and maintainer.
```

### 11.7 Canonical formatting

For the 0.6.0 target, see the footnote rules in §§1.2–1.3. Step 1 revises this section.

- Reference directly on the word, no space before it: `sentence.[^1]` not
  `sentence. [^1]`. In normal mode, ASCII whitespace immediately before a
  footnote reference is tolerated source trivia and is discarded before the
  semantic AST is built; both spellings therefore produce the same AST.
  A space or tab written as a character reference is content, and no surface
  keeps it there: a `Text` that ends in a space or tab directly before a
  `FootnoteReference` is not a valid semantic AST, and a source that would
  give one is a **semantic error** in both modes.
- Definitions at the end of the document — order:
  1. Referenced definitions: in order of their first reference in the text
  2. Unreferenced definitions: ascending lexicographic order by Unicode scalar value of the identifier. Because identifiers are ASCII-only this is exactly ASCII byte order; they remain at the end and produce a validator warning.
- Exactly one space after the colon in the definition.

```markanto-example
footnotes.reference.character-reference-space-invalid
Text.&#32;[^note]

[^note]: Note.
.
semantic error
```

`Document.footnotes` is itself in this canonical order. A differently ordered
array is not a valid semantic AST; the formatter does not reorder or repair it,
and semantic equality does not special-case footnote order.

### 11.8 Conversion to CommonMark/GFM

Footnotes are supported by GitHub (a GitHub extension) but are not part of
the formal GFM specification. Export to GitHub Markdown: structurally
lossless — inline markup in the footnote content (`*em*`, `==mark==` etc.)
is converted to CommonMark equivalents. CommonMark (without an extension)
has no footnotes; export as a superscript number with an anchor link.

### 11.9 Import from CommonMark/GFM

For the 0.6.0 target, see §1.3. Step 1 revises this section.

GitHub footnotes can be imported directly. Multi-line footnote definitions
with block elements are normalised to inline — not lossless if block
elements are present.

---

## 12. Tables

### 12.1 Purpose

Tables present tabular data with rows and columns. Cell contents are inline-only
— no blocks, lists, containers, or Grid geometry. As in GFM, table cells
have **no rowspan or colspan syntax**. Markanto's `^` / `<` span metaphor
belongs exclusively to the explicit fenced Grid subgrammar (§2.7.7).

### 12.2 Syntax

For the 0.6.0 target, see §1.3. Step 1 revises this section.

GFM 0.29 pipe-table syntax is the lexical baseline, with the stricter Markanto
row-shape and tokenisation rules below:

```text
| Column 1 | Column 2 | Column 3 |
|----------|----------|----------|
| Cell 1   | Cell 2   | Cell 3   |
| Cell 4   | Cell 5   | Cell 6   |
```

**Alignment** via a colon in the separator line:

```text
| Left     | Centre    | Right  |
|:---------|:---------:|-------:|
| Text     | Text      | Text   |
```

### 12.3 Rules

#### 12.3.1 Recognition and extent

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Apply these steps on logical lines (7.3). GFM 0.29-gfm §4.10, examples
201–202 illustrate block interruption and a pipe-free continuation. Markanto
recognises the block starts of 15.1 and requires pipe evidence in each row.

1. Establish the owner and remove its structural prefixes. The header,
  separator and each body row belong to the same sequence, including the
  same quote level and list item. A changed level, sibling item, dedent or
  enclosing boundary ends the owner's input here.
2. Apply steps 1 through 9 of 15.1 to the candidate header. An active
  closer, blank, postfix, lined or fenced container, code or math fence,
  comment, heading, thematic break, quote, list or document footnote
  takes its ordinary reading. At the table step, the header needs at least
  one exposed pipe and at least one cell by the row cut in 12.3.2.
3. Inspect only the next logical line of this owner. It must contain a pipe
  and consist entirely of separator cells. Apply the trailing-blank and
  outer-delimiter rules of 12.3.2 before checking the cells. Each
  cell holds one or more ASCII hyphens with an optional colon at each
  end. ASCII spaces or tabs may surround the marker.
  Test this grammar directly, even when the marker and a space at the
  beginning of this second line would introduce a list on their own.
4. If either line fails recognition, continue ordinary dispatch at the
  candidate, including the resource and paragraph steps of 15.1. Otherwise
  consume both lines and commit to a table. Read the header cells and take
  one alignment from each separator cell. A cell error or width mismatch
  in a committed table is an error with no paragraph fallback.
5. For each further line, stop at the end of the sequence, a blank, an
  enclosing boundary, a well-formed postfix or a well-formed block start
  at this baseline (15.1, steps 1–9 and 11). Skip table confirmation.
  A malformed opener, such as a list marker missing its space, an invalid
  block-ID suffix or a lined header with an invalid TYPE, has no claim on
  the line. A remaining line with at least one exposed pipe and at least
  one cell is a body row. Read its cells and check its width.
6. Leave the first declined line unconsumed for its owner. The owner can
  attach an immediate ID, finish a quote before its attribution, or
  dispatch a sibling block. In normal mode a sibling can follow directly.
  Strict mode separates siblings by the rules of their sequence (2.5).

**Width invariant.** A table has one or more columns. The header, separator
and every body row have equal cell counts. A short or long row in a committed
table is a syntax error. There may be zero body rows. A separator-shaped
body row has ordinary inline cells.

| Colons on the marker | Alignment | Canonical separator cell |
| --- | --- | --- |
| Neither | Default | `---` |
| Left | Left | `:---` |
| Right | Right | `---:` |
| Both | Centre | `:---:` |

```markanto-example
tables.context.quote-table
> | A | B |
> | --- | --- |
> | 1 | 2 |
.
canonical
```

```markanto-example
tables.context.list-table
- Data:

  | A | B |
  | --- | --- |
  | 1 | 2 |
.
canonical
```

```markanto-example
table.owner.quote-level
> a|b
> > |-|-|
.
canonical
```

```markanto-example
table.owner.lost-prefix
> a|b
|-|-|
.
normal mode only with advisory warning, written:
> a|b

|-|-|
```

```markanto-example
table.owner.list-sibling
- a|b
- |-|-|
.
canonical
```

```markanto-example
table.owner.list-dedent
- p
  | A |
  | --- |
| b |
.
normal mode only, written:
- p

  | A |
  | --- |

| b |
```

```markanto-example
table.owner.item-needs-introduction
- A | B
  --- | ---
.
syntax error
```

At a fresh block start, structural markers take their ordinary priority. A
pipe in a lined title belongs to the title. A pipe in its TYPE is an error.

```markanto-example
table.confirmation.heading
# a|b
|-|-|
.
normal mode only, written:
# a|b

|-|-|
```

```markanto-example
table.confirmation.list-before-alignment
- Left | Right
--- | :---
.
normal mode only, written:
- Left | Right

--- | :---
```

```markanto-example
containers.lined.typed-header-collision-table
| A | B |
___

Content
___
.
syntax error
```

```markanto-example
table.confirmation.lined-title
X | T
___

x
___
.
canonical
```

```markanto-example
table.confirmation.footnote
See[^n]

[^n]: a | b
|-|-|
.
normal mode only, written:
See[^n]

|-|-|

[^n]: a | b
```

```markanto-example
table.confirmation.resource
![a|b](u)
|-|-|
.
normal mode only, written:
| ![a | b](u) |
| --- | --- |
```

An exposed pipe is required on each opening line even for a single column.
A hyphen-only underline still has its paragraph reading in 2.1.

```markanto-example
table.confirmation.pipe-free-header
A
|---|
.
canonical
```

```markanto-example
table.confirmation.pipe-free-separator
| A |
---
.
syntax error
```

```markanto-example
table.confirmation.one-edge-per-line
A|
|-
.
normal mode only, written:
| A |
| --- |
```

```markanto-example
table.confirmation.lone-pipe
|
|-|
.
canonical
```

```markanto-example
table.confirmation.empty-header
||
|-|
.
normal mode only, written:
|  |
| --- |
```

```markanto-example
tables.separator.mixed-edge-pipes
| A | B
| --- | ---
| 1 | 2
.
normal mode only, written:
| A | B |
| --- | --- |
| 1 | 2 |
```

```markanto-example
table.indent.header
 |A|B|
|-|-|
  |x|y|
.
normal mode only, written:
| A | B |
| --- | --- |
| x | y |
```

```markanto-example
table.indent.separator
|A|B|
  |-|-|
  |x|y|
.
normal mode only, written:
| A | B |
| --- | --- |
| x | y |
```

```markanto-example
table.indent.both
   |A|B|
 |-|-|
  |x|y|
.
normal mode only, written:
| A | B |
| --- | --- |
| x | y |
```

```markanto-example
table.indent.four-spaces
    |a|b|
|-|-|
.
syntax error
```

```markanto-example
table.confirmation.list-like-separator
a|b
- | -
.
normal mode only, written:
| a | b |
| --- | --- |
```

```markanto-example
table.confirmation.malformed-marker
a|b
|-|: :|
.
canonical
```

```markanto-example
tables.rows.separator-more-cells-invalid
| A |
| --- | --- |
.
syntax error
```

```markanto-example
table.short-body-row-invalid
| A | B |
| --- | --- |
| 1 |
.
syntax error
```

When a block interrupts a table, it keeps its opening line regardless of
how many columns that line would have supplied as data.

```markanto-example
table.body.heading
| A |
| --- |
# a|b

| A | B |
| --- | --- |
# a|b
.
normal mode only, written:
| A |
| --- |

# a|b

| A | B |
| --- | --- |

# a|b
```

```markanto-example
table.body.list
| A | B |
| --- | --- |
- a|b

| A |
| --- |
- a|b
.
normal mode only, written:
| A | B |
| --- | --- |

- a|b

| A |
| --- |

- a|b
```

```markanto-example
table.body.quote
| A |
| --- |
> a|b

| A | B |
| --- | --- |
> a|b
.
normal mode only, written:
| A |
| --- |

> a|b

| A | B |
| --- | --- |

> a|b
```

````markanto-example
table.body.fence
| A | B |
| --- | --- |
~~~ a|b
z
~~~

| A |
| --- |
~~~ a|b
z
~~~
.
normal mode only, written:
| A | B |
| --- | --- |

```a|b
z
```

| A |
| --- |

```a|b
z
```
````

```markanto-example
table.body.container
| A |
| --- |
::: Box a|b
x
:::
.
normal mode only, written:
| A |
| --- |

::: Box a|b
x
:::
```

```markanto-example
table.body.resource
| A |
| --- |
![a|b](u)
.
normal mode only, written:
| A |
| --- |

![a|b](u)
```

```markanto-example
table.body.comment
| A |
| --- |
<!-- a|b -->
.
normal mode only, written:
| A |
| --- |

<!-- a|b -->
```

```markanto-example
table.body.header-and-separator-as-data
| A |
| --- |
| B |
| --- |
.
canonical
```

```markanto-example
table.body.footnote
See[^n]

| A |
| --- |
[^n]: a | b
.
normal mode only, written:
See[^n]

| A |
| --- |

[^n]: a | b
```

```markanto-example
table.body.apparent-id
| A | B |
| --- | --- |
{#a|b}
{x} | {y}
.
normal mode only, written:
| A | B |
| --- | --- |
| {#a | b} |
| {x} | {y} |
```

```markanto-example
table.body.malformed-markers
| A | B |
| --- | --- |
-1 | 2
1.a|b
:--- | ---:
.
normal mode only, written:
| A | B |
| --- | --- |
| -1 | 2 |
| 1.a | b |
| :--- | ---: |
```

```markanto-example
table.body.invalid-lined-type
| A |
| --- |
| x |
___

Content
___
.
normal mode only, written:
| A |
| --- |
| x |

___

Content
___
```

```markanto-example
table.with-id
| A |
| --- |
| x |
{#table}
.
canonical
```

```markanto-example
tables.context.followed-by-paragraph
| A |
| --- |
| x |
Text.
.
normal mode only, written:
| A |
| --- |
| x |

Text.
```

```markanto-example
table.body.escaped-only
| A |
| --- |
a\|b
.
normal mode only, written:
| A |
| --- |

a|b
```

```markanto-example
table.body.lone-pipe
| A |
| --- |
|
.
normal mode only, written:
| A |
| --- |

|
```

```markanto-example
table.body.separator-as-data
| A |
| --- |
|-|
.
normal mode only, written:
| A |
| --- |
| - |
```

A table can end at its owner’s boundary without a blank line.

```markanto-example
table.owner.attribution
> | A |
> | --- |
-- who
.
canonical
```

```markanto-example
table.owner.lined
___

| A |
| --- |
___
.
canonical
```

```markanto-example
table.owner.grid-cell
:::
| A |
| --- |
--
x
:::
.
canonical
```

#### 12.3.2 Row cut and cell reading

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Use the raw logical line, before inline or entity decoding.

1. Discard trailing ASCII spaces and tabs. A leading pipe at the baseline
  or after one to three ASCII spaces is an optional outer delimiter. Further
  spaces or a tab before that pipe belong to the first field.
2. Cut at each exposed pipe. A pipe is exposed when the consecutive
  backslashes immediately before it number zero or an even number. An
  exposed pipe at the end of the trimmed line is a trailing outer delimiter.
  Ignore the fields outside the outer delimiters. When the same pipe serves
  as both outer delimiters, the row has no cells. Keep the empty cell between
  any two adjacent delimiters, including two adjacent outer pipes.
3. Trim Unicode edge whitespace from each cell. Start a fresh single-line
  inline sequence there (10.5.1). Within each carrier read the table escape
  `\|` as one content pipe, once, and apply that carrier's ordinary escape
  rules as below. Entities in Text decode after the cut (10.8.1). Strip
  decoded Text edge whitespace as in 7.7.
4. End all inline state at the cell boundary. A cut through a committed
  destination, code span, math span or wrapper can leave it unclosed. Read
  unmatched brackets and fallback delimiters by 10.5.1 and 10.10–11.
  A bracketed URL cut before its closing angle leaves the opening angle
  as Text. A following bare URL can still be recognised in that cell
  (13.2, 13.2a). A cell containing just `^` or `<` has ordinary inline meaning.
5. To write, first spell each carrier with its ordinary escapes. Then
  protect each content pipe in that spelling with one backslash. Finally
  add the cell padding and structural pipes (12.4).

| Carrier | Reading within the cell |
| --- | --- |
| Text, including labels and wrapper content | Ordinary punctuation escapes apply. A pair of backslashes can supply a literal backslash before a protected pipe. |
| Direct destination and title, quoted MIB attribute | The field's own escapes apply (10.5.1, 4.7). A backslash pair and a protected pipe can likewise encode a backslash followed by a pipe. |
| Bare MIB attribute | A protected pipe supplies a pipe. Other backslashes are outside the bare value grammar (4.7). |
| Code, inline math, URL autolink, superscript and subscript | Preserve backslashes other than the table pipe escape. The value domain excludes a backslash immediately followed by a pipe, for every length of backslash run. This applies to parsed and supplied trees. |

```markanto-example
table.delimiter.paired-backslashes
| a \\| b | c |
| --- | --- | --- |
.
normal mode only, written:
| a \ | b | c |
| --- | --- | --- |
```

```markanto-example
table.cell.compact-empty
|a||b|
|-|-|-|
.
normal mode only, written:
| a |  | b |
| --- | --- | --- |
```

```markanto-example
table.cell.entities
| &#124; | a&#92;|b |
|-|-|-|
.
normal mode only, written:
| \| | a\ | b |
| --- | --- | --- |
```

```markanto-example
table.delimiter.before-label-pairing
| [a | b](u) |
| --- | --- |
.
canonical
```

```markanto-example
table.delimiter.cut-destination
| [x](a|b) |
| --- | --- |
.
syntax error
```

```markanto-example
tables.delimiter.escaped-pipe-in-code
| A | B |
| --- | --- |
| `a\|b` | z |
.
canonical
```

```markanto-example
table.cell.bare-url-escaped-pipe
| https://x.org/a\|b |
| --- |
.
normal mode only, written:
| <https://x.org/a\|b> |
| --- |
```

```markanto-example
table.delimiter.cut-url-angle
|<https://x.org/a|c|
|-|-|
.
normal mode only, written:
| <<https://x.org/a> | c |
| --- | --- |
```

```markanto-example
tables.delimiter.raw-pipe-in-sup-splits
| A | B |
| --- | --- |
| x^a|b^ | z |
.
syntax error
```

```markanto-example
table.span-shaped-markers-literal
| A | B | C |
| --- | --- | --- |
| x | < | y |
| ^ | ^ | z |
.
canonical
```

The literal-value restriction applies even when three source backslashes
protect the pipe from cutting the row.

```markanto-example
tables.delimiter.sup-backslash-value-before-pipe
| A | B |
| --- | --- |
| x^a\\\|b^ | z |
.
syntax error
```

```markanto-example
table.cell.backslash-before-pipe-code
| `a\\\|b` |
| --- |
.
syntax error
```

```markanto-example
table.cell.backslash-before-pipe-math
| $`a\\\|b`$ |
| --- |
.
syntax error
```

```markanto-example
table.cell.backslash-before-pipe-sub
| x~a\\\|b~ |
| --- |
.
syntax error
```

```markanto-example
table.cell.backslash-before-pipe-url
| <https://x.org/a\\\|b> |
| --- |
.
syntax error
```

The semantic table model is positional and contains no span geometry:

```text
Table {
  alignments: NonEmptyArray<Alignment>
  head: TableRow
  body: Array<TableRow>
}

TableRow {
  cells: Array<TableCell>       // length == alignments.length
}

TableCell {
  children: Array<InlineWithoutBreak>
}
```

### 12.4 Canonical formatting

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Canonical tables use compact GFM-style cells without display-width padding:

```text
| Name | Value | Unit |
| --- | ---: | --- |
| Width | 100 | px |
| Height | 50 | px |
```

Both outer pipes are present. Place one ASCII space between each cell's
content and either pipe, including for an empty cell. Use the alignment
spellings in 12.3.1. The writer refuses a cell value outside the domain
in 12.3.

Canonical rows use no display-width padding. Their spelling is independent
of grapheme width, terminal, font and locale. GFM reads the same row and
column shape. The inline meanings follow the respective languages (12.6).

In a paragraph, protect text that would otherwise confirm a table across
two lines. Inside a table, decide label escapes within each cell (10.8).

```markanto-example
table.paragraph.separator-after-paired-backslashes
a \\\| b
--- | ---
.
normal mode only, written:
a \\| b
\--- | ---
```

```markanto-example
table.escape.independent-cell-close
| [ | \](u) |
| --- | --- |
.
normal mode only, written:
| [ | ](u) |
| --- | --- |
```

### 12.5 Collision freedom

For the 0.6.0 target, see §1.3. Step 1 revises this section.

GFM 0.29-gfm §4.10, example 200 uses a pipe escape within inline content.
Markanto decides the cut by backslash parity (12.3). cmark-gfm can protect
a pipe after an even nonzero run. In canonical rows a structural pipe is
separated from the content by a space and every content pipe has an odd
backslash run before it.

`^` and `<` intentionally have no special table-cell role; authors who need
merged cells use fenced Grid syntax. This keeps ordinary pipe tables graceful
and prevents a familiar GFM surface from silently acquiring layout semantics.

### 12.6 Conversion to CommonMark/GFM

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Structurally lossless for the table shape itself. Markanto is stricter than GFM
about body-row cell counts, so not every GFM
table source is directly valid Markanto. Markanto-specific inline semantics in
cells are converted by their ordinary inline export rules.

### 12.7 Import from CommonMark/GFM

For the 0.6.0 target, see §1.3. Step 1 revises this section.

Import uses the GFM header width (GFM 0.29-gfm §4.10, examples 203–204).
Supply explicit empty cells at the end of a short body row. For each cell
discarded from a long row, report a `content-dropped` diagnostic at that input
cell (16.4). Write the resulting rectangular table by 12.4. Core parsing
applies the width invariant of 12.3.

---

## 13. Autolinks

### 13.1 Purpose

For the 0.6.0 target, see §1.3. Step 2 revises this section.

Autolinks make bare URLs and email addresses in running text clickable — a
short form for a direct Markdown link without its own link text. AST node:
`Autolink { kind: 'url' }` or `Autolink { kind: 'email' }`. The
parser recognises URL autolinks in two surface forms — bracketed (13.2) and
bare (13.2a) — both producing the same `Autolink { kind: 'url' }` node;
email autolinks remain valid only in the bracketed form.

### 13.2 Syntax (bracketed)

For the 0.6.0 target, see §1.3. Step 2 revises this section.

```text
<https://example.org>
<https://example.org/path?query=value>
<user@example.org>
```

Formally:

```regex
<(https?://[^\s<>]+)>
<([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})>
```

### 13.2a Syntax (bare)

For the 0.6.0 target, see the GFM profile in §1.1. Step 2 revises this section.

```text
More on this at https://example.org/path.
Details (see https://example.org/spec#chapter-13) in the appendix.
```

Recognition: the literal `http://` or `https://` at an opener position valid
per 10.3 (character before S or P, not W) triggers the scan. Markanto's opener
rule is its own; it does **not** claim to import the complete GFM extended-
autolink recognition grammar. The scanner greedily reads the longest
contiguous run containing neither Unicode whitespace, `<`, nor `>`, then applies the
GFM 0.29 **extended autolink path validation** rules:

1. **Trailing punctuation:** repeatedly split off trailing `?`, `!`, `.`, `,`,
  `:`, `*`, `_`, or `~` characters.
2. **Parentheses:** if the remaining run ends in `)` and contains more `)` than
  `(` overall, split unmatched trailing `)` characters until the counts no
  longer have an excess closing parenthesis.
3. **Entity-like semicolon:** if the remaining run ends in `;` and the suffix
  immediately before it is `&` followed by one or more ASCII alphanumeric
  characters, split off that complete `&name;` suffix. A semicolon not in this
  entity-like shape remains part of the URL.

These operations are deterministic post-processing of the greedily-read token;
they require no competing parse/backtracking.

After all trailing-punctuation processing, the remaining value is validated
again against the bracketed URL body `https?://[^\s<>]+`. If it does not match,
the triggered candidate is a syntax error rather than literal-text fallback;
otherwise a formatter could not reproduce that literal `http://`/`https://`
prefix without changing its semantics. Bare and bracketed URL forms thus
produce exactly the same canonically representable value domain.

```text
(see https://example.org/path)   → autolink "https://example.org/path", ")" stays text
More: https://example.org.       → autolink "https://example.org", "." stays text
https://example.org/a(b)         → autolink "https://example.org/a(b)" — parentheses balanced, nothing trimmed
https://example.org/a(b))        → autolink "https://example.org/a(b)", last ")" stays text
```

No link text, no title — as with the bracketed form. Bare email autolinks
(email addresses without `<…>`) do **not** exist — email autolinks remain
valid only in the form 13.2 (higher false-positive risk with mere
`word@word.tld` recognition in running text, e.g. in code examples or
handles).

### 13.3 Rules

For the 0.6.0 target, see §1.3. Step 2 revises this section.

- Autolinks are inline elements — they stand in running text.
- The URL or email address is treated literally — no inline markup within.
  This also applies to the bare form: reserved characters such as `_`, `~`,
  `-`, `:`, `/` within a recognised bare URL are not interpreted as markup.
- No link text possible — use `[Link text](URL "Title")` for that.
- Only `https://` and `http://` as URL schemes — no `ftp://`, `mailto:`,
  etc. Applies to both surface forms.
- Email addresses are rendered as a `mailto:` link; bracketed form only
  (13.2), no bare recognition.
- Spaces within the `<…>` are not permitted.
- Bare URLs (13.2a) are additionally subject to trailing-punctuation
  trimming; whitespace ends the run in any case.
- Literal display without linking (recognised automatically neither
  bracketed nor bare): use an inline-code span (`` `http://example.org` ``)
  — code spans have higher scanner priority (10.4) and prevent
  any further inline recognition.

### 13.4 Distinction from the direct Markdown link

|  | Autolink | Markdown link |
| --- | --- | --- |
| Link text | no | yes |
| Title | no | yes |
| Inline markup in the text | no | yes |
| Writing effort | minimal | explicit |

Autolinks are the short form for bare URLs; the full form is the direct
Markdown link.

### 13.5 Canonical formatting

For the 0.6.0 target, see §1.1 and the open writer question in §1.2. Step 3 revises this section.

- Autolinks always with `<` and `>` — no bare URLs without delimiters. This
  also applies: the bare form (13.2a) is pure **parser
  tolerance** on reading, never canonical output.
  `format(parse("See https://example.org."))` produces
  `See <https://example.org>.` — the same "read tolerantly, write
  canonically" principle as for other tolerated forms in this specification
  (core principle 1).
- No spaces between `<` and the URL.

### 13.6 Conversion to CommonMark/GFM

Direct export — CommonMark and GFM support the same `<URL>` syntax.

### 13.7 Import from CommonMark/GFM

For the 0.6.0 target, see §1.1 and the open writer question in §1.2. Step 3 revises the canonical spelling.

Direct import. Bare URLs (the GFM autolink extension) are already recognised
natively by the regular parser (13.2a) — no import-specific
special handling needed. The canonical formatting normalises as always to
`<URL>` (13.5), regardless of whether the source was imported or hand-written.

---

## 14. Mathematics

### 14.1 Purpose

Mathematical expressions are written in LaTeX syntax and displayed by a
renderer. Markanto adopts the `` $`…`$ `` syntax
introduced by GitLab and confirmed by GitHub — it prevents collisions with
dollar signs in running text. AST-semantically, `InlineMath` or `MathBlock`
arises.

### 14.2 Inline math

```text
This holds for $`E = mc^2`$ in physics.
The Pythagorean theorem: $`a^2 + b^2 = c^2`$.
```

Formally: `` $`…`$ `` — the backtick span protects the LaTeX content
literally (no inline markup parsing), `$` is the semantic signal to the
renderer.

**Rules:**

- Content is treated literally — no escaping, no inline markup.
- No space between `$` and `` ` ``.
- Not across line boundaries.
- No empty content.
- The literal closing sequence `` `$ `` cannot occur inside `InlineMath.value`;
  the first such sequence closes the construct and no inline-math escape exists.

### 14.3 Block math

````text
```math
\left( \sum_{k=1}^n a_k b_k \right)^2
\leq
\left( \sum_{k=1}^n a_k^2 \right) \left( \sum_{k=1}^n b_k^2 \right)
```
````

```` ```math ```` is a canonical code-fence info string — the same mechanism as
```` ```javascript ````, but with math rendering instead of syntax highlighting.
No container of its own needed.

**Rules:**

- Content is literal — no parsing.
- `MathBlock.value` follows the same fenced-literal newline rule as
  `CodeBlock.value` (2.4): the physical LF immediately preceding the closing
  fence is structural and excluded from the semantic value; earlier LFs
  between content lines are preserved.
- The renderer processes the content directly.
- Multi-line expressions are permitted.

### 14.4 Collision freedom

`$` alone in running text (prices, shell variables) is not a math trigger —
only `` $` `` opens inline math. This is the decisive advantage over `$…$`:
`$100` and `$PATH` are never math.

### 14.5 Rendering

The choice of mathematics rendering library is outside Markanto Core. A
renderer may use KaTeX, MathJax, native math support, or another implementation
without changing the document AST.

### 14.6 Conversion to CommonMark/GFM

GitHub supports both syntaxes (a GitHub extension, not formal GFM) — export
is lossless. CommonMark without an extension: no math support, export as a
code block.

---

## 15. Summary block grammar

This chapter collects recognition rules already defined normatively in the
preceding chapters. It does not introduce additional semantics.

### 15.1 Block recognition priority

For the 0.6.0 target, see chapter 1. Step 1 revises this section.

On each logical content baseline, a parser recognises structurally specific
blocks before falling back to paragraph text. The relevant order is:

1. active literal/fenced closer belonging to the current context;
2. blank line;
3. a legal context-dependent postfix for the just-completed construct, including
  quote attribution, block-resource caption, or block ID where permitted;
4. confirmed lined container (anonymous `___` or header + lookahead);
5. fenced container `:::`;
6. code/math fence or HTML comment construct;
7. ATX heading;
8. thematic break;
9. quote/list/footnote structural openers;
10. confirmed table (only when step 9 did not already claim the first line);
11. standalone block resource;
12. paragraph.

See 7.3.1 for the collisions in this order. A line that is the active closer
for the current container/literal context cannot simultaneously serve as
lookahead confirmation for a nested typed lined container or any competing
opener. For a table already open at this baseline, apply the body-row
test of 12.3.1, step 5. In a fenced body, an exposed Grid separator ends
the current slot at step 1, together with the closer (2.7.7, step 2).

### 15.2 Container summary

For the 0.6.0 target, see chapter 1. Step 1 revises this section.

```ebnf
linedFence = "_", "_", "_", { "_" } ;
fencedFence    = ":", ":", ":", { ":" } ;

linedHead  = TYPE, [ " ", TITLE ] ;
fencedOpen     = fencedFence, [ " ", TYPE, [ " ", TITLE ] ] ;
```

Canonical opener and closer fence length is exactly three. In normal mode an
opener run of length `n >= 3` is closed only by a same-character run of length
`m >= n` on the same logical baseline. A canonical lined opener is followed
by exactly one blank line before its first content block; normal mode accepts
zero or multiple blank lines there and normalises them to one, while strict mode
requires exactly one. `TYPE` is NFC-normalised and excludes Unicode whitespace,
control characters, `<`, `>`, `[`, `]`, `{`, `}`, `|`, `\`, and `` ` ``.
`TITLE` is a non-empty literal remainder after one ASCII space and exists only when `TYPE` exists.

Lined recognition:

```text
[linedHead LF]
linedFence LF
[blank-line(s) in normal mode; exactly one in canonical form]
content
linedFence LF
```

The header is optional only for the anonymous form and, when present, is
confirmed by the immediately following lined fence. The closer begins on
the same logical content baseline as its opener. A lined container may contain any number of fenced containers as direct children,
freely mixed with ordinary direct content; no deeper Markanto-container nesting is
permitted.

Fenced recognition:

```text
fencedOpen LF
content
fencedFence LF
```

A fenced container may not contain another Markanto container. Both forms
contain at least one block; empty containers are invalid.

### 15.3 Resource summary

For the 0.6.0 target, see chapter 1. Step 1 revises this section.

```ebnf
mKind = "video" | "audio" | "embed" | "download" ;
mOpen = "<m", [ " ", mKind ], { " ", attribute }, ">" ;
```

Context rules:

- kindless `<m attrs>Text</m>` is inline and requires at least one attribute;
- image identity comes from `![...](...)`; kindless `<m>` may add image
  metadata;
- `video`, `audio`, and `embed` are block-only and contain exactly one
  Markdown link as primary content;
- `download` contains exactly one Markdown link and may be inline or block;
- inline/block-capable resources are block resources exactly when the primary
  resource occupies the complete logical line apart from its optional wrapper
  and caption;
- a block resource may carry one caption: trailing `\`, LF, then one full
  emphasis line whose outer emphasis delimiters are syntax-only caption
  carriers;
- typed-content mismatches are errors, never heuristic reinterpretations.

### 15.4 Attribute summary

```ebnf
attribute   = key, "=", value ;
value       = bareValue | quotedValue ;
quotedValue = '"', { quotedChar | '\\"' | '\\\\' }, '"' ;
```

Bare values are non-empty and exclude Unicode whitespace, `"`, `'`, `\`, `<`,
and `>`. Empty string is `""`. Duplicate keys are errors. Unknown bare keys
are errors; application annotations use lowercase-only `data-*` names and
cannot carry indispensable Core meaning.

Canonical opener order: kind, Core attributes sorted by ascending ASCII byte
order of the key, then `data-*` attributes sorted by ascending ASCII byte order
of the full key.

### 15.5 Canonicalisation summary

For the 0.6.0 target, see chapter 1. Step 1 revises this section.

- containers: fences canonicalise to exactly three characters;
- lined/fenced `form` is preserved as semantic authorial register;
- `*...*` / `**...**` are preferred over `<i>` / `<b>` whenever safe;
- hard breaks canonicalise to trailing `\`;
- tables use compact unpadded GFM-style serialization and have no cell-span semantics;
- structural escapes use the leftmost-effective canonical position;
- explicit block IDs are preserved;
- generated IDs, automatic slugs, renderer theme hooks, and concrete parser
  resource budgets are outside Core.

## 16. CommonMark/GFM import

### 16.1 Status

CommonMark/GFM import is **reference tooling, not Core** (8.1). It is a
one-directional pipeline stage that runs *before* the Markanto parser:
it consumes CommonMark 0.31.2 / GFM 0.29-gfm source and emits canonical
Markanto source text, together with a list of conversion diagnostics. It never
runs as a parser mode and never changes the Markanto AST of source that the
Markanto parser already accepts.

The per-construct subsections 2.4, 3.21, 9.16, 11.9, 12.7 and 13.7 are normative for the
individual transforms; this chapter states the shared contract.

### 16.2 Pipeline

1. Parse the input with a standards-conforming CommonMark/GFM parser into a
  CommonMark AST.
2. Apply the construct transforms below.
3. Serialise the result as canonical Markanto source (the same canonical form
  the Markanto formatter would produce).
4. Return that source plus an ordered list of conversion diagnostics.

The output is plain Markanto source. Re-parsing it with the Markanto parser in
strict mode must succeed and must be byte-stable under the formatter.

### 16.3 Construct transforms

For the 0.6.0 target, see chapter 1. Step 1 revises this section.

When a Markanto parent cannot hold a converted block at its position, the
importer keeps the block's source text as a literal paragraph there. It reports
`unrepresentable` at the block's input position and names the block type and
parent in the message.

Where the construct fits, the following transforms apply.

| CommonMark/GFM input | Import result |
| --- | --- |
| reference link/image `[text][label]`, `[text][]`, `[text]` + `[label]: dest "title"` | resolved to the direct form `[text](dest "title")` / `![alt](dest "title")` with a `resolved` diagnostic, and the definition line dropped. An unresolved reference is indistinguishable from ordinary bracket text after standards-conforming CommonMark parsing (it is not a link node); it is left as its literal text with no diagnostic, matching CommonMark. Removing an unused definition emits `source-structure-loss`. |
| lazy continuation inside a block quote | every belonging physical line receives the full explicit quote prefix (3.21) |
| Setext heading | converted to the equivalent ATX heading |
| indented code block | converted to a fenced code block |
| fenced code block | Import keeps trimmed meta, omits empty meta, and reports `content-dropped` for refused meta, including meta on `math` (2.4). For an unrepresentable language it preserves the source as literal code with `unrepresentable`. |
| `_`-form thematic break | converted to `---` |
| `***`/`___` mixed or padded thematic break | converted to `---` |
| trailing-space hard break | converted to the canonical trailing `\` |
| CRLF / lone CR / BOM | CRLF and lone CR become LF, and an initial BOM is removed. |
| raw HTML block | Dropping a block emits `content-dropped`. Keeping it as literal text emits `semantic-degradation`. |
| raw inline HTML | Removing inline markup or keeping it as literal text emits `semantic-degradation` for each inline HTML node. |
| autolink / bare URL | mapped to chapter 13 forms |

Any construct with no representable canonical Markanto form produces a
diagnostic rather than a guessed rewrite.

### 16.4 Diagnostics

For the 0.6.0 target, see the semantic model in §1.3. Step 1 revises this section.

Import diagnostics are a separate taxonomy from parser/validator diagnostics
(7.8). Each carries a source location in the *input*, a category and a
human-readable message. Import diagnostics never make the resulting Markanto
source invalid; they describe what the transform did.

| Category | Meaning |
| --- | --- |
| `normalised` | Equivalent syntax is rewritten, as when a Setext heading becomes an ATX heading. |
| `resolved` | A reference link or image is converted to direct form using its definition. |
| `source-structure-loss` | Source structure is removed or flattened, as when footnote blocks become inline content. |
| `semantic-degradation` | Content is retained with a change in meaning, as when HTML becomes literal text. |
| `content-dropped` | Content is discarded, such as a raw HTML block, a multiline reference title or a surplus table cell. |
| `unrepresentable` | A construct has no direct canonical Markanto representation in its context. |
