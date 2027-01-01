# @markantolang/parser

*Markdown stays nice, and becomes reliable.*

The reference implementation of **Markanto 0.6.0**, Markdown for documents that people, apps and AI read and write: a
reader, a canonical writer and a validator, without a runtime dependency.

Markanto is [CommonMark 0.31.2](https://spec.commonmark.org/0.31.2/) with GitHub's extensions, and a few things more:
ids, containers, definition lists, attributions, maths, sub- and superscript, highlights, metadata and media blocks.

- **Every text reads.** There are no syntax errors. A part that is likely a mistake gives a warning with its place.
- **It reads your Markdown as you know it.** It reads all 652 examples of CommonMark as they read with GitHub's
  extensions. 18 of them hold an image alone in a paragraph, which Markanto gives as a block of its own. The
  specification names [every exception](https://github.com/markantolang/spec/blob/v0.6.0/spec.md#13-exceptions).
- **It gives a typed tree, not HTML.** What becomes of the tree is up to your program.
- **It writes one canonical form.** The same tree gives the same text, and what is written reads back as the same tree.

Specification: <https://markanto.org/spec/> · Guide:
[Markanto for Markdown writers](https://github.com/markantolang/spec/blob/v0.6.0/guide.md) · Homepage:
<https://markanto.org>

## Install

```sh
npm install @markantolang/parser
```

It needs Node.js 24.18.0 or later, or Bun, and is an ES module.

## Use

```js
import { format, parse } from '@markantolang/parser';

const read = parse('Title\n=====\n\nWater is H~2~O.\n');
if (read.status !== 'ok') throw new Error(read.message); // a limit ran out

const [heading] = read.document.children;
heading.type; // 'heading'
read.annotations.forNode(heading);
// { start: { line: 1, column: 1, offset: 0 }, end: { line: 2, column: 6, offset: 11 } }

for (const { code, message, range } of read.warnings) {
  console.warn(`${range.start.line}:${range.start.column} ${code}: ${message}`);
}

const written = format(read.document);
if (written.status === 'ok') written.source; // '# Title\n\nWater is H~2~O.\n'
```

| Function | Gives |
| --- | --- |
| `parse(source, options?)` | the `document`, its `annotations` and its `warnings`; in strict mode also the `canonical` text |
| `format(document, budget?)` | the canonical `source` of a tree |
| `validate(document, budget?)` | whether a tree that you built or changed is sound |

Every result has a `status`. Look at it first:

| Status | From | Means |
| --- | --- | --- |
| `ok` | all | the work is done |
| `resource` | all | a limit ran out; `message` names it |
| `invalid` | `format`, `validate` | the tree breaks the conditions of the specification's §7.2; `problems` lists each with its `path` |
| `differs` | `format` | the canonical text of the tree would not read back as it; `block` and `path` name the place |

`format` never gives `ok` for a tree with a NUL character or a lone surrogate in a string, since both would read back as
U+FFFD. It gives `differs`, or `invalid` where the conditions rule the character out, as in an `id` or in raw HTML.

**The source** is a string or the bytes of a file (`Uint8Array`). Bytes that are not UTF-8 read as U+FFFD, with a
warning.

**Strict mode**, `parse(source, { strict: true })`, gives the same tree and one warning more when the source is not in
its canonical form: `canonical/differs`, or `writing/differs` where `format` gives `differs`. Without `writing/differs`,
the result has `canonical`, the text that `format` gives for its `document`. What the tree does not hold is missing in
it: before you write it over a file, look for the warnings `table/extra-cells` and `encoding/ill-formed`, and for NUL
characters in the source, which read as U+FFFD without a warning of their own.

**Limits.** `maxNodes`, `maxFrames` (how deep blocks nest, 1000 by default) and `maxSourceBytes` are options of `parse`.
`format` and `validate` take them as their `budget`.

**Positions** stand beside the tree, not in it. `line` and `column` start at 1, and `column` counts characters, not
UTF-16 code units. `offset` is the index in the source string: `source.slice(start.offset, end.offset)` is the text of
the range. For bytes, it is the index in what `new TextDecoder().decode(bytes)` gives.

**Destinations and attributes** have ranges of their own. `annotations.forUrl(node)` gives the one of the destination of
a link, an image, a definition or a media block, without the `<` and `>` around it. `annotations.forAttribute(node,
name)` gives the one of an attribute's value, without its quotes. So a program can change one destination and leave the
rest of the source as it is:

```js
const source = 'Read the [guide](old.md "Guide").\n';
const { document, annotations } = parse(source);
const link = document.children[0].children[1];
const { start, end } = annotations.forUrl(link);
source.slice(0, start.offset) + 'new.md' + source.slice(end.offset);
// 'Read the [guide](new.md "Guide").\n'
```

- Write what you put in as its place needs it: a destination with a space needs `<` and `>` around it.
- A link from a reference, such as `[guide][g]`, has no range. Its destination stands at its definition, which
  `definitions(document).link('g')` finds.
- For a bare address, the range is the address. The `url` can hold more: `http://www.example.com` for `www.example.com`.

**The tree** is plain data, described in [`src/ast.ts`](https://github.com/markantolang/markanto-js/blob/main/src/ast.ts)
and exported as TypeScript types. A link from a reference has its `url` and its `reference`: when you change the one,
change the definition too or remove the `reference`. `definitions(document)` finds the definition that a label binds
to: `definitions(document).link('a')`, or `.footnote('a')` for a footnote. `nodeFields` names the fields of each node
type that hold nodes, for a walk over the tree: `nodeFields.table` is `['head', 'body']`. `urlFields` names those that
hold a destination: `urlFields.link` is `['url']`. The attribute `preview` is no field, but it holds the URL of an image
too.

## Links to a heading

The tree has the ids that an author writes, such as `## Prices {#prices}`. Whether any other heading gets an
anchor, and which, is up to the program that renders the page. So `parse` cannot tell whether `[a](#prices)`
has a target. A program that makes the page knows its anchors: check the links there.

## The tree is not safe HTML

Raw HTML stands in the tree as `htmlBlock` and `htmlInline`, and a `url` can be any address, `javascript:` too. A
program that makes a page from a text it does not trust has to escape or drop the one and check the other.

## Commands

```sh
npx markanto check <file>...            # print each warning
npx markanto check --strict <file>...   # also say where a file is not canonical
npx markanto format <file>...           # write the canonical form into each file
npx markanto format --check <file>...   # write nothing, and say where a file would change
npx markanto format --stdout <file>     # print the canonical form instead
npx markanto format -                   # read standard input, and print its canonical form
```

The exit status is 0 for files in order, 1 for a finding and 2 when the command could not do its work. A finding is a
warning of `check`, a place that `format --check` would change, or a file that `format` cannot write. Front matter
between two lines `---` at the start of a file stays as it is. `check` reads standard input for `-` too.

`format` changes a file in place and keeps no copy of it. A file stays unchanged when something in it would
be lost: Markdown that is not UTF-8 or holds a NUL character, or text in a table row beyond the columns of the header.

## Coming from 0.5

0.6 is a new reader and writer for a new version of the language. The [changelog](CHANGELOG.md) lists what to change
in a program, and the specification
[what reads differently](https://github.com/markantolang/spec/blob/v0.6.0/spec.md#changes-from-032).

## Development

[CONTRIBUTING.md](CONTRIBUTING.md) says how to set up the repository and what `./check.sh`, the gate, runs. The reader
is a port of commonmark.js, and its GitHub extensions follow cmark-gfm
([notices](THIRD_PARTY_NOTICES.md)). The tests compare it with the recorded readings of both, run every example of the
specification, and count the reader's work, which grows linearly with the source for the known hard cases.

ISC, see [LICENSE](LICENSE).
