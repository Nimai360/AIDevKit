# Implementation Plan: Fase 9 — CLAUDE_CONFIG_DIR e várias contas

**Branch**: `feat/fase-9` | **Date**: 2026-12-03 | **Spec**: [spec.md](spec.md)

**Input**: `specs/009-fase-9-config-dir-multiconta/spec.md`; escopo `.superpowers/sdd/fase-9/BRIEF.md` + adendo do usuário
(contas idênticas, MCP entre contas, doctor multi-conta).

## Summary

Uma função de resolução de conta em `hooks/lib/paths.mjs` (flag > env > `<home>/.claude`, com `--home`/`DEVIAKIT_HOME` anulando o
env), uma regra única para o `.claude.json` (conta explícita → `<dir>/.claude.json`, padrão → `<home>/.claude.json`, fonte
oficial em research R1) e o env de subprocesso por conta. CLI (install/sync/uninstall/doctor/metrics/init e comandos de
projeto) e hooks passam a receber a conta em vez de montar `<home>/.claude`. Install/sync/uninstall/doctor aceitam
`--config-dir` repetido (validar todas → backup de todas → aplicar por conta). Uninstall respeita itens e raiz de plugins
compartilhados com par ativo. Novo `deviakit mcp sync` replica MCP de escopo user sem segredo literal. Doctor multi-conta
avisa divergências. `statusLine` passa a usar `${CLAUDE_CONFIG_DIR:-$HOME/.claude}`. Doc `multi-account.md`. Decisões em
[research.md](research.md) D1–D13.

## Technical Context

**Language/Version**: Node >= 20, ESM, stdlib apenas.

**Primary Dependencies**: nenhuma. CLI `claude` (subprocesso, via `lib/exec.mjs` `createRunner().run(cmd, args, { env })`).

**Storage**: arquivos por conta: `<dir>/deviakit/{install-state,sync-state}.json`, `<dir>/backups/deviakit-*`,
`<dir>/backups/mcp-sync-*`, `.claude.json` (R1). Estado ganha `configDir`, `peers`, `sharedItems`, `pluginRoot`.

**Testing**: `node --test` com arquivos explícitos; HOME temporário com pastas `Acme` (`.claude-acme`, `.claude-acme-alt`,
`.claude-shared`); links por `fs.symlinkSync(…, 'junction')` no Windows / `'dir'` no Unix com `skip` em EPERM/EACCES (padrão de
`backup.test.mjs`); runner falso registrando `{ cmd, args, env.CLAUDE_CONFIG_DIR }`; hooks por `spawnSync` com env montado sem
herdar `CLAUDE_CONFIG_DIR` do shell (helper `cleanEnv()` nos testes novos).

**Target Platform**: Windows e Linux.

**Project Type**: CLI + plugin (hooks) + conteúdo `home/` + docs.

**Performance Goals**: hooks sem custo novo relevante (uma leitura de env); doctor multi-conta: hash de árvore com teto de
2000 arquivos por item.

**Constraints**: comportamento sem flag/env idêntico à Fase 8 (FR-018); nunca imprimir segredo nem caminho de usuário;
o kit não cria/remove links; hooks fail-open.

**Scale/Scope**: ~25 arquivos de produção tocados (mapa P1–P23 em research R4), 1 comando novo, 1 doc nova.

## Constitution Check

| Princípio | Status |
|---|---|
| I Zero deps, Node estável | OK: stdlib; `fs.realpathSync`, `path`; links nos testes com `skip` em EPERM |
| II Fail-open com log | OK: hooks só trocam a pasta; erro de resolução cai em `~/.claude` (log) |
| III Teste primeiro | OK: cada fase começa por tarefa de teste que falha (T001, T003, T005, T007, T009, T011, T013, T015, T017, T019) |
| IV Idempotência e reversibilidade | OK com D5/D6: backups de todas as contas antes de qualquer escrita; uninstall da última conta devolve o original de itens compartilhados; install 2x byte-idêntico por conta (e2e existente + caso multi-conta) |
| V Repo público | OK: fixtures `Acme`; saídas sanitizadas; `mcp sync` nunca imprime valor de segredo (teste procura o valor) |
| VI Medir | Ganho medido no aceite: 0 arquivos na pasta errada (SC-001), 100% chamadas `claude` com env certo (SC-002), doctor verde nas 2 contas (SC-006) |
| VII Simplicidade | Atenção: D6 (`sharedItems`/`originBackup`) é a parte mais complexa; justificada pela decisão 4 do BRIEF; alternativa simples registrada como decisão em aberto 2. `mcp sync` é CLI (não MCP) |
| VIII Prefixo estável | OK: nada muda CLAUDE.md no meio de sessão; `statusLine` só muda no install/sync |

Sem violação sem justificativa → sem Complexity Tracking além da nota de VII.

## Project Structure

### Documentation (this feature)

```text
specs/009-fase-9-config-dir-multiconta/
├── spec.md  plan.md  research.md  data-model.md  quickstart.md  tasks.md
├── contracts/cli-config-dir.md
└── checklists/requirements.md
```

### Source Code (pontos de research R4)

```text
plugins/deviakit-core/hooks/lib/paths.mjs          # P1 resolveConfigDir, sessionConfigDir, claudeJsonPath, kitDir, claudeEnv (T002)
plugins/deviakit-core/hooks/lib/{runtime,config,guard-common,session-state,impact-brief}.mjs   # P2–P5, P7 (T004)
plugins/deviakit-core/hooks/{impact-brief,change-tracker,guard-grep-symbol,guard-shell-grep,lesson-nudge,verify-gate}.mjs  # P6, P8 (T004)
cli/src/install.mjs, cli/src/sync.mjs              # P9, P10 parseFlags multi + laço por conta (T006, T010)
cli/src/install/{plugins,backup,home-sync,state}.mjs  # P11–P14 (T006, T008, T012)
home/settings.fragment.json, cli/src/install/settings-merge.mjs  # P21 statusLine (T008)
cli/src/uninstall.mjs                              # P15 (T012)
cli/src/doctor.mjs, cli/src/doctor/{checks,testmap-check}.mjs, cli/src/doctor/multi-account.mjs (novo)  # P16, P17, P23 (T014, T018)
cli/src/metrics.mjs, cli/src/{index,tests-for,docs-ingest,init}.mjs, cli/src/testmap/cli.mjs, cli/src/init/steps/*.mjs  # P18–P20 (T016)
cli/bin/deviakit.mjs, cli/src/mcp.mjs (novo), cli/src/mcp/sync.mjs (novo)  # P22 (T020)
docs/components/multi-account.md (novo), docs/components/hooks.md, README.md  # T021
```

**Structure Decision**: resolução em `paths.mjs` (já importado por CLI e hooks; sem módulo novo de base). Três módulos novos
só onde há comportamento novo: `doctor/multi-account.mjs`, `mcp.mjs`, `mcp/sync.mjs`. A pasta `.claude` de **projeto**
(`init/project-settings.mjs`, `init/steps/{graphify,plugins}.mjs` `<root>/.claude/…`) não muda.

## Fluxo

```
argv ─► parseFlags(multi: config-dir) ─► targets(flags, io.env) ─► [ConfigTarget…] (dedup)
install/sync: validate(all) ─► backup(all) ─► for t: tools(1ª) · home(t.dir) · settings(t) · plugins(runner env=t.childEnv) · state(t: peers, sharedItems) · doctor(t)
uninstall:  for t: shared? (par ativo) ─► pula item/plugins + transfere ids ─► senão restore(originBackup) ─► remove estado
doctor:     for t: checks(t) ─► se N>1: driftChecks(accounts)
mcp sync:   read from.claudeJson ─► planMcpSync ─► backup(to) ─► runner 'claude mcp add-json' env=to.childEnv
hooks:      runHook ─► configDir = sessionConfigDir(env) ─► log/config/state/serena-off em <configDir>/deviakit
```

## Riscos

- Teste vazando para conta real se algum teste antigo não passar `--home`/`DEVIAKIT_HOME`: D3 + `cleanEnv()` nos novos; T001
  inclui um teste-guarda que roda `resolveConfigDir` com `--home` e env real e exige `<home>/.claude`.
- `claude mcp add-json` com `.cmd` no Windows (aspas/`%`): pular com aviso; aceite manual confere.
- `statusLine` com `${VAR:-default}` depende de shell POSIX no Windows (evidência prática R2; decisão em aberto 3).
- Borda `.claude.json` com `CLAUDE_CONFIG_DIR=~/.claude` (R1, confiança média).
