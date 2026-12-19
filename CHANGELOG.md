# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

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
