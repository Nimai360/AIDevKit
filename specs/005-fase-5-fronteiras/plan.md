# Implementation Plan: Fase 5 — Fronteiras

**Branch**: `feat/fases-2-7` | **Date**: 2026-11-23 | **Spec**: [spec.md](spec.md)

**Input**: `specs/005-fase-5-fronteiras/spec.md`; decisões em [research.md](research.md);
ADRs `docs/decisions/0001-graphify-merged-graph.md` e `0002-no-rag-for-code.md`.

## Summary

`deviakit index` roda adapters por stack (Roslyn para .NET, ts-morph para TS), valida e mescla
as fronteiras em `.deviakit/boundaries.json` e injeta-as numa **cópia** do grafo do graphify
(`.deviakit/graph.merged.json`, ADR 0001). `route`/`impl` leem o `boundaries.json`;
`flow`/`impact` delegam a travessia a `graphify path/affected` sobre a cópia e só
pós-processam. O H8 entrega o resumo de impacto antes da 1ª edição por arquivo — por `deny`
único (Q2: `additionalContext` do PreToolUse chega depois da ferramenta, research D1). Núcleo
zero-deps; dependências só em `adapters/`.

## Technical Context

**Language/Version**: Node ≥ 20 ESM (CLI, hook, adapter TS); C# / .NET 8 TFM com
`RollForward=Major` (adapter .NET; SDKs locais 8.0.200 e 10.0.402).

**Primary Dependencies**: núcleo/hook: nenhuma (stdlib). Adapter .NET:
`Microsoft.CodeAnalysis.Workspaces.MSBuild` 5.6.0, `Microsoft.CodeAnalysis.CSharp.Workspaces`
5.6.0, `Microsoft.Build.Locator` 1.11.2 (D7). Adapter TS: `ts-morph` 28.0.0 (D8). Externa:
graphify 0.9.65 (`graphifyy`, D2).

**Storage**: arquivos JSON em `.deviakit/` e `~/.claude/deviakit/state/`.

**Testing**: `node:test` em tudo (inclusive adapters: o teste chama o executável real e compara
com snapshot). Skip explícito sem `graphify` / `dotnet` / `adapters/ts/node_modules`.

**Target Platform**: Windows + Linux (CI matriz).

**Project Type**: CLI + plugin de hooks + 2 adapters.

**Performance Goals**: `index` sem mudança < 2 s; H8 sem índice ≤ 300 ms p95 (alvo; desvio de
startup Node aceito na Fase 1), com índice e cache frio ≤ 1,5 s; consultas ≤ 25 linhas.

**Constraints**: nunca escrever `graphify-out/`; fail-open no H8; saída pt-BR; fixtures `Acme`.

**Scale/Scope**: grafo real de referência 9.332 nós / 18.446 arestas (§8.1).

## Constitution Check

| Princípio | Status |
|---|---|
| I Zero deps | ✓ núcleo e hook só stdlib; deps isoladas em `adapters/` com manifesto próprio (exceção prevista na spec §8.1 e no brief) |
| II Fail-open | ✓ H8 via `runHook` (watchdog 3 s < timeout 10 s); adapter ausente/falho → aviso, `index` segue |
| III Teste primeiro, caminho de produção | ✓ cada tarefa traz ACCEPT como `node:test`; adapters testados pelo executável real; H8 e `impact` usam a **mesma** `buildImpactBrief/formatImpactBrief`; passo do `init` chama `runIndex` |
| IV Idempotência | ✓ `index` determinístico (ordenação, `generatedAt` do adapter); 2ª execução não reescreve |
| V Repo público | ✓ fixtures `Acme.*`, `graph.json` de fixture com caminhos relativos; `repo-hygiene.test.mjs` cobre |
| VI Medir | ✓ SC-005 + tarefa MANUAL com `deviakit metrics` |
| VII CLI antes de MCP | ✓ só CLI; S3 é skill; `/dk-*` finos |
| VIII Versões fixadas | ✓ graphify 0.9.65 no manifest (pin da Fase 3 T021); NuGet e npm exatos + lockfile |

Sem violações → Complexity Tracking vazio.

## Project Structure

### Documentation (this feature)

```text
specs/005-fase-5-fronteiras/
├── spec.md
├── plan.md
├── research.md          # D1–D20 (Q2 resolvido em D1)
├── data-model.md
├── contracts/
│   ├── adapter.md
│   ├── cli.md
│   └── h8-hook.md
└── tasks.md
docs/decisions/0001-graphify-merged-graph.md
docs/decisions/0002-no-rag-for-code.md
```

### Source Code (repository root)

```text
cli/
├── bin/deviakit.mjs                 # COMMANDS += index, route, impl, flow, impact; RESERVED tests-for
├── schema/boundaries.schema.json    # novo
├── src/
│   ├── index.mjs                    # main + runIndex
│   ├── index/
│   │   ├── schema.mjs               # NODE_KINDS, EDGE_KINDS, CONFIDENCE, validateBoundaries
│   │   ├── routes.mjs               # normalizeRoute, routeId, routeNodeId
│   │   ├── merge.mjs                # mergeBoundaries
│   │   ├── graph-merge.mjs          # buildMergedGraph, qualifyMethodLabels, resolveNode
│   │   ├── adapters.mjs             # discoverAdapters, detectAdapters, runAdapter
│   │   └── cache.mjs                # fingerprint, readCache, writeCache
│   ├── query/resolve.mjs            # resolveQuery (consulta → label único)
│   ├── route.mjs  impl.mjs  flow.mjs  impact.mjs
│   └── init/steps/index.mjs         # passo 70 (registro da Fase 4)
└── test/
    ├── index/*.test.mjs             # schema, routes, merge, graph-merge, index, graphify-contract
    ├── query/*.test.mjs             # route, impl, flow, impact, resolve
    ├── init/index-step.test.mjs
    └── fixtures/fronteiras/         # graph.json (graphify 0.9.65), boundaries.dotnet.json, boundaries.ts.json
plugins/
├── deviakit-core/
│   ├── hooks/impact-brief.mjs (+ .test.mjs)       # H8
│   ├── hooks/lib/graphify.mjs (+ .test.mjs)       # runner + parsers path/affected (D3, D9)
│   ├── hooks/lib/impact-brief.mjs (+ .test.mjs)   # buildImpactBrief, formatImpactBrief (D9)
│   ├── hooks/fixtures/graphify/*.txt              # saídas gravadas 0.9.65
│   ├── hooks/fixtures/impact-brief/*.json         # payloads PreToolUse Edit
│   ├── skills/impact-analysis/SKILL.md            # S3
│   └── commands/dk-flow.md  dk-impact.md
├── deviakit-dotnet/.claude-plugin/plugin.json
└── deviakit-ts/.claude-plugin/plugin.json
adapters/
├── dotnet/
│   ├── adapter.json
│   ├── src/Deviakit.Boundaries.Dotnet/{*.csproj, Program.cs, Model.cs, DiExtractor.cs, HttpExtractor.cs, MessagingExtractor.cs, ConfigExtractor.cs}
│   └── test/{boundaries.test.mjs, fixtures/Acme.Receive/**}
└── ts/
    ├── adapter.json  package.json  package-lock.json
    ├── bin/boundaries-ts.mjs  src/extract.mjs
    └── test/{boundaries.test.mjs, fixtures/acme-web/**}
```

**Structure Decision**: núcleo em `cli/src/index|query`; o que o hook precisa em
`plugins/deviakit-core/hooks/lib` (D9); adapters fora do núcleo com descritor de dados (D10).
**Fonte única dos snapshots**: os testes dos adapters comparam com
`cli/test/fixtures/fronteiras/boundaries.<lang>.json` — o mesmo arquivo que os testes do núcleo
usam como entrada (evita divergência adapter ↔ núcleo).

## Fluxo

```
deviakit index ─► discoverAdapters(adapters/*/adapter.json) ─► detect(root) ─► fingerprint (cache?)
   ─► runAdapter → .deviakit/state/boundaries.<lang>.json ─► validateBoundaries
   ─► mergeBoundaries → .deviakit/boundaries.json
   ─► buildMergedGraph(graphify-out/graph.json, boundaries) → .deviakit/graph.merged.json
deviakit route/impl ─► boundaries.json
deviakit flow ─► resolveQuery ─► graphify path (lib/graphify.mjs) ─► anota saltos via boundaries
deviakit impact / H8 ─► buildImpactBrief (lib/impact-brief.mjs: graphify affected + boundaries + testmap + lessons) ─► formatImpactBrief
```

## Arquivos compartilhados com outras fases (editar só o indicado)

| Arquivo | Edição desta fase | Tarefa |
|---|---|---|
| `plugins/deviakit-core/hooks/lib/config.mjs` | `DEFAULTS.impactBrief.mode → 'denyOnce'`; `boundaries.dotnet.messagePatterns → []`; nova chave `index: { adapterTimeoutSec: 300 }` | T006 |
| `cli/schema/config.schema.json` | `impactBrief.mode.default`; item de `messagePatterns` (+`consume`, enum `topicFrom`); `index` | T006 |
| `cli/bin/deviakit.mjs` | `COMMANDS` += `index` (T013), `route, impl, flow, impact` + `RESERVED` (T023) | T013, T023 |
| `plugins/deviakit-core/hooks/hooks.json` | +1 entrada `Edit\|MultiEdit` | T024 |
| `cli/test/plugin-manifest.test.mjs` | mapa esperado + plugins novos | T024, T027 |
| `.claude-plugin/marketplace.json` | +2 plugins | T027 |
| `deviakit.manifest.json` | **nenhuma** (pin graphify 0.9.65 é da Fase 3 T021; T029 só confere) | T029 |
| `plugins/deviakit-core/skills/code-navigation/SKILL.md`, `home/CLAUDE.md` | +1 linha de roteamento (`deviakit flow`) | T033 |
| `.github/workflows/ci.yml` | passo `npm ci --prefix adapters/ts` | T019 |
| `.gitignore` | `adapters/dotnet/**/bin/`, `adapters/dotnet/**/obj/`, `adapters/ts/node_modules/` | T014 |
| `README.md`, `docs/components/hooks.md` | 1 linha: comandos `index/flow/impact/impl/route`; linha H8 | T026 |
| `docs/specs/2026-11-17-deviakit-design.md` | decisões de research ("Mudanças na spec") | T031 |

`cli/src/index.mjs` é desta fase; a Fase 7 vai acrescentar `--tests` (não quebrar `main(args)`
nem `runIndex`).

## Riscos

| Risco | Mitigação |
|---|---|
| Formato de `graph.json` / saída de texto do graphify muda | pin 0.9.65 + teste de contrato + parsers com saídas gravadas; erro explícito "formato não reconhecido" |
| `MSBuildWorkspace` falha sem restore / com SDK diferente | exit 3 com correção; Locator escolhe a instância; teste copia a fixture para temp e roda `dotnet restore` |
| `dotnet run` lento (build) | só roda quando o fingerprint muda; artefatos em `<kitHome>/adapters/dotnet/artifacts` |
| H8 nega demais e irrita | gate por impacto (D1), 1× por arquivo, `enabled:false`, modo `additionalContext` |
| H8 > 1,5 s em grafo grande | orçamento 1.200 ms, ≤ 3 `affected` em paralelo, cache por mtime; MANUAL mede no projeto real |
| Fase 4 (registro do `init`, shim `bin/deviakit`) atrasada | passo é arquivo isolado; teste dá skip se `cli/src/init/registry.mjs` ausente; comandos com fallback documentado |
