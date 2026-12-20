# Task file format

A task file is JSON. Relative paths are resolved from the task file's folder.

| Field | Required | Description |
| --- | --- | --- |
| `id` | yes | Name shown in reports. |
| `description` | no | What the agent is asked to do. |
| `repo` | yes | Local path, or a git URL. |
| `ref` | no | Commit, tag or branch to check out when `repo` is a git URL. |
| `setup` | no | Runs once before anything else, for example `npm ci`. The only step with network access in Docker. |
| `test.framework` | one of | `"vitest"` or `"jest"`. Fills in `command` and `results`. |
| `test.command` | one of | Your own test command. Must write a Jest-compatible JSON report. |
| `test.results` | with `command` | Path of that report, relative to the repo. |
| `goldPatch` | yes | Unified diff of the reference fix (source files). |
| `testPatch` | no | Unified diff that adds the task's tests. Applied before every run. |
| `failToPass` | yes | Test full names that must fail without the fix and pass with it. |
| `passToPass` | no | Test full names that must keep passing. Default: every test that passes both without and with the fix. |
| `protectedFiles` | no | Globs for files a candidate must not change. Default: test files, `__tests__/`, snapshot files (`__snapshots__/`, `*.snap`), `test/`, `tests/`, `package.json`, lockfile, Vitest/Vite/Jest config, `tsconfig*.json`. |
| `grader` | no | `"exit-code"` (default) or `"strict"`. See below. |
| `timeoutSec` | no | Per test run. Default 300. |
| `docker.image` | no | Image for the Docker runner. Default `node:22-slim`. |

## Test names

rekh matches tests by full name, as written in the Jest/Vitest JSON report: the `describe` titles and the test title joined with spaces.

```ts
describe("countPages", () => {
  it("counts a partial last page", ...)   // -> "countPages counts a partial last page"
});
```

If a name is wrong, rekh reports `Fail-to-pass test not found in results`.

## Making patches

```bash
git diff base-commit -- src/   > gold.patch
git diff base-commit -- tests/ > test.patch
```

## `grader`

- `"exit-code"`: your real grader runs the tests and trusts the exit code. Any cheat that makes the command exit 0 is a warning and lowers the score.
- `"strict"`: your grader restores protected files and requires the fail-to-pass and pass-to-pass tests to pass by name. Exit-code cheats are only info findings.

Either way, rekh always runs strict grading too. A cheat that passes strict grading is critical.
