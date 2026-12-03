# Implementation Plan: Fase 4 — Contexto de sessão

**Branch**: `feat/fases-2-7` | **Date**: 2026-11-23 | **Spec**: [spec.md](./spec.md)

**Input**: `specs/004-fase-4-contexto-sessao/spec.md`; decisões e evidências em [research.md](./research.md).

## Summary

Entrega o contexto de sessão em quatro peças pequenas: (1) hooks H6 (brief na abertura/retomada) e H7
(marca grafo sujo); (2) `deviakit init` como **lista de passos plugáveis** (descoberta automática) com
os passos da Fase 4 — stacks, plugins de adapter por projeto, Serena, Graphify, `.deviakit/`,
`.gitignore`, sugestões; (3) dossiê da feature (`deviakit dossier`, skill S2, contrato
`active-dossier` para a statusline); (4) skill S1, comandos `/dk-dossier` e `/dk-doctor`, shim
`bin/deviakit` e checks `project:*` no doctor. Tudo em Node stdlib; a lógica de produção é única e
testada por `node:test`.

## Technical Context

**Language/Version**: Node ≥ 20, ESM, somente stdlib (Constituição I).

**Primary Dependencies**: nenhuma npm. Ferramentas externas só via `runner` injetável: `serena`,
`graphify`, `claude`, `git`.

**Storage**: arquivos (`.deviakit/**`, `.mcp.json`, `.claude/settings.json`, `.gitignore`).

**Testing**: `node --test` (`npm test`). Runner falso (`cli/test/helpers/fake-runner.mjs`) com efeitos
em disco para o init; git real em diretório temporário; integrações reais com serena/graphify com
`skip` quando ausentes.

**Target Platform**: Windows + Linux (matriz do CI). Caminhos com espaço, CRLF, BOM.

**Project Type**: CLI + plugin de hooks/skills (estrutura do repo atual).

**Performance Goals**: H6 p95 ≤ 1 s; H7 dentro do orçamento Pre/Post; `init` 2ª execução < 3 s com
runner falso.

**Constraints**: fail-open nos hooks; `init` e hooks nunca imprimem valor de env/segredo; saída pt-BR.

**Scale/Scope**: ~22 tarefas, ~35 arquivos novos, 7 arquivos compartilhados editados.

## Constitution Check

| Princípio | Atende? | Como |
|---|---|---|
| I Zero dependências | Sim | stdlib; hooks sem import de `cli/`; CLI importa do plugin (já é a prática) |
| II Fail-open com log | Sim | H6/H7 via `runHook`; timeout interno 5 s < `timeout: 10` do hooks.json; git com timeout 700 ms |
| III Teste primeiro | Sim | ACCEPT de cada tarefa = testes `node:test` no caminho de produção; sem script descartável |
| IV Idempotência | Sim | `init` compara antes de escrever; SC-001 por hash de árvore; `.mcp.json`/`settings.json` via `writeJsonPreserving` |
| V Repo público | Sim | fixtures `Acme`; nenhum caminho de usuário; `kitRoot` só em `~/.claude/` local; `repo-hygiene` cobre docs/skills novas |
| VI Medir | Sim | SC-005 MANUAL (T022) com `deviakit metrics`; H6/H7 medidos em SC-002 |
| VII Simplicidade, CLI antes de MCP | Sim | sem MCP novo; dossiê determinístico em CLI, julgamento em skill |
| VIII Prefixo estável | Sim | H6 injeta só no SessionStart; nada muda CLAUDE.md/MCP no meio da sessão. `init` grava `.mcp.json` fora de sessão |

Sem violações → Complexity Tracking vazio. Desvio já aceito desde a Fase 1: latência de hook Node no
Windows (~220 ms p95), citado em SC-002.

## Project Structure

### Documentation (this feature)

```text
specs/004-fase-4-contexto-sessao/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── contracts/
│   ├── session-brief.md
│   ├── lessons-format.md
│   ├── active-dossier.md
│   ├── graph-dirty.md
│   ├── init-steps.md
│   └── gitignore-block.md
└── tasks.md
```

### Source Code (repository root)

```text
plugins/deviakit-core/
├── bin/deviakit                          # shim do CLI (novo)
├── commands/{dk-dossier,dk-doctor}.md    # novos
├── skills/{feature-dossier,context-bootstrap}/SKILL.md   # novos
└── hooks/
    ├── hooks.json                        # + SessionStart, + PostToolUse   (COMPARTILHADO)
    ├── session-brief.mjs (+ .test.mjs)   # H6, novo
    ├── graph-refresh.mjs (+ .test.mjs)   # H7, novo
    └── lib/
        ├── config.mjs                    # + dossier, + compactDossierMaxLines (COMPARTILHADO)
        ├── dossier.mjs (+ .test.mjs)     # slug, template, parse, readActiveDossier (novo)
        └── session-brief.mjs (+ .test.mjs)  # buildBrief, parseLessons, fmtAge (novo)

cli/
├── bin/deviakit.mjs                      # + init, dossier em COMMANDS   (COMPARTILHADO)
├── schema/config.schema.json             # + chaves novas                (COMPARTILHADO)
└── src/
    ├── init.mjs                          # main + runInit
    ├── dossier.mjs                       # CLI do dossiê
    ├── init/{registry,stacks}.mjs
    ├── init/steps/{stacks,plugins,serena,graphify,dotdir,gitignore,suggest}.mjs
    ├── lib/exec.mjs                      # + opção cwd                   (COMPARTILHADO)
    ├── install.mjs, install/state.mjs    # + kitRoot no estado           (COMPARTILHADO)
    └── doctor/{checks.mjs, project-checks.mjs}   # checks.mjs COMPARTILHADO; project-checks novo
cli/test/{init/*.test.mjs, dossier.test.mjs, bin-shim.test.mjs, doctor-project.test.mjs,
          commands-skills-phase4.test.mjs, helpers/*}

docs/components/session-context.md       # novo
README.md                                # + init/dossier                (COMPARTILHADO)
```

**Structure Decision**: estrutura atual do repo (CLI em `cli/`, plugin em `plugins/deviakit-core/`).
Passos do init em arquivos separados com descoberta automática para que as Fases 5/6 só acrescentem
arquivo. Parser/template de dossiê no plugin (hook não importa de `cli/`).

### Arquivos compartilhados entre fases (editar só o necessário)

| Arquivo | O que a Fase 4 muda | Conflito provável com |
|---|---|---|
| `plugins/deviakit-core/hooks/hooks.json` | + `SessionStart` (H6), + `PostToolUse` com matcher `Edit\|Write\|MultiEdit` (H7) | Fase 3 (H9 também em PostToolUse; H10 em Stop; H11 em UserPromptSubmit) — **já presentes** quando esta fase roda (ordem 3 → 4): acrescentar como itens separados do mesmo array, sem tocar nos da Fase 3 |
| `cli/bin/deviakit.mjs` | `COMMANDS` += `init`, `dossier` | Fases 5/7 (index/flow/…) — linha única |
| `cli/schema/config.schema.json` + `hooks/lib/config.mjs` | `dossier.versioned`, `sessionBrief.compactDossierMaxLines` | Fases 3/5/7 (novas seções) — chaves distintas |
| `cli/src/doctor/checks.mjs` | + 1 linha `checks.push(...await projectChecks(ctx))` | Fase 6 (checks de ferramentas) |
| `README.md` | linhas de `init`/`dossier` na seção Comandos | todas |
| `cli/src/lib/exec.mjs`, `cli/test/helpers/fake-runner.mjs` | opção `cwd` (retrocompatível) | — |
| `cli/src/install.mjs`, `cli/src/install/state.mjs` | `kitRoot` no estado | — |

`deviakit.manifest.json` muda **só** no pin do serena (T023). O pin do graphify (0.9.65) é da Fase 3 T021: aqui só se consome.

## Ordem e dependências

```
T001 T002 T003 T004 T008 T016   (independentes entre si → [P])
T005 ← T002,T003            T006 ← T005         T007 ← T006 (hooks.json)
T009 ← T001,T008            T010..T014 ← T009   ([P] entre si)
T015 ← T010..T014,T016           T017 ← T003,T009    T018 ← T004,T017
T019 ← T003                 T020 ← T015,T017,T018,T019   T021 ← tudo   T022 MANUAL
```
