# Changelog

All notable changes to this project are documented here. Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [2.1.1] - 2026-12-26

### Fixed
- verify-gate (H10): with a session opened in a folder that holds several projects, each changed project now uses its own `.aidevkit/config.json` (layers from the session root down to the project, closest wins). Before, only the config of the session's current directory was read and applied to every project, so declared test commands were ignored and the config of one project leaked into its siblings. The time budget is the largest `timeoutSec` among the root and the changed projects; `enabled: false` in a project turns off only that project.

## [2.1.0] - 2026-12-22

### Added
- verify-gate (H10): a project can declare its own test command per stack in `.aidevkit/config.json` (`verifyGate.commands.<stack>.tests`, an argv array run without a shell at the project root), e.g. tests that only run inside Docker. The declared command replaces the autodetected test command of that stack only; typecheck/lint is unchanged.
- verify-gate (H10): a malformed declaration (not a non-empty string array) now falls back to autodetection with a warning in the hook message and in `hooks.log` (`warnings`); a declared command that cannot be executed (not found) is reported as `unverified` and keeps the changes pending instead of passing silently.

## [2.0.1] - 2026-12-17

### Fixed
- verify-gate (H10): on Windows, changed paths whose drive letter differed only in case (`B:\` vs `b:\`) split one project into two groups and ran vitest through a `b:\` path, loading two Vitest instances ("Vitest failed to find the runner") and blocking Stop by mistake. `resolveGroups` now uppercases the drive letter (new `canonPath` in `hooks/lib/paths.mjs`) and groups projects case-insensitively on Windows. Linux/macOS unchanged.

### Changed
- Build output (`bin/`, `obj/`) under test fixtures is no longer tracked.

## [2.0.0] - 2026-12-04

### Changed
- **Breaking:** renamed from DevIAKit to AIDevKit. CLI `deviakit` is now `aidevkit`; plugins `deviakit-*` are now `aidevkit-*`; env vars `DEVIAKIT_*` are now `AIDEVKIT_*`; the per-project folder `.deviakit/` is now `.aidevkit/`; the manifest is `aidevkit.manifest.json`; the .NET adapter is `AIDevKit.Boundaries.Dotnet`. Reinstall with `install.sh`/`install.ps1` (it disables the old `deviakit-*@deviakit` plugins; remove the old marketplace with `claude plugin marketplace remove deviakit`) and rename existing `.deviakit/` folders to `.aidevkit/`.
- Default branch is now `main`. The repository history was restarted at this release; earlier tags and releases were removed. Entries below are kept for reference and already use the new names.

## [1.1.0] - 2026-12-04

### Added
- `aidevkit update [--check] [--dry-run]`: fetches the kit clone, moves it to the newest `vX.Y.Z` tag (or `pull --ff-only` when the clone tracks a branch), reruns `install --yes` and `doctor`. Aborts if the clone has local changes; `--profile`, `--skip-deps`, `--home` and `--config-dir` pass through to the install.
- Update notice in the session brief (H6, `startup` only): `atualização: vX.Y.Z disponível (instalada A.B.C) — \`aidevkit update\``. The check runs `git ls-remote --tags` on the clone's `origin` in a detached worker at most once per `updateCheck.intervalHours` (24) and caches the result in `~/.claude/aidevkit/update-check.json`; it never delays the session and never installs anything. Disable with `updateCheck.enabled = false`.

### Changed
- `kitVersion` in `aidevkit.manifest.json` and the `version` of every `aidevkit-*` plugin set to 1.0.0 (the v1.0.0 tag still carries 0.1.0 there).
- README: release badge, install pinned to the tag, update steps; CONTRIBUTING documents CI and the release steps; SECURITY lists supported versions.

## [1.0.0] - 2026-12-03

### Added
- Stacks Python, Go, Rust, Java/Kotlin, PHP and Ruby: `aidevkit init` detects them (`pyproject.toml`/`requirements*.txt`/`setup.py`/`Pipfile`, `go.mod`, `Cargo.toml`, `pom.xml`/`build.gradle(.kts)`, `composer.json`, `Gemfile`), configures Serena for the language and enables the new `aidevkit-<stack>` plugin with a `<stack>-stack` verification skill. `--stack` accepts the new values.
- Boundary adapters for Python, Go, Rust, Java, PHP and Ruby (`adapters/lexical/`, no dependencies): HTTP routes served, HTTP client calls and env/config reads feed `aidevkit index`, `route`, `flow` and `impact`, linking routes across languages.
- Boundary adapters, round 2: route group prefixes (FastAPI/Flask, gin/echo/chi, axum `nest`, actix `scope`, Laravel `prefix`/`group`, Symfony class `#[Route]`, Rails `namespace`/`scope`/nested `resources`), Laravel `resource`/`apiResource`/`match`, Rails `match via:`/singular `resource`, JAX-RS, Kotlin (Spring) in the java adapter, Spring DI (`di_binds`), messaging (Spring Kafka/Rabbit, Celery, Kafka in Python).
- Routes without an explicit verb are emitted as `ANY` and linked to clients of any verb (`joinRoutes`, `aidevkit route`, merged graph).
- TS adapter: served routes (Express, Fastify, Hono, NestJS, with `use`/`@Controller` prefixes) and `process.env` reads.
- verify-gate (H10) verifiers for Python, Go, Rust, Java/Kotlin, PHP and Ruby; the H10 runner resolves `.cmd`/`.bat` on Windows.
- Test map (`aidevkit index --tests`, `tests-for`) for the six new stacks: real coverage for Python (coverage.py) and Go (`-coverprofile`), symbol heuristic for Rust, Java, PHP and Ruby; `testmap.python/go.coverageTimeoutSec`.
- CI on GitHub Actions (Ubuntu and Windows, Node 20 and 22).

### Changed
- Minimum Git lowered from 2.40 to 2.22 (the newest feature used is `git branch --show-current`), so Debian 12 and Ubuntu 20.04/22.04 install without upgrading Git.
- README shows a `aidevkit doctor` and statusline sample.

### Fixed
- `npm test` runs through `scripts/run-tests.mjs`: Node >= 22.18 made `node --test` also execute TypeScript fixtures under `test/` folders.
- Tests that only passed on Windows (JSON-escaped paths, `.cmd` handshake, case-insensitive file names) now pass on Linux; the git-backed session-brief test no longer times out under load.
- Tests that need `claude`, `graphify` or `serena` now skip on Windows machines without them (the old check trusted `.error`, which `shell: true` never sets).
- Backup/restore warnings on Windows with Node 20 no longer show the `\\?\` long-path prefix.

## [0.9.0] - 2026-12-03

### Added
- Phase 0-1: `aidevkit-core` plugin (hooks, skills, llm-bridge), `install`/`sync`/`uninstall` with backup and restore, `doctor`, and `metrics` from local transcripts.
- Phase 2: lean `CLAUDE.md`, `terse` output style, statusline, `verifyGate.commands` config.
- Phase 3: verify-gate (typecheck and tests at turn end), lesson loop (`/dk-lesson`), `/dk-metrics`, change tracker.
- Phase 4: session brief, `aidevkit init`, `aidevkit dossier`, `aidevkit` shim, project checks in `doctor`.
- Phase 5: boundaries index (HTTP, queues, DI) with .NET and TS adapters; `index`, `route`, `impl`, `flow`, `impact`; impact brief hook; `aidevkit-dotnet` and `aidevkit-ts` plugins.
- Phase 6: `docs-ingest` (MarkItDown), Spec Kit init step, MCP hygiene, opt-in read-only `aidevkit-db`, Context7 and Microsoft Learn MCP servers, ast-grep recipes, `spec-driven` and `architecture-rules` skills.
- Phase 7: test map (`index --tests`) and `aidevkit tests-for`.
- Phase 8: warning guards (config protection, `--no-verify`), path-scoped rules, ECC-adapted skills, gitleaks pre-commit.
- Phase 9: multiple accounts via `CLAUDE_CONFIG_DIR` / `--config-dir`, multi-account `doctor`, `aidevkit mcp sync`.

### Changed
- Removed GitHub Actions; tests run locally.
- Public release layout: English README with Portuguese translation, internal planning moved out of the main branch.

[Unreleased]: https://github.com/Nimai360/AIDevKit/compare/v2.1.1...HEAD
[2.1.1]: https://github.com/Nimai360/AIDevKit/compare/v2.1.0...v2.1.1
[2.1.0]: https://github.com/Nimai360/AIDevKit/compare/v2.0.1...v2.1.0
[2.0.1]: https://github.com/Nimai360/AIDevKit/compare/v2.0.0...v2.0.1
[2.0.0]: https://github.com/Nimai360/AIDevKit/releases/tag/v2.0.0
