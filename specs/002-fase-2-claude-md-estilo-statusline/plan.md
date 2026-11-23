# Implementation Plan: Fase 2 — CLAUDE.md enxuto, output style e statusline

**Branch**: `feat/fases-2-7` | **Date**: 2026-11-23 | **Spec**: [spec.md](spec.md)

## Summary

Reduzir o contexto fixo por sessão: `home/CLAUDE.md` <= 120 linhas/6 KB com rastreio 100% das regras removidas
(6 skills novas + contrato absorvido pelo `codex-collaboration` + guard H12), output style `terse`, statusline
de uma linha, merge de settings que respeita escolha do usuário, métrica de contexto inicial, doctor/CI com orçamento,
e quitação da dívida da Fase 1 (uninstall, doctor, CI/higiene) com decisão medida sobre latência dos guards.

## Technical Context

**Language/Version**: Node >= 20 (ESM, stdlib; CI em 20 e 22) — testes `node:test`.
**Primary Dependencies**: nenhuma npm (constituição I). Externos só verificados: `specify` 1.4.3 (pin no manifest).
**Storage**: arquivos (`home/` copiado para `~/.claude/`; `~/.claude/deviakit/` estado).
**Testing**: `node --test` (script `npm test`); glob explícito onde o Windows exigir.
**Target Platform**: Windows (principal) + Linux/macOS (CI matriz).
**Performance Goals**: hooks Pre/Post <= 300 ms alvo (desvio já aceito na Fase 1; D12); statusline: trabalho próprio <= 150 ms (D3).
**Constraints**: repo público (sem dado pessoal), prefixo estável (nada muda CLAUDE.md no meio da sessão), fail-open nos hooks.
**Scale/Scope**: ~28 tarefas, ~40 arquivos tocados; arquivos compartilhados listados abaixo.

## Constitution Check

| Princípio | Status |
|---|---|
| I Zero dependências | OK — statusline/H12/libs só stdlib |
| II Fail-open com log | OK — H12 segue `runtime.mjs`; statusline nunca falha |
| III Teste primeiro, caminho de produção | OK — budget/doctor compartilham `measureClaudeMd`; statusline testada via `render` real; migração testa o markdown real; T012 cria testes RED antes de T013 |
| IV Idempotência/reversibilidade | OK — `SOFT_KEYS` (D9) + teste install 2x e uninstall; T016 reforça uninstall |
| V Repo público | OK — conteúdo pessoal sai (D6); fixtures `Acme`; hygiene ampliada (T019) |
| VI Medir | OK — `initialContextTokens` (T015) + MANUAL T026; `terse` sai se sem ganho |
| VII CLI antes de MCP; regra que pode ser hook/teste não fica só no CLAUDE.md | OK — drive sincronizado vira H12 + skill |
| VIII Prefixo estável/versões fixadas | OK — `specify` pinado por tag; estilo gravado no install |

Sem violações → sem tabela de complexidade.

## Project Structure

### Documentation (esta fase)

```text
specs/002-fase-2-claude-md-estilo-statusline/
├── spec.md  plan.md  research.md  tasks.md
└── contracts/  migration-table.md  claude-md-outline.md  statusline.md
```

### Source Code (novo/alterado)

```text
home/
├── CLAUDE.md                      # reescrito (T013)
├── output-styles/terse.md         # novo (T009)
├── statusline/statusline.mjs      # novo (T010)
└── settings.fragment.json         # statusLine + outputStyle (T011)
plugins/deviakit-core/
├── skills/{large-context-gemini,code-navigation,security-checklist,performance-checklist,
│           web-ui-checklist,dotnet-gdrive-artifacts}/SKILL.md   # novos (T003,T005-T007)
├── skills/codex-collaboration/SKILL.md                          # absorve contrato (T004)
└── hooks/{guard-dotnet-gdrive.mjs,guard-dotnet-gdrive.test.mjs,fixtures/} + hooks.json   # H12 (T008)
cli/
├── src/lib/claude-md-budget.mjs   # novo (T001)
├── src/doctor/checks.mjs  src/doctor.mjs  src/lib/mcp-handshake.mjs  # T001/T017/T018
├── src/install/{settings-merge,backup}.mjs  src/install.mjs  src/uninstall.mjs   # T011/T016/T017
├── src/metrics/{aggregate,format}.mjs                          # T015
└── test/ ...                                                   # um teste por tarefa
docs/components/{claude-md-migration,output-style,statusline,hook-latency}.md + hooks.md/metrics.md  # T012-T022
deviakit.manifest.json                                          # +specify (T014)
.github/workflows/ci.yml  README.md  cli/test/repo-hygiene.test.mjs   # T019
```

### Arquivos compartilhados entre fases — o que esta fase edita (e só isso)

| Arquivo | Edição da Fase 2 |
|---|---|
| `plugins/deviakit-core/hooks/hooks.json` | +1 entrada `PreToolUse` `Bash\|PowerShell` (H12) ANTES da de `guard-shell-grep` (T008) |
| `deviakit.manifest.json` | +tool `specify` (T014). NÃO mexer em `skillsMigrated` (as skills novas não existiam em `~/.claude/skills`) |
| `plugins/deviakit-core/hooks/lib/config.mjs` | **nenhuma** — `guards.syncedPaths` já existe em DEFAULTS |
| `cli/schema/config.schema.json` | **nenhuma** (verificar na T008 que `syncedPaths` já está no schema; se não estiver, adicionar só essa chave) |
| `cli/src/doctor/checks.mjs` | orçamento via lib (T001), minors (T017), checks `output-style`/`statusline` (T018) — sequenciais |
| `cli/bin/deviakit.mjs` | **nenhuma** (nenhum comando novo) |
| `README.md` | 1 seção "Estilo e statusline" + preencher `<owner>` se houver `origin` (T019/T022) |

### Ordem e paralelismo

```text
A (RED/base):  T001  T002  T012
B (skills):    T003 T004 T005 T006 T007 T008   [P entre si]
C (estilo):    T009 T010 [P] → T011
D (CLAUDE.md): T013 (depende de T003-T009, T012)
E (manifest/medição): T014  T015   [P]
F (dívida):    T016 [P]   T011 → T017 → T018 (mesmo arquivo)   T019 [P]
G (latência):  T020 → T021 (condicional)
H (docs/fecho): T022 T023 [P] → T024 regressão → T025 converge → T026 MANUAL contexto → T027 MANUAL ambiente real
```

Modelo/esforço sugerido (CLAUDE.md global): Haiku-baixo em T001, T002, T012, T014, T019, T022, T023; Sonnet-médio em T003-T011, T013, T015-T018, T020 (T003/T006/T007 são conteúdo normativo, exigem fidelidade ao original); nenhuma tarefa justifica Opus/Codex (sem segurança/concorrência/migration; review do Codex dispensado — a única área de risco é o merge de settings,
coberta por testes de idempotência e uninstall byte-idêntico).

Todos os prompts de subagente MUST: usar Serena (`get_symbols_overview`/`find_symbol`/`find_referencing_symbols`)
e Graphify para símbolo em `.mjs`; declarar MODE: WRITE, FILES, DO_NOT_CHANGE, ACCEPT, VALIDATE (copiados do tasks.md).

## Riscos

| Risco | Mitigação |
|---|---|
| Regra perdida na migração | inventário + teste por id/âncora (T012/T013); revisão do diff do CLAUDE.md pelo orquestrador |
| `outputStyle`/`statusLine` sobrescrevem escolha do usuário | `SOFT_KEYS` + teste (T011) |
| Mudança de `settings.fragment.json` quebra testes existentes (`manifest.test`, e2e, home-sync) | T011/T014 listam esses testes em FILES e rodam `npm test` inteiro |
| Dispatcher de hooks vira complexidade sem ganho | regra numérica de decisão (D12); T021 condicional |
| Fases 5/6 esquecem de acrescentar linhas na tabela de roteamento | teste aceita 3-6; nota em `docs/components/claude-md-migration.md` |
| `~/.claude/CLAUDE.md` do mantenedor diverge do `home/` → install para com conflito | comportamento desejado (home-sync mostra diff); procedimento de migração pessoal documentado |
