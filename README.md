# @markantolang/parser

> **This branch is the work toward 0.6.** This README still describes release 0.5.1 (Markanto 0.3.2) and is rewritten
> before the 0.6.0 release. `bun run soak` returns with the writer.

*Markdown stays nice, and becomes reliable.*

The reference implementation of **Markanto 0.3.2** — a parser, a semantic-AST
validator, and a canonical formatter for a Markdown variant.

**Read tolerantly, model strictly, serialise canonically.** CommonMark
standardises how Markdown is *read*; Markanto also standardises how it is
*written*. The parser accepts the loose Markdown people actually write, models
it in a strict semantic AST, and the formatter serialises **exactly one
canonical form per meaning**. Markanto-specific syntax is designed to degrade
gracefully — in a plain Markdown renderer it should lose its meaning, never its
readability.

Parsing, validation, canonical formatting, and diagnostics are separate
operations with separate result types; resource exhaustion is always distinct
from language invalidity.

- **Zero production dependencies.** `npm install @markantolang/parser` pulls
  nothing else.
- **Deterministic.** Forward-only scanning, bounded lookahead, no backtracking
  over competing interpretations, RE2-compatible expressions only.
- **Runtime-neutral.** Supports Node.js 24.18.0 or later and Bun. The semantic
  core uses no runtime-specific APIs.

Specification: <https://markanto.org/spec/>
([`markantolang/spec`](https://github.com/markantolang/spec)) · Homepage:
<https://markanto.org>

## Install

```sh
npm install @markantolang/parser
```

## Quickstart

```js
import { parse, format, validate } from '@markantolang/parser';

const source = '# Title\n\nSome **bold** text and a [link](https://example.org).\n';

const parsed = parse(source);
if (parsed.status !== 'ok') {
  // 'invalid'  — not a valid Markanto document (see parsed.diagnostics)
  // 'resource' — a resource budget was exceeded
  throw new Error(`parse: ${parsed.status}`);
}

// parsed.document is the semantic AST (see `src/ast.ts` for its shape).
const formatted = format(parsed.document);
if (formatted.status === 'ok') {
  console.log(formatted.source === source); // true — this input was already canonical
}

console.log(validate(parsed.document).status); // 'ok'
```

Every operation returns a tagged union — **branch on `status` before reading any
payload**. There is no thrown error and no inline error node for ordinary
failures.

| Operation | Call | `status` | Payload on success |
|---|---|---|---|
| Parse surface → AST | `parse(source, options?)` | `ok` \| `invalid` \| `resource` | `document`, `annotations` |
| AST → canonical surface | `format(document, budget?)` | `ok` \| `invalid` \| `resource` | `source` |
| Validate an AST | `validate(document, options?)` | `ok` \| `invalid` \| `resource` | — |
| Check surface canonicality | `checkCanonical(source)` | `canonical` \| `noncanonical` \| `invalid` \| `resource` | `canonical` (the corrected surface) |

`parse(source, { strict: true })` accepts **only** the canonical surface and
returns `invalid` with a `noncanonical` diagnostic otherwise. Default
(`strict: false`) accepts the documented tolerant surface.
`parse(source, { errorRecovery: true })` additionally returns a
`RecoveryDocument` (which may hold `ErrorBlock`s) on invalid input — it never
changes the AST of valid input.

Source positions are not fields of AST nodes; when you need them, read the
per-result `annotations` sidecar (`parsed.annotations`, only present on `ok`
and on recovery results). See
[`docs/PARSER_CONTRACT.md`](docs/PARSER_CONTRACT.md).

## Upgrading from 0.4.1 to 0.5.0

- Replace calls to `formatParsed` with `format`. Both `format` and `validate`
  now return `invalid` if the canonical source fails to read back as the supplied
  tree. A failure only the reading explains has a message beginning with
  `the written source`.
- Allocate a fresh object at each position when building trees. Reusing the
  same node, child array or attribute record makes a tree invalid.
- Reformat stored canonical source before checking it in strict mode. Language
  0.3.1 chooses canonical escapes for delimiter runs, backslashes, character
  references, literal openers and lines CommonMark would read as a link
  reference definition (`[a\]: b`). The earlier spellings still parse in
  normal mode.
- Recheck quote levels and adjacent lists (0.3.1 changes 1 and 2).
  A blanks-only quote line is empty and can preserve the previous content level.
  An outer empty quote line or an intervening footnote definition cannot separate
  two lists of the same kind.
- Compare the old and new trees of stored documents containing link or image
  brackets (0.3.1 change 3). Brackets are read in one pass from the left with
  a list of open brackets, as CommonMark's implementations do. Escapes,
  entities, code spans, inline math, bracketed autolinks and MIB wrappers are
  read whole first, and a wrapper's content is a sequence of its own.
  ``[a `]` b](u)`` and `[a [b] c](u)` now read as links, and so does
  `NewRegistry[T any, P PStringer[T]]()`, with an empty destination: write
  `\]` before `(` to keep such text. While a bracket is open, a superscript or
  subscript whose brackets do not pair within it is none, and a bare URL ends
  before a bracket. Reformatting alone can return identical
  bytes for a changed tree. [Link label boundaries](docs/PARSER.md#link-label-boundaries)
- Check tables whose rows hold a pipe inside a code span, link, wrapper or
  autolink (0.3.1 change 3). A row is cut into cells before inline syntax is
  read: a backslash pairs with the character after it, and every other `|`
  is a column delimiter. `` | `a|b` | `` now has two cells; write `\|` for a
  pipe in a cell. In a cell, a code span, inline math, autolink, superscript
  or subscript cannot hold a backslash directly before a pipe.
- Recheck emphasis wrappers around a delimiter that never closes (0.3.1
  change 4): `<i>a --b *c</i>` is now an error, as `<i>a *c</i>` was.
- Set `maxNodes` explicitly if you relied on the former 100,000-node validation
  or formatting limit. Parsing and writing share document limits of 100,000
  Grid slots and 2,000,000 prefix units by default. Raising `maxMatrixSlots`
  raises the default total to at least that value. An explicit
  `maxTotalMatrixSlots` takes precedence. `maxSourceBytes` also bounds output.
  Strict parsing, read-back and canonical checking apply the budgets to the
  write and its reading.
- Use `parse(source, { readBack: true })` when you need a writable tree from
  tolerant input. Default parsing can succeed on a tree the writer rejects.
  `checkCanonical` returns a correction only when it reads back as the same tree.

The package exports its matrix, prefix and block-frame defaults.
See the [parser contract](docs/PARSER_CONTRACT.md#resource-budgets).

## CommonMark / GFM import

Converting existing CommonMark or GFM into Markanto is an explicit, lossy
operation behind a separate entry point, so the core parser never depends on a
Markdown library:

```js
import { importCommonMark } from '@markantolang/parser/commonmark';

const { markanto, diagnostics } = importCommonMark('# Hi\n\nsome _text_\n');
```

The `micromark` / `mdast` packages this subpath needs are **optional peer
dependencies** — install them alongside `@markantolang/parser` only if you use
the subpath. `diagnostics` is an ordered loss-policy ladder: `normalised`,
`resolved`, `source-structure-loss`, `semantic-degradation`, `content-dropped`,
`unrepresentable`. The last two are hard-loss conditions suitable for failing an
unattended import.

## CLI

```sh
npx markanto check  <file>            # is the file a valid Markanto document?
npx markanto check  <file> --strict   # …and is its surface exactly canonical?
npx markanto format <file> --stdout   # print the canonical form
npx markanto format <file>            # rewrite the file in place
npx markanto adopt  <file> --stdout   # attach durable identity (see docs/PARSER_CONTRACT.md)
```

`check` exits non-zero when the file fails the requested check.

## Guarantees

- **Canonical output.** The [formatter domain and closure law](docs/INVARIANTS.md#valid-semantic-ast--formatter-domain)
  specify the guarantees for accepted trees.
- **Linear time.** Target O(n) parsing with a monotonic cursor; the property
  gate (`bun run soak`) includes a parser-linearity probe.
- **Portability.** The architecture is written to be ported mechanically to
  safe, idiomatic Rust (`docs/PORTABILITY.md`).

## Documentation

- [`markantolang/spec`](https://github.com/markantolang/spec) — the normative
  language specification, one tag per version (the specification wins over any
  implementation note); [`vendor/spec/`](vendor/spec/) holds the copies the
  tests read
- [`src/ast.ts`](src/ast.ts) — normative semantic-AST shape
- [`docs/PARSER_CONTRACT.md`](docs/PARSER_CONTRACT.md) — result shapes,
  resource budgets, source-annotation sidecar
- [`docs/IMPLEMENTATION.md`](docs/IMPLEMENTATION.md) — compact implementation
  contract
- [`docs/DESIGN_DECISIONS.md`](docs/DESIGN_DECISIONS.md) — the load-bearing
  language and API decisions, with rationale
- [`docs/COMMONMARK_DIVERGENCE.md`](docs/COMMONMARK_DIVERGENCE.md) — every
  intentional CommonMark / GFM deviation
- [`docs/MIGRATION.md`](docs/MIGRATION.md) — cutover from the 0.5.3-era builds
- [`docs/EVOLUTION_V053_TO_010.md`](docs/EVOLUTION_V053_TO_010.md) — every
  v0.5.3 → 0.1.0 language delta and its rationale
- [`docs/DESIGN_PROCESS.md`](docs/DESIGN_PROCESS.md) — how 0.1.0 was built and
  reviewed
- [`CHANGELOG.md`](CHANGELOG.md)

## Development

Local development and CI use the tool versions in [`mise.toml`](mise.toml) by
default. CI runs the gate at the minimum Node version on Ubuntu 24.04, macOS 15
and Windows Server 2025. On Windows, run `./check.sh` in Git Bash. An extra
Ubuntu job overrides only Node with the newest version in the CI matrix. Git
checks out text as LF and preserves the committed bytes of raw parser fixtures.

```sh
mise install
mise exec -- bun install --frozen-lockfile
mise exec -- ./check.sh
```

With mise activated in your shell (`mise activate`), you can omit the `mise exec --` prefix.

`./check.sh` is the gate before every commit; `bun run verify`, `prepublishOnly`
and CI run it. It runs the corpus, `audit:corpus`, the type and boundary checks,
the Bun tests with coverage, the same test files and the corpus under Node, the
facts check (which runs the Bun tests and the corpus a second time), the package
smoke test, which builds `dist/`, and gitleaks through mise (left out, with a
note, where mise is missing). It calls each step directly, and the package
scripts `check` and `build` through `npm --ignore-scripts run`, so no package
lifecycle hook runs with them. It needs Bun, Node, git, npm, tar and
gzip, and writes no tracked file: a stale report fails and names the command
that rewrites it. The soak, the benchmarks and `check:spec-sync` stay separate.

```sh
bun run verify        # ./check.sh: every check except the soak, the benchmarks and check:spec-sync
bun run compat:report # classify the 672 vendored CommonMark 0.31.2 / GFM cases
bun run soak          # 100k seeded documents per stream through the §7.2 laws (heavier gate)
bun run bench         # parse throughput vs marked.lexer (Node; bench:bun for Bun)
```

Bun and Node run the same test files, the TypeScript source as it is: Node
strips the types, so relative imports name the `.ts` file and the code uses only
syntax that stripping can remove (`bun run check` rejects the rest); the build
rewrites the specifiers to `.js`. `bun test --isolate` finds the test files by
its own discovery and runs each in a global of its own, and Node runs them by the
naming convention's globs, each in a process of its own,
`node --test 'test/**/*.test.ts' 'test/**/*.test.mjs'`. The package smoke test
(`test/package-smoke.ts`, a plain script with no test to skip) builds `dist/`
and runs the packed package in a consumer project on the Node on the PATH and
on Bun. The conformance corpus is JSON and is validated by the same `.mjs`
script under both.

## Non-goals

No added syntax, no compatibility aliases, no parser profiles that alter
meaning, no raw HTML, no plugin semantics, no heuristic media typing, no
generalized recursive containers.

## License

ISC © Michael Kortstiege
