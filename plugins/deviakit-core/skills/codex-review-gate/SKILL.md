---
name: codex-review-gate
description: Use when enabling, disabling, or reasoning about the Codex stop-time review gate, or when a Stop hook blocks completion. Covers the ALLOW/BLOCK contract, fail-closed risks, round limits, and when blocking review is worth it. Applies to any project.
---

# Codex review gate

A `Stop` hook that feeds Claude's last turn to Codex. Codex answers `ALLOW: reason` or
`BLOCK: reason` on the first line. `BLOCK` prevents Claude from ending its turn.

Toggle: `/codex:setup --enable-review-gate` / `--disable-review-gate`.

## Default recommendation: OFF

Codex's own assessment, and it is right:

> Fail-closed plus a 15-minute timeout plus no round counter turns model or bridge
> availability into an inability to end a local session. That is operational fragility,
> not quality assurance.

**Fail-closed is the core risk.** Every one of these produces `block`, none of which
means your code is bad:

- timeout (15 min)
- non-zero exit
- malformed JSON
- empty output
- first line not matching `ALLOW:` / `BLOCK:`

Codex being down means you cannot finish your turn. There is **no built-in round
counter** — nothing stops a block/fix/block loop except you.

## Use instead

- **Advisory review** for normal work — `/codex:review`, read it, decide.
- **Blocking review** only at explicit pre-merge or high-risk completion points.
- **CI** for everything deterministic: build, tests, lint, dependency and security scans.
  Do not pay a model to check what a compiler already checks.

## Guardrails if enabled anyway

- Trigger only when a real code diff exists and the task is risk-labeled.
- Review an immutable commit or a recorded diff hash — never a moving target.
- Force read-only. Never route the gate through the rescue writer.
- Set the wrapper timeout **below** the hook's 900s, e.g. 8–10 min.
- Cache `ALLOW` by diff hash so unchanged work is not re-reviewed.
- Use `sol` for high-risk gate reviews (`review` takes no `--effort`; depth comes from
  the model).
- Block **only** correctness, security, data-integrity, contract, or missing-validation
  failures. Never style.
- Enforce a maximum of two review/repair rounds externally.
- On hitting the limit, keep blocking and require human adjudication — **never**
  auto-allow because a counter expired.
- Provide an audited human bypass that records a reason.
- Distinguish infrastructure failure from code failure in the block reason.

## Scope reminder

The gate prompt reviews **only code edits from the immediately previous turn**. Status
output, setup checks, summaries, and prior-turn edits all return `ALLOW` immediately.
If it blocks on something else, the prompt contract is being violated — investigate
rather than complying.

Markdown instructions cannot *enforce* a gate. Enforcement lives in the hook.

Related: [[codex-collaboration]]
