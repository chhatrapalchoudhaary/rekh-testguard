# Contributing to rekh

Thanks for helping. Bug reports, new cheats and new mutation operators are the most useful contributions right now.

## Setup

```bash
git clone https://github.com/chhatrapalchoudhaary/rekh-testguard
cd rekh-testguard
npm install
npm test          # unit tests + end-to-end runs of the pagination example
npm run typecheck
npm run build
```

The end-to-end tests use the local runner and reuse this repo's `node_modules`, so they need no network and no Docker.

## Where things live

| Path | What it is |
| --- | --- |
| `src/check.ts` | Runs every check and builds the report |
| `src/cheats.ts` | Test-tampering cheats |
| `src/mutate.ts` | Mutation operators |
| `src/diff.ts` | Unified-diff parsing |
| `src/runner.ts` | Local and Docker runners |
| `src/report.ts` | Terminal and Markdown output |
| `examples/` | Example tasks, also used by the end-to-end tests |

## Adding a cheat

A cheat is an object in `CHEATS` with an `id`, a `title` and `apply(dir)` that returns the files it changed. A cheat must only touch files a sound grader would protect (tests, test config, `package.json`). Add a unit test in `test/unit.test.ts`.

## Adding a mutation operator

Add an entry to `OPERATORS` in `src/mutate.ts`. Good operators produce code that is *plausibly* what an agent would write by mistake, and rarely produce equivalent mutants. Add a case to the mutants unit test.

## Pull requests

- Keep PRs focused, with tests.
- Run `npm test` and `npm run typecheck` before pushing.
- Update `CHANGELOG.md` under an "Unreleased" heading.
