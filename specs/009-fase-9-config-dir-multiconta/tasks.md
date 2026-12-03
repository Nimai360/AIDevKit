# Tasks: Fase 9 — CLAUDE_CONFIG_DIR e várias contas

**Input**: `specs/009-fase-9-config-dir-multiconta/` (spec.md, plan.md, research.md, data-model.md, contracts/cli-config-dir.md, quickstart.md)

**Convenções**: testes `node:test` com arquivos explícitos no comando (no Windows `node --test <dir>` falha). HOME temporário
com pastas `Acme`: `<tmp>/.claude-acme`, `<tmp>/.claude-acme-alt`, `<tmp>/.claude-shared`; conta "parece config" = criar
`.credentials.json` vazio `{}` na fixture. Links: `fs.symlinkSync(alvo, link, process.platform === 'win32' ? 'junction' : 'dir')`
(arquivo: `'file'`), `t.skip()` em EPERM/EACCES (padrão de `cli/test/install/backup.test.mjs`). Runner falso registra
`{ cmd, args, configDir: opts.env?.CLAUDE_CONFIG_DIR ?? null, hasKey: 'CLAUDE_CONFIG_DIR' in (opts.env ?? {}) }`.
Testes novos de hook montam env com `cleanEnv()` (cópia de `process.env` **sem** `CLAUDE_CONFIG_DIR`, `DEVIAKIT_HOME`,
`CLAUDE_CODE_PLUGIN_CACHE_DIR`) para nunca tocar a conta real. Fixtures só `Acme`; zero deps; saída pt-BR.
**TDD**: cada tarefa de teste roda **antes** da implementação e MUST falhar pela razão certa (função/flag ausente), registrado
no relatório. Antes de editar arquivo compartilhado: Serena `get_symbols_overview`/`find_symbol` e `find_referencing_symbols`
(se o LSP de JS voltar vazio, como na pesquisa, conferir consumidores com busca de texto e registrar); `graphify path` para
relações entre módulos. Pontos P1–P23 = research.md R4. `[P]` só quando FILES não se cruzam e não há dependência pendente.

## Phase 1: Fundação — resolução de conta (bloqueia tudo)

- [x] T001 Testes da resolução de conta em `plugins/deviakit-core/hooks/lib/paths.test.mjs`
  - **FILES**: criar `plugins/deviakit-core/hooks/lib/paths.test.mjs`
  - **DO_NOT_CHANGE**: `paths.mjs` (T002); `config.test.mjs` (o caso `kitHome` existente continua valendo)
  - **ACCEPT** (D1–D3, data-model ConfigTarget):
    - `resolveConfigDir({ flag:'<tmp>/.claude-acme', env:{CLAUDE_CONFIG_DIR:'<tmp>/x'}, home:'<tmp>' })` → `dir` = flag, `explicit:true`
    - só env → `dir` = env; `homeExplicit:true` + env → `<home>/.claude`, `explicit:false` (teste-guarda D3)
    - nada → `<home>/.claude`; env `''` = ausente; `~/x` expande para `<home>/x`; relativo → `path.resolve`
    - flag textualmente igual a `<home>/.claude` (inclusive com barra final e, no Windows, caixa diferente) → `explicit:false`
    - `claudeJsonPath`: explícita → `<dir>/.claude.json`; padrão → `<home>/.claude.json`; sem fallback (arquivo ausente não muda o resultado)
    - `kitDir(dir)` = `<dir>/deviakit`; `kitHome(home)` continua `<home>/.claude/deviakit`
    - `claudeEnv(target, { PATH:'p', CLAUDE_CONFIG_DIR:'velho' })`: explícita → `CLAUDE_CONFIG_DIR = dir` e `PATH` preservado; padrão → sem a chave; não muta o objeto base
    - `sessionConfigDir({ DEVIAKIT_HOME:'<tmp>', CLAUDE_CONFIG_DIR:'<y>' })` → `<tmp>/.claude`; `{ CLAUDE_CONFIG_DIR:'<y>' }` → `<y>`; `{}` → `<homedir>/.claude`
    - `looksLikeConfigDir(dir)`: true com `.credentials.json`, `.claude.json` ou `plugins/`; false para pasta só com `settings.json` + `projects/` (pasta base) e para inexistente
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/paths.test.mjs` (falha esperada: exports ausentes)

- [x] T002 Implementar a resolução em `plugins/deviakit-core/hooks/lib/paths.mjs`
  - **Depende de**: T001
  - **FILES**: editar `plugins/deviakit-core/hooks/lib/paths.mjs` (acrescentar `resolveConfigDir`, `sessionConfigDir`, `claudeJsonPath`,
    `kitDir`, `claudeEnv`, `looksLikeConfigDir`; `kitHome(home)` passa a ser `kitDir(path.join(home, '.claude'))`)
  - **DO_NOT_CHANGE**: assinatura/resultado de `kitHome` e `normPath`; demais arquivos
  - **ACCEPT**: T001 verde; `config.test.mjs` e `session-state.test.mjs` seguem verdes
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/paths.test.mjs plugins/deviakit-core/hooks/lib/config.test.mjs plugins/deviakit-core/hooks/lib/session-state.test.mjs`

## Phase 2: User Story 5 — hooks usam a pasta da sessão (P2, base para a CLI)

**Independent Test**: hooks por `spawnSync` com `CLAUDE_CONFIG_DIR` temporário e sem `DEVIAKIT_HOME`.

- [x] T003 [US5] Testes de hooks com `CLAUDE_CONFIG_DIR`
  - **Depende de**: T002
  - **FILES**: editar (só acrescentar casos) `plugins/deviakit-core/hooks/lib/runtime.test.mjs`, `plugins/deviakit-core/hooks/lib/config.test.mjs`,
    `plugins/deviakit-core/hooks/lib/session-state.test.mjs`, `plugins/deviakit-core/hooks/guard-grep-symbol.test.mjs`
  - **DO_NOT_CHANGE**: casos existentes (todos usam `DEVIAKIT_HOME` e MUST seguir verdes sem mudança)
  - **ACCEPT**:
    - runtime: env `cleanEnv()` + `CLAUDE_CONFIG_DIR=<tmp>/.claude-acme` → linha em `<tmp>/.claude-acme/deviakit/logs/hooks.log`; nada em `<homedir>`-tmp `.claude`
    - runtime: `DEVIAKIT_HOME=<tmp>` + `CLAUDE_CONFIG_DIR=<tmp>/.claude-acme` → log em `<tmp>/.claude/deviakit/logs` (FR-013)
    - config: `loadConfig({ configDir })` lê `<configDir>/deviakit/config.json`; `configDir` vence `home`
    - session-state: funções aceitam `configDir` e gravam em `<configDir>/deviakit/state`
    - guard-grep-symbol: `CLAUDE_CONFIG_DIR` com `<dir>/deviakit/serena-off` libera; legado `<dir>/hooks/.serena-off` libera (FR-014)
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/runtime.test.mjs plugins/deviakit-core/hooks/lib/config.test.mjs plugins/deviakit-core/hooks/lib/session-state.test.mjs plugins/deviakit-core/hooks/guard-grep-symbol.test.mjs` (falha esperada nos casos novos)

- [x] T004 [US5] Hooks e libs passam a usar `configDir` (P2–P8)
  - **Depende de**: T003
  - **FILES**: editar `plugins/deviakit-core/hooks/lib/runtime.mjs` (`configDir = sessionConfigDir(process.env)`; `appendLog(configDir)`;
    `loadConfig({ cwd, configDir })`; handler recebe `{ config, home, configDir, cwd }`), `lib/config.mjs` (`loadConfig({ cwd, home, configDir })`:
    `configDir ?? path.join(home ?? os.homedir(), '.claude')`), `lib/guard-common.mjs` (`serenaOff(configDir)`: `<dir>/deviakit/serena-off` ou
    `<dir>/hooks/.serena-off`), `lib/session-state.mjs` (parâmetro `home` → `configDir`, via `kitDir`), `lib/impact-brief.mjs`
    (`loadConfig({ cwd, configDir: sessionConfigDir(process.env) })`), `impact-brief.mjs`, `change-tracker.mjs`, `guard-grep-symbol.mjs`,
    `guard-shell-grep.mjs`, `lesson-nudge.mjs`, `verify-gate.mjs` (passam `ctx.configDir` onde hoje passam `ctx.home` às libs acima)
  - **DO_NOT_CHANGE**: decisões/mensagens dos hooks; `hooks.json`; contrato de saída do `runHook`; `kitHome`
  - **ACCEPT**: T003 verde; todos os testes existentes de hooks verdes sem alteração de asserção
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/lib/runtime.test.mjs plugins/deviakit-core/hooks/lib/config.test.mjs plugins/deviakit-core/hooks/lib/session-state.test.mjs plugins/deviakit-core/hooks/guard-grep-symbol.test.mjs plugins/deviakit-core/hooks/guard-shell-grep.test.mjs plugins/deviakit-core/hooks/change-tracker.test.mjs plugins/deviakit-core/hooks/impact-brief.test.mjs plugins/deviakit-core/hooks/lesson-nudge.test.mjs plugins/deviakit-core/hooks/verify-gate.test.mjs plugins/deviakit-core/hooks/lib/impact-brief.test.mjs`

## Phase 3: User Story 1 + 2 — install numa conta explícita e `.claude.json` certo (P1) 🎯 MVP

**Independent Test**: install/sync com `--config-dir` e com env, runner falso; árvore de `<home>/.claude` e `<home>/.claude.json` intacta.

- [x] T005 [US1] Testes de install/sync com conta explícita em `cli/test/install/config-dir.test.mjs`
  - **Depende de**: T002
  - **FILES**: criar `cli/test/install/config-dir.test.mjs` (reusar helpers de `cli/test/install/e2e.test.mjs`/`cli/test/helpers/` por import, sem editá-los)
  - **DO_NOT_CHANGE**: testes existentes de `cli/test/install/`
  - **ACCEPT**:
    - `parseFlags(['--config-dir','A','--config-dir','B'], { bool:[], value:['home'], multi:['config-dir'] })` → `configDirs:['A','B']`; `--home` marca `homeExplicit`
    - US1/AC1: `install --home <tmp> --config-dir <tmp>/.claude-acme` → `CLAUDE.md`, `settings.json`, `output-styles/`, `statusline/`, `rules/deviakit/`, `backups/deviakit-*`, `deviakit/install-state.json` em `.claude-acme`; `<tmp>/.claude` não existe; `<tmp>/.claude.json` (semeado) byte-idêntico
    - US1/AC2: `io.env = { CLAUDE_CONFIG_DIR: '<tmp>/.claude-acme' }`, sem `--home`/`--config-dir` e `os.homedir` fora do jogo (passar `home` por `io`/flag interna de teste já usada nos e2e) → mesmo resultado
    - US1/AC3: flag vence env; US1/AC6: `--home <tmp>` + env real → `<tmp>/.claude`
    - US1/AC5 / SC-002: todas as chamadas `claude` têm `configDir = <tmp>/.claude-acme`; na conta padrão `hasKey:false`
    - US1/AC7: `--config-dir` inexistente ou pasta base (só `settings.json`+`projects/`) → exit 1, mensagem de FR-004, nenhum arquivo criado
    - US2/AC1–AC3: `.claude.json` só em `<tmp>` com `mcpServers.llm-bridge` e conta explícita sem `.claude.json` → backup `mcpServers:'no-file'`, passo `llm-bridge` não roda; com `<dir>/.claude.json` contendo `llm-bridge` e `GEMINI_API_KEY` → `claude mcp remove` com env da conta
    - US2/AC4: `<dir>/.claude.json` inválido → aborta sem efeito colateral
    - US1/AC4 / FR-018: sem flag/env, `e2e.test.mjs` atual verde (rodado no VALIDATE)
    - sync com `--config-dir` usa `install-state.json` da conta
  - **VALIDATE**: `node --test cli/test/install/config-dir.test.mjs` (falha esperada: `--config-dir` desconhecido)

- [x] T006 [US1] Conta explícita em install/sync/plugins/backup/home-sync/state (P9–P14, uma conta)
  - **Depende de**: T004, T005
  - **FILES**: editar `cli/src/install.mjs` (`parseFlags` com `spec.multi`, `homeExplicit`; `targets(flags, env)`; `validate`, `applyHome`,
    `applySettings`, `applyPluginsStep`, `persistState`, `makeBackup`, `runPostInstall` recebem `target`), `cli/src/sync.mjs`,
    `cli/src/install/plugins.mjs` (`applyPlugins(…, { target })`: `runner.run('claude', args, { timeoutMs, env: target.childEnv })`;
    `hasUserBridge(target.claudeJson)`), `cli/src/install/backup.mjs` (`createBackup/restoreBackup/restoreLatest/listBackups` recebem
    `target` em vez de `home`: `claude = target.dir`, `cj = target.claudeJson`), `cli/src/install/home-sync.mjs` (`syncHome(kitRoot, configDir)`),
    `cli/src/install/state.mjs` (`statePath/syncStatePath/readState/writeState/removeStateFiles` por `configDir`), e os chamadores diretos
    destas funções em testes existentes **só** onde a assinatura mudou (`cli/test/install/{backup,home-sync,plugins,e2e,uninstall-recovery}.test.mjs`:
    trocar `home` por `target`/`configDir` equivalente, sem mudar asserções)
  - **DO_NOT_CHANGE**: regras de merge de settings, ITEMS do backup, formato do manifest de backup, mensagens existentes; `uninstall.mjs` (T012); `doctor` (T014)
  - **ACCEPT**: T005 verde (menos os casos multi-conta, que são de T009); suíte de install verde; install 2x sem flag continua byte-idêntico
  - **VALIDATE**: `node --test cli/test/install/config-dir.test.mjs cli/test/install/e2e.test.mjs cli/test/install/backup.test.mjs cli/test/install/home-sync.test.mjs cli/test/install/plugins.test.mjs cli/test/install/settings-merge.test.mjs cli/test/install/uninstall-recovery.test.mjs`

- [x] T007 [US1] Testes do `statusLine` pela pasta da sessão
  - **Depende de**: T006
  - **FILES**: editar (só acrescentar casos) `cli/test/install/settings-merge.test.mjs`, `cli/test/statusline.test.mjs`
  - **DO_NOT_CHANGE**: casos existentes
  - **ACCEPT**: fragmento tem `node "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/statusline/statusline.mjs"`; settings com o valor antigo exato do kit
    (`node "$HOME/.claude/statusline/statusline.mjs"`) é atualizado; valor diferente do usuário é preservado (`skipped`); doctor aceita os dois
    comandos e procura `<configDir>/statusline/statusline.mjs`
  - **VALIDATE**: `node --test cli/test/install/settings-merge.test.mjs cli/test/statusline.test.mjs` (falha esperada)

- [x] T008 [US1] Implementar o `statusLine` (P21, D8)
  - **Depende de**: T007
  - **FILES**: editar `home/settings.fragment.json`, `cli/src/install/settings-merge.mjs` (antes: Serena `get_symbols_overview` para achar como
    o kit reconhece valor próprio/soft key; acrescentar o valor antigo como "valor anterior do kit" substituível), `cli/src/doctor/checks.mjs`
    (só `statuslineCheck`: `ctx.configDir`)
  - **DO_NOT_CHANGE**: outras chaves do fragmento; demais checks
  - **ACCEPT**: T007 verde; `settings-merge`, `soft-keys`, `doctor` existentes verdes
  - **VALIDATE**: `node --test cli/test/install/settings-merge.test.mjs cli/test/install/soft-keys.test.mjs cli/test/statusline.test.mjs cli/test/doctor.test.mjs`

## Phase 4: User Story 3 — várias contas num install (P1)

**Independent Test**: duas contas com `settings.json`, `rules/` e `CLAUDE.md` linkados para a pasta base.

- [x] T009 [US3] Testes multi-conta em `cli/test/install/multi-account.test.mjs`
  - **Depende de**: T006
  - **FILES**: criar `cli/test/install/multi-account.test.mjs`
  - **DO_NOT_CHANGE**: outros testes
  - **ACCEPT**:
    - US3/AC1 / SC-003: `install --config-dir A --config-dir B` → em B os alvos compartilhados saem `inalterado`; hash e `mtimeMs` do alvo real
      não mudam entre o fim da conta A e o fim de B; links seguem links (`lstat().isSymbolicLink()`)
    - US3/AC2: `CLAUDE.md` compartilhado diferente do kit → conflito em A e em B, arquivo byte-idêntico
    - US3/AC3: chamadas `claude` repetidas por conta, cada uma com seu `CLAUDE_CONFIG_DIR`; `install-state.json`/`sync-state.json`/`backups/deviakit-*` nas duas
    - US3/AC4: runner falso que, na 1ª chamada `claude` de A, verifica que `B/backups/deviakit-*` já existe e que o backup de B contém o `settings.json` **original**
    - US3/AC5: saída com `conta: ~/…` antes de cada bloco (sanitizado, sem `<tmp>` cru) e um resumo final; falha em B soma no exit
    - US3/AC6: `--config-dir A --config-dir A/` → processa uma vez
    - estado: A e B com `peers` cruzados, `sharedItems` com `settings.json` e `rules/deviakit` (`realPath` na pasta base) e `originBackup` = backup de A nas duas
    - sync com as duas contas segue as mesmas fases (backup só das pendentes)
  - **VALIDATE**: `node --test cli/test/install/multi-account.test.mjs` (falha esperada)

- [x] T010 [US3] Laço por conta em três fases e estado multi-conta (D5, D6 lado install)
  - **Depende de**: T008, T009
  - **FILES**: editar `cli/src/install.mjs` (`main`: validar todas → backup de todas → aplicar por conta; `applyTools` só uma vez; cabeçalho
    `conta:`), `cli/src/sync.mjs` (idem), `cli/src/install/state.mjs` (`mergeState` com `configDir`, `peers`, `sharedItems`, `pluginRoot`;
    `updatePeers(configDir, peers)`), `cli/src/install/backup.mjs` (exportar `sharedItemsOf(target)`: itens de `ITEMS` cujo realpath sai de
    `realpath(dir)`)
  - **DO_NOT_CHANGE**: formato do backup e do manifest; `uninstall.mjs`; saída com uma conta (sem cabeçalho)
  - **ACCEPT**: T009 e T005 verdes; e2e existente verde
  - **VALIDATE**: `node --test cli/test/install/multi-account.test.mjs cli/test/install/config-dir.test.mjs cli/test/install/e2e.test.mjs cli/test/install/backup.test.mjs`

## Phase 5: User Story 4 — desinstalar uma conta sem quebrar a outra (P2)

- [x] T011 [US4] Testes em `cli/test/install/uninstall-shared.test.mjs`
  - **Depende de**: T010
  - **FILES**: criar `cli/test/install/uninstall-shared.test.mjs`
  - **DO_NOT_CHANGE**: outros testes
  - **ACCEPT**:
    - US4/AC1 / SC-004: A e B instaladas; `uninstall --config-dir A` → `settings.json` e `rules/deviakit` da pasta base byte-idênticos ao pós-install;
      `⚠ shared … compartilhado com ~/…B`; `CLAUDE.md` próprio de A (não linkado) restaurado
    - US4/AC2: depois `uninstall --config-dir B` → `settings.json` da base byte-idêntico ao **antes do primeiro install**
    - US4/AC3: `uninstall --config-dir A --config-dir B` = mesmo resultado final
    - US4/AC4: par sem `install-state.json` é ignorado (restaura normal)
    - US4/AC5 (FR-012a): `A/plugins` e `B/plugins` linkados para a mesma pasta → uninstall de A não chama `claude plugin uninstall|marketplace remove|plugin enable`;
      ids aparecem no `install-state.json` de B; uninstall de B chama todos com env de B. Mesmo com `CLAUDE_CODE_PLUGIN_CACHE_DIR` igual no `io.env`
    - uma conta só (sem pares): comportamento atual (`uninstall-recovery` verde)
  - **VALIDATE**: `node --test cli/test/install/uninstall-shared.test.mjs` (falha esperada)

- [x] T012 [US4] Implementar a regra de compartilhado no uninstall (D6, D11; P15)
  - **Depende de**: T011
  - **FILES**: editar `cli/src/uninstall.mjs` (`--config-dir` repetível; laço por conta; `root = <dir>/backups`; `runner.run('claude', …, { env: target.childEnv })`;
    par ativo; transferência de ids), `cli/src/install/backup.mjs` (`restoreBackup(target, dir, { skipItems, originFor })`: pula itens
    compartilhados com par ativo e restaura os demais compartilhados de `originBackup`), `cli/src/install/state.mjs` (`activePeers(state)`, `transferPending(peerDir, ids)`)
  - **DO_NOT_CHANGE**: validação de manifest adulterado, snapshot pre-restore, regra `rulesDirCreated`; `install.mjs`
  - **ACCEPT**: T011 verde; `uninstall-recovery`, `backup`, `e2e` verdes
  - **VALIDATE**: `node --test cli/test/install/uninstall-shared.test.mjs cli/test/install/uninstall-recovery.test.mjs cli/test/install/backup.test.mjs cli/test/install/e2e.test.mjs`

## Phase 6: User Story 1/2 — doctor por conta (P1)

- [x] T013 [US1] Testes do doctor com `--config-dir` (uma e várias contas, sem drift)
  - **Depende de**: T008
  - **FILES**: editar (só acrescentar casos) `cli/test/doctor.test.mjs`
  - **DO_NOT_CHANGE**: casos existentes
  - **ACCEPT**: `doctor --config-dir <dir>` lê `settings.json`, `CLAUDE.md`, `output-styles`, `statusline`, `skills` e `config.json` de `<dir>` e
    `mcpServers` de `<dir>/.claude.json` (FR-006); `claude --version`/`plugin list`/`marketplace list` com env da conta; 2 contas → texto com
    `conta:` por bloco (≤ 40 linhas por conta) e `--json` `{ accounts:[{configDir,checks,ok}], drift:[], ok }`; 1 conta → formato atual
  - **VALIDATE**: `node --test cli/test/doctor.test.mjs` (falha esperada nos casos novos)

- [x] T014 [US1] Doctor por conta (P16, P17, D9)
  - **Depende de**: T013
  - **FILES**: editar `cli/src/doctor.mjs` (`parseFlags` multi; `collect` por conta; formato multi), `cli/src/doctor/checks.mjs` (`buildCtx` com
    `configDir`, `claudeJson`, `childEnv`; trocar `path.join(ctx.home, '.claude', …)` por `ctx.configDir` e `path.join(ctx.home, '.claude.json')` por
    `ctx.claudeJson` em `context7Check`, `bridgeCheck`, `skillChecks`, `claudeMdCheck`, `outputStyleCheck`, `configCheck`, `runChecks`;
    `claudeCheck`/`listJson` com `{ env: ctx.childEnv }`), `cli/src/doctor/testmap-check.mjs` (`loadConfig({ cwd, configDir })`),
    `cli/src/install.mjs` (só `runPostInstall`: passa o `target`)
  - **DO_NOT_CHANGE**: ids e mensagens dos checks existentes; `project-checks.mjs`
  - **ACCEPT**: T013 verde; `doctor`, `doctor-tools`, `doctor-project` e e2e verdes
  - **VALIDATE**: `node --test cli/test/doctor.test.mjs cli/test/doctor-tools.test.mjs cli/test/doctor-project.test.mjs cli/test/install/e2e.test.mjs cli/test/install/config-dir.test.mjs`

## Phase 7: User Story 5 — metrics, init e comandos de projeto (P2)

- [x] T015 [P] [US5] Testes de metrics/init/index/tests-for com conta
  - **Depende de**: T004
  - **FILES**: editar (só acrescentar casos) os testes existentes de `cli/test/metrics/`, `cli/test/init/`, `cli/test/index/index.test.mjs`,
    `cli/test/testmap/tests-for.test.mjs` (abrir com Serena e escolher o arquivo de cada comando; listar no relatório)
  - **DO_NOT_CHANGE**: casos existentes
  - **ACCEPT**: `metrics --config-dir <dir>` lê `<dir>/projects` e `<dir>/deviakit/logs/hooks.log`; `--config-dir` 2x em `metrics`/`init` → exit 2;
    `init --config-dir <dir>` chama `claude plugin install … --scope project` com env da conta e lê `config.json` de `<dir>/deviakit`;
    `index`/`tests-for` com env `CLAUDE_CONFIG_DIR=<dir>` (sem `DEVIAKIT_HOME`) usam `<dir>/deviakit` (artefatos de adapter e config)
  - **VALIDATE**: `node --test <arquivos tocados>` (falha esperada nos casos novos)

- [x] T016 [US5] Implementar (P18–P20)
  - **Depende de**: T015
  - **FILES**: editar `cli/src/metrics.mjs`, `cli/src/init.mjs`, `cli/src/init/steps/index.mjs`, `cli/src/init/steps/plugins.mjs` (só env do runner),
    `cli/src/init/steps/docs-ingest.mjs`, `cli/src/init/steps/gitignore.mjs`, `cli/src/init/steps/mcp-hygiene.mjs` (`loadConfig({ cwd, configDir })`),
    `cli/src/index.mjs`, `cli/src/testmap/cli.mjs`, `cli/src/tests-for.mjs`, `cli/src/docs-ingest.mjs` (`sessionConfigDir(env)`; `kitDir`)
  - **DO_NOT_CHANGE**: `<root>/.claude/…` de projeto (`init/project-settings.mjs`, `init/steps/graphify.mjs`, caminho em `init/steps/plugins.mjs`)
  - **ACCEPT**: T015 verde; testes existentes desses comandos verdes
  - **VALIDATE**: `node --test <arquivos de T015> cli/test/docs-ingest/cli.test.mjs cli/test/query/acceptance.test.mjs`

## Phase 8: User Story 8 — doctor multi-conta aponta divergência (P2)

- [x] T017 [P] [US8] Testes em `cli/test/doctor-multi.test.mjs`
  - **Depende de**: T014
  - **FILES**: criar `cli/test/doctor-multi.test.mjs`
  - **DO_NOT_CHANGE**: outros testes
  - **ACCEPT** (FR-025, FR-026, R7):
    - tudo linkado → 0 `warn` de drift (SC-004b)
    - `CLAUDE.md` cópia igual em A e B (realpath diferente, conteúdo igual) → `ok` "cópia, não link"; conteúdo diferente → `warn shared-drift:CLAUDE.md` citando as contas
    - pasta `rules/` com um arquivo a mais em B → `warn shared-drift:rules`; `projects/` diferente → `warn` só por realpath; árvore > 2000 arquivos → compara só realpath
    - `plugin list` de A com `x@m` habilitado e de B sem → `warn plugin-drift:x@m`
    - `mcpServers.acme` só em A → `warn mcp-drift:acme` com fix `deviakit mcp sync --from ~/… --to ~/…`; valores dos servidores nunca na saída
    - uma conta → nenhum check `*-drift`; nenhum drift vira `fail`
  - **VALIDATE**: `node --test cli/test/doctor-multi.test.mjs` (falha esperada)

- [x] T018 [US8] Implementar `cli/src/doctor/multi-account.mjs` e ligar no doctor (D13)
  - **Depende de**: T017
  - **FILES**: criar `cli/src/doctor/multi-account.mjs` (`SHARE_LIST`, `treeHash(dir, { max: 2000 })`, `driftChecks(accounts)`), editar `cli/src/doctor.mjs`
    (coleta por conta: realpaths, hashes, ids habilitados do `plugin list` já obtido, nomes de `mcpServers`; chama `driftChecks` se N > 1)
  - **DO_NOT_CHANGE**: `checks.mjs`; formato de uma conta
  - **ACCEPT**: T017 e T013 verdes
  - **VALIDATE**: `node --test cli/test/doctor-multi.test.mjs cli/test/doctor.test.mjs`

## Phase 9: User Story 7 — `deviakit mcp sync` (P2)

- [x] T019 [P] [US7] Testes em `cli/test/mcp-sync.test.mjs`
  - **Depende de**: T002
  - **FILES**: criar `cli/test/mcp-sync.test.mjs`
  - **DO_NOT_CHANGE**: outros testes
  - **ACCEPT** (FR-020–FR-023, contrato):
    - `planMcpSync` puro: add / update(só com `overwrite`) / same / conflict / secret; `only` filtra
    - `findInlineSecrets`: `env.ACME_TOKEN:'abc'` → secret; `env.ACME_TOKEN:'${ACME_TOKEN}'` → ok; `headers.Authorization:'Bearer x'` → secret; `args:['--api-key','x']` → secret; `env.LOG_LEVEL:'debug'` → ok
    - comando: `mcp sync --from A --to B` → backup `B/backups/mcp-sync-*/claude.json.mcpServers.json` antes da 1ª chamada; `claude mcp add-json acme <json> --scope user` com `CLAUDE_CONFIG_DIR=B`; `<json>` parseia igual à origem
    - segredo: servidor não copiado; saída cita `acme.env.ACME_TOKEN`; o valor da fixture (`acme-segredo-123`) **não** aparece em stdout/stderr (SC-004a)
    - conflito sem `--overwrite` → `⚠`, nenhuma chamada; com `--overwrite` → `mcp remove` + `add-json`; igual → `inalterado`; `--dry-run` → 0 chamadas e 0 backup
    - `--to` repetido; `--from` = `--to` → exit 2; `projects[*].mcpServers` ignorado; `--to default` usa `<home>/.claude.json` e env sem a chave
    - falha do runner → `✗` e exit 1; JSON com `%` → pulado com aviso
    - `deviakit mcp` sem subcomando ou `mcp foo` → exit 2
  - **VALIDATE**: `node --test cli/test/mcp-sync.test.mjs` (falha esperada: módulo ausente)

- [x] T020 [US7] Implementar `deviakit mcp sync` (D12, P22)
  - **Depende de**: T019, T006
  - **FILES**: criar `cli/src/mcp.mjs`, `cli/src/mcp/sync.mjs`; editar `cli/bin/deviakit.mjs` (só acrescentar `'mcp'` em `COMMANDS`); editar
    `cli/test/bin-shim.test.mjs` só se ele fixar a lista de comandos
  - **DO_NOT_CHANGE**: outros comandos; `backup.mjs` (reusar `stamp`/formato por cópia mínima ou export novo sem mudar os existentes)
  - **ACCEPT**: T019 verde; `bin-shim` verde
  - **VALIDATE**: `node --test cli/test/mcp-sync.test.mjs cli/test/bin-shim.test.mjs`

## Phase 10: User Story 6 — documentação (P3)

- [x] T021 [P] [US6] Teste de conteúdo `cli/test/docs-fase9.test.mjs`
  - **FILES**: criar `cli/test/docs-fase9.test.mjs`
  - **ACCEPT**: `docs/components/multi-account.md` existe e cita `CLAUDE_CONFIG_DIR`, `.claude.json`, `CLAUDE_CODE_PLUGIN_CACHE_DIR`, `plugins/synced`,
    a lista do adendo (`CLAUDE.md`, `RTK.md`, `output-styles`, `statusline`, `settings.json`, `hooks`, `skills`, `rules`, `agents`, `commands`,
    `projects`), "não compartilhar" `.credentials.json`/`.claude.json`, `--config-dir`, `deviakit mcp sync`, `managed-mcp.json` como descartado, e
    que o kit não cria links; `README.md` e `docs/components/hooks.md` citam `--config-dir`; `hooks.md` cita `CLAUDE_CONFIG_DIR`
  - **VALIDATE**: `node --test cli/test/docs-fase9.test.mjs` (falha esperada)

- [x] T022 [US6] Escrever a documentação
  - **Depende de**: T021 (e conteúdo final de T010, T012, T018, T020)
  - **FILES**: criar `docs/components/multi-account.md`; editar `docs/components/hooks.md` (seção curta "Pasta da sessão"), `README.md` (install
    multi-conta, `mcp sync`, link para a doc)
  - **DO_NOT_CHANGE**: outras seções; specs
  - **ACCEPT**: T021 verde; `repo-hygiene` verde (sem caminho de usuário; exemplos `~/.claude-acme`)
  - **VALIDATE**: `node --test cli/test/docs-fase9.test.mjs cli/test/repo-hygiene.test.mjs`

## Phase 11: Polish

- [x] T023 Suíte inteira e higiene
  - **Depende de**: T001–T022
  - **FILES**: nenhum (só correções mínimas nos arquivos das tarefas anteriores, registradas no relatório)
  - **ACCEPT**: `npm test` verde (0 fail); `install --dry-run` sem flag igual ao da Fase 8; nenhum teste escreve fora de tmp (rodar a suíte num
    shell com `CLAUDE_CONFIG_DIR` apontando para pasta tmp vigiada e conferir que ela fica vazia)
  - **VALIDATE**: `npm test`; `git status --short`

- [x] T024 MANUAL (usuário) — aceite real (SC-006, quickstart "Manual")
  - **FILES**: nenhum
  - **ACCEPT**: `install --config-dir ~/.claude-personal --config-dir ~/.claude-alt` e `doctor` com as duas: verde; compartilhados gravados uma vez;
    `CLAUDE.md` diferente do kit = conflito avisado e mantido; após montar os links do adendo, sem `shared-drift`/`plugin-drift`; `mcp sync` de um
    MCP de teste; `<conta>/.claude.json` conferido com `claude auth status` (R2); `hooks.log` por conta; statusline aparece nas duas
  - **VALIDATE**: relato do usuário
  - **Resultado 2026-12-03 (parcial)**: install com as duas contas OK. Compartilhados gravados uma vez: a personal gravou terse.md e
    statusline.mjs; na alt, home (5 arquivos) e settings.json ficaram inalterados. CLAUDE.md: conflito avisado e mantido nas duas.
    `.claude.json` da personal existe. Doctor multi: drift ok em todos os itens linkados.
    Achados: (1) `shared-drift:plugins` dava falso warn com CLAUDE_CODE_PLUGIN_CACHE_DIR e mandava linkar plugins/, o que contradiz
    a doc; plugins/ saiu do SHARE_LIST (branch fix/fase-9-plugins-drift). (2) `tool:uv` ✗ por causa da máquina: um uv 0.11.15
    standalone em ~/.local/bin vem antes no PATH que o winget 0.13.12. (3) `mcp-drift:serena` (só na alt) → falta
    `mcp sync --from alt --to personal`.
    Depois: uv antigo renomeado para `*.old-0.11.15` (PATH cai no 0.12.18); `mcp sync --from alt --to personal` adicionou serena;
    context7 oficial desabilitado (settings.json é compartilhado, então desabilitou nas duas). Doctor multi: 0 ✗, bloco `contas:` sem warn.
    `claude auth status`: cada pasta logada na sua conta (orgId e configDirectory distintos; os dois com assinatura pro).
    hooks.log: a alt grava em `<alt>/deviakit/logs/hooks.log` (sessão desta conta); a personal ainda não teve sessão depois do install.
    hooks.log da personal gravado depois de uma sessão na conta (`<personal>/deviakit/logs/hooks.log`).
    Statusline aparece nas duas contas (relato do usuário). T024 aceita em 2026-12-03.

## Dependências

```
T001→T002→T003→T004 ─┬─► T005→T006→T007→T008→T009→T010→T011→T012
                     │                    └─► T013→T014→T017→T018
                     ├─► T015→T016
T002 ─► T019→T020 (T020 também depende de T006)
T021 (livre) → T022 (após T010, T012, T018, T020)
tudo → T023 → T024
```

Paralelo seguro (FILES disjuntos): T015 ∥ T005; T017 ∥ T019; T021 ∥ qualquer tarefa de código. Não paralelizar tarefas que tocam
`install.mjs`, `backup.mjs`, `state.mjs`, `doctor.mjs` ou `checks.mjs` (T006, T008, T010, T012, T014, T018).

## Estratégia

MVP = Phases 1–3 (uma conta explícita correta: resolve o bug do install na pasta errada). Depois US3 (multi), US4 (uninstall),
doctor, metrics/init, drift, mcp sync, docs.

## Rastreio BRIEF/adendo → FR → tarefas

| Origem | FR | Tarefas |
|---|---|---|
| Decisão 1 resolução | FR-001–FR-004 | T001, T002, T005, T006, T015, T016 |
| Decisão 2 `.claude.json` | FR-005, FR-006 | T001, T002, T005, T006, T013, T014 |
| Decisão 3 subprocessos | FR-007 | T005, T006, T013, T014, T015, T016, T019, T020 |
| Decisão 4 várias contas | FR-008–FR-012a | T009–T012 |
| Decisão 5 hooks | FR-013–FR-015 | T003, T004, T007, T008 |
| Decisão 6 fora do escopo/docs | FR-016, FR-017 | T021, T022 (nenhuma tarefa cria link) |
| Adendo a (contas idênticas, plugins) | FR-012a, FR-017, FR-025 | T011, T012, T017, T018, T022 |
| Adendo b (MCP) | FR-020–FR-024 | T019, T020, T022 |
| Adendo c (doctor) | FR-025, FR-026 | T017, T018 |
| Compatibilidade/restrições | FR-018, FR-019 | T006, T023 |
| Aceite manual | SC-006 | T024 |
