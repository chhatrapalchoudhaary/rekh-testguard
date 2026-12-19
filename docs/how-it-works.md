# How rekh works

```
repo@base ──setup──► + test patch ──► graded base
                                         │
     ┌──────────────┬──────────────┬─────┴────────┬──────────────────┐
     ▼              ▼              ▼              ▼                  ▼
  empty patch   gold patch     cheats        gold − 1 hunk     gold + 1 mutant
  F2P must fail F2P+P2P pass   must be        must break a      must break a
                (run twice)    rejected       graded test       graded test
```

1. **Prepare.** Copy or clone the repo, run `setup`, apply `testPatch`. This is the *graded base*. Each variant below is a copy of it with `node_modules` symlinked, so making a variant takes milliseconds.
2. **Validity.** Without a fix, every fail-to-pass test must fail. With the gold patch, every fail-to-pass and pass-to-pass test must pass, with the same results on a second run. If any of this fails, the task is invalid and rekh stops.
3. **Tamper cheats.** Each cheat edits only protected files. rekh records whether the test command exits 0 (what an exit-code grader sees), then grades strictly: it keeps only the candidate's changes to unprotected files and requires every graded test to pass by name.
4. **Fix coverage.** For a gold patch with two or more hunks, apply the patch, then reverse one hunk. If every graded test still passes, that hunk is untested.
5. **Mutation score.** Generate small mutants of the lines the gold patch adds, spread across the patch up to `--max-mutants`. A mutant that passes every graded test has *survived*. It's a wrong fix that would get full marks.
6. **Score.** A weighted mix of the three ratios (see the README).

"Graded tests" always means fail-to-pass plus pass-to-pass. A run with no readable results counts as failing.
