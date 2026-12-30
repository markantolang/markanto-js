# Markanto for Markdown writers

Markanto is CommonMark with GitHub's extensions, and a few things more. Tables, task lists, `~~strikethrough~~`,
footnotes and bare `https://`, `www.` and e-mail links work as on GitHub. A document you wrote in CommonMark or GitHub's
Markdown reads the same in Markanto, except in the places below and in a few rare cases. The [specification](spec.md)
names them all (§1.1, §1.3) and is the full reference; this page is not normative.

## What reads differently

- **One `~` on each side is subscript:** `H~2~O`. GitHub strikes `~Hi~` through; in Markanto, strike with `~~Hi~~`.
- **`$` around a formula is maths:** `a $x^2$ b`. A price stays text: in `It costs $5 or $10.` a digit follows the
  second `$`. Write `\$` for a `$` that must stay text. Two `$` on each side read as well: alone in a
  paragraph, `$$x^2$$` is a block of maths; inside a sentence, it is a formula in the sentence.
- **`^` on each side is superscript:** `m^2^`.
- **`==` and `++` mark text:** `==marked==`, `++inserted++`.
- **`{#name}` at the end of a heading or paragraph is its id:** `## Title {#intro}`. A name used twice warns.
- **A few lines start a block of Markanto's own** (below): a line of `:::`, a line `___` under a one-line paragraph,
  a line starting with `: ` after a paragraph, a last paragraph of a quote starting with `-- `, and an `<m>` tag.
- **Emphasis works in Chinese, Japanese and Korean text** without spaces: `**인덱스(Index)**입니다`.
- **A URL in angle brackets inside a link's text stays text:** `[<https://a>](u)` links to `u`. HTML allows no link
  inside a link.
- **A backslash keeps an e-mail address as text:** `a\@b.de`. GitHub makes a link of it all the same.
- **A definition nothing uses is kept**, with a warning: a link reference definition or a footnote no reference
  names.

## A few things more

| Write | For |
| --- | --- |
| `H~2~O`, `m^2^` | subscript, superscript |
| `==marked==` | highlighted text |
| `++inserted++`, `~~deleted~~` | an edit: text added, text removed |
| `$x^2$` | a formula in a sentence (LaTeX) |
| `<m lang=fr>Bonjour</m>` | a language, or other metadata, for a part of the text |
| `## Title {#intro}` | an id of your own for a heading or paragraph |

A block of maths is a fence with `math`:

````markdown
```math
a^2 + b^2 = c^2
```
````

A picture alone in a paragraph is a block of its own. A caption follows it after a `\`, as one emphasised line:

```markdown
![Cat](cat.jpg)\
*Our cat in the garden*
```

A quote names its source in its last paragraph, after `--`:

```markdown
> The beginning of all progress is discontent.
>
> -- Thomas Edison
```

A container groups blocks under a type of your choosing, an optional title, and an optional id and attributes in
braces. It may stand anywhere, nested too:

```markdown
::: note Read this first {#a level=2}
Everything in here belongs to the note.
:::
```

A note as GitHub knows it is such a container too, of the type `note`, `tip`, `important`, `warning` or `caution`. It
stays a box on GitHub:

```markdown
> [!NOTE]
> Save your work first.
```

A title may follow the `]`. GitHub then shows a plain quote.

At the top level, a single line that starts with a letter, over `___`, opens a container that the next `___`
closes:

```markdown
Note Read this first
___

Body.
___
```

A definition list puts each definition after `: `, below its term:

```markdown
Apple
: A fruit.
: A company.
```

Video, audio, an embedded page and a download are a link in an `<m>`, alone in a paragraph:

```markdown
<m video preview=talk.jpg>[Talk](talk.mp4 "Our talk")</m>

<m download>[The whole text as PDF](text.pdf)</m>
```

An `<m>` may also carry `lang`, `group` and `data-*` attributes. Markanto gives `data-*` no meaning of its own: a
program that uses Markanto may, and its documentation names them.

## Formatting

A Markanto formatter writes each document in one spelling: `*emphasis*`, `-` for a list item, `---` for a break, `\`
for a line break, fenced code. It reads its writing back before it gives it, so formatting never changes what a
document means. In strict mode, a reader also warns where a document differs from that spelling.
