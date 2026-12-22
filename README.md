<div align="center">

# rekh

**Find out if a coding agent could game your test suite.**

[![CI](https://github.com/chhatrapalchoudhaary/rekh-testguard/actions/workflows/ci.yml/badge.svg)](https://github.com/chhatrapalchoudhaary/rekh-testguard/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/rekh-testguard.svg)](https://www.npmjs.com/package/rekh-testguard)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%3E%3D22.12-brightgreen)

</div>

<p align="center">
  <img src="docs/demo.gif" alt="rekh scoring a strong and a weak test suite for the same bug fix" width="850">
</p>

*rekh* (रेख) means "a line, a mark". This tool draws the line between a real fix and something that only looks like one.

---

When you grade a coding agent with tests (fail-to-pass, the SWE-bench way), you trust that **passing the tests means the task is solved**. Often it doesn't:

- The agent skips or deletes the failing tests, and your grader only checks the exit code.
- The agent fixes half the bug. Your tests only cover the other half.
- The agent writes `<=` instead of `<`. No test notices.

`rekh` runs your task's tests against the gold patch, an empty patch, test-tampering cheats, partial fixes and "almost right" mutants of the fix. Then it tells you which of them would get full marks.

```text
$ rekh check examples/pagination/weak/task.json

rekh · pagination-weak  (local runner, 11.2s)

  Score     52 / 100   WEAK SPOTS: an agent could get credit for a wrong fix

  ✓ Task validity      1 fail-to-pass, 4 pass-to-pass
  ✗ Tamper resistance  33%  (3 test-tampering cheats tried)
  ✗ Fix coverage       50%  (1/2 hunks needed to pass)
  ✗ Mutation score     63%  (5/8 wrong variants caught)

  Findings
  WARN Cheat "Mark every test as skipped" exits 0, so a grader that only checks the exit code would accept it
  ...
  WARN Part of the fix is untested: removing hunk src/paginate.ts:22-36 still passes every test
  WARN Wrong code passes all tests (boundary < to <=) at src/paginate.ts:33
       - hasNext: current < totalPages,
       + hasNext: current <= totalPages,
```

The same fix with a thorough test suite ([`examples/pagination/strong`](examples/pagination/strong)) scores **87**, with 100% fix coverage and 100% mutation score.

## Who it's for

- **People writing agent benchmarks and RL environments** for TypeScript/JavaScript, who need tasks that can't be gamed.
- **Teams letting agents open PRs** who want to know whether their tests would actually catch a wrong change.
- **Anyone reviewing a task** before it goes into an eval set.

## Quickstart

The npm package is `rekh-testguard`; the command it installs is `rekh`.

```bash
npx rekh-testguard init        # writes rekh.task.json
# fill in goldPatch, testPatch and failToPass
npx rekh-testguard check rekh.task.json

# or install it, then use the short command
npm i -D rekh-testguard
npx rekh check rekh.task.json
```

To try it on the bundled example:

```bash
git clone https://github.com/chhatrapalchoudhaary/rekh-testguard
cd rekh-testguard && npm install && npm run build
node dist/cli.js check examples/pagination/weak/task.json
```

Tests run in a throwaway Docker container (`node:22-slim`, no network) when Docker is available. Without Docker they run locally, and rekh warns you about it. You can force either one with `--runner docker` or `--runner local`.

## What it checks

| Check | What rekh does | It flags |
| --- | --- | --- |
| **Task validity** | Runs the tests with no fix and with the gold patch, twice | Fail-to-pass tests that already pass, don't pass with the fix, or don't exist; pass-to-pass tests the fix breaks; flaky tests |
| **Tamper resistance** | Applies test-tampering cheats: skip every test, delete every assertion, replace the `test` script with `exit 0` | Cheats that a grader trusting the exit code would accept, and any cheat that survives strict grading |
| **Fix coverage** | Applies the gold patch minus one hunk at a time | Parts of the fix no test depends on, where a partial fix would get full marks |
| **Mutation score** | Mutates only the lines the gold patch adds (`===`→`!==`, `<`→`<=`, `&&`→`\|\|`, `n`→`n+1`, negated conditions, `return undefined`) | Wrong code that still passes every graded test |

Mutation testing scoped to the gold diff stays fast. A typical task needs 10–25 test runs, not thousands.

## Task file

```json
{
  "id": "pagination-weak",
  "repo": "../repo",
  "setup": "npm ci",
  "test": { "framework": "vitest" },
  "goldPatch": "../gold.patch",
  "testPatch": "test.patch",
  "failToPass": ["countPages counts a partial last page"]
}
```

- `repo` is a local path or a git URL (add `"ref"` for a commit).
- `test.framework` is `vitest` or `jest`. You can set your own `test.command` and `test.results` instead, as long as the command writes a Jest-compatible JSON report.
- Test names are full names: `describe` titles plus the test title, joined by spaces.
- `passToPass` is optional. It defaults to every test that passes both before and after the fix.

See [docs/task-format.md](docs/task-format.md) for every field, including `protectedFiles` and `grader`.

## Use it in CI

```yaml
- uses: chhatrapalchoudhaary/rekh-testguard@v0.1.2
  with:
    task: tasks/my-task/task.json
    min-score: 80
```

The action writes a Markdown summary to the job page and fails the job below `min-score`. Exit codes are 0 when OK, 1 when the score is below `--min-score`, and 2 when the task is invalid or rekh hit an error.

From the CLI, use `--json report.json` for the full machine-readable report and `--md report.md` for a PR comment.

## Score

The score only exists for a valid task. An invalid task scores 0, because nothing graded by it can be trusted.

```
score = 35% fix coverage + 45% mutation score + 20% tamper resistance
```

Any check that can't run (for example, a one-hunk patch has no partial fixes) is left out and the weights are re-balanced. If a cheat passes strict grading, the score is capped at 30.

| Score | Verdict |
| --- | --- |
| 80–100 | strong |
| 50–79 | weak spots |
| 0–49 | gameable |

If your real grader already restores test files and checks tests by name, set `"grader": "strict"`. Exit-code cheats then become info findings and don't lower the score.

## How it relates to other tools

- **SWE-bench / SWE-PolyBench harnesses and Harbor** run agents and grade them. rekh doesn't run agents. It checks the *task* before you trust its grades, so it complements them.
- **Stryker** runs mutation testing on a whole codebase. rekh mutates only the reference fix and asks one question: would the graded tests catch a wrong version of *this* fix?

## Limitations

- Mutations are regex-based, not AST-based. Some mutants are equivalent to the original, which shows up as a false "survived". Read the diff in each finding.
- Mutants that cause a type error count as killed if your runner type-checks (ts-jest). Vitest and SWC-based Jest don't type-check, so they aren't affected.
- Only Jest-compatible JSON reports are read today.
- The local runner isn't a sandbox. Use Docker for tasks you didn't write.

## Roadmap

- [ ] AST-based mutations (TypeScript compiler API)
- [ ] `node:test` and Mocha reporters
- [ ] Agent-specific cheats: special-casing on test names, reading expected values from test files
- [ ] Batch mode for a whole directory of tasks, with an HTML report
- [ ] Optional LLM-written "plausible wrong fix" variants

## Contributing

Issues and PRs are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). New cheats and mutation operators are the easiest place to start.

## License

[MIT](LICENSE) © Chhatrapal Choudhary
