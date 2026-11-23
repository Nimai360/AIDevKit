# Feature Specification: Fase 4 — Contexto de sessão

**Feature Branch**: `feat/fases-2-7` (branch única das Fases 2–7; não criar outra)

**Created**: 2026-11-23

**Status**: Draft

**Input**: Fase 4 de `docs/specs/2026-11-17-deviakit-design.md` §11 — H6 `session-brief`, H7
`graph-refresh`, S1 `context-bootstrap`, S2 `feature-dossier`, `deviakit init` (§8 passos 1-3, 5, 6, 8 e
o passo 4 graphify), checagens "no diretório atual" do `doctor` (§5.5), comandos `/dk-dossier` e
`/dk-doctor` (§7.2), questão Q8 (§13).

Fora do escopo (ficam para outras fases, mas o `init` já nasce preparado para recebê-las): passo 4a
Spec Kit e 4b docs-ingest (Fase 6), passo 7 `deviakit index` (Fase 5), statusline (Fase 2, só
**consome** o contrato `.deviakit/active-dossier`), H10 (Fase 3, consome o contrato `graph-dirty`).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Sessão retomada continua a feature (Priority: P1)

Depois de `/clear`, `resume` ou `compact`, a IA recebe, antes do primeiro prompt, um resumo curto do
estado do projeto e do dossiê ativo (objetivo/spec, tarefa atual, próximo passo, pendências), e não
precisa reler arquivos que o dossiê já resume.

**Why this priority**: é o ganho medido da fase (spec §11 Fase 4).

**Independent Test**: fixture de projeto git com dossiê ativo; rodar o hook H6 com payload
`SessionStart` de cada `source` e comparar a saída com o esperado (≤ 40 linhas; em `compact`, dossiê
completo).

**Acceptance Scenarios**:

1. **Given** projeto git com alterações e dossiê ativo, **When** SessionStart `resume`, **Then** a
   saída traz branch, `git status` resumido, `git diff --stat` (top 10), idade do grafo vs HEAD,
   trechos do dossiê e até 3 lições recentes, em ≤ `sessionBrief.maxLines` linhas.
2. **Given** o mesmo projeto, **When** SessionStart `compact`, **Then** o dossiê ativo é reinjetado
   por inteiro (limitado por `sessionBrief.compactDossierMaxLines`).
3. **Given** projeto sem `.deviakit/`, **When** SessionStart `startup`, **Then** a saída traz o brief
   git e UMA linha sugerindo `deviakit init`.
4. **Given** git ausente, repositório sem commits, dossiê apontando para arquivo inexistente ou
   `lessons.md` ilegível, **When** o hook roda, **Then** a parte afetada some, o resto sai e o exit é
   0 (fail-open).

---

### User Story 2 - `deviakit init` prepara o projeto, de forma idempotente (Priority: P1)

Na raiz de um projeto, `deviakit init` detecta stacks, habilita os plugins de adapter no escopo do
projeto, configura Serena e Graphify, cria `.deviakit/`, atualiza o `.gitignore` e sugere as skills
seguintes. Rodar duas vezes não gera diff na segunda.

**Why this priority**: sem o init não existe `.deviakit/` para os hooks e o doctor.

**Independent Test**: fixture com projeto .NET + TS (git real, runner falso com efeitos em disco);
rodar `init` 2×; hash de todos os arquivos (exceto `.git/`) idêntico entre a 1ª e a 2ª execução.

**Acceptance Scenarios**:

1. **Given** fixture .NET + TS, **When** `init`, **Then** `.mcp.json` tem `serena`, `.serena/project.yml`
   existe, `.deviakit/{config.json,lessons.md,dossiers/,state/}` existem, `.gitignore` tem o bloco
   delimitado e os plugins de adapter aplicáveis ficam em `enabledPlugins` do `.claude/settings.json`
   do projeto.
2. **Given** `init` já executado, **When** `init` de novo, **Then** nenhum arquivo muda (hash) e
   nenhum comando de escrita é emitido ao runner.
3. **Given** `.mcp.json`/`.claude/settings.json`/`.gitignore` do usuário com conteúdo próprio,
   **When** `init`, **Then** conteúdo alheio é preservado e o formato (EOL, indentação, BOM) é mantido.
4. **Given** `--dry-run`, **When** `init`, **Then** nada é escrito e o relatório diz o que seria feito.
5. **Given** um arquivo novo em `cli/src/init/steps/` exportando `id`, `order` e `run`, **When**
   `init`, **Then** o passo roda na posição de `order` sem editar o framework (extensibilidade das
   Fases 5/6).
6. **Given** ferramenta ausente (serena, graphify) ou projeto sem git, **When** `init`, **Then** o
   passo afetado vira ⚠ com a correção em pt-BR, os demais seguem, e o exit é 0 (ausência de
   ferramenta opcional não é falha); erro de execução real vira ✗ e exit 1.

---

### User Story 3 - Dossiê da feature (S2) com contrato para statusline e H6 (Priority: P2)

`deviakit dossier [nome]` (e `/dk-dossier`) cria ou ativa `.deviakit/dossiers/<slug>.md` com o
formato fixo da skill `feature-dossier` e grava `.deviakit/active-dossier`.

**Why this priority**: H6 e a statusline dependem do contrato; a criação determinística é código, o
preenchimento é skill.

**Independent Test**: `dossier` com nome novo cria arquivo + ponteiro; repetido não reescreve; sem
nome mostra o ativo; nome inválido recusa com exit 2.

**Acceptance Scenarios**:

1. **Given** projeto com `.deviakit/`, **When** `dossier "Fase 4 sessão"`, **Then** cria
   `dossiers/fase-4-sessao.md` (template) e `active-dossier` = `fase-4-sessao\n`.
2. **Given** dossiê existente, **When** `dossier fase-4-sessao`, **Then** só (re)aponta o ativo; o
   arquivo não é reescrito.
3. **Given** nome com `..`, `/`, ou vazio após normalização, **When** `dossier`, **Then** exit 2 e
   nada é escrito.

---

### User Story 4 - H7 marca grafo sujo (Priority: P2)

Após cada edição de código num projeto com `.deviakit/`, H7 grava `.deviakit/state/graph-dirty`
(sem rodar graphify). H10 (Fase 3) consome o marcador.

**Acceptance Scenarios**:

1. **Given** projeto inicializado, **When** PostToolUse `Edit` de `src/Foo.cs`, **Then** o marcador
   existe com timestamp ISO; uma 2ª edição não o reescreve.
2. **Given** edição de `.md`, de arquivo fora do projeto, de `node_modules/` ou de `graphify-out/`,
   **When** PostToolUse, **Then** nenhum marcador.
3. **Given** projeto sem `.deviakit/`, **When** PostToolUse, **Then** nenhum marcador e nenhum erro.

---

### User Story 5 - Skills S1/S2, comandos e doctor do projeto (Priority: P3)

- Skills `feature-dossier` (S2) e `context-bootstrap` (S1) no plugin core, com descrição de gatilho
  precisa, corpo ≤ 200 linhas e sem dado pessoal.
- Comandos `/dk-dossier [nome]` e `/dk-doctor` finos, chamando o CLI.
- `deviakit doctor` ganha checagens "no diretório atual" (§5.5).

**Acceptance Scenarios**:

1. **Given** o plugin, **When** `claude plugin validate` (se `claude` existir) e testes de estrutura,
   **Then** skills e comandos são válidos.
2. **Given** projeto inicializado pelo `init`, **When** `doctor`, **Then** os checks `project:*` ficam
   ✓; em projeto sem `.deviakit/` há 1 ⚠ `project:init` sugerindo `deviakit init`; nunca ✗.
3. **Given** `doctor` em qualquer cwd, **Then** a saída segue ≤ 40 linhas e `--json`.

---

### Edge Cases

- `init` fora de um repositório git: `graphify hook install` é pulado (⚠); o resto roda.
- `.gitignore` com CRLF: o bloco usa CRLF; o bloco existente é substituído no lugar, nunca duplicado.
- `.mcp.json` já com entrada `serena` (ex.: `--context ide-assistant --project .`): não é tocada.
- `.claude/settings.json` já escrito pelo `graphify install --project` (hooks): preservado; o `init`
  só acrescenta `enabledPlugins`.
- Monorepo: stacks detectados até profundidade 3, ignorando `node_modules`, `bin`, `obj`, `.git`,
  `graphify-out`, `.serena`, `.deviakit`.
- Adapter ainda inexistente no kit (`plugins/deviakit-dotnet|ts` só nascem na Fase 5): ⚠ "adapter
  ainda não disponível"; nada é gravado em `enabledPlugins`.
- Dossiê gigante: H6 limita por linhas e por 9.000 caracteres (o Claude Code move contexto > 10.000
  caracteres para arquivo, ver research D6).
- Windows/Linux: caminhos com espaço, CRLF, BOM em `.mcp.json`/`settings.json`.
- Python detectado (`pyproject.toml`): reportado como "stack futuro", sem plugin.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST fornecer o hook H6 (`SessionStart`, matcher
  `startup|resume|clear|compact|fork`) que injeta `additionalContext` conforme
  `contracts/session-brief.md`, em ≤ `sessionBrief.maxLines` linhas e ≤ 9.000 caracteres.
- **FR-002**: Em `compact`, H6 MUST reinjetar o dossiê ativo por inteiro (cap
  `sessionBrief.compactDossierMaxLines`, default 120).
- **FR-003**: H6 MUST ser fail-open: qualquer falha de git/arquivo omite a parte e loga; exit 0.
- **FR-004**: H6 MUST ler lições de `.deviakit/lessons.md` pelo formato de
  `contracts/lessons-format.md` (últimas 3) e MUST ignorar linhas fora do formato.
- **FR-005**: O sistema MUST fornecer H7 (`PostToolUse` `Edit|Write|MultiEdit`) conforme
  `contracts/graph-dirty.md`; MUST NOT executar graphify.
- **FR-006**: O sistema MUST fornecer `deviakit init` com lista de passos plugáveis (descoberta
  automática em `cli/src/init/steps/`, ordenada por `order`), `--dry-run`, `--stack
  auto|dotnet|ts|python` e relatório pt-BR (✓/⚠/✗), reutilizando `makeReporter`/`runCommand`.
- **FR-007**: Os passos da Fase 4 MUST ser: `stacks` (10), `plugins` (20), `serena` (30),
  `graphify` (40), `dotdir` (50), `gitignore` (60), `suggest` (80). Ordens 45, 46 e 70 ficam
  reservadas às Fases 6 (Spec Kit, docs-ingest) e 5 (index).
- **FR-008**: `init` MUST ser idempotente: segunda execução sem alteração de arquivo e sem comando de
  escrita ao runner. Cada passo compara estado desejado × atual antes de escrever.
- **FR-009**: O passo `plugins` MUST habilitar, no `.claude/settings.json` do projeto, só os plugins do
  manifest cujo `enableWhen` casa com um stack detectado e cujo diretório existe em `plugins/`.
- **FR-010**: O passo `serena` MUST criar `.serena/project.yml` via `serena project create` quando
  ausente e MUST acrescentar a entrada `serena` ao `.mcp.json` com o comando de `research.md` D2,
  sem tocar em entrada `serena` existente.
- **FR-011**: O passo `graphify` MUST executar `graphify install --project`, `graphify extract .
  --code-only` (só se `graphify-out/graph.json` não existe) e `graphify hook install` (só em repositório
  git, só se o hook não está instalado).
- **FR-012**: O passo `dotdir` MUST criar `.deviakit/{config.json,lessons.md,dossiers/,state/}` sem
  sobrescrever arquivo existente; `config.json` novo grava `dossier.versioned=false` (Q8).
- **FR-013**: O passo `gitignore` MUST manter bloco `# >>> deviakit` / `# <<< deviakit` com as
  entradas de `contracts/gitignore-block.md` (inclui as contribuídas por outros passos via
  `ctx.ignore`), preservando EOL e conteúdo alheio.
- **FR-014**: `deviakit dossier [nome]` MUST criar/ativar dossiê conforme `data-model.md` e MUST
  validar o slug contra path traversal.
- **FR-015**: O plugin core MUST ter skills `feature-dossier` e `context-bootstrap`, comandos
  `dk-dossier` e `dk-doctor` e o shim `bin/deviakit` que localiza o CLI do kit.
- **FR-016**: `deviakit install` MUST gravar `kitRoot` em `install-state.json` (consumido pelo shim).
- **FR-017**: `deviakit doctor` MUST ganhar checks `project:*` somente leitura, nunca ✗ (ver plan).
- **FR-018**: Config nova em `.deviakit/config.json` (`dossier.versioned`,
  `sessionBrief.compactDossierMaxLines`) com default em código e schema; tipo errado cai no default.
- **FR-019**: Saída ao usuário em pt-BR; zero dependência npm em hooks/CLI (stdlib).

### Key Entities

- **Dossiê**: `.deviakit/dossiers/<slug>.md` com seções fixas (`data-model.md`).
- **Ponteiro ativo**: `.deviakit/active-dossier` (uma linha, slug).
- **Marcador de grafo sujo**: `.deviakit/state/graph-dirty`.
- **Passo do init**: módulo `{ id, order, run(ctx) }` (`contracts/init-steps.md`).
- **Brief**: texto injetado por H6.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `init` 2× em fixture .NET + TS: hash de árvore idêntico (teste automatizado).
- **SC-002**: H6 p95 ≤ 1 s em fixture com repositório de 500 arquivos (teste mede 20 execuções);
  H7 p95 dentro do orçamento de hooks Pre/Post da Constituição (≤ 300 ms, ressalva Node/Windows já
  documentada na Fase 1).
- **SC-003**: Saída do H6 sempre ≤ `maxLines` linhas e ≤ 9.000 caracteres (teste com dossiê/diff
  gigantes).
- **SC-004**: `doctor` em projeto inicializado: 0 ✗ e 0 ⚠ nos checks `project:*`.
- **SC-005 (MANUAL)**: sessão retomada após `/clear` continua a feature sem reler arquivos já
  resumidos: Reads na 1ª etapa da sessão caem vs baseline (`deviakit metrics`, procedimento em T022).

## Assumptions

- Fases 0–1 prontas; `makeReporter`, `runCommand`, `readJsonPreserving`/`writeJsonPreserving`,
  `createRunner` e o `doctor` existem como no repositório hoje.
- A Fase 3 grava `.deviakit/lessons.md` no formato de seu `contracts/lessons-format.md` (cabeçalhos `## data · classe · título`) e é dona do parser (`hooks/lib/lessons.mjs`); H6 só o importa.
- A Fase 2 lê `.deviakit/active-dossier` conforme `contracts/active-dossier.md`; a Fase 4 só garante o
  contrato.
- Adapters `deviakit-dotnet|ts` nascem na Fase 5; até lá o passo `plugins` avisa e não grava.
- Ferramentas locais verificadas em 2026-11-23: Claude Code 2.1.306, serena 2.0.0.dev0 (o pin do manifest
  `1.6.2.dev0` é corrigido em T023), graphify 0.9.65 (pin fixado pela Fase 3 T021), node ≥ 20.
