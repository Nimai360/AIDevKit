# Implementation Plan: Fase 6 — Ferramentas externas

**Branch**: `feat/fases-2-7` | **Date**: 2026-11-23 | **Spec**: `specs/006-fase-6-ferramentas-externas/spec.md`

## Summary

Cinco entregas pequenas e quase independentes: (1) `deviakit docs-ingest` + sugestão no H4; (2) passos 4a/4b/higiene de MCP do `init`
(Spec Kit, oferta de ingestão, `deniedMcpServers`); (3) MCPs: context7 no core, Microsoft Learn no `deviakit-dotnet`, plugin novo
`deviakit-db` com DBHub read-only; (4) manifest + `doctor` por ferramenta/MCP, incluindo conserto do handshake no Windows e HTTP;
(5) skills S8/S9 e receitas ast-grep (H12, `specify` no manifest e `code-navigation` são da Fase 2). Decisões (Q4, ast-grep CLI, pins, DBHub `readonly`) em `research.md`.

## Technical Context

**Language/Version**: Node >= 20, ESM, **só stdlib** (Const. I). **Storage**: arquivos JSON/Markdown no projeto.
**Testing**: `node:test`; teste que precisa de ferramenta externa ausente faz `t.skip('motivo')`; runner falso (`cli/test/helpers/fake-runner.mjs`) para o resto.
**Target Platform**: Windows + Linux (CI: windows/ubuntu × Node 20/22).
**Ferramentas externas (fixadas)**: specify 1.4.3 (Fase 2) · markitdown 0.1.9 · ast-grep 0.51.3 · context7-mcp 4.7.3 · dbhub 2.1.0 · Microsoft Learn MCP (remoto).
**Performance**: hooks Pre/Post continuam ≤ 300 ms p95 (alvo; desvio de Node no Windows já registrado em `docs/components/hooks.md`); o H4 lê um JSON pequeno; H12 só roda regex + comparação de prefixo.
**Gate de toolchain**: testes que baixam pacote (DBHub via `npx`) exigem `DEVIAKIT_TOOLCHAIN_TESTS=1` (mesma convenção da Fase 7).

## Constitution Check

| Princípio | Como a fase cumpre |
|---|---|
| I Zero dependências | Nenhum pacote npm no código do kit; MarkItDown/DBHub/ast-grep/specify são ferramentas externas fixadas no manifest |
| II Fail-open | H4 (leitura de `.ingest.json`) liberam em qualquer erro e registram em `hooks.log` (via `runHook`) |
| III Teste primeiro, produção | Todo comportamento tem teste `node:test`; testes chamam os módulos reais (runner injetado só nas bordas) |
| IV Idempotência | `docs-ingest`, `ensureSpecKit`, `applyMcpHygiene` são idempotentes (teste de 2ª execução); `init` não toca `settings.json` do usuário; `.claude/settings.json` do **projeto** só ganha `deniedMcpServers` |
| V Repo público | Fixtures `Acme`; DSN nunca literal (invariante estático); sem caminhos de usuário |
| VI Medir | Ganho de `docs-ingest` e do context7 medido via `deviakit metrics` na tarefa MANUAL; ast-grep MCP **não entra** por falta de ganho medido |
| VII CLI antes de MCP | ast-grep = CLI (D2). MCPs só onde não há CLI equivalente (docs de biblioteca, docs Microsoft, schema de banco) e com opt-in/por projeto para os caros |
| VIII Versões fixadas | `npx -y <pkg>@x.y.z` em todos; exceção documentada: Microsoft Learn é serviço remoto sem versão (D6) |

Sem violação nova. Exceção única: D6 (sem versão remota).

## Ordem e dependências

```
T001 manifest ─┐                    T012 core .mcp.json ─ T013 dotnet .mcp.json ─ T014 plugin db ─ T015 DBHub real
T002 config ───┼─ T005 ingest ─ T006 CLI           T016 handshake ─────────────┐
T003 docx ─────┘      ▲   ▲                         T001,T012,T013,T014 ───────┴─ T017 doctor
T004 split ───────────┘   └─ T007 H4 (usa contrato, não código)
T008 spec-kit ─┐
T009 docs-offer ┼─ T011 passos 45–48 em init/steps/ (registro da Fase 4)
T010 hygiene ──┘
T019 S8 → T020 S9 · T021 receitas ast-grep (dep. Fase 2 T005)   T022 docs/README ─ T023 spec de design ─ T024 MANUAL ─ T025 gate
```

Paralelizáveis (`[P]`, FILES disjuntos): T001/T002/T003/T004, T007 com qualquer um deles, T008/T009/T010, T020/T021 (após T019).
Sequenciais obrigatórios: T005←T002+T004; T006←T003+T005+T007; T011←T008..T010; T013←T012; T014←T013; T015←T014; T017←T001+T012+T013+T014+T016.
Arquivos compartilhados com outras fases (edição só aditiva, ver D16): `deviakit.manifest.json` (T001), `config.mjs`+`config.schema.json` (T002), `cli/bin/deviakit.mjs` (T006), `checks.mjs` (T017), `.claude-plugin/marketplace.json` (T014), `README.md` (T022).

## Project Structure

```text
cli/
├─ bin/deviakit.mjs                       # +docs-ingest em COMMANDS (T006)
├─ src/
│  ├─ docs-ingest.mjs                     # comando (T006)
│  ├─ docs-ingest/{split,ingest}.mjs      # T004, T005
│  ├─ init/{spec-kit,docs-offer,project-settings}.mjs           # T008–T010 (bibliotecas)
│  ├─ init/steps/{speckit,docs-ingest,mcp-hygiene,db-plugin}.mjs # T011 (passos 45–48 do init da Fase 4)
│  ├─ lib/{exec,mcp-handshake}.mjs        # T016
│  └─ doctor/checks.mjs                   # T017
└─ test/{docs-ingest/,init/,helpers/make-docx.mjs,mcp-config.test.mjs,db-readonly.test.mjs,mcp-handshake.test.mjs,doctor-tools.test.mjs,skills-fase6.test.mjs}
plugins/
├─ deviakit-core/{.mcp.json, hooks/guard-dotnet-gdrive.mjs, hooks/lib/ingested.mjs, skills/{architecture-rules,spec-driven}/ + code-navigation/recipes.json}
├─ deviakit-dotnet/.mcp.json              # só este arquivo (Fase 5 cria o resto)
└─ deviakit-db/{.claude-plugin/plugin.json,.mcp.json,dbhub.toml}
docs/components/external-tools.md         # T022
specs/006-fase-6-ferramentas-externas/    # este diretório
```

## Riscos

| Risco | Mitigação |
|---|---|
| `npx` no Windows dá `ENOENT` no handshake (herdado da Fase 1) | T016 resolve `.cmd` como `exec.mjs` e testa com `.cmd` de fixture (só Windows) |
| context7 duplicado com o plugin oficial | `dup-mcp:context7` warn (T017); decisão final do usuário |
| DBHub exige Node >= 22.5 e `node:sqlite` sem flag só em >= 22.13 | teste gated; doctor avisa; README do plugin declara |
| `deniedMcpServers` com `serverName` de plugin não confirmado | tarefa MANUAL T024 confirma com `claude mcp list`; default `[]` |
| Edição simultânea de arquivos compartilhados por outras fases | D16 (aditivo, testes novos em arquivos novos); T011/T017 releem o arquivo antes de editar |
| `specify init --force` sobrescrever arquivos do projeto | só roda sem `.specify/`; prova byte-a-byte (SC-004) |
| H4 com `.ingest.json` desatualizado sugere `.md` velho | marca `(possivelmente desatualizado)` por mtime; reconversão idempotente |
