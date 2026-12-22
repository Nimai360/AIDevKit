# AIDevKit

[![Release](https://img.shields.io/github/v/release/Nimai360/AIDevKit)](https://github.com/Nimai360/AIDevKit/releases/latest) [![CI](https://github.com/Nimai360/AIDevKit/actions/workflows/ci.yml/badge.svg)](https://github.com/Nimai360/AIDevKit/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

🇧🇷 [Leia em português](README.pt-BR.md)

All-in-one kit for Claude Code: plugins, hooks, skills, MCP servers and a CLI (`aidevkit`) that installs, diagnoses and undoes everything.

**Latest release: [v2.1.0](https://github.com/Nimai360/AIDevKit/releases/tag/v2.1.0)**: the verify-gate accepts a project-declared test command per stack (`verifyGate.commands.<stack>.tests`). Renamed from DevIAKit to AIDevKit in 2.0.0. Full list in the [CHANGELOG](CHANGELOG.md).

![aidevkit doctor and the statusline](docs/assets/doctor.svg)

## What it does

- **Plugins**: `aidevkit-core` (hooks, skills, commands, MCP servers; language-agnostic), plus opt-in `aidevkit-db` (read-only DBHub) and one plugin per stack, enabled by `aidevkit init` when the stack is detected.
- **Stacks**: .NET, TypeScript/Node, Python, Go, Rust, Java/Kotlin, PHP and Ruby. Every stack gets Serena configured for its language and a `<stack>-stack` skill (detect the project's tooling, build/test/lint commands, silent-failure pitfalls). Every stack also has a boundary adapter for `aidevkit index` (HTTP routes with group prefixes, HTTP client calls, config/env reads; DI and messaging for .NET, Spring and Celery/Kafka): Roslyn for .NET, ts-morph for TS and a dependency-free lexical engine for the others, so a Python server and a Go client are linked by route. The verify-gate and the test map work on every stack (real coverage for .NET, TS, Python and Go; symbol heuristic for the rest). Force with `aidevkit init --stack python,go`.
- **Hooks**: guards for symbol search and file reads, a session brief, a verify-gate that runs typecheck and tests when the AI edited code, impact brief, lesson nudge. Details: [hooks](docs/components/hooks.md), [verify-gate](docs/components/verify-gate.md).
- **Skills**: spec-driven, assumptions-first, impact-analysis, code-navigation, lesson-loop, feature-dossier, security/performance/UI checklists and more, plus skills adapted from ECC (`affaan-m/ECC`, MIT; license text in `LICENSE-ECC` inside each skill).
- **CLI**: `install`, `sync`, `uninstall`, `doctor`, `metrics`, `init`, `dossier`, `index`, `route`, `impl`, `flow`, `impact`, `tests-for`, `docs-ingest`, `mcp sync`.
- **Boundaries and test map**: HTTP, queue, DI and config boundaries indexed per stack ([boundaries](docs/components/boundaries.md)); `aidevkit tests-for <file|symbol>` lists affected tests ([testmap](docs/components/testmap.md)).
- **Style and statusline**: `terse` output style and a one-line statusline (branch, context, cost, model, cache).
- **Lean CLAUDE.md** (max 120 lines) and path-scoped rules installed under `~/.claude/rules/aidevkit/` ([rules](docs/components/rules.md)).
- **Per-project setup**: `aidevkit init [--dry-run]` prepares the current project (Serena, graphify, `.aidevkit/`, `.gitignore`; idempotent); `aidevkit dossier [name] [--list]` creates/activates the living feature dossier re-injected each session ([session-context](docs/components/session-context.md)).

## Requirements

- Node >= 20 (no npm dependencies).
- Git >= 2.22.
- Claude Code (`claude` CLI).
- PowerShell 7 (Windows) or a POSIX shell (Linux/macOS).

## Install

```bash
git clone --branch v2.1.0 https://github.com/Nimai360/AIDevKit && cd AIDevKit
pwsh ./install.ps1        # Windows  (Linux/macOS: ./install.sh)
claude login
```

Installer options: `--dry-run`, `--profile minimal|full`, `--skip-deps`, `--yes`.
Before any write, the installer backs up to `~/.claude/backups/aidevkit-<timestamp>/`. Running it twice changes nothing.

Check the result with `node cli/bin/aidevkit.mjs doctor` (`--json` available).

Omit `--branch v2.1.0` to track `main` (latest, unreleased changes).

## Update

```bash
aidevkit update            # newest tag + install + doctor; --check only reports, --dry-run shows the plan
```

Then run `aidevkit init` again in each project so the new stack plugins and Serena languages are enabled there.

At most once a day the session brief checks the clone's `origin` for a newer tag (in the background, without delaying the session) and shows `atualização: vX.Y.Z disponível … \`aidevkit update\``. Nothing is installed without the command. Disable with `"updateCheck": { "enabled": false }` in `~/.claude/aidevkit/config.json`.

Manual equivalent:

```bash
git fetch --tags && git checkout vX.Y.Z   # newest tag on the releases page
pwsh ./install.ps1                        # Windows  (Linux/macOS: ./install.sh); idempotent, backs up first
node cli/bin/aidevkit.mjs doctor
```

## Uninstall

```bash
node cli/bin/aidevkit.mjs uninstall
```

Restores your files from the **first** backup (state before the first install). Edits made after install are not lost: the current state is copied to `~/.claude/backups/pre-restore-<timestamp>/` first, and the path is printed. If a `claude` step fails, the command exits with code 1 and a rerun repeats only what is pending.

## Multiple accounts

```bash
aidevkit install --config-dir ~/.claude-acme --config-dir ~/.claude-acme-alt
aidevkit mcp sync --from <account> --to <account>   # replicate user-scope MCP servers
```

Without the flag, `CLAUDE_CONFIG_DIR` applies, otherwise `~/.claude`. Full guide: [multi-account](docs/components/multi-account.md).

## Security notice

Hooks, MCP servers and the installer **run code locally** on your machine with your permissions. Read what you are about to install (`aidevkit.manifest.json`, `plugins/`, [hooks](docs/components/hooks.md)) before running it. Never put `GEMINI_API_KEY` in a versioned file; use an environment variable. To report a vulnerability see [SECURITY.md](SECURITY.md).

## Docs

Component docs live in [docs/components](docs/components):
[boundaries](docs/components/boundaries.md), [claude-md-migration](docs/components/claude-md-migration.md), [external-tools](docs/components/external-tools.md), [hook-latency](docs/components/hook-latency.md), [hooks](docs/components/hooks.md), [metrics](docs/components/metrics.md), [multi-account](docs/components/multi-account.md), [output-style](docs/components/output-style.md), [rules](docs/components/rules.md), [session-context](docs/components/session-context.md), [statusline](docs/components/statusline.md), [testmap](docs/components/testmap.md), [verify-gate](docs/components/verify-gate.md). Design decisions: [docs/decisions](docs/decisions).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT, see [LICENSE](LICENSE).
