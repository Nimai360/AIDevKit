# Implementation Plan: Fase 8 — Guardrails de qualidade, regras por caminho e skills do ECC

**Branch**: a definir pelo usuário (planejamento em `master`) | **Date**: 2026-12-03 | **Spec**: [spec.md](spec.md)

**Input**: `specs/008-fase-8-guardrails-regras-ecc/spec.md`; escopo `.superpowers/sdd/fase-8/BRIEF.md`.

## Summary

Dois hooks PreToolUse que só **avisam** (config de lint/analyzer afrouxada; `--no-verify`/`core.hooksPath`),
com autorização pelo último prompt humano; `warn`/`lastHumanPrompt` na lib comum e um ramo `warn` no `runHook`.
Duas regras por caminho em `home/rules/deviakit/` instaladas pelo `syncHome` existente e removidas pelo
uninstall via novo item de backup `rules/deviakit`. Ajustes curtos em `home/CLAUDE.md` e `codex-collaboration`.
Cinco skills do ECC copiadas com `LICENSE-ECC` e origem fixada. Docs. Decisões em [research.md](research.md).

## Technical Context

**Language/Version**: Node >= 20, ESM, stdlib apenas.

**Primary Dependencies**: nenhuma. Fonte das skills: clone ECC `4adeee6732a12d1540f49a4d50a38ce8c97f9a53` (só leitura).

**Storage**: arquivos — `~/.claude/rules/deviakit/*.md` (via `home/`), `sync-state.json`/backup `manifest.json` existentes.

**Testing**: `node --test`; hooks testados por `spawnSync` com payload e transcript sintético (`DEVIAKIT_HOME` temporário);
install/uninstall com HOME temporário (junction/symlink com `skip` em EPERM, padrão de `backup.test.mjs`).

**Target Platform**: Windows e Linux.

**Project Type**: plugin (hooks + skills) + CLI (install/sync/uninstall) + conteúdo `home/`.

**Performance Goals**: hooks no mesmo patamar dos guards atuais (spawn Node); leitura do transcript só no caminho de aviso.

**Constraints**: nunca `deny`/`ask` nestes hooks; fail-open com log; `home/CLAUDE.md` ≤ 120 linhas/6144 bytes;
repo público (`repo-hygiene`); não substituir link `~/.claude/rules`.

**Scale/Scope**: 2 hooks, 2 regras, 5 skills, ~6 linhas de CLAUDE.md, 1 parágrafo de skill, docs.

## Constitution Check

| Princípio | Status |
|---|---|
| I Zero deps, Node estável | OK: stdlib; testes de link com `skip` em EPERM; caminhos via `path` |
| II Fail-open com log | OK: `runHook` (watchdog + `hooks.log`); `warn` registrado no log; payload inválido → sem saída |
| III Teste primeiro, caminho de produção | OK: casos de origem portados contra o hook real (spawn); T001/T003/T005/T007/T009/T011/T013 escrevem testes que falham antes |
| IV Idempotência e reversibilidade | OK com D6: `rules/deviakit` entra no backup; uninstall remove e devolve a árvore original (e2e "árvore idêntica") |
| V Repo público | OK: fixtures `Acme`; `LICENSE-ECC` e skills checados por `repo-hygiene` e teste novo |
| VI Medir | Parcial: ganho é qualitativo (aviso aparece / IA cita no relatório). Medição = T017 MANUAL + contagem de `decision:'warn'` em `hooks.log` (já registrada por D1) |
| VII Simplicidade | OK: regra que pode ser hook virou hook (no-verify sai do texto para hook); sem config nova (D9) |
| VIII Prefixo estável e versões | OK: ECC fixado por commit; CLAUDE.md só muda no install/sync |

Sem violações → sem Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/008-fase-8-guardrails-regras-ecc/
├── spec.md  plan.md  research.md  data-model.md  quickstart.md  tasks.md
├── contracts/hook-warn-output.md
└── checklists/requirements.md
```

### Source Code (repository root)

```text
plugins/deviakit-core/hooks/
├── lib/guard-common.mjs              # + warn, lastHumanPrompt (T002)
├── lib/guard-common.test.mjs         # novo (T001)
├── lib/runtime.mjs / runtime.test.mjs # + ramo 'warn' (T001/T002)
├── lib/test-transcript.mjs           # helper de teste writeTranscript (T001)
├── guard-config-protection.mjs/.test.mjs  # T003/T004
├── guard-git-no-verify.mjs/.test.mjs      # T005/T006
└── hooks.json                        # + 2 entradas (T004, T006)
cli/test/plugin-manifest.test.mjs     # + 2 esperados (T004, T006)
home/rules/deviakit/{review-focus.md,csharp-review.md}   # T008
cli/src/install/backup.mjs            # ITEMS + rulesDirCreated + legado (T010)
cli/test/install/{home-sync,backup,e2e}.test.mjs          # T009
home/CLAUDE.md, docs/components/claude-md-migration.md   # T012
plugins/deviakit-core/skills/codex-collaboration/SKILL.md # T012
plugins/deviakit-core/skills/{inherit-legacy-style,loop-design-check,mcp-dependency-review,config-gc}/  # T014
plugins/deviakit-dotnet/skills/windows-desktop-e2e/      # T014
cli/test/skills-fase8.test.mjs, cli/test/rules-fase8.test.mjs, cli/test/claude-md-fase8.test.mjs  # testes de conteúdo
docs/components/{hooks.md,rules.md}, README.md            # T015
```

**Structure Decision**: tudo nas pastas existentes; nenhum módulo novo de CLI. Arquivos compartilhados com fases
anteriores tocados no mínimo: `runtime.mjs` (1 ramo), `hooks.json` (2 entradas ao fim de PreToolUse),
`plugin-manifest.test.mjs` (2 linhas no `expected`), `backup.mjs` (D6), `home/CLAUDE.md`, `codex-collaboration/SKILL.md`,
`claude-md-migration.md`, `hooks.md`, `README.md`.

## Fluxo

```
PreToolUse Edit|MultiEdit|Write ─► guard-config-protection ─► allow | warn ─► runHook ─► systemMessage + additionalContext
PreToolUse Bash|PowerShell      ─► guard-git-no-verify     ─┘        └─ lastHumanPrompt(transcript) só se ia avisar
install/sync ─► syncHome(home/) ─► ~/.claude/rules/deviakit/*.md (através de link, se houver)
uninstall ─► restoreBackup ─► rules/deviakit missing → rm; rulesDirCreated → rm rules/ vazio
```
