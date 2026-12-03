# Feature Specification: Fase 8 — Guardrails de qualidade, regras por caminho e skills do ECC

**Feature Branch**: a definir pelo usuário antes da implementação (o planejamento foi feito em `master`, só documentos)

**Created**: 2026-12-03

**Status**: Draft

**Input**: `.superpowers/sdd/fase-8/BRIEF.md` (escopo aprovado pelo usuário) e, para o conteúdo de hooks,
regras e testes de origem, o documento "replicar config ECC" do usuário (fora do repo; o conteúdo relevante
está transcrito em `research.md` R1–R4). Skills de origem: ECC `affaan-m/ECC@4adeee6732a12d1540f49a4d50a38ce8c97f9a53` (MIT).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Aviso quando a IA afrouxa lint/analyzer (Priority: P1)

Quando um check falha, o caminho mais curto para a IA é afrouxar a regra (editar `.editorconfig`,
`tsconfig`, pôr `<NoWarn>` no `.csproj`, `#pragma warning disable`, `@ts-ignore`). O usuário quer ser
avisado — sem bloqueio nem pergunta, porque pode estar longe do PC — e quer que o aviso entre no contexto
da IA para que ela prefira corrigir o código e cite a mudança no relatório final. Se o próprio usuário
pediu a mudança no último prompt, não há aviso.

**Why this priority**: é o guardrail de qualidade de maior impacto: impede a degradação silenciosa do
lint/analyzer sem nunca travar a sessão.

**Independent Test**: rodar o hook com payloads de Edit/MultiEdit/Write contra uma pasta temporária com
configs e códigos de exemplo e com transcripts sintéticos; verificar `warn`/`allow` em todos os casos do
arquivo de origem.

**Acceptance Scenarios**:

1. **Given** `.editorconfig` existente, **When** a IA o edita, **Then** a saída tem aviso (contexto + tela)
   citando o arquivo, sugerindo "corrigir o código" e "relatório final", e nunca uma decisão de bloqueio/pergunta.
2. **Given** o último prompt humano cita `tsconfig`, **When** a IA edita `tsconfig.json`, **Then** não há aviso.
3. **Given** prompt humano anterior autorizou mas o ÚLTIMO não, ou a autorização veio de texto injetado
   (resultado de ferramenta, mensagem de sistema, notificação de tarefa), **When** a IA edita, **Then** há aviso.
4. **Given** `.csproj` existente, **When** a mudança adiciona `<NoWarn>`, `TreatWarningsAsErrors false` ou
   `Nullable disable`, **Then** aviso; edição comum (PackageReference) ou que mantém supressão existente: sem aviso.
5. **Given** código `.cs`/`.ts`, **When** a mudança adiciona `#pragma warning disable`, `[SuppressMessage]`,
   `@ts-ignore`, `eslint-disable`, `@ts-nocheck` (inclusive via Write sobre arquivo existente), **Then** aviso;
   remover/manter supressão ou edição comum: sem aviso.
6. **Given** config que ainda não existe, **When** a IA o cria, **Then** sem aviso.
7. **Given** "corrija os warnings" como último prompt, **When** a IA adiciona `#pragma`, **Then** aviso
   ("warning" sozinho não autoriza suprimir); "pode usar pragma" autoriza.

---

### User Story 2 - Aviso quando a IA pula os hooks do git (Priority: P1)

O CLAUDE.md proíbe `--no-verify` sem pedido explícito, mas a regra de texto perde para o caminho curto
quando o pre-commit falha. O usuário quer um aviso (sem bloqueio) em `git commit --no-verify`,
`git commit -n`/`-nm`/`-anm`, `git push/merge/... --no-verify` e troca de `core.hooksPath`, tanto em Bash
quanto em PowerShell, sem falso positivo em mensagens de commit, `git log -n 5`, `echo --no-verify` etc.

**Why this priority**: bypass de hook é o desvio mais comum de qualidade em commits feitos por IA.

**Independent Test**: tabela DENY/ALLOW do arquivo de origem executada contra o hook real.

**Acceptance Scenarios**:

1. **Given** qualquer comando da lista DENY de origem (13 casos), **When** o hook roda, **Then** aviso.
2. **Given** qualquer comando da lista ALLOW de origem (10 casos), **When** o hook roda, **Then** sem aviso.
3. **Given** último prompt humano "commita com --no-verify" ou "pode pular o hook", **When** `git commit -n`,
   **Then** sem aviso; autorização injetada (não humana) não vale.
4. **Given** ferramenta PowerShell, **When** `git commit --no-verify`, **Then** aviso; ferramenta Read: nada.

---

### User Story 3 - Regras de revisão por linguagem carregadas só quando relevantes (Priority: P2)

O usuário quer checklists de revisão (falha silenciosa e desenho de tipos para TS/JS/Py; checklist C#)
que só entram no contexto quando a sessão toca arquivos daquele tipo, instalados e removidos pelo kit.
Em máquinas onde `~/.claude/rules` é um link para uma pasta compartilhada, o kit escreve através do link
sem destruí-lo.

**Why this priority**: amplia a qualidade de revisão sem custo de contexto em sessões que não tocam a linguagem.

**Independent Test**: `install`/`sync`/`uninstall` contra um HOME temporário (com e sem `rules` como
link), conferindo arquivos, link preservado e restauração.

**Acceptance Scenarios**:

1. **Given** HOME sem `~/.claude/rules`, **When** `install`, **Then** existem `rules/deviakit/review-focus.md`
   (paths TS/TSX/JS/JSX/MJS/PY) e `rules/deviakit/csharp-review.md` (paths `**/*.cs`); **When** `uninstall`,
   **Then** `rules/deviakit/` some e `rules/` volta a não existir.
2. **Given** `~/.claude/rules` é junction/symlink para outra pasta com arquivos do usuário, **When** `install`,
   **Then** os arquivos são gravados na pasta-alvo, o link continua link e os arquivos do usuário ficam
   intactos; **When** `uninstall`, **Then** só `deviakit/` sai da pasta-alvo e o link continua.
3. **Given** a regra C#, **Then** ela não fala de "legado daqui" e a nota de .NET Framework legado aponta
   para a skill `inherit-legacy-style`.
4. **Given** o kit, **Then** não existe regra "dotnet-build-drive" (já coberta por `guard-dotnet-gdrive` +
   skill `dotnet-gdrive-artifacts`).

---

### User Story 4 - Skills do ECC no kit com atribuição (Priority: P2)

O usuário quer 5 skills do ECC disponíveis via plugins do kit, com licença e origem citadas, sem gatilhos
em chinês nem links para skills inexistentes no kit.

**Why this priority**: completa a adoção parcial do ECC já validada no outro PC, de forma reprodutível.

**Independent Test**: teste de conteúdo lendo cada `SKILL.md` e `LICENSE-ECC`.

**Acceptance Scenarios**:

1. **Given** o plugin core, **Then** contém `inherit-legacy-style`, `loop-design-check`,
   `mcp-dependency-review`, `config-gc`; o plugin dotnet contém `windows-desktop-e2e` (versão em inglês).
2. **Given** cada uma das 5 pastas, **Then** há `LICENSE-ECC` idêntico ao LICENSE do ECC no commit fixado e
   o `SKILL.md` cita `affaan-m/ECC@4adeee67` sem alegar autoria do DevIAKit.
3. **Given** qualquer das 5 descriptions, **Then** não há caracteres CJK; o corpo não cita skills que o kit não tem
   (ex.: `autonomous-loops`).
4. **Given** o kit, **Then** `module-regression` não existe.
5. **Given** `config-gc`, **Then** o texto mantém a confirmação item a item antes de apagar.

---

### User Story 5 - CLAUDE.md e codex-collaboration com as novas regras de entrega (Priority: P3)

O usuário quer, dentro do orçamento do CLAUDE.md: (a) listar consumidores por evidência antes de mudança
cross-module/interface pública (não confirmado = `não verificado`); (b) passo final comparando o diff com o
escopo declarado; (c) critério de biblioteca em 1 linha; (d) 1 linha apontando as regras por linguagem.
E na skill `codex-collaboration`: Codex indisponível numa mudança de alto risco → `/code-review high` com o
mesmo critério.

**Why this priority**: regra de texto curta; o grosso do ganho vem dos hooks e regras.

**Independent Test**: teste de conteúdo + teste de orçamento existente.

**Acceptance Scenarios**:

1. **Given** `home/CLAUDE.md`, **Then** contém `find_referencing_symbols`, `graphify path`, `não verificado`,
   a frase de comparação diff × escopo, `adopt`/`extend`/`compose`/`build`, `~/.claude/rules/deviakit/` e
   continua ≤ 120 linhas e ≤ 6144 bytes.
2. **Given** `codex-collaboration`, **Then** cita `/code-review high` para Codex indisponível (quota, erro, ausente).

---

### Edge Cases

- Payload ilegível, ferramenta diferente da esperada, `file_path` ausente: sem aviso, exit 0 (fail-open).
- Transcript ausente/ilegível/linha JSON inválida: trata como "sem autorização" (aviso continua).
- Último prompt com conteúdo em lista de partes: só partes `text` contam.
- `git` dentro de aspas (mensagem de commit, `--grep='--no-verify'`) não dispara; `-mn` = mensagem "n" não é `-n`.
- Comando composto (`&&`, `||`, `;`, `|`, quebra de linha): cada segmento é avaliado.
- Nome de config com caixa diferente (`directory.build.props`): reconhecido.
- `~/.claude/rules` link quebrado: o install não substitui o link; falha registrada e o resto continua
  (ver research.md R6).
- Usuário editou um arquivo de regra instalado: `sync` trata como conflito (mantém o do usuário), como os demais arquivos de `home/`.
- Uninstall com backup antigo (anterior à Fase 8, sem menção a `rules/deviakit`): `rules/deviakit/` é removido mesmo assim (pasta do kit).

## Requirements *(mandatory)*

### Functional Requirements

**Lib comum (BRIEF item 1)**

- **FR-001**: A lib comum dos guards MUST oferecer `warn(reason)` que produz saída PreToolUse com
  `systemMessage` e `hookSpecificOutput.additionalContext` iguais ao motivo, exit 0, e MUST NOT emitir
  `permissionDecision`.
- **FR-002**: A lib comum MUST oferecer `lastHumanPrompt(transcriptPath)` que devolve o texto da última
  entrada `type:'user'` com `origin.kind==='human'` (string, ou partes `text` unidas por `\n`); tool_result,
  `isMeta` e `task-notification` MUST NOT contar; arquivo ausente/ilegível → `''`.

**Hook guard-config-protection (BRIEF item 2)**

- **FR-003**: Hook PreToolUse `Edit|MultiEdit|Write` MUST avisar (FR-001) ao editar config de lint/analyzer
  existente (lista de research.md R2), salvo se o último prompt humano contiver o "stem" do arquivo.
- **FR-004**: MUST avisar quando `.csproj/.vbproj/.fsproj/.props/.targets` ou código ganham supressão
  (contagem depois > antes, nos trechos tocados ou no arquivo inteiro em Write), salvo se o último prompt
  humano contiver palavra de autorização de supressão (lista R2; "warning"/"aviso" sozinhos não autorizam).
- **FR-005**: Criar config novo, edição comum, manter ou remover supressão MUST NOT avisar.
- **FR-006**: Os 26 casos de teste do arquivo de origem para este hook MUST ser portados (mesmas entradas e
  decisões esperadas).

**Hook guard-git-no-verify (BRIEF item 3)**

- **FR-007**: Hook PreToolUse `Bash|PowerShell` MUST avisar quando algum segmento do comando (fora de aspas)
  roda `git` com `--no-verify` em subcomando que dispara hooks (commit, push, merge, rebase, cherry-pick, am,
  revert, pull), `git commit` com `-n` em grupo de flags curtas antes de flag que consome valor, ou menciona
  `core.hooksPath`; salvo autorização do último prompt humano (regex R3).
- **FR-008**: Todos os casos do arquivo de origem (13 DENY, 10 ALLOW e os 7 demais) MUST ser portados.

**Comum aos dois hooks**

- **FR-009**: Os dois hooks MUST NEVER bloquear nem perguntar; erro interno MUST ser fail-open com linha em
  `hooks.log`; ambos MUST estar registrados em `plugins/deviakit-core/hooks/hooks.json` com timeout 10.
- **FR-010**: Mensagens ao usuário em pt-BR (sem acento, como na origem, ou com acento: indiferente para o
  teste, que casa `corrigir o codigo|código` e `relatorio|relatório final`).

**Regras por caminho (BRIEF item 4)**

- **FR-011**: `install` e `sync` MUST instalar `~/.claude/rules/deviakit/review-focus.md` (frontmatter
  `paths:` com `**/*.ts`, `**/*.tsx`, `**/*.js`, `**/*.jsx`, `**/*.mjs`, `**/*.py`) e
  `~/.claude/rules/deviakit/csharp-review.md` (`paths:` `**/*.cs`), com o conteúdo de origem (R4).
- **FR-012**: A regra C# MUST ser generalizada: sem "legado daqui"; a nota de .NET Framework legado aponta a
  skill `inherit-legacy-style`; a referência cruzada de `review-focus.md` aponta `csharp-review.md`.
- **FR-013**: Regra "dotnet-build-drive" MUST NOT ser instalada.
- **FR-014**: Se `~/.claude/rules` for junction/symlink, install/sync MUST escrever através dele e MUST NOT
  substituí-lo; uninstall MUST remover só `rules/deviakit/` (pelo caminho do link) e preservar o link.
- **FR-015**: `uninstall` MUST remover `rules/deviakit/` e, se o install criou `~/.claude/rules`, removê-lo
  quando vazio; com backup anterior à Fase 8, `rules/deviakit/` MUST ser removido igualmente.

**CLAUDE.md (BRIEF item 5)**

- **FR-016**: `home/CLAUDE.md` MUST ganhar, em Delivery: listagem de consumidores por evidência (Serena
  `find_referencing_symbols`, `graphify path`; não confirmado = `não verificado`) e o passo final de
  comparar o diff com o escopo declarado (autorizado? código temporário, shim ou consumidor não verificado?
  relate, não esconda).
- **FR-017**: Em Engineering, o bullet de biblioteca MUST virar 1 linha com: só para funcionalidade
  genérica; registry antes de GitHub; adopt/extend/compose/build e declarar a escolha.
- **FR-018**: MUST existir 1 linha apontando `~/.claude/rules/deviakit/` como regras por linguagem.
- **FR-019**: O arquivo MUST continuar ≤ 120 linhas e ≤ 6144 bytes (`claude-md-budget`) e sem quebrar
  `claude-md-migration`.

**codex-collaboration (BRIEF item 6)**

- **FR-020**: A skill MUST dizer: Codex indisponível (quota, erro, ausente) em mudança de alto risco →
  `/code-review high` com o mesmo critério; não pular a segunda opinião.

**Skills ECC (BRIEF item 7)**

- **FR-021**: `plugins/deviakit-core/skills/` MUST conter `inherit-legacy-style`, `loop-design-check`,
  `mcp-dependency-review`, `config-gc`; `plugins/deviakit-dotnet/skills/` MUST conter `windows-desktop-e2e`
  (de `skills/`, não `docs/ja-JP`).
- **FR-022**: Cada pasta MUST ter `LICENSE-ECC` byte-idêntico ao LICENSE do ECC no commit fixado e citar
  origem `affaan-m/ECC@4adeee67` (frontmatter `metadata` ou rodapé), sem alegar autoria.
- **FR-023**: Ajustes permitidos e só estes: remover gatilhos CJK da description; remover/reescrever links
  para skills ausentes do kit. `config-gc` MUST manter confirmação antes de apagar.
- **FR-024**: `module-regression` MUST NOT ser incluída.

**Docs (BRIEF item 8)**

- **FR-025**: `docs/components/hooks.md` MUST documentar os 2 hooks (matcher, "não bloqueia (avisa)",
  autorização pelo último prompt humano); README MUST citar regras por caminho, skills ECC com crédito e
  licença MIT; `docs/components/rules.md` MUST descrever regras por caminho e o comportamento com link.

**Fora do escopo (BRIEF)**

- **FR-026**: MUST NOT entrar no kit: seção "Autonomia (posso estar longe do PC)", referência a legado .NET
  pessoal (vão para `personal-rules.md` do usuário), Codegraph, `.github/workflows/ci.yml`, `prereqs.git`,
  regra `dotnet-build-drive`, skill `module-regression`, hooks/rules/plugins do ECC além das 5 skills.

**Restrições**

- **FR-027**: Repo público: nenhum arquivo novo pode violar `repo-hygiene` (fixtures com `Acme`); Node ≥ 20,
  sem dependência npm; `npm test` verde.

### Key Entities

- **Guard decision**: `allow` (sem saída) ou `warn` (motivo → contexto + tela); nunca `deny`/`ask` nestes hooks.
- **Último prompt humano**: texto da última entrada humana do transcript da sessão; fonte única de autorização.
- **Regra por caminho**: markdown com frontmatter `paths:` instalado em `~/.claude/rules/deviakit/`.
- **Skill ECC**: pasta copiada com `SKILL.md` + `LICENSE-ECC`, origem fixada por commit.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% dos casos de teste de origem dos dois hooks (26 + 30) passam contra os hooks do kit, e
  nenhum produz decisão de bloqueio/pergunta.
- **SC-002**: install → uninstall num HOME temporário deixa `~/.claude` sem `rules/deviakit` (e sem `rules`
  se não existia), e com `rules` como link o link sobrevive e os arquivos do usuário na pasta-alvo ficam byte-idênticos.
- **SC-003**: `home/CLAUDE.md` ≤ 120 linhas e ≤ 6144 bytes após as mudanças.
- **SC-004**: As 5 skills ECC têm `LICENSE-ECC` idêntico ao original (hash igual) e 0 caracteres CJK na description.
- **SC-005**: `npm test` inteiro verde em Windows e Linux; `repo-hygiene` verde.
- **SC-006** (manual): numa sessão real, editar `.editorconfig` mostra o aviso na tela e a IA o cita no
  relatório; ler um `.cs` carrega a regra C# e ler um `.txt` não.

## Assumptions

- Implementação segue a arquitetura do kit (ESM, `runHook`), não o CommonJS de origem; o comportamento
  observável e os casos de teste são os de origem.
- O Claude Code carrega regras de `~/.claude/rules/` recursivamente (subpasta `deviakit/`) com `paths:` — validado manualmente no outro PC.
- Sem chave de config nova para ligar/desligar os hooks (YAGNI; desligar = desabilitar o plugin).
- O clone do ECC no commit fixado está disponível localmente para a cópia (só markdown; nada é executado).
