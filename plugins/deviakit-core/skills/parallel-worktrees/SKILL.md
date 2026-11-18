---
name: parallel-worktrees
description: Use before running agents in parallel or delegating background write work - decides whether fan-out is safe in one checkout or requires separate git worktrees. Covers shared-state corruption, build/test isolation, and integration order. Applies to any project.
---

# Parallel work and worktrees

Default is **sequential**. Parallelism is an optimization that trades correctness risk
for wall-clock time; earn it before taking it.

## Safe in a single worktree

- Multiple agents **reading** an immutable commit.
- Independent research with no builds, tests, formatters, or generators.
- Read-only review of a frozen diff while Claude also stays read-only.

## Unsafe in a single worktree

- **Any two writers** — even on disjoint files — without proven semantic independence.
- Claude writing while a background Codex job holds `--write`.
- Reviewing a diff that is still changing.
- Concurrent package install, formatting, codegen, migrations, or lockfile updates.
- Concurrent builds/tests sharing output directories (`bin`, `obj`, `dist`, coverage).
- Tests sharing a database, port, queue, browser, or external account.

## Worktree rules for parallel writes

- One branch and one absolute worktree path per task.
- Explicit file **and semantic** ownership per agent.
- Separate build outputs, ports, databases, caches, coverage dirs.
- No concurrent edits to contracts, migrations, lockfiles, shared schemas, or central
  registration/DI files — these serialize regardless of which files they live in.
- Name the worktree in the Codex prompt. Never let it discover or pick one.
- Integrate branches **sequentially**, then re-run validation on the combined result.
  Two independently-green branches can merge red.
- No concurrent `git gc`, pruning, or branch rewriting.

## The uncommitted-changes trap

**A new worktree does not contain uncommitted changes from the main checkout.**

Before fanning out with a dirty tree:

1. `git status` — know exactly what is uncommitted.
2. If parallel work depends on those changes: make a checkpoint commit, or transport a
   reviewed patch.
3. Otherwise: stay sequential in the existing worktree.

Skipping this yields agents building on a baseline that silently lacks your work.

## Hard prohibitions

- `--background --write` in the primary dirty worktree.
- `--resume-last` combined with background or fan-out — "last" becomes nondeterministic.

## Lifecycle

Background jobs need explicit status, cancellation, and lease-release. Before ending a
session, check `/codex:status` and `/codex:cancel <id>` anything still running. Remove
worktrees once merged; stale worktrees drift and get edited by mistake.

Related: [[codex-collaboration]]
