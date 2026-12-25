# Contributing

Thank you for helping. This is the reference implementation of Markanto; [AGENTS.md](AGENTS.md) says what every change
asks of it, from people and from agents alike: no runtime dependencies, work linear in the source, RE2-compatible
expressions, and nothing the specification does not say. A vulnerability is reported as [SECURITY.md](SECURITY.md)
says, not in an issue.

## Before you start

An issue first, for anything larger than a fix: it saves work on a change that would not fit. The language itself is
defined in [`markantolang/spec`](https://github.com/markantolang/spec); a question of what Markanto means belongs there,
and this repository follows the version it vendors in `vendor/spec/`.

## Set up

Clone the repository and run these commands from its root with [mise](https://mise.jdx.dev) installed.

```sh
mise install
mise exec -- bun install --frozen-lockfile
mise exec -- ./check.sh
```

With mise activated in your shell (`mise activate`), you can omit the `mise exec --` prefix. On Windows, run
`./check.sh` in Git Bash.

[`mise.toml`](mise.toml) pins the tools for local development and CI. The package requires Node.js 24.18.0 or later and
runs on Bun as well; `src/` is the package, `test/` its tests and recordings, `scripts/` the tools of the
repository, and `docs/` what the implementation promises ([docs/PARSER_CONTRACT.md](docs/PARSER_CONTRACT.md),
[docs/INVARIANTS.md](docs/INVARIANTS.md), [docs/PERFORMANCE.md](docs/PERFORMANCE.md)).

## The gate

`./check.sh` passes before every commit. It checks types, the tests under Bun and Node.js, that they run every line of
`src/`, the packed package in a consumer project, and that the history and staged changes hold no secret. The release
0.6.0 adds that `docs/facts.lima` and the documents state what is measured. Run it on its own and read its exit status.
`bun run check:spec-sync` compares `vendor/spec/` with a checkout of the specification beside this repository; the gate
leaves it out.

A change that can change a result — a tree, a diagnostic, the bytes `format` writes — is compared with the last release
on the recorded inputs and the seeded generators before it is merged, and every difference is named in the commit
message.

## Code and commits

- TypeScript as [docs/CODING_STYLE.md](docs/CODING_STYLE.md) says.
- Everything in the repository is English: code, comments, documentation, commits.
- A commit says what it changes in its first line, and why in its body where that is not plain.
- A change of behaviour is named in `CHANGELOG.md` under `## Unreleased`, with an example where reading changes.

## Releasing

A release comes from a tag; `.github/workflows/release.yml` says what happens then. It needs, once, the environment
`release` on GitHub with its reviewer, and on npm a trusted publisher for that workflow and environment. It may stage a
version, not publish one: only a maintainer's 2FA does that.

1. Set the version in `package.json`, run `bun scripts/facts.ts`, and turn `## Unreleased` in `CHANGELOG.md` into
   `## <version> — <date>`.
2. Push `main` and wait for `check` on every system.
3. Tag the commit with an annotated tag, `git tag -a v<version> -m "Markanto <version>"`, and push the tag.
4. When the run waits, approve it for the environment `release`. That publishes to GitHub and stages the package on npm.
5. Approve the staged package with 2FA, on npmjs.com or with `npm stage list @markantolang/parser` and
   `npm stage approve <id>`.
6. A prerelease goes to npm under `next` alone: `npm dist-tag add @markantolang/parser@<version> latest`, while there
   is no release to keep `latest`.
7. Check it from outside: `npm view @markantolang/parser dist-tags`, `npm view @markantolang/parser@<version>
   dist.attestations` for the provenance on npm, and `gh attestation verify <archive> --repo markantolang/markanto-js`
   for the archive of the GitHub release. A fix of a vulnerability also gets its advisory in the Security tab.

## Pull requests

A pull request does one thing, with its tests and its documentation, and passes the gate. Contributions are under the
project's [ISC license](LICENSE).
