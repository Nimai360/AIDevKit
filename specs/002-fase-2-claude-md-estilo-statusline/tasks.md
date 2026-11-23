# Tasks: Fase 2 — CLAUDE.md enxuto, output style e statusline

**Input**: `specs/002-fase-2-claude-md-estilo-statusline/` (spec, plan, research, contracts/)
**Convenções**: testes `node:test`; comando de teste com caminhos explícitos (Windows não aceita diretório em `node --test`).
Fixtures só com `Acme`; nada de caminho de usuário/e-mail. Toda tarefa: MODE: WRITE; o subagente usa Serena + Graphify
para símbolos `.mjs`; roda os VALIDATE antes de concluir; relatório <= 3 linhas.
Idioma: saída ao usuário pt-BR, identificadores em inglês. Skills novas em pt-BR, `description` começando com "Use ".
Referência a decisões: `research.md` D1-D13; contratos em `contracts/`.

## Fase A — Base e testes RED

- [x] T001 [P] Biblioteca de orçamento do CLAUDE.md + doctor usa a mesma função
  - **FILES**: criar `cli/src/lib/claude-md-budget.mjs`, `cli/test/claude-md-budget.test.mjs`; editar `cli/src/doctor/checks.mjs` (somente `claudeMdCheck` e as constantes `MAX_LINES`/`MAX_BYTES`), `cli/test/doctor.test.mjs` (+1 teste)
  - **DO_NOT_CHANGE**: id do check `claude-md`; semântica atual (`ok` "ausente"; `ok` dentro do limite; `warn` acima, com `fix` `enxugue ~/.claude/CLAUDE.md`); demais checks e ids; assinatura `runChecks(ctx)`
  - **ACCEPT** (`cli/test/claude-md-budget.test.mjs`, exporta do lib `MAX_LINES=120`, `MAX_BYTES=6144`, `measureClaudeMd(text)`, `checkBudget({lines,bytes})`, `measureWithImports(file)`):
    - `measure: "a\nb\n" → {lines:2, bytes:4}`; `measure: CRLF "a\r\nb\r\n" → lines 2`; `measure: "" → {0,0}`; `measure: sem \n final "a\nb" → lines 2`
    - `budget: 120 linhas/6144 bytes → ok:true`; `121 linhas → ok:false, over:["lines"]`; `6145 bytes → over:["bytes"]`; ambos → `["lines","bytes"]`
    - `imports: arquivo com linha "@RTK.md" e RTK.md irmão de 500 bytes → imports:[{file:"RTK.md",bytes:500}], effective.bytes = own.bytes+500`; `@x` dentro de cerca de código ``` é ignorado; import inexistente é ignorado; imports de imports NÃO são seguidos (profundidade 1)
    - `doctor.test.mjs`: `claude-md: mensagem inclui "imports 500" quando há @RTK.md` (home temporária com `.claude/CLAUDE.md` + `.claude/RTK.md`); os testes `claude-md` existentes seguem verdes
  - **VALIDATE**: `node --test cli/test/claude-md-budget.test.mjs cli/test/doctor.test.mjs`

- [x] T002 [P] Testes RED de conteúdo das skills novas (anexados à higiene existente)
  - **FILES**: editar `cli/test/skills.test.mjs`; criar `cli/test/skills-content.test.mjs`
  - **DO_NOT_CHANGE**: os testes atuais das 4 skills migradas (nomes e asserções); a lista `PRIVATE` existente para elas; `.test.mjs` não lê arquivo fora de `plugins/deviakit-core/skills/`
  - **ACCEPT**:
    - `skills.test.mjs`: nova lista `NEW_SKILLS = [large-context-gemini, code-navigation, security-checklist, performance-checklist, web-ui-checklist, dotnet-gdrive-artifacts]` com testes `new skill <n>: frontmatter` (name igual ao diretório; `description` começa com "Use " e tem >= 40 chars), `new skill <n>: corpo <= 200 linhas`, `new skill <n>: higiene` (PRIVATE existente + `/\b[A-Z]:[\\/]/` + denylist local)
    - `skills-content.test.mjs` (um `test` por skill, cada regex tem que casar no SKILL.md; regexes sem `i` salvo indicação): 
      - large-context-gemini: `/ask_gemini/`, `/170k/`, `/503/`, `/pergunta fechada/i`, `/Codex/`, `/GEMINI_API_KEY/`, `/\bcontext\b/`, `/\bprompt\b/`
      - code-navigation: `/find_symbol/`, `/find_referencing_symbols/`, `/find_implementations/`, `/graphify path/`, `/\[EXTRACTED\]/`, `/\[INFERRED\]/`, `/dispatches_to/`, `/graphify query/`, `/--budget/`, `/graphify update \./`, `/graphify install --project/`, `/--code-only/`, `/graphify hook install/`, `/GRAPH_REPORT\.md/`, `/Explore/`, `/Dockerfile/`, `/fora do ar/i`; E `assert.doesNotMatch(texto, /DI não vira aresta/i)`
      - security-checklist: `/IDOR/`, `/mass-assignment/i`, `/CSRF/`, `/XSS/`, `/SSRF/`, `/rate limit/i`, `/CSP/`, `/JWT/`, `/upload/i`, `/frontend/i`
      - performance-checklist: `/N\+1/`, `/EXPLAIN ANALYZE/`, `/pagina/i`, `/pool/i`, `/cache/i`, `/lazy/i`, `/me[çc]a antes|measure before/i`
      - web-ui-checklist: `/WCAG 2\.1 AA/`, `/skeleton/i`, `/noindex/`, `/canonical/`, `/sitemap\.xml/`, `/robots\.txt/`, `/JSON-LD/`, `/Open Graph/`, `/Core Web Vitals/`, `/\bH1\b/`
      - dotnet-gdrive-artifacts: `/--artifacts-path/`, `/apphost/i`, `/UnauthorizedAccessException/`, `/syncedPaths/`, `/guard-dotnet-gdrive|H12/`, `/\bobj\b/`, `/\bbin\b/`; E `doesNotMatch(/Meu Drive|My Drive/)`
      - codex-collaboration: contém o heading `## Contrato de delegação`; a seção (até o próximo `## `) casa `/MODE/`, `/FILES/`, `/DO_NOT_CHANGE/`, `/ACCEPT/`, `/VALIDATE/`, `/antes de delegar/i`, `/consultiv/i`; o arquivo todo casa `/no máximo (UMA|uma|1) vez/` e `/N[ÃA]O delegue/i`
  - **VALIDATE**: `node --test cli/test/skills.test.mjs cli/test/skills-content.test.mjs` — **RED esperado**: falham só os testes `new skill ...`/conteúdo (as skills não existem); os testes das 4 skills antigas seguem verdes. Anexar a lista de falhas ao relatório.

- [x] T012 [P] Inventário das regras originais + testes RED de migração e de orçamento do repo
  - **FILES**: criar `cli/test/fixtures/claude-md/original-rules.json`, `cli/test/claude-md-migration.test.mjs`; editar `cli/test/claude-md-budget.test.mjs` (acrescentar testes; criado na T001 — rodar T001 antes ou criar o arquivo se ausente e deixar a T001 mesclar)
  - **DO_NOT_CHANGE**: `home/CLAUDE.md` (esta tarefa NÃO o edita); o histórico git (commit `bc14603` é a fonte)
  - **ACCEPT**:
    - `original-rules.json` gerado de `git show bc14603:home/CLAUDE.md` pela regra de `research.md` D10 e `contracts/migration-table.md`; cada item `{id, section, summary}`; ids únicos; >= 90 itens; teste `inventário: ids únicos e seção em lista permitida`
    - `claude-md-migration.test.mjs` implementa as 5 regras de `contracts/migration-table.md` (parser do markdown de `docs/components/claude-md-migration.md`; usa os arquivos reais). Nomes: `migração: todo id tem exatamente 1 linha`, `migração: status válido`, `migração: destino existe`, `migração: âncora presente no destino`, `migração: dropped exige nota`, `migração: sem ids fora do inventário`, `home/CLAUDE.md: sem caminho de unidade nem launcher`, `home/CLAUDE.md: tabela de roteamento tem 3 a 6 linhas`
    - `claude-md-budget.test.mjs` (acréscimo): `repo: home/CLAUDE.md <= 120 linhas e 6144 bytes` usando `measureClaudeMd`/`checkBudget` da T001; `repo: efetivo (com @RTK.md) reportado` só imprime (não falha) via `t.diagnostic`
  - **VALIDATE**: `node --test cli/test/claude-md-migration.test.mjs cli/test/claude-md-budget.test.mjs` — **RED esperado** (doc de migração inexistente; CLAUDE.md 13,9 KB). Anexar saída resumida.

## Fase B — Skills e guard (paralelas entre si; [P] = arquivos disjuntos)

- [x] T003 [P] Skill `large-context-gemini`
  - **FILES**: criar `plugins/deviakit-core/skills/large-context-gemini/SKILL.md`
  - **DO_NOT_CHANGE**: `mcp-servers/llm-bridge/*`, `plugins/deviakit-core/.mcp.json`; nome da tool `ask_gemini`
  - **ACCEPT**: `skills-content: large-context-gemini` e `new skill large-context-gemini: *` (T002) verdes. Conteúdo = bloco "Gemini (contexto grande)" do original `bc14603:home/CLAUDE.md` reescrito como skill: único uso (entrada grande demais para ler direto), recall medido 170k, não usar para review/diagnóstico/segunda opinião (Codex), 503 do free tier = tentar de novo ou fatiar, `context` + `prompt` com pergunta fechada, chave só por `GEMINI_API_KEY` (env)
  - **VALIDATE**: `node --test cli/test/skills.test.mjs cli/test/skills-content.test.mjs`

- [x] T004 [P] `codex-collaboration` absorve o contrato de delegação
  - **FILES**: editar `plugins/deviakit-core/skills/codex-collaboration/SKILL.md`
  - **DO_NOT_CHANGE**: frontmatter (`name`, `description`); tabela de roteamento de modelos/esforço; regras de write-lease existentes; nada removido, só acrescentado/reorganizado (a skill é "migrada sem mudança de comportamento", spec §7.3)
  - **ACCEPT**: teste `skills-content: codex-collaboration` (T002) verde. Seção `## Contrato de delegação` com: MODE (READ_ONLY|WRITE; só edita em WRITE), FILES, DO_NOT_CHANGE, ACCEPT (escrito por quem delega ANTES, "nunca 'faça funcionar'"; requisito difícil de escrever = não decidido), VALIDATE (comandos exatos), conferência na volta (diff contra FILES/DO_NOT_CHANGE primeiro; arquivo fora de FILES = rejeição); achados são consultivos, divergência arquitetural → apresentar as duas posições; limiar de custo; review de diff no máximo UMA vez em mudança de alto risco; NÃO delegar mudança óbvia <= 3 arquivos, review de rotina, o que compilador/lint/teste decidem; não editar a mesma worktree com job de escrita vivo
  - **VALIDATE**: `node --test cli/test/skills.test.mjs cli/test/skills-content.test.mjs`

- [x] T005 [P] Skill `code-navigation` (+ correção "DI não vira aresta")
  - **FILES**: criar `plugins/deviakit-core/skills/code-navigation/SKILL.md`
  - **DO_NOT_CHANGE**: nada existente
  - **ACCEPT**: `skills-content: code-navigation` verde (inclui `dispatches_to` e AUSÊNCIA de "DI não vira aresta"). Conteúdo: regra Serena (proibição de grep/Read/Glob para símbolo; Serena fora do ar = parar e pedir autorização; exceções de arquivos não indexados: Dockerfile, yaml, csproj, appsettings, package.json, locales, logs, texto literal; reindexar após criar/mover/renomear) + o "porquê" condensado em <= 4 linhas; tabela de roteamento (Serena find_symbol / find_referencing_symbols / find_implementations; `graphify path` com `[EXTRACTED]`/`[INFERRED]`; `GRAPH_REPORT.md`; subagente Explore para varredura ampla); `graphify query` com `--budget`/`context_filter=['call']` e o motivo medido; **DI corrigida** conforme `research.md` D11 (1 implementação → `dispatches_to [INFERRED]` atravessável por `graphify path`; 0/várias, registro explícito, lifetime, `AddHostedService`, factories → Serena `find_implementations`; DI via contêiner continua opaca ao AST); `graphify update .` após mudar código; bloco "projeto novo" (`graphify install --project`, `graphify . --code-only`, `graphify hook install`). Nota: ferramentas `deviakit flow`/ast-grep/Context7 NÃO citadas (ainda não existem)
  - **VALIDATE**: `node --test cli/test/skills.test.mjs cli/test/skills-content.test.mjs`

- [x] T006 [P] Skills `security-checklist`, `performance-checklist`, `web-ui-checklist`
  - **FILES**: criar `plugins/deviakit-core/skills/security-checklist/SKILL.md`, `plugins/deviakit-core/skills/performance-checklist/SKILL.md`, `plugins/deviakit-core/skills/web-ui-checklist/SKILL.md`
  - **DO_NOT_CHANGE**: skill `pentest-protection` e `security-audit` (não tocar)
  - **ACCEPT**: os três `skills-content:` verdes. Conteúdo fiel aos blocos originais: Security Review (validação server-side, authn/authz, IDOR/ownership, mass-assignment, CSRF, XSS/encoding, SSRF, upload seguro, sessão, JWT, rate limiting em endpoint crítico, headers/CSP, scan de dependência, segredos/rotação; "nunca confie na validação do frontend"); Performance Review (N+1/índices, chamadas bloqueantes em hot path, round-trips, pool, paginação, cache justificado, compressão/minificação/lazy, `EXPLAIN ANALYZE`, medir antes de otimizar); UI/UX (normalizar entrada, máscaras, feedback de erro/estado, desktop/mobile, contraste claro/escuro, WCAG 2.1 AA, ícones nunca no lugar de texto claro, UI otimista segura, skeleton em vez de spinner genérico) + SEO (só páginas públicas; painéis autenticados `noindex`; title/description únicos, um H1, headings, alt, URLs limpas, canonical, robots.txt, sitemap.xml, status/redirects, Open Graph, JSON-LD, Core Web Vitals; não adicionar SEO a telas autenticadas). `description` de cada uma com gatilho claro ("Use ao revisar/planejar ... ")
  - **VALIDATE**: `node --test cli/test/skills.test.mjs cli/test/skills-content.test.mjs`

- [x] T007 [P] Skill `dotnet-gdrive-artifacts` (genérica)
  - **FILES**: criar `plugins/deviakit-core/skills/dotnet-gdrive-artifacts/SKILL.md`
  - **DO_NOT_CHANGE**: nada existente
  - **ACCEPT**: `skills-content: dotnet-gdrive-artifacts` verde (inclui ausência de "Meu Drive"/"My Drive" e de caminho de unidade). Conteúdo: pasta sincronizada (Drive/OneDrive/Dropbox) trava `obj/…/apphost.exe` (`UnauthorizedAccessException` em CreateAppHost); nunca compilar/testar com `obj`/`bin` dentro dela; sempre `--artifacts-path` em temp (exemplos com `"$TEMP/<projeto>-artifacts"` para `dotnet build` e `dotnet test`); "não diagnostique de novo: é ambiente, não código"; como configurar `guards.syncedPaths` em `~/.claude/deviakit/config.json` (por máquina; vazio por padrão) e que o guard H12 (`guard-dotnet-gdrive`) bloqueia com o comando corrigido
  - **VALIDATE**: `node --test cli/test/skills.test.mjs cli/test/skills-content.test.mjs`

- [x] T008 [P] Hook H12 `guard-dotnet-gdrive` (opcional, inerte por padrão)
  - **FILES**: criar `plugins/deviakit-core/hooks/guard-dotnet-gdrive.mjs`, `plugins/deviakit-core/hooks/guard-dotnet-gdrive.test.mjs`; editar `plugins/deviakit-core/hooks/hooks.json` (só +1 grupo), `cli/test/plugin-manifest.test.mjs` (só o teste de mapeamento do hooks.json)
  - **DO_NOT_CHANGE**: `lib/runtime.mjs` (`runHook`), `lib/config.mjs` DEFAULTS (já tem `guards.syncedPaths: []`), `cli/schema/config.schema.json` (já tem), os 5 grupos existentes do hooks.json e seus comandos/timeouts; ordem relativa dos existentes
  - **ACCEPT** (`guard-dotnet-gdrive.test.mjs`, padrão de `guard-shell-grep.test.mjs`: spawn do hook, `DEVIAKIT_HOME` temporário com `config.json` global `{guards:{syncedPaths:[<tmp>/Acme Sync]}}`; payload `{hook_event_name:"PreToolUse", tool_name, tool_input:{command}, cwd}`):
    - `libera: syncedPaths vazio (default)`; `libera: dotnet build com --artifacts-path`; `libera: cwd fora da pasta sincronizada`; `libera: dotnet restore/run/new` (só `build` e `test` são verificados); `libera: comando que não é dotnet`
    - `nega: dotnet build X.csproj em cwd sincronizado` → `permissionDecision:"deny"`, motivo contém `--artifacts-path` e o comando corrigido `dotnet build X.csproj --artifacts-path "<tmpdir>/<nome-da-pasta>-artifacts"`
    - `nega: dotnet test` idem; `nega: tool PowerShell`; `nega: arg de projeto sincronizado com cwd fora` (`dotnet build "<tmp>/Acme Sync/App/App.csproj"` com cwd em outro lugar)
    - `compara caminho sem diferenciar barra e caixa` (config com `\`, cwd com `/`, letra de unidade em outra caixa)
    - `fail-open: JSON inválido no stdin` → exit 0, sem deny, linha `decision:"error"` em `hooks.log`
    - `plugin-manifest.test.mjs`: o grupo H12 existe em `PreToolUse` matcher `Bash|PowerShell`, aparece ANTES do grupo de `guard-shell-grep.mjs`, e `rtk hook claude` (matcher `Bash`) continua presente; `timeout` < 10 para o H12
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/guard-dotnet-gdrive.test.mjs cli/test/plugin-manifest.test.mjs plugins/deviakit-core/hooks/guard-shell-grep.test.mjs`

## Fase C — Output style, statusline e merge de settings

- [x] T009 [P] Output style `terse`
  - **FILES**: criar `home/output-styles/terse.md`, `cli/test/output-style.test.mjs`
  - **DO_NOT_CHANGE**: `home/settings.fragment.json` (T011), `home/CLAUDE.md` (T013)
  - **ACCEPT** (`output-style.test.mjs`, lê o arquivo real e parseia o frontmatter): `frontmatter: name === "terse"`; `frontmatter: keep-coding-instructions === true`; `frontmatter: description não vazia`; `corpo <= 30 linhas`; `corpo exige: bullets e diffs no lugar de prosa`, `corpo exige exceções explícitas: casa /risco/i, /bloqueio/i, /tradeoff/i, /n[ãa]o [óo]bvia/i`; `corpo proíbe resumo repetido (casa /resum/i)`; `corpo não contém caminho de máquina nem e-mail` (reuso das regras do repo-hygiene via regex locais iguais); `corpo não reduz instruções de código: não contém "sem testes"`. Conteúdo = bloco "Communication" do CLAUDE.md original (4 bullets) em forma de estilo, mais as exceções da spec §6.2. Em pt-BR ou inglês (manter as palavras-chave que o teste procura; se em inglês o teste aceita `/risk|blocker|tradeoff|non-obvious/i` também)
  - **VALIDATE**: `node --test cli/test/output-style.test.mjs`

- [x] T010 [P] Statusline
  - **FILES**: criar `home/statusline/statusline.mjs`, `cli/test/statusline.test.mjs`, `cli/test/fixtures/statusline/full.json`, `cli/test/fixtures/statusline/minimal.json`
  - **DO_NOT_CHANGE**: `home/settings.fragment.json` (T011); nada em `plugins/`
  - **ACCEPT**: contrato completo em `contracts/statusline.md`. Testes (chamam `render` real, `git`/`readFile` injetados; `NO_COLOR=1` nos de texto):
    - `render: fixture full → "main* | ctx 43% | $0.82 | Opus | cache 91% | dossiê: acme-upload"` (git injetado devolve branch main sujo; readFile devolve "acme-upload\n")
    - `render: sem git → omite branch`; `render: HEAD solto → "(1a2b3c4)"`; `render: sem dossiê → omite segmento`; `render: used_percentage null → omite ctx`; `render: custo 0.5 → "$0.50"`; `render: dossiê com 60 chars → corta em 40`
    - `render: ctx 59 → sem sufixo`; `ctx 60 → "ctx 60% /compact"` com `\x1b[33m` (sem NO_COLOR); `ctx 79 → /compact`; `ctx 80 → "/clear"` com `\x1b[31m`; `NO_COLOR → sem \x1b`
    - `render: entrada {} → "" (string vazia)`; `render: tipos errados (model: 5, cost: "x") → não lança`
    - `render: trabalho próprio <= 50 ms` (mede `performance.now()` sobre 100 chamadas com deps injetadas; média <= 50 ms)
    - processo real: `stdin JSON → stdout 1 linha, exit 0`; `stdin vazio → exit 0 e stderr vazio`; `stdin lixo → exit 0`; ambos com timeout 1500 ms
    - o git real: `git` injetado padrão faz UMA chamada `status --porcelain=v2 --branch --untracked-files=no` (teste usa repo temporário `git init` com 1 commit e 1 arquivo alterado → branch + `*`)
  - **VALIDATE**: `node --test cli/test/statusline.test.mjs`

- [x] T011 `SOFT_KEYS` no merge de settings + fragment + aviso no install
  - **FILES**: editar `cli/src/install/settings-merge.mjs`, `cli/test/install/settings-merge.test.mjs`, `home/settings.fragment.json`, `cli/src/install.mjs` (somente onde o resultado do merge é reportado), `cli/test/manifest.test.mjs` (o teste `settings.fragment.json é {}`), `cli/test/install/e2e.test.mjs` e `cli/test/install/home-sync.test.mjs` (somente se `npm test` acusar contagem de arquivos de `home/`)
  - **DO_NOT_CHANGE**: assinatura `mergeSettings(current, {fragment, legacyHooks, kitVersion})` e os campos já devolvidos (`next`, `removedHooks`, `changed`) — só acrescenta `skipped: string[]`; tratamento de `hooks` e `_deviakit`; comportamento das chaves que NÃO são SOFT (sobrescrevem); formato `_deviakit.owned` (lista as chaves do fragment, inclusive as puladas? NÃO: lista só as efetivamente aplicadas/mantidas do kit)
  - **ACCEPT** (`settings-merge.test.mjs`, entrada com fragment real lido de `home/settings.fragment.json` num teste e sintético nos demais):
    - `soft: statusLine ausente → aplicado`; `soft: statusLine do usuário (command "my.sh") → preservado, skipped:["statusLine"], changed conforme demais chaves`; `soft: statusLine já do kit (command contém "statusline/statusline.mjs") → atualizado para o do fragment`; `soft: outputStyle "Explanatory" → preservado + skipped`; `soft: outputStyle "terse" → mantido`; `soft: outputStyle ausente → "terse"`
    - `idempotência: merge(merge(x)) === merge(x)` com `skipped` vazio na 2a; `owned` não inclui chave preservada do usuário
    - `chave não-soft (ex. "model") continua sobrescrevendo`
    - `home/settings.fragment.json` é exatamente o JSON de `contracts/statusline.md`; `manifest.test.mjs` atualizado para essa asserção
    - install: com settings do usuário contendo `outputStyle:"Explanatory"`, o relatório do install contém uma linha de aviso com `outputStyle` e `mantido` (teste no `e2e.test.mjs` ou em teste novo `cli/test/install/soft-keys.test.mjs` se o e2e ficar pesado — criar o arquivo novo e adicioná-lo a FILES no relatório)
    - e2e: install 2x → `settings.json` byte-idêntico; uninstall → byte-idêntico ao original (teste existente passa com o fragment novo)
  - **VALIDATE**: `node --test cli/test/install/settings-merge.test.mjs cli/test/manifest.test.mjs cli/test/install/e2e.test.mjs cli/test/install/home-sync.test.mjs` e depois `npm test`

## Fase D — CLAUDE.md enxuto + rastreio (GREEN da T012)

- [x] T013 Reescrever `home/CLAUDE.md` e preencher a tabela de rastreio
  - **FILES**: editar `home/CLAUDE.md`; criar `docs/components/claude-md-migration.md`
  - **DO_NOT_CHANGE**: `home/RTK.md`; `cli/test/fixtures/claude-md/original-rules.json` e os testes da T012 (se um teste estiver errado, reporte como finding, não edite); o conteúdo das skills (T003-T007, T009) — se faltar âncora lá, reporte
  - **DEPENDE**: T001-T012 concluídas (skills e estilo existem; testes RED prontos)
  - **ACCEPT**: todos os testes da T012 verdes; esqueleto de `contracts/claude-md-outline.md` seguido; `home/CLAUDE.md` <= 120 linhas e 6144 bytes (meta ~80 linhas); `docs/components/claude-md-migration.md` com a tabela do `contracts/migration-table.md` (uma linha por id do inventário) + seções `## Novas regras (sem origem no original)` (premissas-primeiro) e `## Conteúdo pessoal: onde vai` (procedimento `~/.claude/rules/personal.md`, D6; lista os blocos que NÃO foram para o kit: launcher/conta do Codex, 2ª conta, voz, orquestração própria, Spec Kit pessoal) + nota "fases 5/6 acrescentam linhas à tabela de roteamento (máx. 6)". Linha `imports-1` (`@RTK.md`): `kept`. Lista de comandos RTK: `rtkmd`/`hook` (âncora `rtk hook claude` em `hooks.json`) ou `dropped` com nota "reescrita automática pelo hook H1"
  - **VALIDATE**: `node --test cli/test/claude-md-migration.test.mjs cli/test/claude-md-budget.test.mjs cli/test/skills.test.mjs cli/test/skills-content.test.mjs cli/test/repo-hygiene.test.mjs`

## Fase E — Manifest (Q6) e medição

- [x] T014 [P] Fixar `specify` no manifest (Q6)
  - **FILES**: editar `deviakit.manifest.json`, `cli/test/manifest.test.mjs`, `cli/test/doctor.test.mjs` (só o mapa `TOOLS` e/ou o runner falso para incluir `specify`), `cli/test/install/e2e.test.mjs` (só se a lista de ferramentas do runner falso exigir)
  - **DO_NOT_CHANGE**: demais tools e pins; `skillsMigrated`; `legacyHooks`; plugins/marketplaces; ordem das tools existentes (acrescentar no fim)
  - **ACCEPT**: `manifest.test.mjs`: `tools` = `rtk, uv, serena, graphify, codex, ccusage, specify` (nessa ordem); `specify.pin === "1.4.3"`, `optional === true`, `check === "specify --version"`, `install.any` contém `specify-cli --from git+https://github.com/github/spec-kit.git@v1.4.3`; `loadManifest` valida; doctor continua com todos os checks ✓ na máquina "pós-install" do teste (specify presente com 1.4.3) e com `specify` ausente vira `warn` (opcional), nunca `fail`
  - **VALIDATE**: `node --test cli/test/manifest.test.mjs cli/test/doctor.test.mjs cli/test/install/tools.test.mjs cli/test/install/e2e.test.mjs`

- [x] T015 [P] Métrica `initialContextTokens`
  - **FILES**: editar `cli/src/metrics/aggregate.mjs`, `cli/src/metrics/format.mjs`, `cli/test/metrics/aggregate.test.mjs`, `cli/test/metrics/format.test.mjs`, `docs/components/metrics.md`; (fixture: acrescentar sessão a `cli/test/fixtures/transcripts/` somente se necessário, nomes `Acme`)
  - **DO_NOT_CHANGE**: campos existentes do relatório (`totals`, `cacheHitRate` = cacheRead/(input+cacheRead+cacheWrite), `rework`, `groups`...) e seus valores nas fixtures atuais; formato do `baseline.json` (campos novos são aditivos); flags do CLI
  - **ACCEPT**:
    - `aggregate: initialContextTokens = média do 1o usage (input+cacheRead+cacheWrite) das sessões principais` — fixture com 2 sessões principais (1o usage somando 10000 e 14000) + 1 subagente (1o usage 99999, ignorado) → `12000`
    - `aggregate: usage fora da janela since não conta como 1o`; `aggregate: sem sessões → 0 e sessions 0`
    - `format: linha "contexto inicial (tokens/sessão): 12,000"`; com baseline que TEM o campo → `Δ -2,000 (baseline 14,000)`; com baseline antigo SEM o campo → mostra `(baseline n/d)` e não lança
    - `docs/components/metrics.md` descreve a métrica, o ruído (1o request inclui lista de skills/MCP e prompt) e o procedimento "antes/depois" (D13)
    - todos os testes de metrics existentes seguem verdes sem edição de expectativa
  - **VALIDATE**: `node --test cli/test/metrics/aggregate.test.mjs cli/test/metrics/format.test.mjs cli/test/metrics/transcripts.test.mjs cli/test/metrics/cli.test.mjs`

## Fase F — Dívida da Fase 1 (ledger "deferred to Phase 2")

- [x] T016 [P] Uninstall/backup: symlink aninhado, rerun sem backup, restore parcial
  - **FILES**: editar `cli/src/install/backup.mjs`, `cli/src/uninstall.mjs`, `cli/test/install/backup.test.mjs`, `cli/test/install/e2e.test.mjs` (só testes de uninstall novos; se ficar grande, criar `cli/test/install/uninstall-rerun.test.mjs`)
  - **DO_NOT_CHANGE**: formato de `manifest.json` do backup e de `install-state.json`; ordem validação→snapshot→mutação do `restoreBackup`; retorno `{dir, restored, failed, preRestoreDir, corrupt}`; o backup do item de topo que é symlink continua copiado pelo conteúdo do alvo; byte-idêntico do `settings.json` após uninstall
  - **ACCEPT** (cada um escrito como teste que falha ANTES do fix):
    - `backup: link aninhado em output-styles/ vira link no backup e volta como link` (cria symlink aninhado; **pular** com `t.skip` se `fs.symlinkSync` lançar EPERM/EACCES); `backup: link cíclico aninhado não lança ELOOP`; `backup: item de topo symlink continua copiado pelo conteúdo`
    - `uninstall: rerun com state.restored e backups apagados não falha por backup ausente` (state com `restored`, `backupDir` inexistente, sem `--backup` → conclui os passos pendentes do claude e remove o estado; exit 0)
    - `uninstall: --backup explícito + restore lança preserva state.restored anterior` (state com `restored`; `--backup` apontando para backup corrompido → estado mantido com o `restored` original)
    - `restore: skill já restaurada (dst existe, src ausente) conta como restaurada`; `restore: dst existe e src presente continua em failed`; `uninstall: rerun após falha parcial termina com exit 0` (1a execução com 1 skill em `failed` por dst preexistente; usuário remove o dst; rerun conclui) 
  - **VALIDATE**: `node --test cli/test/install/backup.test.mjs cli/test/install/e2e.test.mjs` (+ o arquivo novo se criado) e `npm test`

- [x] T017 Doctor: minors do ledger T17 (depois da T011; mesmo `install.mjs`)
  - **FILES**: editar `cli/src/doctor/checks.mjs`, `cli/src/doctor.mjs`, `cli/src/lib/mcp-handshake.mjs`, `cli/src/install.mjs` (somente a função/ trecho de dica de env var), `cli/test/doctor.test.mjs`
  - **DO_NOT_CHANGE**: ids de checks; `--json` e o limite de 40 linhas; saída de segredo (só presença); códigos de saída do doctor/install; assinatura de `mcpHandshake(command,args,env,{timeoutMs})`
  - **ACCEPT**:
    - `env: dica de variável é a mesma no doctor e no install` (helper único `envHint(os, name)` exportado e usado pelos dois; teste compara os dois textos para win/unix)
    - `mcp-handshake: filho recebe o env passado (não process.env)` (servidor falso que ecoa uma variável só presente no env passado); `mcp-handshake: comando .cmd/.bat não-node → erro com mensagem "comando não suportado no handshake"` (sem `shell:true`)
    - `claude: exit != 0 → "claude falhou (código N)" e NÃO "não encontrado"`; `claude: ausente → "claude não encontrado"`
    - `mcp:core: plugin list falhou → "lista de plugins indisponível"` e não "não instalado"
    - `doctor.mjs: sem fallback os.homedir() morto` (remoção; teste existente cobre `--home`)
    - `doctor: main com 60 checks colapsa ok em <= 40 linhas` via `main` com runner falso (não o `formatText` sintético)
  - **VALIDATE**: `node --test cli/test/doctor.test.mjs cli/test/install/e2e.test.mjs cli/test/exec.test.mjs`

- [x] T018 Doctor: checks `output-style` e `statusline` (depois da T017; mesmo arquivo)
  - **FILES**: editar `cli/src/doctor/checks.mjs`, `cli/test/doctor.test.mjs`
  - **DO_NOT_CHANGE**: checks e ids existentes; limite de 40 linhas; `readJson` (settings inválido já vira fail em `settings`)
  - **ACCEPT** (home temporária; `runChecks` real):
    - `output-style: settings.outputStyle "terse" e ~/.claude/output-styles/terse.md existe → ok`; `arquivo ausente → fail, fix "deviakit sync"`; `outputStyle ausente → warn "nenhum estilo (default)"`; `outputStyle de outro valor → ok "personalizado: <valor>"` (não julga a escolha do usuário; valores built-in em qualquer caixa → ok com nota se caixa difere do canônico: `explanatory` → warn "case-sensitive: use Explanatory")
    - `statusline: statusLine.command referencia statusline/statusline.mjs e o arquivo existe → ok`; `arquivo ausente → fail "deviakit sync"`; `statusLine ausente → warn`; `statusLine de outro comando → ok "personalizada"`
    - `doctor: máquina pós-install do teste → todos ✓ incluindo os 2 novos`
  - **VALIDATE**: `node --test cli/test/doctor.test.mjs cli/test/install/e2e.test.mjs`

- [x] T019 [P] CI e higiene (minors do ledger T18)
  - **FILES**: editar `.github/workflows/ci.yml`, `cli/test/repo-hygiene.test.mjs`, `README.md` (apenas a linha do `<owner>`, e só se `git remote get-url origin` existir; senão não tocar)
  - **DO_NOT_CHANGE**: regras de higiene existentes (caminho de usuário, caminho home Unix, e-mail com exceção `noreply@` no início do endereço — REJEITADO ampliar, `research.md`); pins por SHA das actions; job `gitleaks`; matriz win+ubuntu x node 20/22
  - **ACCEPT**:
    - `hygiene: caminhos versionados também são varridos` (teste cria repo temporário com `git init`, arquivo cujo NOME contém de perfil Windows não é possível no FS Windows; usar nome contendo e-mail um endereço de e-mail (montado em runtime no teste) e verificar que a função de varredura de nomes o acusa) — a função de varredura de caminhos é exportada/compartilhada pelo teste real (não reimplementada)
    - `hygiene: gitlink/submódulo não derruba a varredura` (entrada `160000` ignorada; teste com lista de ls-files simulada passando pela mesma função)
    - `ci: push só em main` — teste lê `ci.yml` e afirma `on.push.branches` contém `main` e `pull_request` presente (parse simples por regex; sem dependência YAML)
    - suíte de hygiene existente continua verde
  - **VALIDATE**: `node --test cli/test/repo-hygiene.test.mjs`

## Fase G — Latência dos guards (decisão medida)

- [x] T020 Medir latência e decidir "1 processo Node" (D12)
  - **FILES**: criar `scripts/bench-hooks.mjs`, `docs/components/hook-latency.md`
  - **DO_NOT_CHANGE**: qualquer hook ou `hooks.json`; nenhuma dependência
  - **ACCEPT**:
    - `scripts/bench-hooks.mjs` (reutilizável, documentado no próprio arquivo e em `hook-latency.md`): executa N=30 (arg `--n`) vezes, com payloads de `plugins/deviakit-core/hooks/fixtures/*` e `cli/test/fixtures`, as variantes (a) `node -e 0`, (b) cada guard real (`guard-grep-symbol`, `guard-shell-grep`, `guard-read`, `guard-throwaway`, `guard-dotnet-gdrive`) isolado, (c) cada guard com os `import` de `lib/*` substituídos por stub no caminho do bench (variante "sem imports", só para medir peso dos imports — o stub vive em diretório temporário gerado pelo script, não no repo), (d) protótipo de dispatcher em arquivo temporário que importa todos os guards e despacha pelo `tool_name`; imprime p50/p95/máx em ms por variante e `--json`
    - `docs/components/hook-latency.md`: tabela com os números medidos (máquina idle; registrar SO, Node, data, carga aproximada), hipótese refutável da D12 e o veredito `ADOTAR` ou `NÃO ADOTAR` pela regra numérica (p95 dispatcher <= 0,7 x p95 guard E ganho >= 50 ms)
    - o script roda em < 5 min com N=30 e sai 0
  - **VALIDATE**: `node scripts/bench-hooks.mjs --n 5` (smoke) e `node --test cli/test/repo-hygiene.test.mjs`; números finais com `node scripts/bench-hooks.mjs --n 30` colados no doc

- [x] T021 (CONDICIONAL: só se T020 concluir ADOTAR) Dispatcher único para os guards — N/A: decisão NÃO ADOTAR (hook-latency.md)
  - **FILES**: criar `plugins/deviakit-core/hooks/guards-dispatch.mjs`, `plugins/deviakit-core/hooks/guards-dispatch.test.mjs`; editar `plugins/deviakit-core/hooks/hooks.json`, `docs/components/hook-latency.md`
  - **DO_NOT_CHANGE**: comportamento (decisão/motivo) de cada guard; `rtk hook claude`; os `*.test.mjs` dos guards (continuam rodando cada guard isolado)
  - **ACCEPT**: para cada caso de `fixtures/*-cases.json`, `dispatch(payload)` devolve a mesma decisão do guard isolado; fail-open por guard (exceção em um não impede os outros); `p95` medido pelo bench cai conforme a regra da D12; se T020 = NÃO ADOTAR, marcar `[x]` com "N/A: decisão NÃO ADOTAR (hook-latency.md)" sem criar arquivos
  - **VALIDATE**: `node --test plugins/deviakit-core/hooks/guards-dispatch.test.mjs plugins/deviakit-core/hooks/guard-read.test.mjs plugins/deviakit-core/hooks/guard-shell-grep.test.mjs plugins/deviakit-core/hooks/guard-grep-symbol.test.mjs plugins/deviakit-core/hooks/guard-throwaway.test.mjs cli/test/plugin-manifest.test.mjs`

## Fase H — Documentação, sincronização da spec e fecho

- [x] T022 [P] Docs de componente e README
  - **FILES**: criar `docs/components/output-style.md`, `docs/components/statusline.md`; editar `docs/components/hooks.md` (+H12), `README.md` (seção "Estilo, statusline e CLAUDE.md enxuto": o que muda, como voltar ao estilo default, onde pôr conteúdo pessoal)
  - **DO_NOT_CHANGE**: seções existentes de `hooks.md`/`README.md` (só acrescentar); `<owner>` (T019)
  - **ACCEPT**: `node --test cli/test/repo-hygiene.test.mjs` verde; `output-style.md` documenta D1 (por que `home/`), case-sensitive, troca no meio da sessão custa cache; `statusline.md` documenta campos, cores, orçamento D3, `NO_COLOR`; `hooks.md` descreve H12 (config `guards.syncedPaths`, inerte por padrão)
  - **VALIDATE**: `node --test cli/test/repo-hygiene.test.mjs`

- [x] T023 Sincronizar a spec de design com as decisões da fase
  - **FILES**: editar `docs/specs/2026-11-17-deviakit-design.md` (somente os pontos abaixo)
  - **DO_NOT_CHANGE**: qualquer outra seção; numeração de §/Q
  - **ACCEPT**: Q1 marcada ~~resolvida~~ com a decisão D1 e fonte; Q6 com versão `1.4.3` e nomes `/speckit-*` verificados; §6.1: tabela de roteamento "até 6 linhas (hoje 3; D5)" e destino do bloco "G:\ Drive" = skill genérica + H12; §6.2: nota `name: terse`/case-sensitive; §6.3: orçamento de latência D3; §8.1: nota "regra DI corrigida na Fase 2 (skill `code-navigation`)"; §11 Fase 2: critério de medição = `initialContextTokens` (D13)
  - **VALIDATE**: `node --test cli/test/repo-hygiene.test.mjs`

- [ ] T024 Regressão completa e inspeção do diff
  - **FILES**: nenhum (só leitura/execução)
  - **ACCEPT**: `npm test` verde (saída em mãos); `git diff --stat` contra `FILES` de todas as tarefas: nenhum arquivo fora da união; `git status` sem arquivos soltos; `home/CLAUDE.md` <= 6144 bytes; nenhuma menção a conta/launcher/`G:\` em `home/`, `plugins/`, `docs/`; `node cli/bin/deviakit.mjs install --dry-run --home <tmp>` sai 0 e lista `output-styles/terse.md` e `statusline/statusline.mjs` entre os arquivos copiados
  - **VALIDATE**: `npm test`; `node cli/bin/deviakit.mjs install --dry-run --home "$TEMP/acme-home"`

- [x] T025 Revisão final via `/speckit-converge`
  - **FILES**: nenhum (subagente de revisão, READ_ONLY)
  - **ACCEPT**: relatório de convergência sem item crítico pendente; achados convertidos em tarefas ou rejeitados com motivo em `research.md`. Review do Codex dispensado (sem segurança/concorrência/migration; ver plan.md)
  - **VALIDATE**: leitura do relatório

## MANUAL (usuário)

- [ ] T026 MANUAL (usuário) — SC-003: contexto inicial cai e cache hit não piora
  - **Procedimento exato** (máquina real do mantenedor, depois que T024 passou):
    1. **Antes de aplicar**: `node cli/bin/deviakit.mjs metrics --since 14d --json > %TEMP%\acme-before.json` (sessões antigas, CLAUDE.md antigo). Anotar `initialContextTokens` e `totals.cacheHitRate`.
    2. Mover o conteúdo pessoal do `~/.claude/CLAUDE.md` para `~/.claude/rules/personal.md` seguindo `docs/components/claude-md-migration.md` (seção "Conteúdo pessoal"). Rodar `node cli/bin/deviakit.mjs sync`; conferir `doctor`: `claude-md`, `output-style`, `statusline` ✓.
    3. Trabalhar normalmente em >= 5 sessões novas (projetos reais, sessões novas — não `resume`).
    4. `node cli/bin/deviakit.mjs metrics --since <data do passo 2> --json > %TEMP%\acme-after.json`.
  - **Critério**: `initialContextTokens(after) <= initialContextTokens(before) - 1500`; `cacheHitRate(after) >= cacheHitRate(before) - 0,01`; tokens de saída por sessão do `terse` <= antes (senão avaliar remover o estilo, constituição VI). Registrar os 4 números em `docs/components/metrics.md` (seção "Fase 2").
  - **Se falhar**: não "consertar" — registrar e abrir diagnóstico (hipótese: o 1o request é dominado por MCP/skills, não pelo CLAUDE.md; refutar medindo `claude-md` bytes vs. tokens).

- [ ] T027 MANUAL (usuário) — fechamento de pendências que dependem do ambiente real
  - **Procedimento**: (a) abrir uma sessão nova e confirmar visualmente a statusline e o estilo `terse`; (b) em `ccusage`/`metrics` confirmar que a 1a mensagem após a troca de estilo é a única com cache miss; (c) se não houve `origin` na T019, preencher `<owner>` no README; (d) `git push` da branch e conferir a matriz de CI (win+ubuntu) com os novos testes — o CI é o gate de orçamento do CLAUDE.md.
  - **Critério**: statusline visível com os segmentos esperados; CI verde; nenhum alerta do gitleaks.

## Dependências e paralelismo

- A: T001 ∥ T002 ∥ T012 (T012 acrescenta ao arquivo da T001 → rodar T001 primeiro ou o executor mescla).
- B: T003-T008 em paralelo entre si e com A (FILES disjuntos).
- C: T009 ∥ T010 → T011.
- D: T013 depende de A, B, T009 (âncoras) — não paralela.
- E: T014 ∥ T015 (T014 mexe em `doctor.test.mjs`; não rodar em paralelo com T001/T017/T018 — serializar por arquivo).
- F: T016 ∥ T019; T017 depois de T011; T018 depois de T017.
- G: T020 depois de T008 (mede o H12) ; T021 só se ADOTAR.
- H: T022-T023 [P] depois de B/C/D; T024 depois de tudo; T025 depois de T024; T026-T027 por último, pelo usuário.

## Convergência (T025, 2026-11-23)

Convergido: código atual satisfaz FR-001..FR-011 e SC-001/002/004/005 (npm test 490 pass / 0 fail; home/CLAUDE.md 84 linhas / 4059 bytes; dry-run lista terse.md e statusline.mjs); nenhum trabalho novo, sem T028+. Restam só os MANUAIS T026/T027 (SC-003, `<owner>` do README, push/CI).
