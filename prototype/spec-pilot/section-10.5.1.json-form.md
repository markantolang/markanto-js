#### 10.5.1 Direct link and image domain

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
3. **`[`, or `![` whose `[` does not begin a footnote reference by rule 2,**
  is added to the list.
4. **`]`**: if the list is empty, it is text. If `(` follows directly, it
  **commits**: the last bracket of the list and this `]` enclose the label or
  alt of a link or image, and the parenthesised group must be a destination
  with an optional title (below). Otherwise it and the last bracket of the
  list are text. Either way that bracket leaves the list.
5. **`^` or `~`** begins a superscript or subscript by 10.11, except while the
  list is not empty: then one whose content holds a `[` or `]` that does not
  pair within it (each `]` answering an earlier `[` of the content; escaped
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

Text holding the code span `` `](u)` `` (rule 1):

```markanto-example
{
  "id": "inline.label.destination-in-code",
  "spec": "10.5.1",
  "source": "[a `](u)` b\n",
  "expect": {
    "normal": {"valid":true,"canonical":"[a `](u)` b\n"},
    "strict": {"valid":true,"canonical":"[a `](u)` b\n"}
  },
  "semanticAst": {"type":"document","children":[{"type":"paragraph","children":[{"type":"text","value":"[a "},{"type":"inlineCode","value":"](u)"},{"type":"text","value":" b"}]}],"footnotes":[]}
}
```

A syntax error: a label holds no autolink (rule 1):

```markanto-example
{
  "id": "inline.label.autolink-bracket",
  "spec": "10.5.1",
  "source": "[a <https://x/]> b](u)\n",
  "expect": {
    "normal": {"valid":false,"diagnostics":[{"category":"syntax","severity":"error"}]},
    "strict": {"valid":false,"diagnostics":[{"category":"syntax","severity":"error"}]}
  }
}
```

A link whose text is `a [b] c` (rules 3 and 4):

```markanto-example
{
  "id": "inline.label.plain-bracket-pair",
  "spec": "10.5.1",
  "source": "[a [b] c](u)\n",
  "expect": {
    "normal": {"valid":true,"canonical":"[a [b] c](u)\n"},
    "strict": {"valid":true,"canonical":"[a [b] c](u)\n"}
  },
  "semanticAst": {"type":"document","children":[{"type":"paragraph","children":[{"type":"link","href":"u","children":[{"type":"text","value":"a [b] c"}]}]}],"footnotes":[]}
}
```

Text `[a `, then a link whose text is `b` (rule 4):

```markanto-example
{
  "id": "inline.label.last-opener-commits",
  "spec": "10.5.1",
  "source": "[a [b](u)\n",
  "expect": {
    "normal": {"valid":true,"canonical":"[a [b](u)\n"},
    "strict": {"valid":true,"canonical":"[a [b](u)\n"}
  },
  "semanticAst": {"type":"document","children":[{"type":"paragraph","children":[{"type":"text","value":"[a "},{"type":"link","href":"u","children":[{"type":"text","value":"b"}]}]}],"footnotes":[]}
}
```

A link around an image (rule 4):

```markanto-example
{
  "id": "inline.label.complete-nested-image",
  "spec": "10.5.1",
  "source": "[![alt](src)](href)\n",
  "expect": {
    "normal": {"valid":true,"canonical":"[![alt](src)](href)\n"},
    "strict": {"valid":true,"canonical":"[![alt](src)](href)\n"}
  },
  "semanticAst": {"type":"document","children":[{"type":"paragraph","children":[{"type":"link","href":"href","children":[{"type":"inlineImage","src":"src","alt":[{"type":"text","value":"alt"}]}]}]}],"footnotes":[]}
}
```

Two links: `2](a),[x` holds brackets that do not pair (rule 5):

```markanto-example
{
  "id": "inline.label.carets-in-links",
  "spec": "10.5.1",
  "source": "[x^2](a),[x^3](b)\n",
  "expect": {
    "normal": {"valid":true,"canonical":"[x^2](a),[x^3](b)\n"},
    "strict": {"valid":true,"canonical":"[x^2](a),[x^3](b)\n"}
  },
  "semanticAst": {"type":"document","children":[{"type":"paragraph","children":[{"type":"link","href":"a","children":[{"type":"text","value":"x^2"}]},{"type":"text","value":","},{"type":"link","href":"b","children":[{"type":"text","value":"x^3"}]}]}],"footnotes":[]}
}
```

A link whose text holds the superscript `[n]` (rule 5):

```markanto-example
{
  "id": "inline.label.paired-script-brackets",
  "spec": "10.5.1",
  "source": "[x^[n]^](u)\n",
  "expect": {
    "normal": {"valid":true,"canonical":"[x^[n]^](u)\n"},
    "strict": {"valid":true,"canonical":"[x^[n]^](u)\n"}
  },
  "semanticAst": {"type":"document","children":[{"type":"paragraph","children":[{"type":"link","href":"u","children":[{"type":"text","value":"x"},{"type":"sup","value":"[n]"}]}]}],"footnotes":[]}
}
```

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

The superscript `b[c](u)`: no bracket is open (rule 5):

```markanto-example
{
  "id": "inline.label.script-outside",
  "spec": "10.5.1",
  "source": "a^b[c](u)^\n",
  "expect": {
    "normal": {"valid":true,"canonical":"a^b[c](u)^\n"},
    "strict": {"valid":true,"canonical":"a^b[c](u)^\n"}
  },
  "semanticAst": {"type":"document","children":[{"type":"paragraph","children":[{"type":"text","value":"a"},{"type":"sup","value":"b[c](u)"}]}],"footnotes":[]}
}
```

A link whose text holds the superscript ``a`b``, then a code span (rule 5):

```markanto-example
{
  "id": "inline.label.superscript-literal-backtick",
  "spec": "10.5.1",
  "source": "[x ^a`b^ c](u) `d`\n",
  "expect": {
    "normal": {"valid":true,"canonical":"[x ^a`b^ c](u) `d`\n"},
    "strict": {"valid":true,"canonical":"[x ^a`b^ c](u) `d`\n"}
  },
  "semanticAst": {"type":"document","children":[{"type":"paragraph","children":[{"type":"link","href":"u","children":[{"type":"text","value":"x "},{"type":"sup","value":"a`b"},{"type":"text","value":" c"}]},{"type":"text","value":" "},{"type":"inlineCode","value":"d"}]}],"footnotes":[]}
}
```

A syntax error: the alt holds the footnote reference `[^n]` (rules 5 and 2):

```markanto-example
{
  "id": "inline.label.script-and-reference",
  "spec": "10.5.1",
  "source": "![^[^n]&](u)\n",
  "expect": {
    "normal": {"valid":false,"diagnostics":[{"category":"syntax","severity":"error"}]},
    "strict": {"valid":false,"diagnostics":[{"category":"syntax","severity":"error"}]}
  }
}
```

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

A link: the first `~` has no partner in the wrapper (a wrapper's content):

```markanto-example
{
  "id": "inline.label.wrapper-bounds-tilde",
  "spec": "10.5.1",
  "source": "[a <i>x~2</i>~ b](u)\n",
  "expect": {
    "normal": {"valid":true,"canonical":"[a *x\\~2*~ b](u)\n"},
    "strict": {"valid":false,"diagnostics":[{"category":"noncanonical","severity":"error"}]}
  },
  "semanticAst": {"type":"document","children":[{"type":"paragraph","children":[{"type":"link","href":"u","children":[{"type":"text","value":"a "},{"type":"em","children":[{"type":"text","value":"x~2"}]},{"type":"text","value":"~ b"}]}]}],"footnotes":[]}
}
```

A link to `u`, then text, a code span and text (a wrapper's content):

```markanto-example
{
  "id": "inline.label.wrapper-bounds-subscript",
  "spec": "10.5.1",
  "source": "[a <i>~x</i>`~`](u) `y` z](v)\n",
  "expect": {
    "normal": {"valid":true,"canonical":"[a *\\~x*`~`](u) `y` z](v)\n"},
    "strict": {"valid":false,"diagnostics":[{"category":"noncanonical","severity":"error"}]}
  },
  "semanticAst": {"type":"document","children":[{"type":"paragraph","children":[{"type":"link","href":"u","children":[{"type":"text","value":"a "},{"type":"em","children":[{"type":"text","value":"~x"}]},{"type":"inlineCode","value":"~"}]},{"type":"text","value":" "},{"type":"inlineCode","value":"y"},{"type":"text","value":" z](v)"}]}],"footnotes":[]}
}
```

A link to `u` whose text is the emphasis `[`, then text (a wrapper's content):

```markanto-example
{
  "id": "inline.label.wrapper-bounds-opener",
  "spec": "10.5.1",
  "source": "[<i>[</i>](u) b](v)\n",
  "expect": {
    "normal": {"valid":true,"canonical":"[*\\[*](u) b](v)\n"},
    "strict": {"valid":false,"diagnostics":[{"category":"noncanonical","severity":"error"}]}
  },
  "semanticAst": {"type":"document","children":[{"type":"paragraph","children":[{"type":"link","href":"u","children":[{"type":"em","children":[{"type":"text","value":"["}]}]},{"type":"text","value":" b](v)"}]}],"footnotes":[]}
}
```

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

``[`[^n]` syntax](u)`` stays a link whose text is a code span.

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
