# AGENTS.md — Markanto reference implementation

## Read first

For most implementation tasks, read in this order:

1. `docs/IMPLEMENTATION.md`
2. `docs/INVARIANTS.md`
3. the relevant section of the specification, `vendor/spec/0.2.0/spec.md` (a copy of `markantolang/spec`, see
   `vendor/spec/README.md`)
4. `src/ast.ts`

Do not repeatedly ingest the complete specification unless the task spans many
language areas.

For work touching the parser/formatter/validator API or source locations, also
read `docs/PARSER_CONTRACT.md` (operational contract; `src/parser-contract.ts`).

## Hard constraints

- No production/runtime dependencies.
- Development dependencies are allowed when they materially improve typing, testing, static analysis, or reproducibility.
- Never import a development dependency from shipped Core runtime code.
- Adding a production dependency requires an explicit project decision.
- TypeScript must remain straightforward and readable.
- Prefer plain functions, small records, discriminated unions, and explicit state.
- Forward-only scanner: consumed input is never reconsidered by a competing full parser.
- Lookahead must be bounded and explicit. Buffer only what the grammar requires.
- All regexes must be RE2-compatible: no lookbehind, backreferences, recursion,
  conditional groups, atomic groups, or other engine-specific constructs.
- Balanced structures use counters/state machines, never recursive regexes.
- Avoid JavaScript-specific semantics that would make a Rust port structurally different.
- Separate parse recognition, semantic validation, and canonical formatting.
- Invalid input recovery must never silently produce a different valid interpretation.
- Resource/safety limits are implementation policy, not grammar validity.
- Never invent syntax or semantics absent from the specification.

## Principles

- **Look at how established tools solve it.** Before building a mechanism of your own, name the class of problem and
  how two or three leading tools of the same domain solve it; follow the proven pattern unless the difference is the
  point, and say which.
- **Every difference from the baseline earns its place.** The project names its baseline and keeps a table of where it
  differs, each row with what authors or users gain. A difference without a gain takes the baseline's behaviour.
- **A guarantee names its price.** Before a guarantee goes into the specification or the contract (a canonical form,
  an error instead of a fallback, linear work), say what it costs in speed, code and text, and measure it once it is
  built.
- **Order, precedence and state are written as procedures,** and an independent reference (its own small
  implementation, sharing no code with the one under test) checks each procedure against the implementation from the
  first build on.
- **When fixes keep growing in one place, the design is wrong.** A second round of findings in the same place, or a fix
  that only works around a cause (a compatibility promise kept by a workaround is one), means stop, step back, and
  prefer the redesign that deletes code.
- **Readable code before line count.** A budget cuts scope, never clarity.
- **The gate guards against mistakes, not against circumvention.** `./check.sh` runs every check, the same in CI, for
  developers and for isolated runners; it changes no tracked file, and generated files are compared in a check mode
  that does not write. CI and local development use the tool pins in `mise.toml`.
- **A comparison with the previous release accepts a change;** it is not kept as a permanent gate.
- **This repository is public and holds nothing private:** no names, paths or texts from outside it, from the material
  a task brings along, or from the sites that use it.
- **Every platform counts:** Linux, macOS and Windows. Tests do not rely on timing (no tight time limits, no waiting
  for file-system events) or on how a system spells a path.
- **Reviews are by a different provider than the author.**

## Architecture

Target pipeline:

`Source -> Scanner -> Block parser -> Inline parser -> Semantic AST -> Validator -> Formatter`

Recovery diagnostics are side data, not valid semantic AST nodes.

## Tests

A test file is `test/**/*.test.ts` or `test/**/*.test.mjs` (no dot directory), the files both Bun and Node run;
`./check.sh` stops on any other file named like a test.

Every feature should add:

- accepted normal-mode input
- canonical/strict input
- canonical output
- semantic AST expectation where useful
- invalid cases with category + severity
- at least one boundary/ambiguity case

For formatter-supported constructs test:

- parse(format(ast)) == ast
- format(parse(format(parse(source)))) is byte-stable

## Do not invent

- no raw HTML
- no Setext headings
- no indented code blocks
- no reference-style links or link-reference definitions in the parser
  (`[text][label]` / `[label]: url` stay literal text; resolution belongs to
  the spec chapter 16 import tooling in `src/commonmark/` — never Core)
- no semantic parser mode changing the AST of identical source
- no recursive Markanto-container trees
- no inferred media kind from extension
- no automatic block IDs during parsing
- no resolution of `$id` inside Core
- no mutable-registry requirement for `lang`
