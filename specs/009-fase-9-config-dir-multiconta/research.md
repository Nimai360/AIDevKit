# Research — Fase 9 (CLAUDE_CONFIG_DIR e várias contas)

Conferido em 2026-12-03. Código: leitura de `paths.mjs`, `runtime.mjs`, `install.mjs`, `install/{plugins,backup,home-sync,state}.mjs`,
`uninstall.mjs`, `sync.mjs`, `doctor.mjs`, `doctor/checks.mjs`, `metrics.mjs`; Serena `find_symbol serenaOff` (o
`find_referencing_symbols` de `kitHome` voltou vazio no LSP de JS, então os pontos foram listados por busca de texto em
`'.claude'`, `.claude.json`, `kitHome(`, `runner.run('claude'`, `DEVIAKIT_HOME`, `homedir(`); `graphify query` não trouxe
relações úteis para caminhos (são strings, não símbolos). Claude Code local: `2.1.306`.

## R1 — Como o Claude Code resolve a pasta de config e o `.claude.json` (decisão 2)

**Fonte oficial 1** — <https://code.claude.com/docs/en/claude-directory> (lido em 2026-12-03):

> "On Windows, `~/.claude` resolves to `%USERPROFILE%\.claude`. If you set `CLAUDE_CONFIG_DIR`, every `~/.claude` path on
> this page lives under that directory instead. The same applies to `.claude.json`, which otherwise sits at `~/.claude.json`."

> "`~/.claude.json` … App state, account details, UI toggles, personal MCP servers. If it's missing, Claude Code creates it
> when you start a session or run a subcommand such as `claude auth status`, but not for `--version` or `--help`."

Também: `~/.claude/backups/` guarda cópias de `~/.claude.json` feitas pelo próprio Claude Code (convive com
`backups/deviakit-*` do kit: nomes distintos, o kit só lista `deviakit-*`).

**Fonte oficial 2** — <https://code.claude.com/docs/en/env-vars>, linha `CLAUDE_CONFIG_DIR`:

> "Override the configuration directory (default: `~/.claude`). All settings, session history, and plugins are stored under
> this path. … Useful for running multiple accounts side by side: for example,
> `alias claude-work='CLAUDE_CONFIG_DIR=~/.claude-work claude'`. Set it in your shell, user settings, or managed settings.
> In a settings file, write the absolute path. Ignored in project and local settings."

E `CLAUDE_CODE_PROJECT_DIR_NAME` só vale com `CLAUDE_CONFIG_DIR` definido (fora do escopo; o kit não usa).

**Conclusão (confiança ALTA para a regra; MÉDIA para a borda "variável aponta para `~/.claude`")**:
- variável definida → `<CLAUDE_CONFIG_DIR>/.claude.json`; não definida → `<home>/.claude.json`.
- O Claude Code decide pelo valor da variável, não pelo realpath; com `CLAUDE_CONFIG_DIR=~/.claude` a doc implica
  `~/.claude/.claude.json`. O kit trata `--config-dir` textualmente igual a `<home>/.claude` como conta padrão (D2), porque
  o usuário que passa isso quer a conta aberta sem variável. Borda registrada; não há fonte oficial que a cubra.
- Sem fallback documentado para `<home>/.claude.json` quando `<dir>/.claude.json` falta (o Claude Code cria o arquivo).
  Versões antigas usavam `.config.json` legado na pasta de config: **não verificado** em fonte oficial atual; não adotado.

**Busca complementar**: WebSearch "Claude Code CLAUDE_CONFIG_DIR .claude.json location" trouxe issues no repo
`anthropics/claude-code` (#2277, #25998, #28808) pedindo variável própria para o caminho do `.claude.json` e para pasta de
projeto; são pedidos, não comportamento. A doc atual (fonte 1) responde a dúvida.

## R2 — Evidência local (só estrutura; nenhum dado copiado)

Máquina do usuário, só leitura de nomes, tamanhos e datas:

| Pasta | `.credentials.json` | `<dir>/.claude.json` | links para a pasta base |
|---|---|---|---|
| `~/.claude` | — | — | é **link** para a pasta da conta "alt" |
| conta "alt" | sim | sim (última escrita 2026-10-13) | `settings.json`, `hooks`, `skills`, `rules`, `agents`, `commands`, `projects` |
| conta "personal" | sim | **não** | `settings.json`, `hooks`, `rules`, `agents`, `commands`, `projects` |
| pasta base | não | não | — (tem `settings.json`, `projects/`, `rules/` …) |

`<home>/.claude.json` existe e foi escrito hoje. Leitura: sessões abertas **sem** a variável (pelo link `~/.claude`) usam
`<home>/.claude.json` (bate com R1). A ausência de `<dir>/.claude.json` na conta "personal" com credenciais renovadas hoje
**não está explicada** (pode ser que essa conta também seja aberta sem a variável em algum caminho). Confiança da evidência
local: inconclusiva para "personal", consistente para "alt". Verificação no aceite manual (T-final): rodar
`CLAUDE_CONFIG_DIR=<dir> claude auth status` e conferir se `<dir>/.claude.json` passa a existir.

A pasta base tem `settings.json` e `projects/` mas não tem `.credentials.json`, `.claude.json` nem `plugins/`: é o critério
para recusar install nela (FR-004).

Os hooks próprios do usuário na pasta base já usam `${CLAUDE_CONFIG_DIR:-$HOME/.claude}` em comandos de hook e funcionam nas
duas contas: evidência prática de que (a) o Claude Code roda comandos de hook/statusline num shell POSIX também no Windows e
(b) a variável do shell chega aos processos filhos (R3).

## R3 — Herança da variável pelos hooks e pelo CLI `claude`

- Processos de hook herdam o env do Claude Code. Se `CLAUDE_CONFIG_DIR` veio do shell, o hook a vê (confiança MÉDIA-ALTA:
  doc de hooks não lista a variável, evidência prática de R2). Se veio só do bloco `env` do `settings.json` de usuário, o
  Claude Code aplica `env` ao próprio processo e filhos (doc de settings), mas não há confirmação específica para esta
  variável — limitação documentada em `multi-account.md`.
- Alternativa avaliada para hooks: derivar a pasta de `transcript_path` (`<dir>/projects/...`). Descartada (YAGNI e
  quebra quando `projects/` é link para a pasta base: o caminho mostra a pasta base, não a conta).
- `claude plugin …`/`claude mcp …` com `CLAUDE_CONFIG_DIR=<dir>` gravam em `<dir>/plugins` e no `.claude.json` da conta
  (R1: "settings, session history, and plugins"). `enabledPlugins` fica no `settings.json` da conta; se ele é link para a
  pasta base, o enable de uma conta aparece na outra — por isso o install roda `plugin list` e instala **por conta** (o
  plugin aparece habilitado mas ausente de `<dir>/plugins` → `plugin list` da conta decide).

## R5 — Compartilhar plugins entre pastas de config (adendo a)

**Fonte oficial 3** — <https://code.claude.com/docs/en/plugins/loading> ("Find plugins on disk", "Check which stage a plugin
reached", "Cleanup of previous versions", "Plugins synced from claude.ai"):

> "Claude Code keeps plugin files and state records under a plugins root, which is `~/.claude/plugins` unless you set
> `CLAUDE_CODE_PLUGIN_CACHE_DIR`. Every path in the table except `synced/` and `.trash/` is relative to that root. Those two
> stay under `~/.claude/plugins`."

> "`known_marketplaces.json` records each marketplace … with its `source`, `installLocation`, `lastUpdated`, and `autoUpdate`.
> … `installed_plugins.json` records each install with its `scope`, `installPath`, and `version`. `cache/` holds the plugin files."

> "When you update or uninstall a plugin, Claude Code writes an `.orphaned_at` marker into the previous version directory. It
> removes that directory in a background cleanup 14 days later … The sweep runs only while `installed_plugins.json` records at
> least one install."

> "`enabledPlugins` says which plugins should be on … When you run `claude plugin marketplace add`, Claude Code writes the
> marketplace to `extraKnownMarketplaces` in your user settings as well as to disk." — ou seja, a declaração fica no
> `settings.json` (já compartilhado) e o que foi baixado fica na raiz de plugins.

`synced/` guarda os plugins sincronizados **da conta claude.ai** ("each time you start Claude Code, it syncs once in the
background, downloading new and updated plugins and removing the ones that you or your organization turned off").

**Fonte oficial 4** — env-vars: "`CLAUDE_CODE_PLUGIN_CACHE_DIR` | Override the plugins root directory. Despite the name, this
sets the parent directory, not the cache itself: marketplaces and the plugin cache live in subdirectories under this path.
Defaults to `~/.claude/plugins`".

**Evidência local** (estrutura, caminhos com usuário ocultado): `installed_plugins.json` e `known_marketplaces.json` das duas
contas guardam `installPath`/`installLocation` **absolutos**, misturando `…\.claude\plugins\…` e `…\.claude-<conta>\plugins\…`
(a conta instalou por caminhos diferentes ao longo do tempo); as duas contas têm `plugins/synced/`, `data/`, `cache/`,
`marketplaces/` próprios e conjuntos de plugins diferentes.

**Veredito (confiança MÉDIA-ALTA)**:
- **Seguro e recomendado**: uma raiz de plugins comum via `CLAUDE_CODE_PLUGIN_CACHE_DIR=<pasta base>/plugins` definida no
  shell (ou no `env` do `settings.json` compartilhado; ver risco). Caminhos absolutos gravados apontam para a raiz comum
  (estáveis), `installed_plugins.json`/`known_marketplaces.json` são um só, e `synced/`/`.trash/` continuam por conta — o que é
  certo, porque dependem da conta claude.ai de cada assinatura.
- **Funciona com ressalvas**: linkar `plugins/` inteiro. Riscos: (1) `synced/` fica comum — a sincronização de uma conta remove
  ("turned off") plugins sincronizados pela outra e os manda para `.trash/`; (2) `installPath` absoluto aponta para o caminho
  da conta que instalou (`<contaA>/plugins/cache/…`), que só resolve enquanto o link de A existir; (3) limpeza de órfãos e
  `data/<plugin>` passam a valer para as duas (aceitável: é o objetivo).
- Em qualquer forma: `claude plugin uninstall` numa conta tira o plugin das duas → regra FR-012a no uninstall do kit.
- Risco não confirmado: se `CLAUDE_CODE_PLUGIN_CACHE_DIR` vier só do bloco `env` do `settings.json`, não há confirmação de
  que vale antes de carregar plugins na partida; a doc recomendada no `multi-account.md` é definir no shell junto com
  `CLAUDE_CONFIG_DIR` (alias por conta).
- Migração (doc, feita pelo usuário): mover o conteúdo de uma conta para `<pasta base>/plugins`, definir a variável nas duas,
  rodar `deviakit install --config-dir A --config-dir B` (que reinstala o que faltar) e `doctor` (FR-026).

## R6 — Compartilhar MCP de escopo user (adendo b)

**Fonte oficial 5** — <https://code.claude.com/docs/en/mcp>: "User-scoped servers are stored in `~/.claude.json` and provide
cross-project accessibility" (com `CLAUDE_CONFIG_DIR`, no `.claude.json` da conta — R1). "Plugins define MCP servers in
`.mcp.json` at the plugin root or inline in `plugin.json`. When you enable a plugin, Claude Code starts its MCP servers
automatically." Expansão `${VAR}`/`${VAR:-default}` documentada para `.mcp.json` (campos `command`, `args`, `env`, `url`,
`headers`); a página cita `${CLAUDE_PROJECT_DIR:-.}` "in a local- or user-scoped entry in `~/.claude.json`", o que indica que a
expansão também vale no `.claude.json` (confiança MÉDIA). `CLAUDE_CODE_CONFIG_LOCK_WAIT_MS` (env-vars) mostra que
`claude mcp add/remove` de escopo user travam o `.claude.json` — escrever via CLI é mais seguro que editar o arquivo com uma
sessão aberta (o Claude Code reescreve o arquivo com frequência).

**Fonte oficial 6** — <https://code.claude.com/docs/en/managed-mcp>: "When you deploy a `managed-mcp.json` file … From their
next launch, users can't use the servers in `.mcp.json` and `~/.claude.json` files or in plugins." Caminho de sistema
(`C:\Program Files\ClaudeCode\managed-mcp.json`, `/etc/claude-code/…`), "Any process that can write to a system path with
administrator privileges". `managedMcpServers`: só em fontes gerenciadas ("never reads the key … from user, project, or local
settings files"), só `http`/`sse` `https://`, sem `command`/`env`/`${VAR}`.

**Veredito**:
- `managed-mcp.json` **descartado**: exclusivo (desliga MCP de usuário **e de plugin**, inclusive os do kit), exige admin e
  vale para a máquina inteira.
- `managedMcpServers` **descartado**: exige fonte gerenciada (admin/MDM) e não aceita servidor stdio.
- **Preferência 1**: MCP vindo de plugin (padrão do kit: `llm-bridge`, `context7` no `deviakit-core`) — com raiz de plugins
  comum (R5) e `enabledPlugins` no `settings.json` comum, fica idêntico nas contas sem trabalho.
- **Preferência 2** para MCP avulso do usuário: `deviakit mcp sync --from <dir> --to <dir>` (FR-020–FR-023) replicando
  `mcpServers` de escopo user via `claude mcp add-json … --scope user` com env da conta destino; backup antes; segredo
  literal não é copiado (aviso pede `${VAR}`, mesmo padrão do aviso de `GEMINI_API_KEY` do install).
- Alternativa descartada: linkar `.claude.json` (é estado da conta: `oauthAccount`, projetos confiados, contadores; a doc o
  descreve como "account details") — misturaria as contas.
- Alternativa descartada: editar `mcpServers` direto com `writeJsonPreserving` (corrida com a sessão aberta que reescreve o
  arquivo; sem a trava do CLI).

## R7 — Doctor multi-conta (adendo c)

- Hash de árvore: `sha256` de (caminho relativo + bytes) ordenado, seguindo links internos sem ciclo (reusar `lstat`);
  teto de 2000 arquivos por item (passou do teto → compara só realpath e registra "grande demais para comparar").
- `projects/` fica só por realpath (transcripts mudam a cada sessão; comparar conteúdo é inútil e caro).
- `plugins`: realpath (link) **ou** mesmo `CLAUDE_CODE_PLUGIN_CACHE_DIR` = compartilhado; independentemente disso, a lista
  de plugins habilitados vem de `claude plugin list --json` por conta (já roda no doctor) e é comparada.
- `mcp-drift`: nomes de `mcpServers` de topo de cada `.claude.json` (FR-005); valores nunca impressos.

## R4 — Mapa dos pontos no código (o plan lista a tarefa de cada um)

| # | Arquivo | Ponto | Hoje | Passa a usar |
|---|---|---|---|---|
| P1 | `plugins/deviakit-core/hooks/lib/paths.mjs` | `kitHome(home)` | `<home>/.claude/deviakit` | + `resolveConfigDir`, `sessionConfigDir`, `claudeJsonPath`, `kitDir`, `claudeEnv`; `kitHome(home)` mantido como atalho |
| P2 | `hooks/lib/runtime.mjs` | `runHook` (`home`), `appendLog(home)` | `DEVIAKIT_HOME \|\| homedir` | `sessionConfigDir(process.env)`; passa `configDir` ao handler |
| P3 | `hooks/lib/config.mjs` | `loadConfig({home})` | `kitHome(home)/config.json` | aceita `configDir` (vence `home`) |
| P4 | `hooks/lib/guard-common.mjs` | `serenaOff(home)` | `kitHome(home)` + `<home>/.claude/hooks/.serena-off` | `serenaOff(configDir)`: `<dir>/deviakit/serena-off` + `<dir>/hooks/.serena-off` |
| P5 | `hooks/lib/session-state.mjs` | `fileFor(home, …)` | `kitHome(home)/state` | `kitDir(configDir)/state` |
| P6 | `hooks/impact-brief.mjs` | `stateFile` | `kitHome(home)/state` | `kitDir(configDir)` |
| P7 | `hooks/lib/impact-brief.mjs` | `loadConfig` | `DEVIAKIT_HOME \|\| homedir` | `sessionConfigDir` |
| P8 | `hooks/{change-tracker,guard-grep-symbol,guard-shell-grep,lesson-nudge,verify-gate}.mjs` | recebem `home` do ctx | passam `home` às libs | passam `configDir` |
| P9 | `cli/src/install.mjs` | `parseFlags` (`home`), `validate` (`<home>/.claude/settings.json`, `<home>/.claude.json`), `applyHome`, `applyPluginsStep`, `persistState`, `makeBackup`, `runPostInstall`, `main` | uma conta, `home` | `--config-dir` repetível; laço por conta; fases validar→backup→aplicar |
| P10 | `cli/src/sync.mjs` | `main` | `flags.home` | mesmo laço de P9 |
| P11 | `cli/src/install/plugins.mjs` | `run = runner.run('claude', …)`, `hasUserBridge(home)` | env do processo, `<home>/.claude.json` | `env: target.childEnv`, `claudeJsonPath` |
| P12 | `cli/src/install/backup.mjs` | `snapshot`, `createBackup`, `listBackups`, `restoreBackup` | `<home>/.claude`, `<home>/.claude.json` | recebem `target` (`dir`, `claudeJson`); detecção de item compartilhado |
| P13 | `cli/src/install/home-sync.mjs` | `syncHome(kitRoot, home)` | `<home>/.claude`, `kitHome(home)` | `syncHome(kitRoot, configDir)` |
| P14 | `cli/src/install/state.mjs` | `statePath(home)` etc. | `kitHome(home)` | `kitDir(configDir)`; campos `configDir`, `peers`, `sharedItems` |
| P15 | `cli/src/uninstall.mjs` | `root = <home>/.claude/backups`, `runner.run('claude')` | uma conta | laço por conta, env por conta, regra de compartilhado |
| P16 | `cli/src/doctor.mjs` + `doctor/checks.mjs` | `ctx.home` em `context7Check`, `bridgeCheck`, `skillChecks`, `claudeMdCheck`, `outputStyleCheck`, `statuslineCheck`, `configCheck`, `runChecks` (settings), `claudeCheck`/`listJson` (runner) | `<home>/.claude…` | `ctx.configDir`, `ctx.claudeJson`, `ctx.childEnv`; bloco por conta |
| P17 | `cli/src/doctor/testmap-check.mjs` | `loadConfig({home: ctx.home})` | — | `configDir` |
| P18 | `cli/src/metrics.mjs` | `parseArgs` (`--home`), `claude = <home>/.claude` | — | `--config-dir` único; `resolveConfigDir` |
| P19 | `cli/src/index.mjs`, `testmap/cli.mjs`, `tests-for.mjs`, `docs-ingest.mjs` | `DEVIAKIT_HOME \|\| homedir`, `kitHome(home)`, `loadConfig({home})` | — | `sessionConfigDir(env)` |
| P20 | `cli/src/init.mjs`, `init/steps/index.mjs`, `init/steps/{plugins,docs-ingest,gitignore,mcp-hygiene}.mjs` | `home`, `runner.run('claude', ['plugin','install',…,'--scope','project'])` | env do processo | `--config-dir` único; `configDir`; `env: childEnv` |
| P21 | `home/settings.fragment.json` + `install/settings-merge.mjs` | `statusLine.command` = `$HOME/.claude/statusline/…` | fixo | `${CLAUDE_CONFIG_DIR:-$HOME/.claude}`; merge troca o valor antigo do kit |
| P22 | `cli/bin/deviakit.mjs` | `COMMANDS` | — | + `mcp` (novo `cli/src/mcp.mjs`, subcomando `sync`) |
| P23 | `cli/src/doctor/checks.mjs` (novo `doctor/multi-account.mjs`) | — | — | `shared-drift`, `plugin-drift`, `mcp-drift` (R7) |
| — | `init/project-settings.mjs`, `init/steps/{graphify,plugins}.mjs` (`<root>/.claude/…`) | pasta `.claude` **do projeto** | — | **não muda** (não é config de usuário) |

Chamadas ao CLI `claude` hoje: `install/plugins.mjs` (`--version`, `plugin marketplace list|add|update`, `plugin list|install|enable|update|disable`, `mcp remove`),
`uninstall.mjs` (`plugin uninstall`, `plugin marketplace remove`, `plugin enable`), `doctor/checks.mjs` (`--version`, `listJson`: `plugin list`/`plugin marketplace list`),
`init/steps/plugins.mjs` (`plugin install --scope project`). `lib/exec.mjs` `createRunner().run` já aceita `env` (sem mudança).

## Decisões

### D1 — Uma função de resolução em `hooks/lib/paths.mjs`
- `resolveConfigDir({ flag, env, home, homeExplicit })` → `{ dir, home, explicit }`: `flag` > (`env.CLAUDE_CONFIG_DIR` se
  `!homeExplicit`) > `<home>/.claude`. `~` inicial expande para `home`; relativo → `path.resolve`; string vazia = ausente.
  `explicit` = `path.resolve(dir) !== path.resolve(home, '.claude')` (comparação textual; no Windows sem diferenciar caixa).
- `sessionConfigDir(env = process.env)`: `env.DEVIAKIT_HOME` → `<DEVIAKIT_HOME>/.claude`; senão `env.CLAUDE_CONFIG_DIR`; senão `<homedir>/.claude`.
- Mora em `paths.mjs` porque CLI e hooks já importam de lá (`kitHome`); sem módulo novo.
- Alternativa descartada: função na CLI e outra nos hooks (duas regras divergiriam).

### D2 — `.claude.json` por `explicit`
- `claudeJsonPath({ dir, home, explicit })` = `explicit ? <dir>/.claude.json : <home>/.claude.json` (R1). Sem fallback.
- `claudeEnv(target, baseEnv)`: cópia do env com `CLAUDE_CONFIG_DIR=<dir>` se `explicit`, senão sem a chave.

### D3 — `--home`/`DEVIAKIT_HOME` explícitos anulam o env
- Motivo: a suíte inteira passa `--home <tmp>` ou `DEVIAKIT_HOME=<tmp>` com `...process.env`; o usuário roda testes num shell
  com `CLAUDE_CONFIG_DIR` da conta. Sem essa regra os testes escreveriam na conta real. (Decisão em aberto 1 do spec.)

### D4 — `--config-dir` repetível no parser comum
- `parseFlags` ganha `spec.multi: ['config-dir']` → `o.configDirs: string[]`; `o.homeExplicit = argv` contém `--home`.
  `init`/`metrics` usam `multi` e rejeitam `length > 1` com `UsageError`.
- `targets(flags, env)` → lista de contas resolvidas e deduplicadas por `path.resolve` (caixa ignorada no Windows); sem flag →
  uma conta via D1.

### D5 — Laço por conta em três fases (install/sync)
- Fase A: `validate` de todas as contas (FR-004 + JSON de `settings.json`/`.claude.json` da conta). Qualquer erro → aborta tudo.
- Fase B: backup de todas (install sempre; sync só das que têm pendência).
- Fase C: para cada conta, `applyTools` (só na primeira: ferramentas são da máquina), `applyHome`, `applySettings`,
  `applyPluginsStep`, `persistState`, `runPostInstall`. Cabeçalho `conta: <dir>` quando há mais de uma.
- Arquivo compartilhado: `syncHome` da segunda conta acha `destHash === kitHash` → `unchanged` (sem regravar) — já é o
  comportamento; o teste prova. `mergeSettings` idem (`changed:false`).

### D6 — Item compartilhado e uninstall
- Item compartilhado = item de `ITEMS` (backup) cujo `fs.realpathSync` (do próprio item ou do ancestral existente mais
  próximo dentro da conta) **não** começa com `realpath(dir)`.
- No install, após o backup: `sharedItems[]` = `{ item, realPath, originBackup }`; `originBackup` = o `originBackup` de um par
  ativo com o mesmo `realPath` (o original), senão o backup desta conta. `peers` = união das outras contas do mesmo
  comando + `peers` anteriores; cada par também recebe esta conta em `peers` (estado do par atualizado no `persistState`).
- Uninstall: item compartilhado com par ativo (estado presente e mesmo `realPath` em `sharedItems`) → pula restore/remoção
  e `rep.warn('shared', item, 'compartilhado com <par>; mantido')`. Sem par ativo → restaura de `originBackup` (se existir;
  senão do backup da conta, com aviso). Com várias contas no mesmo uninstall, processa na ordem e o estado de cada conta é
  removido ao terminar, então a última restaura.
- Alternativa (decisão em aberto 2): nunca restaurar item compartilhado. Mais simples, mas deixa `settings.json` com as
  chaves do kit após desinstalar tudo.

### D7 — Hooks: `configDir` no contexto do handler
- `runHook` calcula `configDir = sessionConfigDir(process.env)` e passa `{ config, home, configDir, cwd }`; `appendLog` e
  `loadConfig` usam `configDir`. Libs (`serenaOff`, `session-state`, `impact-brief`) trocam o parâmetro `home` por
  `configDir`. `kitHome(home)` continua exportado (`kitDir(join(home,'.claude'))`) para não quebrar testes existentes.

### D8 — statusLine
- Fragmento: `node "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/statusline/statusline.mjs"`. `settings-merge` troca o valor antigo
  exato do kit (`node "$HOME/.claude/statusline/statusline.mjs"`) pelo novo; valor diferente do usuário continua preservado.
  Antes de editar, conferir com Serena `get_symbols_overview settings-merge.mjs` como o kit marca chave própria (soft keys).
- Doctor `statuslineCheck` aceita os dois comandos e procura o arquivo em `<configDir>/statusline/`.

### D9 — Saída com várias contas
- Install/sync/uninstall: cabeçalho `conta: <dir>` (sanitizado por `makeSanitizer`, que já troca o home por `~`) antes do
  bloco; resumo final único. Doctor: texto com bloco por conta (limite de 40 linhas **por conta**); `--json` com uma conta
  mantém o formato atual; com várias: `{ accounts: [{ configDir, checks, ok }], ok }`.

### D11 — Raiz de plugins compartilhada no uninstall
- `sharedPluginRoot(target, peer)` = `realpath(<t>/plugins) === realpath(<p>/plugins)` ou `CLAUDE_CODE_PLUGIN_CACHE_DIR`
  igual (resolvido) no env das duas (o env do processo vale para as contas da mesma chamada; para par de outra chamada, o
  estado registra `pluginRoot` resolvido no install).
- Com par ativo compartilhando: pula os passos `claude` do uninstall de A, avisa e transfere os ids para o estado do par.

### D12 — `deviakit mcp sync`
- Módulo `cli/src/mcp.mjs` (`main(argv, io)`; subcomando `sync`); funções puras testáveis em `cli/src/mcp/sync.mjs`:
  `planMcpSync(fromServers, toServers, { overwrite, only })` → `{ add, update, same, conflict, secret }` e
  `findInlineSecrets(def)` → lista de `{ field }`. Escrita só via runner (`claude mcp add-json <nome> <json> --scope user`;
  `--overwrite` faz `claude mcp remove <nome> --scope user` antes). JSON do servidor passa como argumento: no Windows o
  `claude` pode ser `.cmd` e `planSpawn` rejeita `%`/quebra de linha — servidor com `%` no JSON é pulado com aviso
  (risco registrado; conferido no aceite manual).
- Backup: `<to>/backups/mcp-sync-<stamp>/claude.json.mcpServers.json` (mesmo formato do `MCP_FILE` de `backup.mjs`);
  prefixo `mcp-sync-` não casa `deviakit-*` (nem o `sortKey` de `backup.mjs` nem o `startsWith("deviakit-")` de `uninstall.mjs`).

### D13 — Doctor multi-conta
- Novo `cli/src/doctor/multi-account.mjs` com `driftChecks(accounts)` (puro sobre dados já coletados: realpaths, hashes,
  `plugin list` e nomes de `mcpServers` por conta). `doctor.mjs` coleta por conta e chama no fim quando `accounts.length > 1`.

### D10 — Fora do escopo
- Não criar/gerenciar links; não migrar `.claude.json` entre lugares; não suportar `CLAUDE_CODE_PROJECT_DIR_NAME`; pasta
  `.claude` de projeto não muda.
