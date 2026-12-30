# AGENTS.md — Markanto reference implementation

## Read first

For most implementation tasks, read in this order:

1. the specification `vendor/spec/spec.md` (a copy of `markantolang/spec`, see `vendor/spec/README.md`): chapter 1,
   then the sections of the task, and chapter 7 for the tree;
2. `docs/CODING_STYLE.md`;
3. `src/ast.ts`.

Markanto 0.6 is CommonMark 0.31.2 with the GFM extensions and the exceptions of the specification's §1.3. The reader
is a port of commonmark.js 0.31.2; the GFM extensions follow the logic of cmark-gfm 0.29.0.gfm.14.

## Hard constraints

- No production/runtime dependencies.
- Development dependencies are allowed when they materially improve typing, testing, static analysis, or reproducibility.
- Never import a development dependency from shipped Core runtime code.
- Adding a production dependency requires an explicit project decision.
- TypeScript must remain straightforward and readable.
- Prefer plain functions, small records, discriminated unions, and explicit state.
- The reader works in CommonMark's two phases: the blocks line by line, then the inlines of each block. No second
  parser reads the same input again to choose between readings.
- The work is linear in the source for the named cases of `test/unit/pathological.test.ts`, counted, not timed. Where
  the reader scans ahead or returns to an earlier position, something keeps the total linear, such as a remembered
  position that no later scan passes again. Buffer only what the grammar requires.
- All regexes must be RE2-compatible: no lookahead, lookbehind, backreferences, recursion, conditional groups, atomic
  groups, or other engine-specific constructs. `test/unit/regexes.test.ts` checks it.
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
- **Order, precedence and state are written as procedures, and each has an independent reference from the first
  build on.** A rule is a procedure when it carries state across lines or tokens (containers, lazy continuation, block
  scalars, insertion modes), chooses between competing readings (precedence, flanking, the first rule that matches),
  or has steps whose order changes the output; a rule that one line or token decides alone is held by examples. For a
  format someone else defines, the reference is its executable authority (the yaml-test-suite, a browser), never a
  library or a rewrite by the same author. Otherwise it is a small implementation written from the specification
  alone, by another provider than the implementation's, sharing no code with it. A reference proves itself first:
  faults written by hand fail it, and its generator gives every distinction of the procedure a case that makes a
  wrong decision observable. It promises to read right what its generator produces, not every input: an input the
  generator cannot produce is no finding against it, and the reference needs no filter that refuses one.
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

`Source -> Block phase -> Inline phase -> Postprocessing -> Tree`, then `Validator` and `Writer` on a tree.

- `src/source/`: bytes to text, line endings and BOM, offset to line and column in Unicode scalars.
- `src/reader/`: the port of commonmark.js (`blocks.ts`, `inlines.ts`, `common.ts`), function by function, with its
  BSD-2 notice. `src/reader/gfm/`: the GFM extensions. Markanto's own constructs attach at the named extension points
  (block start, paragraph finalisation, inline special characters, delimiter processing, postprocessing).
- `src/writer/`, `src/validator/`: canonical writing and the checks of a caller's tree.
- `src/parse.ts`: the entry of a reading. Strict mode writes the tree and compares; the reader knows no writer.
- `src/cli.ts`: the commands `check` and `format`. The front matter of a file, which `src/front-matter.ts` splits off, is
  no part of the language: the commands leave it as it is, and `parse` reads its lines as any other.

Every well-formed input reads as a tree. Positions and warnings live beside the tree, never in it.

## Tests

A test file is `test/**/*.test.ts` or `test/**/*.test.mjs` (no dot directory), the files both Bun and Node run;
`./check.sh` stops on any other file named like a test.

- The oracle comparison reads `test/oracle/recordings/`: what cmark-gfm and commonmark.js read for the CommonMark and
  GFM suites, the specification's examples and `test/corpus-realistic/`. `scripts/record-oracles.ts` makes them on a
  machine with both oracles; the gate only reads them.
- Every example of `vendor/spec/spec.md` runs: its tree, its warnings and its outcome.
- The writing of every test input reads back. The inputs whose tree has no such writing (§7.2) stand in
  `test/spec/writing-faults.ts` with their kind; a fault of the writer or of the specification never does.
- A feature adds the reading it decides, a warning with its range where the specification names one, and a boundary
  case. A writer feature adds its written form and a read-back of it.
- The reader's growth search runs a fixed slice on Node and Bun in the gate. `./check.sh --release` also runs the
  large search. `node scripts/growth-search.ts --seed 11 --count 250` reproduces the slice. The search uses the work
  counter of the pathological tests and reports growing sources as candidates for new cases.

## Do not invent

- no syntax or reading absent from the specification; where it is silent, the reference reader of §1.1 decides
- no mode that changes the tree of the same source
- no inferred media kind from a file extension
- no automatic block IDs while reading
- no Unicode data from the runtime (`\p{…}`, `toLowerCase` for case folding): the tables in `data/` decide
