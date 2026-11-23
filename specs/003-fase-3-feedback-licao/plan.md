# Implementation Plan: Fase 3 — Assertividade I (feedback + lição)

**Branch**: `feat/fases-2-7` | **Date**: 2026-11-23 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/003-fase-3-feedback-licao/spec.md`

## Summary

Três hooks novos no `deviakit-core` (H9 change-tracker, H10 verify-gate, H11 lesson-nudge), um
contrato de verificador por stack com fallback de §8.2 (Node/TS e .NET) que as Fases 5 e 7 só
estendem, a métrica `verifyRounds` no `deviakit metrics`, três skills (S4/S5/S6) e dois comandos
slash (`/dk-lesson`, `/dk-metrics`). Decisões em [research.md](./research.md); contratos em
[contracts/](./contracts/); estado em [data-model.md](./data-model.md).

## Technical Context

**Language/Version**: Node ≥ 20 (CI 20 e 22), ESM `.mjs`.

**Primary Dependencies**: nenhuma npm (stdlib). Ferramentas externas chamadas, não instaladas:
`dotnet` (SDK ≥ 8; fixture com `Microsoft.NET.Test.Sdk 17.14.1`, `xunit 2.9.3`,
`xunit.runner.visualstudio 3.1.4`), `graphify` 0.9.65 (`update .`; pin fixado em T021), e no projeto do usuário
`typescript`/`vitest`/`jest` locais quando existirem (versão do projeto, não fixada pelo kit).

**Storage**: arquivos em `~/.claude/deviakit/state/` e `logs/hooks.log`; `.deviakit/lessons.md` e
`.deviakit/state/graph-dirty` no projeto.

**Testing**: `node:test` (`npm test` = `node --test`); hooks testados por `spawnSync` do script real
com `DEVIAKIT_HOME` temporário (padrão da Fase 1).

**Target Platform**: Claude Code ≥ 2.1.278 (manifest) em Windows e Linux.

**Project Type**: plugin Claude Code + CLI.

**Performance Goals**: H9/H11 p95 ≤ 300 ms Linux (Windows: desvio aceito na Fase 1, ~node startup);
H10 sem pendências ≤ 300 ms Linux / ≤ 600 ms Windows; H10 com verificação ≤ `timeoutSec` (180 s).

**Constraints**: fail-open; timeout próprio < declarado (590 s < 600 s; orçamento 180 s); resumo ≤ 30
linhas; saída pt-BR.

**Scale/Scope**: 3 hooks, 4 módulos de verificador, 3 skills, 2 comandos; ~20 tarefas.

## Constitution Check

| Princípio | Status |
|---|---|
| I Zero deps, Node estável | OK: stdlib; binários locais via `process.execPath` (sem `.cmd`/shell) |
| II Fail-open com log | OK: toda falha → allow + `hooks.log`; watchdog 590 s < 600 s; timeout do verificador mata a árvore |
| III Teste primeiro, caminho de produção | OK: testes spawnam os hooks reais; fixtures de projeto reais (Node; .NET com skip); `matchesCorrection` único para H11 e metrics |
| IV Idempotência do install | N/A (não toca install); `hooks.json` só ganha entradas |
| V Repo público | OK: fixtures `Acme.*`; `skills.test.mjs`/`repo-hygiene.test.mjs` cobrem os novos arquivos |
| VI Medir | OK: `verifyRounds`, `rework.nudges`; aceite final MANUAL em 2 semanas |
| VII Simplicidade, CLI antes de MCP | OK: comandos slash finos chamam o CLI; núcleo agnóstico de stack |
| VIII Prefixo estável | OK: nada altera CLAUDE.md/ferramentas/MCPs na sessão; H11 injeta 1 linha só no prompt corrente |

Pós-design: sem violação. Desvio herdado: latência p95 no Windows (ledger da Fase 1).

## Project Structure

### Documentation (this feature)

```text
specs/003-fase-3-feedback-licao/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/{verifier,hook-io,lessons-format,metrics-verify,commands}.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
plugins/deviakit-core/
├── hooks/
│   ├── hooks.json                       # +PostToolUse, +Stop, +UserPromptSubmit (compartilhado)
│   ├── change-tracker.mjs (+.test.mjs)  # H9
│   ├── verify-gate.mjs (+.test.mjs, +.dotnet.test.mjs)  # H10
│   ├── lesson-nudge.mjs (+.test.mjs)    # H11
│   ├── lib/
│   │   ├── runtime.mjs (+.test.mjs)     # +block, +allow com message, +log extra
│   │   ├── config.mjs (+.test.mjs)      # DEFAULTS.verifyGate.commands (compartilhado)
│   │   ├── session-state.mjs (+.test.mjs)
│   │   ├── correction.mjs (+.test.mjs)
│   │   ├── graph-refresh.mjs (+.test.mjs)   # + findProjectRoot (reusado pela Fase 4)
│   │   ├── lessons.mjs (+.test.mjs)         # parser único de lessons.md (Fases 4/5 importam)
│   │   └── verifiers/{index,run,node,dotnet}.mjs (+.test.mjs cada)
│   └── fixtures/
│       ├── hook-fixture.mjs             # +modos block/allowMessage
│       └── verify/{node,dotnet}/…       # projetos-modelo (.tpl, ver T007/T008)
├── skills/{lesson-loop,characterization-test,assumptions-first}/SKILL.md (+references/)
└── commands/{dk-lesson,dk-metrics}.md
cli/
├── schema/config.schema.json            # +verifyGate.commands (compartilhado)
├── src/metrics.mjs, src/metrics/{aggregate,format}.mjs
└── test/{metrics/aggregate,metrics/format,skills,plugin-commands}.test.mjs
deviakit.manifest.json                  # pin graphify 0.9.65 (T021; Fases 4/5 só consomem)
docs/components/{hooks,verify-gate}.md, README.md (compartilhado)
```

**Structure Decision**: tudo do H10 vive no plugin core (roda sem adapters e do cache do plugin);
o CLI só lê o log. Arquivos de fixture de projeto usam sufixo `.tpl` para a suíte do repo
(`node --test` com descoberta padrão) não executar os testes da fixture; o teste copia para um
diretório temporário removendo o sufixo.

## Fluxo do H10

```
Stop ─► runHook(timeout 590s) ─► graph-refresh (se marcador) ─► pendentes = changed[verifiedLines:]
   └─ vazio/desligado → allow
   └─ resolveGroups ─► typecheckCommands ─► (ok) fallbackTestCommands ─► runCommand (orçamento)
        ├─ tudo ok        → verifiedLines=N, round=0, allow (log pass)
        ├─ falha, r≤M     → round++, block reason≤30 (log fail)
        ├─ falha, r>M     → round=0, allow+systemMessage (log giveup)
        └─ timeout        → allow+systemMessage (log timeout)
```

## Complexity Tracking

Nenhuma violação a justificar.
