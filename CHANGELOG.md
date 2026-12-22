# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [0.1.2] - 2026-12-22

### Fixed
- Repos and patches with CRLF line endings: every mutant and every hunk revert was silently skipped, so those checks dropped out of the score and a weak suite could score 100. Patch lines now keep their carriage returns, mutants compare lines without them, and the file's line endings are preserved. Reported by Leo (khive AI).

### Added
- A finding when mutants or hunks are skipped, so a check can no longer drop out of the score without explanation.

## [0.1.1] - 2026-12-20

### Added
- `cart` example task.
- Code of Conduct.

### Changed
- Snapshot files (`__snapshots__/`, `*.snap`) are protected by default, so updating snapshots can't make a wrong fix pass.
- Releases are staged on npm through trusted publishing and approved with 2FA, instead of being published with a token.
- Published to npm as `rekh-testguard` (the command is still `rekh`).

### Fixed
- README GitHub Action example pointed at a `v0` tag that doesn't exist.

## [0.1.0] - 2026-12-19

### Added
- `rekh check`: task validity (fail-to-pass, pass-to-pass, flaky tests), test-tampering cheats, hunk-revert fix coverage and diff-scoped mutation testing.
- `rekh init`: writes a starter task file.
- Vitest and Jest presets; any command that writes a Jest-compatible JSON report.
- Docker runner (no network during tests) and local runner.
- Terminal, JSON and Markdown reports; GitHub step summary.
- `grader: "strict"` option for graders that already check tests by name.
- GitHub Action.
- Pagination example with a strong and a weak test suite.
