# DevIAKit — Spec de design

- **Data:** 2026-11-17
- **Status:** rascunho para revisão
- **Repo alvo:** pasta local do kit (vira repositório git **público**)
- **Leitor:** quem for implementar (humano ou IA). Cada componente tem contrato, comportamento e critério de aceite.

---

## 1. Objetivo

Um repositório git **all-in-one** que, clonado em qualquer computador e instalado com um comando, deixa o Claude Code com:

1. **Economia**: menos tokens por tarefa, porque a IA lê menos código, recebe saídas filtradas e preserva o cache de prompt.
2. **Navegação**: a IA acha símbolo, fluxo e fronteira (DI, HTTP, fila) sem abrir arquivos inteiros.
3. **Assertividade**: menos erro por falta de análise, porque contrato, chamadores, testes e invariantes chegam *antes* da edição, e o erro aparece *no mesmo turno*.
4. **Aprendizado**: toda correção feita pelo usuário vira prevenção permanente (teste, regra, CLAUDE.md, memória).
5. **Medição**: números de tokens e de retrabalho para provar que cada peça vale o custo.

### 1.1 Não-objetivos

- Não guarda segredos: chaves, tokens e credenciais ficam de fora.
- Não substitui Serena nem Graphify. Ele **orquestra e complementa** os dois.
- Não suporta outros agentes (Codex CLI, Cursor) além do que já existe (delegação ao Codex via plugin oficial).
- Não traz configuração específica de um projeto. O que é por projeto é gerado por `deviakit init` dentro do projeto.

### 1.2 O que "all-in-one" significa (e o limite)

| Vai no repo | Não vai (exige ação por máquina ou por projeto) |
|---|---|
| CLAUDE.md global, RTK.md, output style, statusline | Login do Claude, Codex e GitHub (`claude login`, `codex login`, `gh auth`) |
| Hooks (código + testes) | Chaves de API (Gemini, Context7 opcional), DSN de banco |
| Skills próprias + skills migradas | Indexação por projeto (Serena, Graphify) → `deviakit init` |
| Plugins (marketplace local) + declaração dos plugins de terceiros | Hooks ligados a apps locais da máquina (ver §4, hooks que chamam serviços locais via `curl localhost`) |
| Declaração dos MCPs (versões fixadas) | Pré-requisitos de SO: Node, Python, git, .NET SDK (o instalador verifica e orienta, não instala SDK) |
| Instalador idempotente + `doctor` + `uninstall` | |
| CLI `deviakit` (index, flow, impact, metrics, init) | |

---

## 2. Princípios de design

1. **O lugar mais forte vence.** Ordem de força: teste/CI > hook determinístico > regra de lint/arquitetura > skill > CLAUDE.md > memória. Regra que pode ser hook não fica no CLAUDE.md.
2. **Contexto sempre carregado é caro.** O CLAUDE.md global tem orçamento (§6.1). Procedimento vira skill (carga sob demanda), consulta vira CLI/MCP (paga só ao chamar).
3. **Fail-open por padrão.** Hook que falha (binário ausente, timeout, exceção) libera a ação e registra em log. Só os *guards* com motivo explícito bloqueiam. Ferramenta de produtividade não pode travar o trabalho.
4. **Medir antes e depois.** Componente sem ganho medido em §11 é removido.
5. **Prefixo estável.** Nada muda CLAUDE.md, ferramentas ou MCPs no meio de uma sessão, para preservar o prompt cache.
6. **Agnóstico de stack no núcleo, específico nos adapters.** O núcleo não sabe nada de C# ou TS; cada stack entra por adapter (§8.1).
7. **Idempotente e reversível.** Instalar duas vezes não muda nada; `uninstall` restaura o backup.

---

## 3. Arquitetura do repositório

```
DevIAKit/
├─ README.md                       # instalação em 3 comandos + troubleshooting
├─ install.ps1                     # Windows (PowerShell 7+)
├─ install.sh                      # macOS/Linux/Git Bash
├─ deviakit.manifest.json          # fonte única: deps, versões, plugins, MCPs (§5.2)
├─ home/                           # conteúdo destinado a ~/.claude
│  ├─ CLAUDE.md                    # global enxuto (§6.1)
│  ├─ RTK.md
│  ├─ output-styles/
│  │  └─ terse.md                  # estilo de resposta (§6.2)
│  ├─ statusline/
│  │  └─ statusline.mjs            # contexto %, custo, branch (§6.3)
│  └─ settings.fragment.json       # chaves que o kit gerencia em settings.json (§5.4)
├─ .claude-plugin/
│  └─ marketplace.json             # marketplace "deviakit" (local/git)
├─ plugins/
│  ├─ deviakit-core/               # sempre ligado
│  │  ├─ .claude-plugin/plugin.json
│  │  ├─ hooks/hooks.json
│  │  ├─ hooks/*.mjs  (+ *.test.mjs)
│  │  ├─ skills/<nome>/SKILL.md
│  │  ├─ commands/*.md             # slash commands finos que chamam o CLI
│  │  └─ .mcp.json                 # MCPs globais (context7, llm-bridge); ast-grep é CLI (D2 da Fase 6)
│  ├─ deviakit-dotnet/             # adapter C#: índice de fronteiras, testmap, verify
│  ├─ deviakit-ts/                 # adapter TS/JS
│  └─ deviakit-db/                 # MCP de schema read-only (opt-in)
├─ cli/                            # CLI `deviakit` (Node 20+, sem dependências pesadas)
│  ├─ bin/deviakit.mjs
│  ├─ src/{init,doctor,index,flow,impact,tests-for,metrics,sync,uninstall}.mjs
│  └─ test/
├─ adapters/
│  ├─ dotnet/  (projeto .NET: Roslyn → boundaries.json / testmap)
│  └─ ts/      (ts-morph → boundaries.json)
├─ mcp-servers/
│  └─ llm-bridge/                  # migrado de ~/.claude/mcp-servers/llm-bridge
├─ docs/
│  ├─ specs/                       # esta spec
│  ├─ decisions/                   # ADRs curtos do próprio kit
│  └─ components/                  # 1 página por componente (gerada na implementação)
└─ .github/workflows/ci.yml        # matriz windows + ubuntu (§10)
```

### 3.1 Por que plugins e não tudo no `~/.claude`

- Plugin versiona hooks, skills, comandos e MCPs **juntos** e liga/desliga como unidade (`enabledPlugins`).
- Os adapters por stack ficam **opcionais**: projeto só TS não carrega o adapter .NET.
- O que plugin não cobre vai em `home/` e o instalador aplica: CLAUDE.md global, statusline (só existe em `settings.json`) e output style (verificar se plugin aceita `output-styles/`; se não aceitar, vai em `home/`).

---

## 4. Inventário atual → destino

Levantado na máquina de origem em 2026-11-17.

| Item atual | Onde está | Destino no kit | Ação |
|---|---|---|---|
| `CLAUDE.md` global (13.9 KB) | `~/.claude/` | `home/CLAUDE.md` enxuto + skills | Enxugar (§6.1) |
| `RTK.md` | `~/.claude/` | `home/RTK.md` | Copiar |
| Hook `rtk hook claude` (PreToolUse Bash) | settings.json | `deviakit-core/hooks.json` | Migrar; depende do binário rtk |
| `guard-grep-serena.js` (+test) | `~/.claude/hooks/` | `deviakit-core/hooks/` | Migrar com testes |
| `guard-shell-grep-serena.js` (+test) | idem | idem | Migrar |
| `guard-read-large-code.js` (+test) | idem | idem | Migrar + ampliar (§7.1 H4) |
| `guard-throwaway-script.sh` | idem | idem | Migrar; portar para `.mjs` (portabilidade) |
| `guard-common.js` | idem | `deviakit-core/hooks/lib/` | Migrar |
| `remind-serena.sh` | idem (não referenciado no settings) | — | Morto (Q7): substituído por `guard-shell-grep-serena.js`. Não migra |
| Hooks `curl localhost:<porta>` (vários eventos) | settings.json | **fora do kit** | Específico da máquina (app local). Preservar no merge, não versionar |
| SessionStart `sh $HOME/.git-hooks/_launch` | settings.json | **fora do kit** | Idem: preservar |
| Skills `codex-collaboration`, `codex-review-gate`, `parallel-worktrees`, `pentest-protection` | `~/.claude/skills/` | `deviakit-core/skills/` | Migrar |
| Skill `graphify` | `~/.claude/skills/` | Instalada pelo próprio graphify | Não versionar; `doctor` checa |
| MCP `llm-bridge` (user scope) | `~/.claude/mcp-servers/` + `~/.claude.json` | `mcp-servers/llm-bridge` + `deviakit-core/.mcp.json` | Migrar; chave via env |
| MCP `serena` | `.mcp.json` por projeto | `deviakit init` gera | Por projeto |
| Plugin `superpowers@claude-plugins-official` | enabledPlugins | manifest → instalado | Declarar |
| Plugin `codex@openai-codex` | enabledPlugins | manifest | Declarar |
| Plugin `claude-md-management`, `claude-code-setup` | enabledPlugins | manifest | Declarar |
| Plugin `prompt-caching@ercan-ermis` | enabledPlugins (falha ao conectar) | **removido** | O Claude Code já faz caching; redundante. Reavaliar com métrica |
| `settings.json`: model, effortLevel, theme, includeCoAuthoredBy... | settings.json | `settings.fragment.json` (só o que é preferência portável) | Merge |
| Binários: rtk, uv/uvx, serena, graphify, codex, node | PATH | manifest → instalador | Verificar/instalar |

> **SDD (Q6, resolvido):** a origem é o [GitHub Spec Kit](https://github.com/github/spec-kit). O kit **integra o Spec Kit** em vez de reinventar o fluxo: o CLI `specify` é instalado pelo manifest e `deviakit init` roda o init dele no projeto (§8, S9). O superpowers continua para brainstorming, TDD e debugging, mas o **artefato de spec é o do Spec Kit**, para não haver dois formatos.

---

## 5. Instalador

### 5.1 Comandos

```
install.ps1 [-DryRun] [-Profile minimal|full] [-SkipDeps] [-Yes]
install.sh  [--dry-run] [--profile minimal|full] [--skip-deps] [--yes]
deviakit doctor            # diagnóstico, sem alterar nada
deviakit sync              # reaplica home/ e plugins após git pull
deviakit uninstall         # restaura o primeiro backup (estado antes do 1º install)
deviakit init [--stack auto|dotnet|ts|...]   # dentro de um projeto (§8)
```

- `minimal` = economia + navegação (core, sem adapters, sem DB MCP).
- `full` = tudo que o manifest marca `default: true`.

### 5.2 `deviakit.manifest.json` (fonte única)

```json
{
  "kitVersion": "0.1.0",
  "prereqs": {
    "node": ">=20", "python": ">=3.11", "git": ">=2.40",
    "dotnet": { "version": ">=8", "requiredBy": ["deviakit-dotnet"] }
  },
  "tools": [
    { "name": "rtk",      "check": "rtk --version", "install": { "win": "winget install rtk-ai.rtk", "unix": "curl -fsSL .../rtk/vX.Y.Z/install.sh | RTK_VERSION=vX.Y.Z sh" }, "pin": "x.y.z" },
    { "name": "uv",       "check": "uv --version",  "install": { "win": "winget install astral-sh.uv", "unix": "curl -LsSf https://astral.sh/uv/install.sh | sh" } },
    { "name": "serena",   "check": "serena --help",  "install": { "any": "uv tool install serena-agent@x.y.z" } },
    { "name": "graphify", "check": "graphify --help","install": { "any": "uv tool install graphifyy@x.y.z" } },
    { "name": "ast-grep", "check": "ast-grep --version", "pin": "0.51.3", "optional": true, "install": { "any": "npm i -g @ast-grep/cli@0.51.3" } },
    { "name": "codex",    "check": "codex --version", "install": { "any": "npm i -g @openai/codex@x.y.z" }, "optional": true },
    { "name": "ccusage",  "check": "npx -y ccusage@x.y.z --help", "install": null },
    { "name": "specify",  "check": "specify --version", "pin": "1.4.3", "optional": true, "install": { "any": "uv tool install specify-cli --from git+https://github.com/github/spec-kit.git@v1.4.3" } },
    { "name": "markitdown", "check": "markitdown --version", "pin": "0.1.9", "optional": true, "install": { "any": "uv tool install \"markitdown[docx,pdf,pptx,xlsx]==0.1.9\"" } }
  ],
  "marketplaces": [
    { "name": "claude-plugins-official", "source": "github:anthropics/claude-plugins-official" },
    { "name": "openai-codex", "source": "github:openai/codex-plugin-cc" },
    { "name": "deviakit", "source": "local:${KIT_ROOT}" }
  ],
  "plugins": [
    { "id": "superpowers@claude-plugins-official", "default": true },
    { "id": "claude-md-management@claude-plugins-official", "default": true },
    { "id": "claude-code-setup@claude-plugins-official", "default": false },
    { "id": "codex@openai-codex", "default": true },
    { "id": "deviakit-core@deviakit", "default": true },
    { "id": "deviakit-dotnet@deviakit", "default": false, "enableWhen": "stack:dotnet" },
    { "id": "deviakit-ts@deviakit", "default": false, "enableWhen": "stack:ts" },
    { "id": "deviakit-db@deviakit", "default": false }
  ],
  "envVars": [
    { "name": "GEMINI_API_KEY", "usedBy": "llm-bridge", "required": false },
    { "name": "CONTEXT7_API_KEY", "usedBy": "context7", "required": false },
    { "name": "DEVIAKIT_DB_DSN", "usedBy": "deviakit-db", "required": false, "onlyWhenPlugin": "deviakit-db@deviakit" }
  ]
}
```

Os valores `x.y.z` e os comandos exatos de instalação **devem ser verificados e fixados na implementação**. Não confiar nesta spec para versão nem para nome de pacote. Fixados na Fase 6 (`specs/006-fase-6-ferramentas-externas/research.md`): `specify` 1.4.3, `markitdown` 0.1.9 (só os extras `docx,pdf,pptx,xlsx`, D4) e `ast-grep` 0.51.3, os três `optional`; `onlyWhenPlugin` faz o `doctor` checar a variável só com o plugin habilitado. `deviakit-dotnet`/`ts` com `enableWhen` são habilitados **no escopo do projeto** por `deviakit init`, não globalmente.

### 5.3 Etapas do instalador (ordem)

1. **Pré-checagem**: SO, shell, prereqs. Falta de prereq obrigatório → aborta com instrução. Falta de opcional → aviso.
2. **Backup**: `~/.claude/{CLAUDE.md,RTK.md,settings.json,output-styles,statusline}` e `~/.claude.json` (só a chave `mcpServers`) → `~/.claude/backups/deviakit-<timestamp>/`.
3. **Ferramentas**: para cada `tools[]`: roda `check`; se falhar, `install` (pede confirmação, a não ser com `--yes`). Registra versão instalada.
4. **home/**: copia para `~/.claude/`. **Cópia, não symlink**: symlink no Windows exige Developer Mode ou admin. `deviakit sync` reaplica após `git pull`. Arquivos cujo conteúdo local diverge do último sync → para e mostra diff, não sobrescreve sozinho.
5. **settings.json, merge estruturado** (§5.4).
6. **Marketplaces e plugins**: `claude plugin marketplace add ...` e `claude plugin install ...` (ou escrita de `extraKnownMarketplaces` + `enabledPlugins`, verificar qual é suportado e estável).
7. **MCPs de user scope**: via `claude mcp add --scope user` ou `.mcp.json` do plugin core.
8. **Env vars**: lista as ausentes e mostra como definir (Windows: `setx` / gerenciador de credenciais; Unix: profile). Nunca grava valor.
9. **`deviakit doctor`** no fim, imprimindo o relatório.

### 5.4 Merge de `settings.json`

- O kit **é dono** só das chaves listadas em `settings.fragment.json`, e grava o marcador `"_deviakit": { "version": "...", "owned": [...] }`.
- Hooks: os do kit vivem no plugin core (`hooks/hooks.json`), **não** em settings.json. O merge não toca nos hooks existentes do usuário (ex.: hooks que chamam apps locais, launchers de SessionStart).
- Hooks migrados (rtk, guards): o instalador **remove** do settings.json as entradas idênticas às que o plugin passa a prover, para não rodar duas vezes. A comparação é pelo comando normalizado; o que foi removido fica no log.
- `statusLine`: só é setado se estiver ausente ou se já for do kit.
- **Aceite:** rodar `install` 2× produz `settings.json` byte-idêntico; `uninstall` restaura o original byte-idêntico.

### 5.5 `deviakit doctor`

Checa e imprime ✓/✗ com a correção sugerida:
- binários e versões vs manifest;
- plugins habilitados e marketplaces registrados;
- MCPs respondendo (handshake `initialize` com timeout de 5 s);
- env vars (presença, nunca o valor);
- hooks duplicados (mesmo comando em settings.json e plugin);
- tamanho do CLAUDE.md global vs orçamento (§6.1);
- no diretório atual: Serena configurada, `graphify-out/graph.json` presente e idade vs último commit, `.deviakit/` presente.

Saída em ≤ 40 linhas; `--json` para máquina.

---

## 6. Conteúdo de `home/`

### 6.1 CLAUDE.md global enxuto

**Orçamento:** ≤ 120 linhas e ≤ 6 KB (hoje 13.9 KB). O `doctor` alerta acima disso.

**Fica** (regra curta, vale para toda sessão):
- Comunicação (estilo curto; o detalhe vai para o output style).
- Verificação: teste > script; teste exercita o caminho de produção; build+teste+lint antes de "pronto".
- Diagnóstico: hipótese refutável; 2 tentativas sem hipótese nova = parar; teste que falha antes do fix.
- Premissas explícitas antes de implementar (nova, §7.3 S6).
- Roteamento de ferramentas em **1 tabela de até 6 linhas** (Serena / graphify path / ast-grep / deviakit flow / Explore / Context7). Uma linha por ferramenta, as 6 presentes: Serena e `graphify path` (Fase 2), `deviakit flow` (Fase 5), ast-grep e Context7 (Fase 6), Explore (Fase 2, D5).
- Ponteiros de uma linha para as skills ("delegação ao Codex → skill `codex-collaboration`").
- Engineering/Architecture/Config/Secrets: **condensar** para bullets de 1 linha (hoje são seções inteiras).

**Sai para skill** (carga sob demanda):

| Bloco atual | Destino |
|---|---|
| Codex + Contrato de delegação | skill `codex-collaboration` (já existe; absorve o contrato) |
| Gemini (contexto grande) | skill `large-context-gemini` |
| Serena obrigatória (texto longo) | o hook `guard-*` já impõe; fica 1 linha + skill `code-navigation` |
| Graphify (tabela, install) | skill `code-navigation` |
| RTK (lista de comandos) | `RTK.md` já existe; o hook reescreve sozinho. Do CLAUDE.md sai a lista inteira |
| Security Review / Performance Review | skills `security-checklist` / `performance-checklist` |
| UI/UX, SEO | skill `web-ui-checklist` |
| Projetos .NET no Google Drive (bloco de pasta sincronizada) | skill genérica `dotnet-gdrive-artifacts` (pasta sincronizada = Drive/OneDrive/Dropbox, lista `guards.syncedPaths`) + hook H12 (Fase 2, D6): hook opcional que detecta `dotnet build` em pasta de `guards.syncedPaths` sem `--artifacts-path` e bloqueia com a correção |

**Aceite:** nenhuma regra é perdida. Cada regra removida aparece numa skill, hook ou teste, e há uma tabela de rastreio em `docs/components/claude-md-migration.md`.

### 6.2 Output style `terse`

- Respostas curtas, diretas, bullets e diffs no lugar de prosa; sem resumo repetido.
- Exceções explícitas: explicar risco, bloqueio, tradeoff e decisão não óbvia.
- Mantém as seções do system prompt de engenharia (não usar estilo que remova instruções de código).
- **Verificar:** suporte a `keep-coding-instructions` (ou equivalente) no frontmatter do output style.
- Ativado via `settings.json` → `outputStyle: "terse"`.
- **Fase 2 (D1):** arquivo em `home/output-styles/terse.md` (nível usuário, não no plugin). `name: terse` explícito; `outputStyle` é **case-sensitive** (valor sem match cai no Default em silêncio). Estilos são lidos na inicialização; trocar no meio da sessão invalida o prompt cache da 1ª mensagem seguinte.

### 6.3 Statusline

Uma linha: `branch* | ctx 43% | $0.82 | model | dossiê: <feature>`.
- Fonte: JSON de entrada da statusline (modelo, custo, transcript) + `git` + `.deviakit/active-dossier`.
- Cor de alerta para ctx ≥ 60% (sugerir `/compact`) e ≥ 80% (sugerir `/clear` + dossiê).
- Executa em < 150 ms; sem rede. **Orçamento de latência (Fase 2, D3):** "< 150 ms" = trabalho próprio ≤ 150 ms, fora o startup do Node; o Claude Code debounça (300 ms) e cancela execuções em andamento, então a statusline não bloqueia. 1 única chamada git (D4). O dispatcher único de hooks foi avaliado e **não adotado** (`docs/components/hook-latency.md`, D12).

---

## 7. Plugin `deviakit-core`

### 7.1 Hooks

Regras comuns a todos os hooks:
- Node ≥ 20, ESM, **sem dependências npm** (só stdlib) → nada para instalar.
- Entrada pelo stdin (payload do Claude Code); saída pelo protocolo de hooks (JSON com `hookSpecificOutput` / `decision`).
- Timeout próprio < timeout do hook; erro → fail-open + linha em `~/.claude/deviakit/logs/hooks.log` (rotação de 1 MB).
- Cada hook tem `*.test.mjs` (node:test) com payloads reais gravados em `fixtures/`.
- Config lida de `.deviakit/config.json` (projeto) > `~/.claude/deviakit/config.json` (global) > defaults no código (§9).

| ID | Evento / matcher | Comportamento | Bloqueia? |
|---|---|---|---|
| **H1** rtk-rewrite | PreToolUse `Bash` | Delega a `rtk hook claude` (existente). Se o rtk está ausente → no-op | Não |
| **H2** guard-grep-symbol | PreToolUse `Grep` | Migrado. Busca de símbolo em arquivo de código com Serena disponível → nega e sugere `find_symbol`. Texto literal, não código e Serena fora → libera | Sim (com motivo) |
| **H3** guard-shell-grep | PreToolUse `Bash\|PowerShell` | Migrado. Idem para `grep/rg/Select-String` no shell | Sim |
| **H4** guard-read | PreToolUse `Read` | Migrado e ampliado: (a) código grande lido inteiro → nega e sugere localizar antes (atual); (b) **novo**: binário/documento pesado (`.bin`, `.docx`, `.pdf`, `.zip`, imagem > 1 MB, qualquer arquivo > `maxReadBytes`) sem pedido explícito → nega com motivo. Exceção: PDF/imagem com `pages`/pedido do usuário | Sim |
| **H5** guard-throwaway | PreToolUse `Write` | Migrado (portado de .sh para .mjs). Script descartável fora do scratchpad → nega e sugere teste | Sim |
| **H6** session-brief | SessionStart `startup\|resume\|clear\|compact` | Injeta ≤ 40 linhas: branch, `git status --short` resumido, `git diff --stat` (top 10), dossiê ativo (§7.3 S2: objetivo, próximos passos, pendências), idade do grafo vs HEAD, lições recentes do projeto (top 3 de `.deviakit/lessons.md`). Em `compact`: reinjeta o dossiê ativo | Não |
| **H7** graph-refresh | PostToolUse `Edit\|Write\|MultiEdit` | Marca "sujo" em `.deviakit/state/graph-dirty`. Não roda graphify a cada edição | Não |
| **H8** impact-brief | PreToolUse `Edit\|MultiEdit` (1ª edição por arquivo na sessão) | Monta resumo de impacto do arquivo (§7.4) e entrega à IA **antes** da edição. Modo padrão `denyOnce` (Q2 resolvido): `deny` na 1ª tentativa com o resumo no motivo; a 2ª passa. `additionalContext` existe no PreToolUse, mas chega ao modelo junto do resultado da ferramenta, isto é, depois da edição; fica como `impactBrief.mode = "additionalContext"`. Só nega quando há impacto (chamadores ≥ `minCallers` ou aresta de fronteira no arquivo). Estado por sessão em `state/<session_id>.impact.json` (`validSessionId` da Fase 3) | Sim, 1× por arquivo (`denyOnce`) |
| **H9** change-tracker | PostToolUse `Edit\|Write\|MultiEdit` | Acrescenta o arquivo a `state/<session_id>.changed` (usado por H10 e H11). Só acrescenta, nunca trunca: H10 guarda o cursor de verificadas em `<session_id>.verify.json`. `session_id` fora de `^[A-Za-z0-9_-]{1,128}$` → nada é gravado (fail-open, log) | Não |
| **H10** verify-gate | Stop | Se há arquivos alterados desde a última verificação: roda o **verificador do stack** (§8.2: typecheck + testes afetados), com orçamento `verifyGate.timeoutSec` (default 180 s, teto 570 s; `hooks.json` declara `timeout: 600` e o hook tem watchdog próprio de 590 s). Falha → `decision: block` com saída resumida (≤ 30 linhas, só erros); a IA corrige no mesmo turno. **Rodada**: o payload do Stop traz `stop_hook_active`; `!== true` inicia cadeia nova (rodada 0), cada falha incrementa, `round <= maxRounds` (2) bloqueia, acima disso libera com aviso (`systemMessage`) e as alterações seguem pendentes para o próximo turno; sem o campo, o contador persistido decide. Estouro de tempo → mata a árvore de processos, libera com aviso, não conta rodada. Cada execução com efeito grava em `hooks.log` `outcome` (`pass\|fail\|giveup\|timeout`) e `round`. Graph dirty → roda `graphify update .` em background (independe de `verifyGate.enabled`) | Sim (limitado) |
| **H11** lesson-nudge | UserPromptSubmit | Heurística: prompt com sinal de correção ("não é isso", "errado", "de novo", "you broke", lista configurável pt/en) **após** a IA ter editado algo → injeta 1 linha: "Correção detectada: ao terminar, aplicar skill `lesson-loop`". Substring sem diferenciar maiúsculas; prompt que começa com `/` é ignorado. A linha `decision: 'context'` no `hooks.log` é o contador de retrabalho (§7.6) | Não |
| **H12** dotnet-gdrive (opcional) | PreToolUse `Bash\|PowerShell` | `dotnet build/test` com cwd em caminho sincronizado (lista `guards.syncedPaths`, definida por máquina) sem `--artifacts-path` → nega com o comando corrigido | Sim |

**Ordem de PreToolUse em Bash:** H12 → H3 → H1 (guards antes da reescrita).

**Aceites dos hooks:**
- Cada hook: testes cobrindo libera / bloqueia / fail-open (binário ausente, JSON inválido, timeout).
- H10: com um teste falhando de propósito numa fixture de projeto, o Stop bloqueia com ≤ 30 linhas contendo o nome do teste; após a correção, libera; na 3ª falha seguida (`maxRounds: 2`), libera com aviso.
- H8: em fixture, a 1ª edição de `Foo.cs` recebe resumo com os chamadores corretos; a 2ª edição do mesmo arquivo na mesma sessão não recebe nada.
- Latência p95: hooks Pre/Post ≤ 300 ms (exceto H8 com cache frio ≤ 1.5 s); H6 ≤ 1 s.

### 7.2 Comandos (slash)

Finos: só chamam o CLI e formatam.
- `/dk-flow <símbolo|rota>` → `deviakit flow`
- `/dk-impact <símbolo|arquivo>` → `deviakit impact`
- `/dk-dossier [nome]` → cria/ativa dossiê (skill S2)
- `/dk-lesson` → skill `lesson-loop`
- `/dk-metrics [--since 7d]` → `deviakit metrics`

Os comandos vêm do plugin e são namespaced: o nome invocável é `/deviakit-core:dk-<nome>` (a forma curta `/dk-<nome>` só vale sem colisão). Arquivos em `plugins/deviakit-core/commands/`. `dk-metrics` roda `node "${CLAUDE_PLUGIN_ROOT}/../../cli/bin/deviakit.mjs" metrics $ARGUMENTS`, o que só funciona com o plugin carregado de marketplace local; em marketplace remoto o comando orienta rodar o CLI do clone.
- `/dk-doctor` → `deviakit doctor`

### 7.3 Skills

Cada skill: `SKILL.md` com `description` de gatilho precisa, corpo ≤ 200 linhas e referências em arquivos separados (carga progressiva).

| ID | Skill | Gatilho | O que faz |
|---|---|---|---|
| S1 | `context-bootstrap` | "preparar projeto para IA", 1ª sessão sem `.deviakit/` | Gera **CLAUDE.md por módulo** (≤ 40 linhas cada: responsabilidade, entry points, dependências, invariantes, "não mexer", comandos de teste) e **memórias Serena de fluxo** (`flow-<nome>`: cadeia de símbolos ponta a ponta). Usa Graphify (`GRAPH_REPORT.md`, communities) + boundaries para decidir os módulos. Não inventa: invariante sem evidência no código/teste/doc é marcada `(a confirmar)` |
| S2 | `feature-dossier` | iniciar/retomar feature, `/dk-dossier` | Mantém `.deviakit/dossiers/<feature>.md` com **só o estado vivo**: o objetivo e os requisitos ficam na spec do Spec Kit (link, não cópia). Contém decisões tomadas durante a implementação (com porquê), arquivos tocados, testes, premissas, pendências, próximo passo e tarefa atual do `tasks.md`. Grava `.deviakit/active-dossier`. Atualizado ao fim de cada etapa. É o que H6 reinjeta |
| S3 | `impact-analysis` | antes de mudar assinatura, contrato, comportamento público ou código com > N chamadores | Roteiro: contrato (tipos, nulidade, exceções, efeitos, ordem) → chamadores (Serena + `deviakit impact`) → fronteiras (HTTP/DI/fila) → testes que cobrem → invariantes (memórias, lessons) → lista de riscos. Saída padronizada de ≤ 25 linhas |
| S4 | `lesson-loop` | correção do usuário, H11, `/dk-lesson` | 1) causa raiz em 1 frase; 2) classifica (`falta-de-contexto`, `contrato-mal-entendido`, `api-errada`, `premissa-errada`, `regra-ignorada`, `requisito-ambíguo`); 3) escolhe **o lugar mais forte possível**: teste > regra de lint/arquitetura > hook > CLAUDE.md do módulo > memória Serena > `.deviakit/lessons.md`; 4) aplica; 5) registra em `.deviakit/lessons.md` no formato `## AAAA-MM-DD · <classe> · <título>` seguido de 3 bullets (`causa`, `aplicada em`, `escopo`; contrato em `specs/003-fase-3-feedback-licao/contracts/lessons-format.md`, parser único `hooks/lib/lessons.mjs`); mais nova no fim; se houver `graphify-out/` e a lição se liga a símbolos, grava também `graphify save-result --outcome corrected` (opcional, `lessons.md` segue a fonte). Lição global (vale para qualquer projeto) → propõe PR no DevIAKit (não aplica sozinho) |
| S5 | `characterization-test` | refatorar/alterar código legado sem teste | Escreve testes que congelam o comportamento atual (golden/snapshot), confirma que passam, só então altera |
| S6 | `assumptions-first` | antes de implementar em tarefa não trivial | Lista premissas verificáveis ("X nunca é nulo porque Y") e verifica cada uma com ferramenta (Serena/teste/schema). Premissa não verificada → pergunta ao usuário ou marca risco |
| S7 | `code-navigation` | busca de código, "onde está", "quem chama", "como chega" | Tabela de roteamento (Serena / graphify path / ast-grep / deviakit flow / Explore subagent) + receitas de ast-grep por linguagem |
| S8 | `architecture-rules` | `deviakit init` ou pedido | Gera regras de arquitetura **como teste**: .NET → ArchUnitNET/NetArchTest; TS → dependency-cruiser. Regras derivadas das camadas detectadas, revisadas pelo usuário antes de commitar |
| S9 | `spec-driven` | nova feature / mudança de comportamento | **Ponte para o Spec Kit**, sem duplicar seus comandos: (1) garante que o projeto tem Spec Kit (senão sugere `deviakit init`); (2) segue o fluxo dele: constitution → specify → clarify → plan → tasks → implement (nomes exatos dos slash commands conferidos na versão fixada); (3) acrescenta o que o Spec Kit não impõe: **testes de aceite escritos antes da implementação**, a partir dos critérios da spec; S6 `assumptions-first` antes do plan; S3 `impact-analysis` sobre os símbolos que o plan toca; (4) aponta o dossiê ativo (S2) para a pasta da feature no Spec Kit. A **constitution** do projeto é gerada a partir das regras do CLAUDE.md global (verificação, diagnóstico, arquitetura), para as duas fontes não divergirem |
| — | migradas: `codex-collaboration`, `codex-review-gate`, `parallel-worktrees`, `pentest-protection`, `large-context-gemini`, `security-checklist`, `performance-checklist`, `web-ui-checklist`, `dotnet-gdrive-artifacts` | — | Conteúdo atual, sem mudança de comportamento |

### 7.4 Formato do impact-brief (H8 / S3 / `deviakit impact`)

```
IMPACT Foo.cs  (graph: 2h, boundaries: 2h)
símbolos públicos: ProcessFile(string path, CancellationToken) -> Task<Result>
chamadores (5): ReceiveController.Post [HTTP POST /api/receive], WorkerJob.Run, ... (+2)
fronteiras: DI IFileProcessor->FileProcessor (Scoped) | publica: file.converted
testes: FileProcessorTests (4), ReceiveFlowTests (1)
invariantes/lições: "path sempre absoluto (lesson 2026-11-12)"
```

- ≤ 12 linhas, sem corpo de código.
- Chamadores vêm de `graphify affected <símbolo> --graph .deviakit/graph.merged.json --depth 1` (§8.1), com fallback para `graphify-out/graph.json`.
- Fontes: `.deviakit/graph.merged.json`, `.deviakit/boundaries.json`, `.deviakit/testmap.json`, `.deviakit/lessons.md`, memórias Serena (por nome do arquivo/módulo).
- Fonte ausente → a linha some (não falha). Índice mais velho que o arquivo → marca `(desatualizado)`.

### 7.5 MCPs do core (`.mcp.json` do plugin)

| MCP | Uso | Config | Default |
|---|---|---|---|
| `context7` | Docs atuais de bibliotecas; evita API alucinada | versão fixada; `CONTEXT7_API_KEY` opcional | ligado |
| `ast-grep` | Busca estrutural | **CLI** (decidido, D2 da Fase 6): `ast-grep` 0.51.3 via Bash, receitas na skill `code-navigation`; MCP não entra sem ganho medido | CLI (sem MCP) |
| `llm-bridge` | Gemini para contexto grande (migrado) | `node ${CLAUDE_PLUGIN_ROOT}/../../mcp-servers/llm-bridge/server.mjs`; `GEMINI_API_KEY` | ligado se a chave existe |
| `serena` | **Não** no core: é por projeto (`deviakit init`), porque precisa de `--project` | — | — |
| Microsoft Learn MCP | Docs .NET/Azure | no plugin `deviakit-dotnet` | ligado com o adapter |
| `deviakit-db` (DBHub 2.1.0) | Schema read-only: tabelas, colunas, FKs, índices | plugin próprio; DBHub só via TOML (`dbhub.toml` com `readonly = true` em `execute_sql`; sem `explain_sql`, `health_check` nem custom tool); DSN só por `DEVIAKIT_DB_DSN`; Node >= 22.5; **usuário de banco só com SELECT em catálogo** (o `readonly` é guardrail, não garantia) | opt-in por projeto (`deviakit init --with-db`) |

**Higiene:** `deviakit init` grava, no `.claude/settings.json` do projeto, quais MCPs ficam desligados naquele projeto (ex.: Claude Docs, DB): `deniedMcpServers` (`[{ "serverName": "<nome>" }]`, lista de `mcpHygiene.deny`); `disableClaudeAiConnectors: true` desliga todos os conectores claude.ai de uma vez. Não `disabledMcpjsonServers`/`enabledMcpjsonServers`: esses só aprovam servidores do `.mcp.json` do projeto, não pegam MCP de plugin nem conector claude.ai (Fase 6, D1; fonte: `code.claude.com/docs/en/settings-reference`).

### 7.6 Medição

**`deviakit metrics [--since 7d] [--project <path>] [--json]`**

Lê `~/.claude/projects/**/*.jsonl` (transcripts locais; nada sai da máquina) e reporta por sessão/projeto/dia:
- tokens de entrada/saída/cache-read/cache-write (o mesmo que o ccusage; o ccusage serve de referência cruzada);
- **taxa de cache hit** = cache_read / (input + cache_read + cache_write) — o write é o miss real; sem ele a taxa fica ~100% sempre (medido na Fase 0);
- contagem de tool calls por tipo; `Read` sem offset em arquivo > 300 linhas; bytes devolvidos por `Bash`;
- bloqueios dos guards (do `hooks.log`; lê `hooks.log.1` + `hooks.log`, para a rotação de 1 MiB não perder dado);
- **taxa de retrabalho** = prompts com sinal de correção (mesma lista do H11) após edição ÷ prompts após edição;
- rodadas do verify-gate (falhas pegas antes do usuário): `verifyRounds = { runs, failures, fixedInTurn, giveUps, timeouts }` por `outcome` das linhas `hook: 'verify-gate'`; `fixedInTurn` = `pass` com `round >= 1`; `rework.nudges` = linhas `lesson-nudge` com `decision: 'context'`. A lista de correção é `lessonNudge.correctionPatterns`, a mesma função do H11.

**Baseline:** `deviakit metrics --baseline` grava `~/.claude/deviakit/baseline.json`. Relatórios seguintes mostram o delta.

**Aceite:** sobre uma fixture de transcript com contagens conhecidas, os números batem exatamente (teste).

---

## 8. Por projeto: `deviakit init`

Rodado na raiz de um projeto. Idempotente.

1. Detecta stacks (`*.sln/*.csproj` → dotnet; `package.json` + `tsconfig.json` → ts; `pyproject.toml` → python [futuro]).
2. Habilita os plugins de adapter no `.claude/settings.json` **do projeto**.
3. Serena: cria `.serena/project.yml` se ausente; adiciona `serena` ao `.mcp.json` do projeto.
4. Graphify: `graphify install --project`, `graphify . --code-only`, `graphify hook install`.
4a. Spec Kit: se o projeto não tem a estrutura dele, roda o init do `specify` para Claude Code no diretório atual (flags exatas conferidas na versão fixada) e gera a constitution a partir das regras globais (S9). Projeto que já tem → não toca.
4b. Documentos pesados (§8.3): se existem `.docx/.pdf/.pptx/.xlsx` relevantes, oferece `deviakit docs-ingest`.
5. Cria `.deviakit/`:
   ```
   .deviakit/
   ├─ config.json        # versionado
   ├─ lessons.md         # versionado
   ├─ dossiers/          # versionado (decisão do time) ou ignorado
   ├─ boundaries.json    # gerado, ignorado no git
   ├─ testmap.json       # gerado, ignorado
   └─ state/             # ignorado
   ```
6. Atualiza `.gitignore` (bloco delimitado `# >>> deviakit` / `# <<< deviakit`).
7. Roda `deviakit index` (§8.1) se houver adapter.
8. Sugere (não executa) a skill `context-bootstrap` e a `architecture-rules`.

**Aceite:** em fixture com projeto .NET + TS, `init` 2× não gera diff na 2ª execução; `doctor` dentro do projeto fica todo ✓.

### 8.1 Índice de fronteiras (`deviakit index`)

#### Problema

Serena responde "onde" e "quem referencia" dentro de uma linguagem. Graphify responde caminhos no AST. **Nenhum dos dois liga:** DI (interface → implementação registrada), HTTP (rota do servidor ↔ chamada no cliente), mensageria (publisher ↔ consumer) e config (chave ↔ quem lê).

#### Esquema `boundaries.json` (núcleo, agnóstico de stack)

```json
{
  "version": 1,
  "generatedAt": "ISO-8601",
  "commit": "<sha>",
  "nodes": [
    { "id": "cs:Acme.Core.Services.FileProcessor", "kind": "type", "file": "Acme.Core/Services/FileProcessor.cs", "line": 12, "lang": "cs" },
    { "id": "http:POST /api/receive", "kind": "route" },
    { "id": "msg:file.converted", "kind": "topic" },
    { "id": "cfg:Converter:Enabled", "kind": "config" }
  ],
  "edges": [
    { "from": "cs:IFileProcessor", "to": "cs:FileProcessor", "kind": "di_binds", "meta": { "lifetime": "Scoped", "at": "Program.cs:44" } },
    { "from": "cs:ReceiveController.Post", "to": "http:POST /api/receive", "kind": "http_serves" },
    { "from": "ts:api/receive.ts#send", "to": "http:POST /api/receive", "kind": "http_calls", "meta": { "confidence": "exact|template|guess" } },
    { "from": "cs:WorkerJob.Run", "to": "msg:file.converted", "kind": "publishes" },
    { "from": "msg:file.converted", "to": "cs:ConvertedHandler.Handle", "kind": "consumes" },
    { "from": "cs:ConverterOptions", "to": "cfg:Converter:Enabled", "kind": "reads_config" }
  ]
}
```

- `kind` de aresta é um conjunto fechado (enum no código).
- `confidence` é obrigatório onde há heurística (rota montada por string). Arestas `guess` aparecem marcadas em toda saída.
- Ids de símbolo usam o nome qualificado que a Serena aceita em `find_symbol`, para encadear sem tradução.

#### Adapters

| Adapter | Tecnologia | Extrai |
|---|---|---|
| `adapters/dotnet` | Ferramenta .NET com Roslyn 5.6.0 (`Microsoft.CodeAnalysis.Workspaces.MSBuild`), saída JSON | `services.Add{Singleton,Scoped,Transient}<I,T>()`, `AddHostedService`, `TryAdd*`; atributos `[Route]/[Http*]` + minimal APIs `Map{Get,Post,...}`; publish/consume (MassTransit, `Channel<T>`, portas próprias do projeto via **padrões configuráveis** em `.deviakit/config.json`); `IOptions<T>` + `GetSection("...")` |
| `adapters/ts` | Node + ts-morph 28.0.0 | `fetch/axios/ky/$http` com URL literal ou template (normalização `/api/x/${id}` → `/api/x/{id}`); clientes gerados (OpenAPI) por padrão de import |
| futuros | python (ast), go | — |

**Contrato do adapter:** cada `adapters/<lang>/adapter.json` declara `lang`, `detect`, `inputs`, `exclude` e o comando; a lógica de H8 e `deviakit impact` fica em `plugins/deviakit-core/hooks/lib/` (lib compartilhada com o CLI). Executável que recebe `--root <dir> --config <json>` e escreve `boundaries.<lang>.json` no esquema acima. O núcleo faz o merge, une rotas server↔client e valida o esquema. Novo stack = novo adapter, sem mudar o núcleo.

**Pasta sincronizada (Drive/OneDrive):** se o projeto estiver num caminho de `guards.syncedPaths`, o adapter .NET compila com `--artifacts-path` no temp.

#### Integração com Graphify (Q3, verificado em 2026-11-17 com graphifyy 0.9.63; contrato da Fase 5 fixado em 0.9.65, `path`/`affected` sem `--json`)

**O que foi testado** (grafo real de 9.332 nós / 18.446 arestas, formato networkx node-link: `nodes`, `links`, `hyperedges`, `built_at_commit`):

| Teste | Resultado |
|---|---|
| `graphify merge-graphs base.json ext.json` | ✗ **Não serve.** É merge *cross-repo*: prefixa cada id com a tag do repo (`repo::`, `repo-2::`), então a aresta externa cria nós-fantasma e não liga aos nós existentes |
| Injeção direta: copiar `graph.json` + acrescentar nós/links no mesmo formato | ✓ `graphify path --graph <cópia>` atravessa a aresta injetada (`CommManagerPageKey --calls [INFERRED]--> POST /api/x`) |
| `graphify affected <handler> --graph <cópia>` | ✓ atravessa ao contrário: do handler C# chega no chamador TS **através da rota HTTP** |
| Relation customizada (`http_calls`) | ✗ `affected` filtra por uma lista fixa de relations (`calls, references, imports, implements, uses, ...`); relation desconhecida é ignorada sem `--relation` |
| `path` com id cru como argumento | ⚠ resolveu mal um id; com label resolveu certo. Usar label único ou validar a resolução no `flow` |

**O que o graphify já cobre e não precisa ser refeito:**
- **C# interface → implementação:** o resolver `csharp_dispatch` cria `dispatches_to` (INFERRED) quando há **exatamente 1** implementação (23 arestas no grafo testado). O adapter DI só precisa cobrir o resto: várias implementações, registro explícito/Scrutor, lifetime, `AddHostedService`, factories. A regra do CLAUDE.md global "DI não vira aresta" está **parcialmente desatualizada** e deve ser corrigida na Fase 2. *Regra DI corrigida na Fase 2 (skill `code-navigation`, D11): 1 implementação → `graphify path` atravessa via `dispatches_to [INFERRED]`; demais casos → Serena `find_implementations`.*
- **Impacto reverso:** `graphify affected X --depth N`. O H8/`deviakit impact` **usa** esse comando em vez de reimplementar a travessia.
- **Ciclo de feedback do grafo:** `graphify save-result --outcome useful|dead_end|corrected` + `graphify reflect` → `LESSONS.md`. Avaliar na Fase 3 se o S4 `lesson-loop` grava aqui também (lições ligadas a nós do grafo).
- **Schema Postgres:** `graphify extract --postgres DSN` (tabelas, views, funções, FKs; sem colunas). Complementa, sem substituir, o MCP de schema (§7.5).
- `scip_ingest` existe, mas "not wired to the CLI" nesta versão. Não depender dele.

**Decisão (ADR 0001):**
1. `deviakit index` gera `.deviakit/graph.merged.json` = cópia de `graphify-out/graph.json` + nós/arestas do `boundaries.json`. **Nunca altera `graphify-out/graph.json`**: o `graphify update` e o merge-driver o sobrescrevem.
2. As arestas injetadas usam **relations que o graphify já conhece** (`calls`, `implements`, `references`) e guardam o tipo real em `context` (`http_calls`, `http_served_by`, `di_binds`, `publishes`, `consumes`, `reads_config`), com `_origin: "deviakit"`, `confidence` e `confidence_score`. Assim `path` e `affected` funcionam sem flag.
3. **Direção semântica** (sem ela não há caminho dirigido): `cliente --calls(http_calls)--> rota --calls(http_served_by)--> handler`; `interface --implements(di_binds)--> impl`; `publisher --calls(publishes)--> tópico --calls(consumes)--> handler`.
4. Ids de nó novo seguem o padrão do graphify (snake_case normalizado); a rota vira nó `http_<método>_<path_normalizado>` com label `MÉTODO /path`.
5. Regenerado quando `graph.json` (`built_at_commit`) ou `boundaries.json` muda. H10 dispara em background.
6. `deviakit flow/impact` chamam `graphify path/affected --graph .deviakit/graph.merged.json` e só pós-processam a saída (marcam `guess`, cortam ≤ 25 linhas).
7. **Risco:** formato do graph.json muda entre versões do graphify. Mitigação: versão do graphify fixada no manifest + teste de contrato que injeta 1 aresta e roda `path`/`affected` a cada atualização de versão.

**Aceite do ADR (teste automatizado):** fixture de grafo pequeno + boundaries → `path cliente handler` retorna a cadeia de 2 saltos via rota; `affected handler` lista o cliente; `graph.json` original fica byte-idêntico.

#### Consultas (CLI; MCP opcional depois)

```
deviakit flow <origem> [<destino>]   # cadeia ponta a ponta; sem destino = expansão até fronteira externa
deviakit impact <símbolo|arquivo>    # formato §7.4
deviakit impl <interface>            # DI: implementações + lifetime + onde registra
deviakit route <método> <path>       # servidor, clientes, DTOs
deviakit tests-for <arquivo|símbolo> # via testmap
```

Saída padrão ≤ 25 linhas; `--json` para máquina. **CLI e não MCP** em primeiro lugar: zero custo de schema e chamada via Bash (filtrada pelo RTK se aplicável). Só vira MCP se a medição mostrar uso frequente e ganho.

**Aceites:**
- Fixture .NET (Controller + DI + Worker + handler) e fixture TS (cliente fetch): `deviakit route POST /api/receive` retorna o controller, os 2 chamadores TS e o DTO.
- `deviakit impl IFileProcessor` retorna a implementação, o lifetime e a linha do registro.
- `deviakit flow ReceiveController.Post ConvertedHandler.Handle` retorna a cadeia com ≥ 1 aresta `di_binds` e 1 `publishes/consumes`.
- Indexação incremental: re-rodar sem mudança de arquivo < 2 s (cache por hash de arquivo).

### 8.2 Mapa teste ↔ código (`testmap.json`) — fase tardia

- .NET: cobertura por classe de teste (uma execução de `dotnet-coverage collect -f cobertura` sobre `dotnet test --no-build --filter FullyQualifiedName~<classe>` por classe), mapeando classe de teste → arquivos/métodos cobertos. `dotnet-coverage` 18.12.0 é ferramenta opcional fixada no manifest (`dotnet tool install -g dotnet-coverage --version 18.12.0`); não exige `coverlet` no csproj do usuário. Granularidade por classe e não por método de teste (Fase 7, D1): é a menor unidade que `--filter` aceita de forma estável sem centenas de execuções.
- TS: vitest (senão jest) com cobertura por arquivo de teste, usando o pacote de cobertura do próprio projeto; nada é instalado no projeto analisado.
- Fallback heurístico (sem ferramenta, ou coleta que falhou): regex em Node sobre os símbolos declarados no arquivo de código, procurados nos arquivos de teste (Fase 7, D4). Roslyn/ts-morph ficam como ganho de precisão opcional futuro; sobre-seleção é aceita, sub-seleção não.
- Módulos (Fase 7, D8): leitura e seleção (`selectTests`) em `plugins/deviakit-core/hooks/lib/` (o H10 roda do cache do plugin); geração em `cli/src/testmap/`, com módulos de stack em `cli/src/testmap/stacks/{dotnet,ts}.mjs`. Hooks nunca geram cobertura.
- Gerado no CI (caro) ou sob demanda (`deviakit index --tests`, incremental por hash de arquivo); o hook H10, `deviakit tests-for <arquivo|símbolo>` e o impact brief usam a mesma função de seleção para "testes afetados". Configuração em `testmap.*` (§9); acima de `testmap.staleAfterDays` a seleção e o `doctor` (`project:testmap`) avisam.
- Sem testmap → H10 cai para: testes do projeto do arquivo alterado (.NET: projeto de teste que referencia o csproj; Node/TS: `scripts.test` do `package.json` ou runner local detectado — `vitest related <files>`, `jest --findRelatedTests`, `node --test` —, sempre pelo binário local, sem `npx` e sem shell). Verificador sem runner detectado → só typecheck.

**Verificadores por stack (usados em H10):**

| Stack | Typecheck | Testes afetados |
|---|---|---|
| dotnet | `dotnet build <csproj afetado> -v q -clp:ErrorsOnly --artifacts-path <temp>` | `dotnet test <testproj> --filter <do testmap> --artifacts-path <temp> --logger "console;verbosity=minimal"` |
| ts | `tsc --noEmit -p <tsconfig mais próximo>` (incremental) | `vitest related <arquivos> --run` / `jest --findRelatedTests` |

Os comandos ficam no verificador do stack (`hooks/lib/verifiers/`), configuráveis em `.deviakit/config.json` por `verifyGate.commands` (§9).

### 8.3 Documentos pesados → Markdown (`deviakit docs-ingest`)

**Problema:** specs, contratos e relatórios em `.docx/.pdf` (vários MB) são ilegíveis para a IA de forma barata. Ou ela lê o binário inteiro, ou ignora uma fonte de requisito.

- Converte uma vez para Markdown com **MarkItDown** (Microsoft; alternativa: Docling, para PDF com tabelas complexas) em `docs/_ingested/<nome>.md`, com cabeçalho de origem, hash do arquivo e data.
- Divide por heading em arquivos ≤ 400 linhas e gera `docs/_ingested/INDEX.md` (título → arquivo → resumo de 1 linha).
- Grep/Read/`INDEX.md` trabalham em texto. O Graphify **não** indexa esses `.md`: o `init` usa `graphify . --code-only`, e indexar documento exige modo com LLM/chave (Fase 6, D12).
- Reconverte só se o hash mudar. O H4 (guard-read) sugere o `.md` ingerido quando a IA tenta ler o binário.
- **Aceite:** um `.docx` de fixture com 3 seções gera 3 arquivos + INDEX; rodar 2× sem mudança não reescreve nada; H4 sugere o `.md` correto.

### 8.4 Busca semântica / RAG — **não incluído (decisão)**

Avaliado e **rejeitado para código**. Ver ADR `docs/decisions/0002-no-rag-for-code.md`:
- Para código, busca exata (símbolo via Serena, estrutura via ast-grep, caminho via Graphify) é mais precisa que embeddings. Chunk de embedding corta função no meio, fica desatualizado a cada edição e devolve "parecido" quando o que a IA precisa é "exato". Agentes de código atuais (incluindo o Claude Code) usam busca agêntica, não RAG.
- Elasticsearch, Neo4j ou vector DB = servidor para manter em cada máquina, contra o objetivo de portabilidade. Ganho sobre `ripgrep` + grafo local: nenhum mensurável num repo local.
- Docs já viram texto indexável por §8.3 + Graphify.

**Gatilho para reabrir** (medido pelo `deviakit metrics`): se ≥ 20% das tarefas tiverem ≥ 5 buscas sem resultado útil antes de achar o alvo ("busca por conceito", quando não se sabe o nome), avaliar **SQLite FTS5 + sqlite-vec** local (arquivo único, sem servidor) indexando dossiês, lições, docs ingeridos e memórias Serena de **todos** os projetos: busca cross-projeto de "já resolvi isso antes?". Código continua fora.

---

## 9. Configuração

Precedência: `.deviakit/config.json` (projeto) > `~/.claude/deviakit/config.json` (global) > defaults no código. Validada por JSON Schema (`cli/schema/config.schema.json`); config inválida → `doctor` acusa, hooks usam defaults e logam.

```json
{
  "guards": {
    "readLargeCodeLines": 300,
    "maxReadBytes": 262144,
    "binaryExtensions": [".bin", ".docx", ".xlsx", ".pdf", ".zip", ".exe", ".dll"],
    "syncedPaths": []   // default vazio no repo público; cada máquina define o seu no config global local
  },
  "impactBrief": { "enabled": true, "mode": "denyOnce|additionalContext", "minCallers": 1 },   // default "denyOnce" (Q2)
  "verifyGate": { "enabled": true, "timeoutSec": 180, "maxRounds": 2,
    "commands": {}   // { "<stack>": { "typecheck": [argv] | null, "tests": [argv] | null } }; {project} {files} {artifacts}; null desliga o passo
  },
  "lessonNudge": { "enabled": true, "correctionPatterns": ["não é isso", "errado", "de novo", "não funcionou", "wrong", "broke"] },
  "sessionBrief": { "maxLines": 40 },
  "boundaries": {
    "dotnet": { "messagePatterns": [{ "publish": "IReceivedFileSink.Notify*", "topicFrom": "typeName" }] },   // default messagePatterns: []; campo `consume` opcional; topicFrom ∈ typeName|typeArg|firstArgLiteral
    "ts": { "httpClients": ["fetch", "axios", "api.*"] }
  },
  "testmap": { "enabled": true, "staleAfterDays": 14, "heuristicFallback": true,   // §8.2; enabled=false → comportamento sem testmap
    "dotnet": { "coverageTool": "dotnet-coverage", "maxFilterClasses": 50, "coverageTimeoutSec": 900 },   // > maxFilterClasses → projeto de teste inteiro
    "ts": { "runner": "auto", "coverageTimeoutSec": 900 }   // runner ∈ auto|vitest|jest
  }
}
```

---

## 10. Testes e CI do próprio kit

- **Hooks e CLI:** `node --test` (stdlib), fixtures de payload reais e de transcript.
- **Adapters:** fixtures de projeto em `adapters/*/test/fixtures/` com `boundaries` esperado (teste de snapshot).
- **Instalador:** `-DryRun` em CI produz o plano esperado; teste de merge de settings.json (idempotência, preservação de hooks alheios, uninstall byte-idêntico) com HOME temporário.
- **Pester** (PowerShell) para `install.ps1`; **bats** para `install.sh`, ou testes Node que invocam os dois.
- **CI:** GitHub Actions, matriz `windows-latest` + `ubuntu-latest`: lint (eslint mínimo), testes, `install --dry-run`, validação de schemas, tamanho do CLAUDE.md ≤ orçamento.
- **Repo público (Q9):** CI roda **gitleaks** em todo push/PR e bloqueia; teste de "sem dado pessoal" que falha se o repo contiver caminhos absolutos de usuário (perfil de usuário Windows, `/home/`), e-mails ou nomes de projeto listados num denylist **local** (fora do repo); exemplos usam nomes genéricos (`Acme.*`). Instalação por `/plugin marketplace add <owner>/DevIAKit` ou `git clone` + `install`. Licença a definir (MIT sugerido). `README` com aviso de que hooks executam código local.
- **Supply chain:** versões fixadas no manifest; `npx -y pkg@versão` sempre com versão; binário baixado com checksum; marketplace de terceiros fixado por commit/tag quando suportado.

---

## 11. Fases e critérios de aceite

Cada fase termina com `deviakit metrics` comparado ao baseline. Componente sem ganho é revisto ou removido.

**Estado (2026-12-02):** a parte construível das Fases 0–7 está implementada e testada (`npm test` verde). Os itens marcados **[MANUAL]** abaixo dependem de uso real ou de máquina limpa e ficam com o usuário; a tarefa correspondente de cada `specs/00N-*/tasks.md` está entre parênteses.

### Fase 0 — Medição (antes de tudo)
- CLI `deviakit metrics` + `--baseline`, com testes sobre fixture.
- Coletar baseline de ≥ 5 sessões reais de trabalho.
- **Aceite:** baseline gravado; números conferidos contra o ccusage (diferença ≤ 2%). Conferido: Δ ≤ 0,1% (`docs/components/metrics.md`).

### Fase 1 — Esqueleto portátil
- Repo, manifest, `install.ps1/.sh`, `doctor`, `sync`, `uninstall`, merge de settings.
- Migração dos hooks existentes (H1–H5) para `deviakit-core`, com testes.
- Migração das skills existentes e do llm-bridge.
- **Aceite [MANUAL] (Fase 1, Task 19):** em VM/usuário Windows limpo: clone + install + login → `doctor` todo ✓; hooks migrados passam nos testes antigos; `install` 2× idempotente; `uninstall` restaura.

### Fase 2 — CLAUDE.md enxuto + estilo + statusline
- CLAUDE.md ≤ orçamento; tabela de rastreio de migração; output style; statusline.
- **Aceite:** nenhuma regra perdida (tabela 100% preenchida); tokens de system/contexto inicial por sessão caem (medido); cache hit não piora.
- **Critério de medição (D13):** `initialContextTokens` = média, sobre sessões principais com ≥ 1 usage, de `input + cacheRead + cacheWrite` do 1º `usage` da sessão; queda ≥ 1500 tokens e `cacheHitRate` não pior que −0,01 **[MANUAL] (T026, T027)**.

### Fase 3 — Assertividade I (feedback + lição)
- H9, H10 (verify-gate), H11, skills S4 `lesson-loop`, S6 `assumptions-first`, S5 `characterization-test`; comandos `/deviakit-core:dk-lesson` e `/deviakit-core:dk-metrics`; graphify fixado em 0.9.65 (`graphify update .` conferido).
- **Aceite:** fixtures dos hooks passando; **[MANUAL] (T020)** em 2 semanas de uso, a taxa de retrabalho cai vs baseline **ou** o relatório mostra erros pegos pelo verify-gate antes do usuário.

### Fase 4 — Contexto de sessão
- H6 session-brief, S2 `feature-dossier`, S1 `context-bootstrap`, `deviakit init`, H7.
- **Aceite [MANUAL] (T022):** sessão retomada após `/clear` continua a feature sem reler arquivos já resumidos no dossiê (medido: Reads na 1ª etapa da sessão caem).

### Fase 5 — Fronteiras
- Decisão Graphify (ADR 0001), núcleo `index/flow/impact/impl/route`, adapter dotnet, adapter ts, H8 impact-brief, S3.
- **Aceite:** aceites de §8.1 em fixtures; **[MANUAL] (T032)** em um projeto real do usuário, `flow` de um fluxo conhecido confere com o caminho real validado pelo usuário.

### Fase 6 — Ferramentas externas
- `deviakit docs-ingest` (§8.3, MarkItDown), Spec Kit no `init` (S9),
- Context7, ast-grep (CLI vs MCP decidido por medição), Microsoft Learn MCP no adapter dotnet, `deviakit-db` opt-in, S8 `architecture-rules`.
- **Aceite:** `doctor` checa cada uma; DB MCP comprovadamente read-only (teste tenta DML e falha; roda com Node ≥ 22.13). **[MANUAL] (T024)** uso real.

### Fase 7 — Mapa de testes
- testmap .NET e TS; H10 usa testes afetados.
- **Aceite:** nenhum teste afetado é perdido na fixture; **[MANUAL] (T017)** tempo médio do verify-gate cai vs "rodar o projeto de teste inteiro" num projeto real.

---

## 12. Riscos

| Risco | Mitigação |
|---|---|
| Hooks lentos degradam a experiência | Orçamento de latência (§7.1), fail-open, `enabled:false` por hook |
| verify-gate em loop ou caro em solução grande | `maxRounds`, timeout, build só do csproj afetado, desligável por projeto |
| Heurística de correção (H11) gera falso positivo | Só sugere, nunca bloqueia; lista configurável; métrica marcada como estimativa |
| impact-brief com dado velho induz erro | Marca `(desatualizado)` por idade vs mtime; H10 atualiza o grafo |
| API do Claude Code muda (hooks/plugins/output styles) | Versão mínima do Claude Code no manifest; `doctor` checa; testes com payloads gravados |
| Kit vira mais coisa para manter do que ganho | Fase 0 + regra "sem ganho medido = sai" |
| Segredo vazar para o repo | Nenhum campo de valor no manifest/config; CI roda scanner de segredos (gitleaks) |
| Merge de settings.json quebra a config do usuário | Backup obrigatório, merge só de chaves próprias, teste de idempotência/restauração |

---

## 13. Questões em aberto (resolver antes da fase indicada)

| # | Questão | Fase |
|---|---|---|
| Q1 | ~~Plugins aceitam `output-styles/`?~~ **Resolvido (Fase 2, D1):** aceitam (doc "Output styles"), mas o `terse` fica em `home/output-styles/terse.md`: o nome de referência de estilo de plugin não é documentado, `force-for-plugin` sobrepõe a escolha do usuário e o instalador/backup já cobrem `home/`. Fonte: `specs/002-fase-2-claude-md-estilo-statusline/research.md` | 2 |
| Q2 | ~~PreToolUse aceita `additionalContext`?~~ **Resolvido (2026-11-23, `code.claude.com/docs/en/hooks`):** aceita, mas o contexto chega junto do resultado da ferramenta, depois da edição aplicada; só o `deny` entrega o resumo antes. Default do H8 = `denyOnce`; `additionalContext` continua selecionável | 5 |
| Q3 | ~~Graphify aceita arestas externas?~~ **Resolvido:** injeção numa cópia do graph.json com relations conhecidas; `merge-graphs` não serve (§8.1) | 5 |
| Q4 | ~~Mecanismo suportado para desligar MCP por projeto~~ **Resolvido (Fase 6, D1):** `deniedMcpServers` no `.claude/settings.json` do projeto (vale para servidor de plugin, `.mcp.json` e conector claude.ai); `disableClaudeAiConnectors` desliga todos os conectores claude.ai. Fonte: `code.claude.com/docs/en/settings-reference` | 6 |
| Q5 | ~~CLI vs escrita de `enabledPlugins`~~ **Resolvido (2026-11-17, Claude Code 2.1.278):** usar o CLI. Existem `claude plugin marketplace add <path\|owner/repo> --scope user`, `marketplace list --json`, `marketplace update`, `marketplace remove`, `claude plugin install <id> --scope user --json`, `list --json` (campos `id, version, scope, enabled, installPath`), `enable`, `disable`, `uninstall`, `update`, `validate <path>`. O CLI grava `enabledPlugins`/`extraKnownMarketplaces` e `~/.claude/plugins/{installed_plugins,known_marketplaces}.json`; escrever só `settings.json` deixaria esses dois dessincronizados. Não passar `-y` por padrão (aceita comando declarado pelo marketplace sem mostrar) | 1 |
| Q6 | ~~SDD~~ **Resolvido:** GitHub Spec Kit integrado (S9, §8 passo 4a). **Versão `1.4.3`** (tag `v1.4.3`, D2; `optional: true` até a Fase 6) e nomes verificados: `/speckit-{analyze,checklist,clarify,constitution,converge,implement,plan,specify,tasks}` (`invoke_separator: "-"`). Fase 6: `deviakit init` roda o init do Spec Kit (passo `speckit`) | 2 |
| Q7 | ~~`remind-serena.sh` ainda é usado?~~ **Resolvido: morto.** Não é referenciado em `settings.json` nem em `~/.claude.json`; o cabeçalho de `guard-shell-grep-serena.js` diz que o substitui. Não migra | 1 |
| Q8 | Dossiês versionados no git do projeto ou locais? | 4 |
| Q9 | ~~Público ou privado?~~ **Resolvido: público** → gitleaks + teste de dado pessoal no CI (§10) | 1 |
| Q10 | ~~Licença do repo~~ **Resolvido: MIT** | 1 |
