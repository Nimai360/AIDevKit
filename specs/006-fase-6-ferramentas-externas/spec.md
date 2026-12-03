# Feature Specification: Fase 6 — Ferramentas externas

**Feature Branch**: `feat/fases-2-7` (branch única das Fases 2–7; não criar outra)

**Created**: 2026-11-23

**Status**: Draft

**Input**: Fase 6 de `docs/specs/2026-11-17-deviakit-design.md` §11, com §7.1 (H4 ampliado, H12), §7.3 (S7, S8, S9),
§7.5 (MCPs do core), §8 passos 4a/4b, §8.3 (`docs-ingest`), §13 (Q4, Q6). Decisões em `research.md`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Documento pesado vira Markdown barato (Priority: P1)

O usuário tem specs e contratos em `.docx/.pdf/.pptx/.xlsx`. Roda `deviakit docs-ingest <arquivo|pasta>` uma vez;
o kit converte com MarkItDown, divide por heading em arquivos de até 400 linhas e gera um `INDEX.md`. Quando a IA
tenta dar `Read` no binário, o H4 nega **e aponta o `.md` ingerido**.

**Why this priority**: é a única fonte de requisito hoje ilegível para a IA; ganho direto de tokens (Const. VI).

**Independent Test**: fixture `.docx` com 3 seções (gerado em teste, sem binário versionado) → 3 arquivos + `INDEX.md`;
2ª execução sem mudança não reescreve nada; hook H4 com `Read` do `.docx` devolve `deny` citando o `.md` correto.

**Acceptance Scenarios**:

1. **Given** `Acme.docx` com 3 headings, **When** `deviakit docs-ingest Acme.docx`, **Then** existem
   `docs/_ingested/acme/01-*.md`, `02-*.md`, `03-*.md` e `docs/_ingested/INDEX.md` com 3 linhas (título → arquivo → resumo).
2. **Given** a saída anterior, **When** o mesmo comando roda de novo, **Then** nenhum arquivo é escrito (mtime e bytes iguais)
   e a saída diz `inalterado`.
3. **Given** o `.docx` alterado (hash novo), **When** roda de novo, **Then** só os arquivos daquela fonte são reescritos e
   partes que deixaram de existir são removidas.
4. **Given** o `.docx` ingerido, **When** H4 recebe `Read` desse arquivo, **Then** `deny` com o caminho do `.md`/índice.
5. **Given** MarkItDown ausente, **When** `docs-ingest` roda, **Then** exit 1 com a instrução de instalação (nada escrito).

---

### User Story 2 - Spec Kit no `init` sem sobrescrever o projeto (Priority: P1)

`deviakit init` (Fase 4) roda o init do `specify` para Claude Code **só quando o projeto não tem `.specify/`**. Projeto que
já tem a estrutura não é tocado. Sem `specify` instalado, o passo avisa e segue (degradação graciosa).

**Why this priority**: S9 (spec-driven) depende da estrutura do Spec Kit; erro aqui corrompe o projeto do usuário.

**Independent Test**: projeto temporário com `.claude/settings.json`, `CLAUDE.md`, `.gitignore`, `.mcp.json` → após o passo,
esses quatro arquivos continuam byte-idênticos e surgem `.specify/` e `.claude/skills/speckit-*`; 2ª execução = no-op.

**Acceptance Scenarios**:

1. **Given** projeto sem `.specify/`, **When** o passo 4a roda, **Then** executa
   `specify init --here --force --non-interactive --integration claude --script <ps|sh>` e reporta `instalado`.
2. **Given** projeto com `.specify/`, **When** roda, **Then** nenhum comando é executado e reporta `presente`.
3. **Given** `specify` ausente do PATH, **When** roda, **Then** reporta `ignorado: specify ausente` + comando de instalação.
4. **Given** `--dry-run`, **When** roda, **Then** só descreve o que faria.

---

### User Story 3 - MCPs úteis sem custo fixo desnecessário (Priority: P2)

O core passa a declarar o **context7** (docs atuais de bibliotecas, versão fixada); o plugin `deviakit-dotnet` declara o
**Microsoft Learn MCP**; o plugin novo `deviakit-db` (opt-in) expõe **schema read-only**. **ast-grep** fica como CLI
(decisão registrada), com receitas na skill `code-navigation`. `deviakit init` consegue desligar MCPs por projeto.

**Why this priority**: ganho de qualidade (menos API alucinada) mas com custo de schema no contexto; por isso opt-in/por projeto.

**Independent Test**: testes estáticos sobre os `.mcp.json` (versões fixadas, sem segredo, `type` nas entradas http);
teste de DML contra DBHub real em SQLite (gated); teste do `mcp-hygiene` escrevendo `deniedMcpServers` idempotente.

**Acceptance Scenarios**:

1. **Given** `plugins/deviakit-core/.mcp.json`, **Then** declara `llm-bridge` (inalterado) e `context7` com `npx -y @upstash/context7-mcp@4.7.3`.
2. **Given** `plugins/deviakit-db/`, **When** o teste chama `execute_sql` com `DROP TABLE`, `DELETE`, `INSERT` e `UPDATE`, **Then** cada
   chamada devolve erro `READONLY_VIOLATION` e a tabela continua com as linhas originais.
3. **Given** `.claude/settings.json` do projeto, **When** `applyMcpHygiene` roda 2×, **Then** `deniedMcpServers` tem cada
   entrada uma só vez e as demais chaves ficam intactas.

---

### User Story 4 - `doctor` checa cada ferramenta (Priority: P1)

`deviakit doctor` passa a checar `specify`, `markitdown`, `ast-grep` (versão vs pin), o handshake do context7 e do
Microsoft Learn (quando o plugin está habilitado), e o DBHub só quando `deviakit-db` está habilitado e `DEVIAKIT_DB_DSN` existe.

**Why this priority**: critério de aceite explícito da fase (§11).

**Independent Test**: runner falso com cada ferramenta presente/ausente/velha → `ok`/`warn` conforme esperado; ≤ 40 linhas.

**Acceptance Scenarios**:

1. **Given** `specify 1.4.1.dev0` e pin `1.4.3`, **Then** `tool:specify` = warn `versão 1.4.1 < 1.4.3` com o comando de instalação.
2. **Given** context7 via `npx` em cache frio, **Then** o handshake usa timeout de 30 s e, se só estourar o tempo, vira `warn` (não `fail`).
3. **Given** o MCP http do Microsoft Learn inacessível (offline), **Then** `warn`, nunca `fail`.
4. **Given** context7 duplicado (plugin oficial `context7` ou `mcpServers.context7` em `~/.claude.json`), **Then** `warn dup-mcp:context7`.

---

### User Story 5 - H12 `dotnet-gdrive` (coberto pela Fase 2)

O guard H12 e a skill `dotnet-gdrive-artifacts` são entregues pela Fase 2 (`specs/002-fase-2-claude-md-estilo-statusline/`, T007/T008).
Esta fase **não** os reimplementa; apenas consome `guards.syncedPaths` (já existente) e documenta o uso em `external-tools.md`.

---

### User Story 6 - Skills S7, S8, S9 (Priority: P3)

`architecture-rules` (S8, regras de arquitetura **como teste**) e
`spec-driven` (S9, ponte para o Spec Kit) existem em `deviakit-core/skills/`; a Fase 2 cria `code-navigation` (S7) e esta fase só acrescenta as receitas ast-grep verificadas, com `description` de gatilho, corpo ≤ 200 linhas
e referências em arquivos separados.

## Edge Cases

- `docs-ingest` com nome de arquivo com espaço/acentos (slug ASCII; colisão de slug → sufixo `-2`).
- Heading dentro de bloco de código (` ``` `) não divide.
- Seção maior que 400 linhas sem sub-heading → quebra em partes por parágrafo (`-p1`, `-p2`).
- Documento sem nenhum heading → um arquivo `01-<nome>.md` (ou várias partes se > 400 linhas).
- `.ingest.json` corrompido → `docs-ingest` recria; H4 ignora (fail-open, sem sugestão).
- `${VAR:-}` em `.mcp.json` de plugin: doctor expande como o Claude Code.
- `npx`/`uvx` no Windows resolvem para `.cmd`: o handshake não pode dar `ENOENT`.
- `DEVIAKIT_DB_DSN` ausente: o servidor do `deviakit-db` falha ao carregar (DBHub rejeita `${VAR}` não definida) — comportamento correto para opt-in; doctor só avisa se o plugin estiver habilitado.
- DBHub exige Node >= 22.5 (o kit declara >= 20): doctor avisa quando `deviakit-db` está habilitado e o Node é menor.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `deviakit docs-ingest <caminho...> [--out <dir>] [--max-lines N] [--dry-run] [--json]` converte via `markitdown`
  (runner injetável), divide por heading em ≤ `docsIngest.maxLines` (default 400) e grava `INDEX.md` e `.ingest.json`.
- **FR-002**: Reconversão só quando o SHA-256 da fonte muda; escrita idempotente (não regrava arquivo de conteúdo igual).
- **FR-003**: Cada parte começa com cabeçalho de origem (arquivo, hash, data de conversão, parte i/n).
- **FR-004**: H4 (`guard-read`) consulta `.ingest.json` e, ao negar binário ingerido, cita o `.md`; sem entrada → mensagem atual.
- **FR-005**: `ensureSpecKit` roda o init do `specify` só sem `.specify/`, nunca sobrescreve arquivos existentes do projeto.
- **FR-006**: `offerDocsIngest` lista `.docx/.pdf/.pptx/.xlsx` do projeto (ignora `node_modules`, `.git`, `docs/_ingested`, `bin`, `obj`) e
  só **sugere** o comando; não converte sozinho.
- **FR-007**: `applyMcpHygiene` grava `deniedMcpServers` no `.claude/settings.json` do projeto a partir de `mcpHygiene.deny`, idempotente, sem tocar outras chaves.
- **FR-008**: `deviakit-core/.mcp.json` declara `context7`; `deviakit-dotnet/.mcp.json` declara `microsoft-learn` (http); `deviakit-db` é plugin novo, opt-in, com DBHub fixado e `readonly = true`.
- **FR-009**: Manifest ganha `markitdown` e `ast-grep` (versões reais fixadas, `optional: true`; `specify` 1.4.3 vem da Fase 2 T014) e as envVars `CONTEXT7_API_KEY` e `DEVIAKIT_DB_DSN`.
- **FR-010**: `doctor` checa cada ferramenta/MCP desta fase (User Story 4), mantendo ≤ 40 linhas e `--json`.
- **FR-011**: (H12 é da Fase 2; sem requisito nesta fase.)
- **FR-012**: Skills S7/S8/S9 conforme User Story 6.
- **FR-013**: Nenhuma dependência npm em hooks/CLI. MarkItDown, DBHub, context7, ast-grep e `specify` são ferramentas externas fixadas, não dependências do código do kit.

### Key Entities

Ver `data-model.md`: `IngestState` (`.ingest.json`), `IngestPart`, `McpServerSpec`, chaves de config `docsIngest` e `mcpHygiene`.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: fixture `.docx` de 3 seções → 3 partes + INDEX; 2ª execução = 0 arquivos escritos; H4 aponta o `.md` (teste automatizado).
- **SC-002**: `doctor` tem uma linha por ferramenta/MCP da fase; saída ≤ 40 linhas; nenhum valor de env aparece.
- **SC-003**: DBHub real em SQLite rejeita `DROP`, `DELETE`, `INSERT` e `UPDATE` (4 chamadas, 4 `READONLY_VIOLATION`) e os dados permanecem (teste gated por toolchain).
- **SC-004**: `specify init` não altera bytes de `settings.json`, `CLAUDE.md`, `.gitignore`, `.mcp.json` pré-existentes (teste com `specify` real quando presente).
- **SC-005**: `npm test` verde em Windows e Linux (Node 20 e 22); testes que precisam de ferramenta externa ausente fazem `t.skip('motivo')`, nunca falham.
- **SC-006 (MANUAL, usuário)**: em projeto real do usuário: `docs-ingest` de um `.docx` real, `init` com Spec Kit, e DB MCP contra banco real com usuário só-SELECT (tarefa final).

## Assumptions

- Fase 4 entrega `deviakit init` e o registro de passos (`cli/src/init/steps/`); esta fase entrega os **passos** `speckit` (45), `docs-ingest` (46), `mcp-hygiene` (47) e `db-plugin` (48) como arquivos novos desse diretório (T011), sem editar o `init`.
- Fase 5 cria o plugin `deviakit-dotnet`; esta fase só acrescenta `.mcp.json` (T014 cria só esse arquivo se o diretório não existir, sem `plugin.json`).
- Nenhuma execução de instalação global na máquina do usuário durante a implementação: testes usam ferramentas já presentes ou `skip`.
