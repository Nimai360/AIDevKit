# Research — Fase 6 (ferramentas externas)

Verificado em 2026-11-23, Windows 10, Node 22.12, Claude Code 2.1.306, uv 0.11.15. Fontes entre parênteses.
Nada foi instalado globalmente; MarkItDown e ast-grep rodaram via `uvx`/`npx` efêmeros.

## Versões reais fixadas

| Ferramenta | Pin | Fonte da verificação | Install (manifest) | Check |
|---|---|---|---|---|
| specify (Spec Kit) | `1.4.3` (tag `v1.4.3`, commit `980b3d027f4b…`) | `api.github.com/repos/github/spec-kit/tags`; PyPI `specify-cli` 1.4.3 também existe | `uv tool install specify-cli --from git+https://github.com/github/spec-kit.git@v1.4.3` | `specify --version` → `specify 1.4.1.dev0` (local) |
| markitdown | `0.1.9` (`requires_python >=3.10,<3.15`) | PyPI JSON; `uvx --from "markitdown[docx]==0.1.9" markitdown --version` → `markitdown 0.1.9` | `uv tool install "markitdown[docx,pdf,pptx,xlsx]==0.1.9"` | `markitdown --version` |
| ast-grep | `0.51.3` | `npm view @ast-grep/cli version`; `npx -y -p @ast-grep/cli@0.51.3 ast-grep --version` → `ast-grep 0.51.3` | `npm i -g @ast-grep/cli@0.51.3` | `ast-grep --version` |
| context7 MCP | `4.7.3` (`@upstash/context7-mcp`, bin `context7-mcp`) | `npm view`; `--help`: `--api-key` ou env `CONTEXT7_API_KEY` | `npx -y @upstash/context7-mcp@4.7.3` (no `.mcp.json`) | handshake |
| DBHub | `2.1.0` (`@bytebase/dbhub`, bin `dbhub`, `engines.node >=22.5.0`) | `npm view`; execução real abaixo | `npx -y @bytebase/dbhub@2.1.0 --config ${CLAUDE_PLUGIN_ROOT}/dbhub.toml` | handshake |
| Microsoft Learn MCP | serviço remoto `https://learn.microsoft.com/api/mcp` (serverInfo `Microsoft Learn MCP Server` 1.0.0) | `POST initialize` → HTTP 200, resposta SSE `event: message` | `.mcp.json` com `"type":"http"` | handshake http |
| NetArchTest.Rules | `1.3.2` | NuGet flat container | (S8, documentação) | — |
| TngTech.ArchUnitNET(.xUnit) | `0.13.5` | NuGet | (S8, alternativa) | — |
| dependency-cruiser | `18.9.0` (`engines.node ^22 \|\| ^24 \|\| >=26`) | `npm view` | (S8, documentação) | — |

Observação: o `uv` do manifest fixa `0.11.21`, o local é `0.11.15` (fora do escopo; não mexer). O pin do `serena` (manifest `1.6.2.dev0`, local `2.0.0.dev0`) é tratado na **Fase 4 T023**; esta fase não o toca.

## Decisões

### D1 — Q4 resolvido: mecanismo para desligar MCP por projeto
**Decisão:** `deviakit init` grava `deniedMcpServers` (`[{ "serverName": "<nome>" }]`) no `.claude/settings.json` **do projeto**.
`disableClaudeAiConnectors: true` fica como opção para desligar todos os conectores claude.ai de uma vez.
**Por que muda a spec:** o §7.5 sugeria `disabledMcpjsonServers/enabledMcpjsonServers`; esses dois só controlam a **aprovação de servidores
do `.mcp.json` do projeto**, não plugins nem conectores claude.ai. Já `deniedMcpServers` é escopo "Any file", vale para servidor de plugin,
`--mcp-config`, managed e conectores claude.ai, e os arquivos se fundem em uma só denylist.
**Fonte:** `code.claude.com/docs/en/settings-reference` (`deniedMcpServers`, `disableClaudeAiConnectors`, `disabledMcpjsonServers`) e
`code.claude.com/docs/en/mcp` (seção "Disable a server without removing it": o toggle `/mcp` grava `disabledMcpServers` por projeto em
`~/.claude.json`, **não** em settings do projeto; por isso não serve para versionar).
**Alternativas descartadas:** `disabledMcpServers` (escrito em `~/.claude.json`, fora do repo, estado do usuário); `permissions.deny` (não desliga o servidor, só nega chamada, e o schema continua no contexto).
**Efeito colateral aceito:** como as listas se fundem entre arquivos, um projeto não consegue reabilitar o que o usuário negou em escopo superior. Por isso o default de `mcpHygiene.deny` é `[]` (o kit não nega nada sem o usuário pedir).
**A verificar (MANUAL):** o `serverName` de um servidor de plugin aparece como `plugin:<plugin>:<server>` na lista de servidores da sessão; confirmar com `claude mcp list` que a entrada o bloqueia.

### D2 — ast-grep: CLI, não MCP
**Decisão:** CLI via Bash (`ast-grep`), com receitas na skill `code-navigation` (S7). Sem MCP no core.
**Evidência:** (a) o servidor MCP do ast-grep não está no PyPI (`pypi.org/pypi/ast-grep-mcp/json` → 404); só instalaria por git, sem versão/hash verificável (Const. VIII). (b) o CLI tem pin exato no npm (`@ast-grep/cli@0.51.3`) e no PyPI (`ast-grep-cli`). (c) Const. VII: CLI antes de MCP, MCP só com ganho medido. (d) Sem ganho medido para o MCP → não entra.
**Reabrir se:** `deviakit metrics` mostrar a IA errando sintaxe de `ast-grep run` em ≥ 20% das chamadas (sinal de que o schema tipado ajudaria). Registrado em `docs/components/external-tools.md` (T022).
**Pegadinha real:** o pacote npm tem dois binários (`sg`, `ast-grep`); `npx -y @ast-grep/cli@0.51.3` falha com "could not determine executable". Em qualquer comando efêmero usar `npx -y -p @ast-grep/cli@0.51.3 ast-grep …`. Em Linux `sg` colide com `sg(1)`; usar sempre `ast-grep`.
**Verificado:** `ast-grep run -p 'fetch($URL, $$$)' -l ts --json=compact .` encontrou a chamada com template literal.

### D3 — Spec Kit: pin e flags do init
**Decisão:** pin `1.4.3` (última tag). O init usa exatamente o comando que já inicializou este repo:
`specify init --here --force --non-interactive --integration claude --script <ps|sh>` (`ps` no Windows, `sh` nos demais). Flags conferidas em `specify init --help` (1.4.1.dev0): `--here`, `--force`, `--non-interactive`, `--integration`, `--script {sh|ps|py}`.
**Evidência de não-destrutividade:** em repo temporário com `.claude/settings.json`, `CLAUDE.md`, `.gitignore`, `.mcp.json` já commitados, `specify init --here --force …` só acrescentou `.claude/skills/` e `.specify/`; os quatro arquivos ficaram intactos (`git status` mostrou apenas `?? .claude/skills/` e `?? .specify/`). Mesmo assim o passo só roda sem `.specify/` e o teste de aceite congela os bytes (SC-004).
**Constitution (S9):** o init não gera a constitution; ela é gerada pelo `/speckit-constitution` (precisa de LLM). `ensureSpecKit` devolve `nextStep: "constitution"` e a skill S9 faz a ponte a partir do CLAUDE.md global. O `init` só **sugere** (passo 8 do §8).
**Nomes de comando na versão fixada:** skills `speckit-constitution`, `speckit-specify`, `speckit-clarify`, `speckit-plan`, `speckit-tasks`, `speckit-analyze`, `speckit-checklist`, `speckit-implement`, `speckit-converge` (separador `-`, `integration.json: invoke_separator "-"`).
**Instalação pinada por tag:** uma tag git pode ser movida; aceito pelo Const. VIII ("marketplace de terceiros fixado por commit/tag"). O commit está registrado acima.
**Manifest:** o pin `specify` 1.4.3 (`optional: true`) é da Fase 2 T014 (mesmo comando de instalação, conferido: idêntico). Esta fase consome.

### D4 — MarkItDown: extras mínimos
**Decisão:** `markitdown[docx,pdf,pptx,xlsx]==0.1.9`, não `[all]` (o `all` puxa transcrição de áudio, YouTube e Azure). Docling fica fora (spec §8.3 cita como alternativa; YAGNI).
**Verificado:** `.docx` mínimo (6 parágrafos, 3 com estilo `Heading1`) → `# Visao geral`, `# Requisitos`, `# Riscos` separados por linha em branco. O estilo precisa existir em `word/styles.xml` com `w:name = "heading 1"`; sem isso o mammoth não emite `#`. O helper de fixture (T003) cria esse `styles.xml`.
**Fixture sem binário versionado:** `cli/test/helpers/make-docx.mjs` monta o `.docx` (zip) com `node:zlib` + CRC32 próprio (Node 20 não tem `zlib.crc32`). Já provado em protótipo: o markitdown 0.1.9 lê o arquivo gerado.
**Uso na CLI:** `markitdown <arquivo>` escreve o Markdown no stdout (sem `-o`), o que simplifica o runner.
**Teste real:** roda só se `markitdown` está no PATH (`t.skip('markitdown ausente')`); o resto usa runner falso com Markdown canônico.

### D5 — context7 no core
**Decisão:** `"context7": { "command": "npx", "args": ["-y", "@upstash/context7-mcp@4.7.3"], "env": { "CONTEXT7_API_KEY": "${CONTEXT7_API_KEY:-}" } }`. `${VAR:-}` (suportado: "expands to the value of VAR if set, or to default") evita o aviso "variável não definida" do Claude Code (`mcp.md`, seção Missing environment variable). A chave é opcional (limite de taxa maior com chave).
**Risco de duplicidade:** o usuário pode ter o plugin oficial `context7` habilitado (aparece como `plugin:context7:context7`). Dois servidores = schema duplicado no contexto. `doctor` ganha `dup-mcp:context7` (warn), como já existe para `llm-bridge`.
**Doctor:** o `subst` atual de `checks.mjs` só entende `${VAR}`; precisa entender `${VAR:-default}` (T017).
**Handshake via npx:** cache frio baixa o pacote; timeout de 5 s não basta → 30 s para `npx`/`uvx`, e estouro de tempo vira `warn` (rede), não `fail`.

### D6 — Microsoft Learn MCP no `deviakit-dotnet`
**Decisão:** `plugins/deviakit-dotnet/.mcp.json` = `{"mcpServers":{"microsoft-learn":{"type":"http","url":"https://learn.microsoft.com/api/mcp"}}}`. Sem autenticação, sem segredo.
**Exceção ao Const. VIII:** serviço remoto não tem versão para fixar. Mitigação: sem credencial, handshake no `doctor`, e `deviakit-dotnet` só liga no escopo do projeto (`enableWhen: stack:dotnet`).
**Regra do Claude Code:** entrada com `url` sem `type` é erro de configuração (`mcp.md`); o teste estático exige `type`.
**Handshake HTTP:** `POST` com `Accept: application/json, text/event-stream`; a resposta vem como SSE (`event: message\ndata: {...}`). `mcpHandshake` ganha ramo http (T016).
**Dependência de fase:** a Fase 5 cria `plugin.json` e `marketplace.json` do `deviakit-dotnet`; aqui só `.mcp.json`.

### D7 — `deviakit-db`: DBHub 2.1.0 com `readonly` verificado
**Decisão:** plugin próprio `plugins/deviakit-db/` com `.mcp.json` → `npx -y @bytebase/dbhub@2.1.0 --config ${CLAUDE_PLUGIN_ROOT}/dbhub.toml` e `dbhub.toml`:

```toml
[[sources]]
id = "main"
dsn = "${DEVIAKIT_DB_DSN}"

[[tools]]
name = "execute_sql"
source = "main"
readonly = true

[[tools]]
name = "search_objects"
source = "main"
```

**Por que TOML e não `--dsn`:** a documentação do DBHub avisa que com `--dsn` isolado o `execute_sql` **também escreve**; o modo somente leitura só liga via TOML (`readonly = true`). DSN e `--config` não se combinam. A DSN entra por interpolação `${DEVIAKIT_DB_DSN}` (DBHub rejeita variável não definida no load, sem vazar o valor).
**Evidência executada (DBHub 2.1.0 real, SQLite):** `tools/list` anunciou `execute_sql` com `[READ-ONLY MODE]`; `DROP TABLE orders` devolveu `{"success":false,"error":"Read-only mode is enabled. Only the following SQL operations are allowed: select, with, explain, pragma","code":"READONLY_VIOLATION"}`; depois `SELECT count(*) FROM orders` devolveu `1` (tabela intacta). Protocolo: stdio, JSON por linha, `initialize` → `notifications/initialized` → `tools/list` → `tools/call`.
**Defesa em profundidade:** a doc do DBHub diz que o modo é "guardrail, não fronteira de permissão" (classificador SQL + backstop de engine por banco). A garantia forte continua sendo o usuário de banco só com SELECT em catálogo, que o README do plugin e `docs/components/external-tools.md` exigem; o teste automatizado cobre a camada do DBHub e o teste MANUAL cobre o usuário real.
**Node:** `engines.node >=22.5`; SQLite usa `node:sqlite`, que no Node 22.12 exige `NODE_OPTIONS=--experimental-sqlite` (sem a flag: `ERR_UNKNOWN_BUILTIN_MODULE`; a flag deixa de ser necessária em 22.13). O kit declara Node >= 20, então: teste gated por `DEVIAKIT_TOOLCHAIN_TESTS=1` **e** `process.versions.node >= 22.13` (ou passa a flag); `doctor` avisa quando o plugin está habilitado e o Node < 22.5.
**Aviso de Windows:** `npx` é `.cmd`; o handshake precisa resolvê-lo (D9).
**Opt-in:** manifest `{ "id": "deviakit-db@deviakit", "default": false }` já existe; `deviakit init --with-db` (passo `db-plugin`, T011; flag declarada pelo passo, Fase 4 T009) o habilita no escopo do projeto. `minimal` não instala.
**Alternativa descartada:** `@modelcontextprotocol/server-postgres` (arquivado/deprecated no npm, segundo o README do DBHub).

### D8 — H4 sugere o `.md` ingerido
**Decisão:** `docs-ingest` grava `docs/_ingested/.ingest.json` (mapa fonte → partes). O hook lê esse arquivo (JSON pequeno) a partir do `cwd`/raiz do projeto e inclui no motivo do `deny`: `Ingerido em docs/_ingested/<slug>/ (índice: docs/_ingested/INDEX.md). Leia o .md.` Sem entrada → mensagem atual. Casamento por caminho relativo normalizado; se a fonte tem `mtime` posterior à conversão, acrescenta `(possivelmente desatualizado: rode deviakit docs-ingest)`. Sem hash no hook (leitura de MBs custaria latência).
**Fail-open:** JSON ausente/corrompido → mensagem atual, sem erro.

### D9 — `mcp-handshake` no Windows e HTTP
**Problema (já "deferred" na Fase 1):** `spawn('npx')` sem shell dá `ENOENT` no Windows; context7 e DBHub são `npx`. **Decisão:** reutilizar a resolução de `exec.mjs` (`resolveWindows` + `cmd /d /s /c`) exportando uma função `planSpawn(cmd,args,env)`; `kill` de árvore no Windows (`taskkill /pid <pid> /T /F`), porque `child.kill()` mata só o `cmd.exe` e deixaria o `node` do pacote órfão. HTTP: `fetch` nativo do Node (>= 18) com `AbortSignal.timeout`.

### D10 — H12 já é da Fase 2
`specs/002-fase-2-claude-md-estilo-statusline/` (T007 skill, T008 hook `guard-dotnet-gdrive` + `hooks.json` + `hooks.md`) cobre o H12. Esta fase **não** o implementa. Ordem H12 → H3 → H1 é irrelevante (`hooks.md` D4: hooks em paralelo, `deny` prevalece).

### D11 — `.ingest.json` e INDEX
**Decisão (contratos em `data-model.md`):** `docs/_ingested/<slug>/NN-<heading-slug>.md` por fonte; `INDEX.md` único (tabela `título | arquivo | resumo`); `.ingest.json` com `{ version, sources: { "<caminho relativo da fonte>": { sha256, size, convertedAt, slug, parts: [ { file, title, lines } ] } } }`. A data de conversão só muda quando o hash muda (idempotência byte a byte).
**Divisão:** menor nível de heading presente → seções; seção > `maxLines` → desce um nível; sem mais headings → corta por parágrafo (`-p1`, `-p2`). Headings em bloco de código são ignorados. Texto antes do 1º heading vira `00-preambulo` só se não vazio.
**Resumo de 1 linha:** primeira linha não vazia que não é heading, sem marcação, truncada em 120 caracteres.

### D12 — Graphify e `docs/_ingested`
O §8.3 diz que o Graphify passa a indexar esses `.md` (doc nodes). `graphify . --code-only` (usado no `init`, passo 4) **não** indexa documentos; indexar doc exige modo com LLM/chave. **Decisão:** não prometer isso. Os `.md` ingeridos são texto simples: `Grep`/`Read`/`INDEX.md` resolvem. Mudança na spec de design (§8.3) a ser feita no fim (T023).

### D13 — Passos do `init` desta fase = arquivos novos no registro da Fase 4
**Decisão (revisada na reconciliação de 2026-11-23):** a Fase 4 entrega o registro `cli/src/init/steps/*.mjs` (`{id, order, run}`, flags declaradas por passo). Esta fase acrescenta **4 arquivos** ali (T011): `speckit` (45), `docs-ingest` (46, só oferta), `mcp-hygiene` (47) e `db-plugin` (48, flag `--with-db`), cada um adaptando as bibliotecas T008–T010 a `Outcome`. Não há `phase6-steps.mjs`/`runPhase6Steps` nem edição do `init`. Ordem 3 → 4 → 5 → 6 → 7 garante que o registro já existe.

### D14 — `doctor` e manifest
`specify`, `markitdown`, `ast-grep` entram `optional: true`: ausência = `warn` com o comando de instalação (`checkTools` já faz). O teste `cli/test/doctor.test.mjs` tem tabela `TOOLS` fixa (5 ferramentas); com 3 novas **ausentes** no runner falso viram `warn` e o teste "só ok/warn" continua verde, mas T001 acrescenta as três à tabela para o caminho feliz ser `ok`.
`envVars`: `CONTEXT7_API_KEY` (`required:false`) e `DEVIAKIT_DB_DSN` (`required:false`, `onlyWhenPlugin:"deviakit-db@deviakit"` para não gerar warn em máquina que não usa DB). `loadManifest` não valida `envVars`, então o campo novo é seguro.

### D15 — S7 é da Fase 2
`code-navigation` (S7) é criada pela Fase 2 (T005). Esta fase só acrescenta as receitas ast-grep verificadas (T021), sem alterar o restante da skill.

### D16 — Conflitos em arquivos compartilhados
`config.mjs`, `config.schema.json`, `deviakit.manifest.json`, `checks.mjs`, `README.md`, `cli/bin/deviakit.mjs`, `doctor.test.mjs`, `manifest.test.mjs` são editados por mais de uma fase. Regra para esta fase: edição **só aditiva**, sem reordenar; testes novos em arquivos novos (`doctor-tools.test.mjs`, `mcp-config.test.mjs`, `skills-fase6.test.mjs`) para não colidir; os três testes pré-existentes só ganham a linha estritamente necessária (lista de ferramentas, mapa matcher→comandos). Se outra fase já alterou o mesmo trecho, mesclar à mão.

## Reconciliação entre fases (2026-11-23)

Análise cruzada das Fases 3–7 (Fase 2 fixa; ordem 3 → 4 → 5 → 6 → 7). Correções nesta fase:

- **Passos do `init`**: eram um módulo `phase6-steps.mjs` ligado "se o init existir"; passam a ser 4 arquivos em `cli/src/init/steps/`
  (45 `speckit`, 46 `docs-ingest`, 47 `mcp-hygiene`, 48 `db-plugin`), conforme o registro da Fase 4; a tabela de ordens dela já lista 47/48.
  A flag `--with-db` é declarada pelo passo (extensão do framework na Fase 4 T009). `denyMcp` por flag foi removido: só `config.mcpHygiene.deny`.
- **Runner com `cwd`**: é da Fase 4 T001; T008 deixou de editar `exec.mjs`/`exec.test.mjs`.
- **`deviakit.manifest.json` / `manifest.test.mjs`**: o teste de nomes é por prefixo (a Fase 7 acrescenta `dotnet-coverage`). Pins de serena e graphify
  não são tocados aqui (Fase 4 T023 e Fase 3 T021).
- **Roteamento**: nova T026 acrescenta ast-grep e Context7 à tabela da skill `code-navigation` e do `home/CLAUDE.md` (fecha em 6 linhas com o `deviakit flow` da Fase 5 T033).
- **Higiene de skills**: `checkSkill` (T019) reutiliza `cli/test/helpers/privacy.mjs` (Fase 3 T015) em vez de duplicar os padrões.
- **Spec de design (T023)**: deixou de se declarar "escritor único"; as Fases 2–5 e 7 também a editam (cada uma só nos seus trechos).
- **doctor**: T017 preserva os checks `project:*` da Fase 4; a Fase 7 acrescenta `project:testmap` em arquivo próprio.
