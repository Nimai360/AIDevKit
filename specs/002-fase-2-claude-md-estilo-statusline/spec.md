# Feature Specification: Fase 2 — CLAUDE.md enxuto, output style e statusline

**Feature Branch**: `feat/fases-2-7` (sem branch própria; ver planning-brief)
**Created**: 2026-11-23
**Status**: Draft
**Input**: Spec de design `docs/specs/2026-11-17-deviakit-design.md` §6, §11 Fase 2, §13 Q1/Q6; itens "parked/deferred to Phase 2" do ledger das Fases 0-1.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - CLAUDE.md global enxuto sem perder regra (Priority: P1)

O `home/CLAUDE.md` (o que o kit instala em `~/.claude/`) cai de 13,9 KB para <= 120 linhas e <= 6144 bytes.
Todo o conteúdo removido passa a existir numa skill, num hook, no `RTK.md` ou em teste, e cada regra tem
uma linha na tabela de rastreio `docs/components/claude-md-migration.md`.

**Why this priority**: é o ganho central da fase (menos tokens em toda sessão) e o risco central (perder regra).

**Independent Test**: `node --test cli/test/claude-md-budget.test.mjs cli/test/claude-md-migration.test.mjs`.

**Acceptance Scenarios**:

1. **Given** o repo, **When** o teste de orçamento roda, **Then** `home/CLAUDE.md` tem <= 120 linhas e <= 6144 bytes.
2. **Given** `original-rules.json` (inventário das regras do CLAUDE.md original), **When** o teste de migração roda,
   **Then** todo id tem exatamente uma linha na tabela, com status válido e âncora encontrada no destino.
3. **Given** a skill `code-navigation`, **When** lida, **Then** descreve `dispatches_to` (1 implementação) e NÃO afirma "DI não vira aresta".
4. **Given** o repo público, **When** `home/` e `plugins/` são varridos, **Then** não há conta, launcher nem caminho de unidade (`G:\`).

---

### User Story 2 - Skills que recebem o conteúdo removido (Priority: P1)

Seis skills novas (`large-context-gemini`, `code-navigation`, `security-checklist`, `performance-checklist`,
`web-ui-checklist`, `dotnet-gdrive-artifacts`) e o contrato de delegação absorvido por `codex-collaboration`.
O guard opcional H12 bloqueia `dotnet build/test` em pasta sincronizada sem `--artifacts-path`.

**Independent Test**: `node --test cli/test/skills.test.mjs plugins/deviakit-core/hooks/guard-dotnet-gdrive.test.mjs`.

**Acceptance Scenarios**:

1. **Given** cada skill nova, **Then** tem frontmatter `name`/`description` de gatilho, corpo <= 200 linhas e passa na higiene de dados pessoais.
2. **Given** `guards.syncedPaths` contendo uma pasta e `dotnet build X.csproj` com cwd dentro dela, **Then** H12 nega com o comando corrigido (`--artifacts-path`).
3. **Given** `syncedPaths` vazio (default), **Then** H12 libera sempre.

---

### User Story 3 - Output style `terse` ativo por padrão (Priority: P1)

`home/output-styles/terse.md` (com `keep-coding-instructions: true`) e `outputStyle: "terse"` no `settings.fragment.json`.
O merge nunca sobrescreve um `outputStyle` ou `statusLine` que o usuário escolheu.

**Independent Test**: `node --test cli/test/output-style.test.mjs cli/test/install/settings-merge.test.mjs`.

**Acceptance Scenarios**:

1. **Given** settings sem `outputStyle`, **When** o install roda, **Then** `outputStyle` = `terse` e o install 2x é byte-idêntico.
2. **Given** settings com `outputStyle: "Explanatory"`, **Then** o valor permanece e o relatório avisa "mantido".

---

### User Story 4 - Statusline de uma linha (Priority: P2)

`branch* | ctx 43% | $0.82 | model | dossiê: <feature>` (+ `cache NN%` quando o Claude Code informa), cor de alerta em
ctx >= 60% e >= 80%, sem rede, sem quebrar com entrada inesperada.

**Independent Test**: `node --test cli/test/statusline.test.mjs`.

**Acceptance Scenarios**:

1. **Given** o JSON de entrada documentado (`contracts/statusline.md`), **Then** a saída é exatamente a linha esperada (sem ANSI quando `NO_COLOR=1`).
2. **Given** ctx 61% e 85%, **Then** a sugestão `/compact` e `/clear` aparece respectivamente.
3. **Given** stdin vazio, JSON inválido ou fora de repositório git, **Then** sai com código 0 e linha mínima (nunca stack trace).

---

### User Story 5 - Medição e dívida da Fase 1 (Priority: P2)

`deviakit metrics` passa a reportar o contexto inicial por sessão (prova do ganho); `doctor` valida orçamento,
output style e statusline; os itens parked do ledger (uninstall, doctor, CI/higiene) são corrigidos ou
explicitamente rejeitados com motivo; a latência dos guards é medida e a decisão "1 processo Node" é registrada.

**Independent Test**: `npm test` (suíte inteira verde) + `docs/components/hook-latency.md` com números e decisão.

## Requirements *(mandatory)*

- **FR-001**: `home/CLAUDE.md` MUST respeitar 120 linhas / 6144 bytes; a função de medição é a MESMA no doctor e no teste de CI.
- **FR-002**: Toda regra do CLAUDE.md original MUST constar na tabela de rastreio com destino verificável por teste (arquivo existe e contém a âncora).
- **FR-003**: Conteúdo pessoal/de máquina MUST sair de `home/` (repo público). O destino dele é `~/.claude/rules/*.md` do usuário (nunca versionado, nunca tocado pelo kit); o procedimento fica documentado.
- **FR-004**: A tabela de roteamento do CLAUDE.md MUST listar só ferramentas que existem hoje (Serena, `graphify path`, Explore); as demais linhas (`deviakit flow`, ast-grep, Context7) entram quando a fase que as cria as entregar.
- **FR-005**: `terse.md` MUST ter `keep-coding-instructions: true` e as exceções explícitas (risco, bloqueio, tradeoff, decisão não óbvia).
- **FR-006**: O merge MUST aplicar `statusLine`/`outputStyle` só se ausentes ou já do kit; MUST NOT alterar o resultado do install 2x (byte-idêntico) nem o `uninstall`.
- **FR-007**: A statusline MUST executar o trabalho próprio em <= 150 ms (fora o startup do Node), sem rede, fail-safe.
- **FR-008**: H12 MUST seguir a constituição (stdlib, fail-open com log, testes libera/bloqueia/fail-open) e ficar inerte com `syncedPaths` vazio.
- **FR-009**: `deviakit metrics` MUST expor `initialContextTokens` (média do 1o request de cada sessão principal) e o delta contra baseline que o tenha; baseline antigo sem o campo mostra `n/d`.
- **FR-010**: Itens de ledger: uninstall (symlink aninhado, rerun sem backup, restore parcial), minors do doctor (T17) e de CI/higiene (T18) tratados em tarefa própria; cada um corrigido ou rejeitado com motivo em `research.md`.
- **FR-011**: `specify` fixado no manifest na versão verificada (Q6).

## Success Criteria *(mandatory)*

- **SC-001**: `home/CLAUDE.md` <= 6144 bytes (de 13,9 KB: >= 55% menor), verificado por teste no CI (matriz win+ubuntu).
- **SC-002**: Tabela de rastreio 100% preenchida (teste falha com 1 id sem linha).
- **SC-003 (MANUAL)**: contexto inicial por sessão cai e cache hit não piora, medido com `deviakit metrics` em >= 5 sessões reais (T026).
- **SC-004**: `npm test` verde; `deviakit doctor` com `claude-md`, `output-style`, `statusline` ✓ numa máquina pós-install.
- **SC-005**: latência dos guards medida (p50/p95) com decisão registrada.

## Assumptions

- O orçamento mede só o arquivo `CLAUDE.md`; o `@RTK.md` importado (~1 KB) é medido e reportado à parte ("efetivo"), conforme a doc oficial de que imports não reduzem custo de contexto.
- O `home/CLAUDE.md` do repo é o que o kit instala; o `~/.claude/CLAUDE.md` pessoal do mantenedor (Codex launcher, 2ª conta, voz, Spec Kit) NÃO é versionado.
- Fases 5 e 6 acrescentam suas linhas à tabela de roteamento (ver `research.md` D5).
