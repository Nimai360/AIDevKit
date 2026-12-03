# Implementation Plan: Fase 7 — Mapa de testes (testmap)

**Branch**: `feat/fases-2-7` | **Date**: 2026-11-23 | **Spec**: [spec.md](spec.md)

**Input**: `specs/007-fase-7-mapa-testes/spec.md`

## Summary

Gerar `.deviakit/testmap.json` (cobertura por classe de teste .NET via `dotnet-coverage`, por arquivo
de teste TS via vitest/jest, com fallback heurístico por referência de símbolo) e usá-lo no H10
para rodar só testes afetados. Núcleo de leitura/seleção puro e testável em
`plugins/deviakit-core/hooks/lib/`; geração em `cli/src/testmap/`; consulta `deviakit tests-for`.
Decisões e desvios da spec de design em [research.md](research.md).

## Technical Context

**Language/Version**: Node >= 20, ESM, stdlib apenas (hooks e CLI). Stacks alvo: .NET SDK >= 8 e TS.

**Primary Dependencies**: nenhuma npm. Ferramentas externas opcionais, fixadas: `dotnet-coverage`
18.12.0 (ferramenta .NET); no projeto do usuário, vitest 5.x + `@vitest/coverage-v8` (mesma versão)
ou jest 30.x. Pin de `dotnet-coverage` entra em `deviakit.manifest.json` como ferramenta opcional.

**Storage**: arquivos — `.deviakit/testmap.json` (gerado, ignorado no git), cache de cobertura em
`.deviakit/state/testmap-cache/` (ignorado).

**Testing**: `node --test` (node:test). Runner injetado + saídas Cobertura/Istanbul gravadas em
fixtures; testes de toolchain real com `skip` quando `dotnet`/`dotnet-coverage`/vitest ausentes.

**Target Platform**: Windows e Linux (CI matriz).

**Project Type**: CLI + hook lib.

**Performance Goals**: seleção ≤ 50 ms para 2.000 testes; `index --tests` sem mudança < 2 s; gate com
testmap mais rápido que projeto inteiro (SC-002).

**Constraints**: fail-open; hooks nunca geram cobertura; timeout do H10 (180 s default) inclui a
seleção; saída pt-BR; sem tocar arquivos do projeto analisado.

**Scale/Scope**: soluções com até ~2.000 testes / ~500 arquivos de código.

## Constitution Check

| Princípio | Status |
|---|---|
| I Zero deps, Node estável | OK: stdlib; separadores normalizados; teste em Windows/Linux |
| II Fail-open com log | OK: testmap inválido/erro de seleção → fallback Fase 3 + `hooks.log` (T013 testa) |
| III Teste primeiro, caminho de produção | OK: `tests-for` e H10 chamam `selectTests`; oráculo `truth.json` + mutação |
| IV Idempotência | N/A (não mexe em settings); `index --tests` idempotente (byte-idêntico) |
| V Repo público | OK: fixtures `Acme.*`, sem caminhos de usuário/e-mail |
| VI Medir | OK: benchmark automatizado (T015) + `durationMs` no testmap |
| VII CLI antes de MCP; núcleo agnóstico | OK: `tests-for` CLI; stack via módulo registrado |
| VIII Versões fixadas | OK: `dotnet-coverage@18.12.0`; `--version` explícito nos comandos de instalação |

Sem violações → sem Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/007-fase-7-mapa-testes/
├── spec.md  plan.md  research.md  data-model.md  tasks.md
└── contracts/testmap.schema.json
```

### Source Code (repository root)

```text
plugins/deviakit-core/hooks/lib/
├── testmap.mjs            # carregar/validar/indexar testmap (T003)
├── test-heuristic.mjs     # símbolos declarados + referências em testes (T004)
├── test-selection.mjs     # selectTests() puro (T006)
└── test-commands.mjs      # Command por stack sobre localBin/testArgv da Fase 3, filtro .NET, limites (T007)
(sem test-fallback.mjs: o fallback é `fallbackTestCommands` da Fase 3; T005 removida)
(T018: `impact-brief.mjs` da Fase 5 ganha a linha `testes:`)
cli/src/testmap/
├── cobertura.mjs  istanbul.mjs        # parsers (T008)
├── stacks/dotnet.mjs  stacks/ts.mjs   # descoberta + coleta (T009, T010)
├── build.mjs                          # orquestra, incremental, escrita atômica (T011)
└── cli.mjs                            # runTestmapIndex (T012)
cli/src/tests-for.mjs                  # comando (T012)
cli/test/testmap/                      # testes (junto de cada tarefa)
cli/test/fixtures/testmap/
├── dotnet/   (Acme.Calc, Acme.Calc.Tests, truth.json, coverage/*.xml gravados)
└── ts/       (Acme web: src, test, truth.json, coverage/*.json gravados)
```

**Structure Decision**: leitura/seleção no plugin (autocontido para H10), geração na CLI. Arquivos
compartilhados com outras fases tocados só no mínimo: `plugins/deviakit-core/hooks/lib/config.mjs`
(DEFAULTS: chave `testmap`), `cli/schema/config.schema.json` (propriedade `testmap`),
`cli/bin/deviakit.mjs` (COMMANDS: `tests-for`), `deviakit.manifest.json` (tool opcional
`dotnet-coverage`), `cli/src/doctor/checks.mjs` (1 linha; check `project:testmap` em `cli/src/doctor/testmap-check.mjs`), `verify-gate.mjs` da Fase 3
(T013, só `testCommandsFor`), `cli/src/index.mjs` e `cli/test/query/acceptance.test.mjs` da Fase 5 (flag `--tests` e saída de
`tests-for` de `RESERVED`, T012), `impact-brief.mjs` da Fase 5 (T018), `README.md` (1 linha). Ordem de implementação: 3 → 4 → 5 → 6 → 7
(tudo isso já existe).

## Fluxo

```
index --tests ─► stacks/{dotnet,ts}.collect ─► build ─► .deviakit/testmap.json
H10 / tests-for ─► loadTestmap ─► selectTests(changed) ─► commands (argv por stack)
                         └─ inválido/ausente ─► fallbackTestCommands (verifiers/index.mjs, Fase 3)
```
