# Contributing

## Requirements

- Node >= 20. The project has no npm dependencies (the TS adapter has its own: `npm ci --prefix adapters/ts`).

## Tests

Run the tests locally before opening a PR (CI runs the same `npm test` on Ubuntu and Windows with Node 20 and 22; `.github/workflows/ci.yml`):

```bash
npm ci --prefix adapters/ts   # ts-morph for the TS adapter tests (skipped without it)
npm test
```

Tests that need `claude`, `graphify`, `serena`, `dotnet` and other real tools skip when the tool is missing.

## Releases

1. Move the `[Unreleased]` items in `CHANGELOG.md` to a new `## [X.Y.Z] - YYYY-MM-DD` section and add its compare link at the bottom.
2. Bump `version` in `package.json`, `kitVersion` in `aidevkit.manifest.json` and the `version` of every changed `plugins/*/.claude-plugin/plugin.json`.
3. Merge to `main`, wait for CI, then tag `vX.Y.Z` on that commit and publish the GitHub release with the CHANGELOG section as notes.

## Secret scanning (pre-commit)

Enable the gitleaks pre-commit hook once per clone:

```bash
winget install Gitleaks.Gitleaks          # or: brew install gitleaks
git config core.hooksPath .githooks
```

`.githooks/pre-commit` blocks commits containing secrets (and blocks if gitleaks is missing).

## Commits

Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `test:`, `chore:`).

## Repo hygiene

`cli/test/repo-hygiene.test.mjs` fails on user paths and e-mail addresses anywhere in the repo. Do not commit them; fixtures use the fictional company "Acme".

## Spec Kit (optional)

`.specify/` and `.claude/skills/speckit-*` stay in the repo for contributors who want the Spec Kit flow (constitution, specify, plan, tasks, implement). It is optional for small fixes.

## Workflow

1. Branch per feature (`feat/<name>`, `fix/<name>`).
2. Make the change with tests; run `npm test`.
3. Open a PR using the template and describe what changed and how you verified it.
