# Feature Specification: Fase 5 — Fronteiras

**Feature Branch**: `feat/fases-2-7` (pasta `specs/005-fase-5-fronteiras/`)

**Created**: 2026-11-23

**Status**: Draft

**Input**: Spec de design `docs/specs/2026-11-17-deviakit-design.md` §11 Fase 5 — "Decisão
Graphify (ADR 0001), núcleo `index/flow/impact/impl/route`, adapter dotnet, adapter ts, H8
impact-brief, S3". Seções citadas: §7.1 H8, §7.3 S3, §7.4, §8.1 (inteiro, com ADR 0001 e
aceites), §8.4 (ADR 0002), §13 Q2. Decisões desta fase: `research.md` (D1–D20).

## User Scenarios & Testing *(mandatory)*

### User Story 1 — Grafo mesclado atravessa fronteiras (Priority: P1)

Quem usa o kit roda `deviakit index` num projeto e passa a ter `.deviakit/graph.merged.json`:
cópia do grafo do graphify mais as arestas de fronteira (DI, HTTP, mensageria, config). Com
ele, `graphify path` e `graphify affected` atravessam rota HTTP e registro de DI, sem
reimplementar travessia.

**Why this priority**: é a decisão de arquitetura (ADR 0001) da qual todas as consultas e o H8
dependem.

**Independent Test**: fixture de grafo pequeno + `boundaries.json` de fixture → merge → `path`
cliente→handler passa pela rota; `affected handler` lista o cliente; original byte-idêntico.

**Acceptance Scenarios**:

1. **Given** `cli/test/fixtures/fronteiras/graph.json` e os `boundaries.<lang>.json` de
   fixture, **When** o merge roda, **Then** o grafo mesclado contém o nó `POST /api/receive` e
   arestas `calls` com `context` `http_calls`/`http_served_by` e `_origin: "deviakit"`, e o
   `graph.json` original fica byte-idêntico.
2. **Given** graphify instalado, **When** `graphify path "sendReceive()" "ReceiveController.Post()"
   --graph <mesclado>`, **Then** a saída tem 2 saltos passando por `POST /api/receive`.
3. **Given** graphify instalado, **When** `graphify affected "ReceiveController.Post()"`,
   **Then** a lista contém `sendReceive()`.
4. **Given** graphify ausente, **When** o teste de contrato roda, **Then** ele dá `skip` com
   motivo (CI não falha).
5. **Given** um `boundaries` com `kind` de aresta fora do enum, **When** o núcleo valida,
   **Then** recusa com erro citando o caminho do campo.

---

### User Story 2 — Adapter .NET extrai fronteiras com Roslyn (Priority: P1)

Num projeto ASP.NET Core, o adapter `adapters/dotnet` gera `boundaries.dotnet.json` com
registros de DI (`Add{Singleton,Scoped,Transient}`, `TryAdd*`, `AddHostedService`), rotas
(`[Route]`/`[Http*]` e minimal APIs `Map*`, com DTO de entrada), publish/consume por padrões
configuráveis e leitura de config (`GetSection`/`Configure<T>`).

**Why this priority**: o caso real do usuário é C# no servidor; sem ele não há fronteira.

**Independent Test**: fixture `Acme.Receive` (Controller + DI + Worker + handler) → saída igual
ao snapshot esperado.

**Acceptance Scenarios**:

1. **Given** a fixture, **When** o adapter roda com `--root --config --out`, **Then** a saída
   valida no esquema e contém `di_binds IFileProcessor→FileProcessor` com `lifetime: Scoped` e
   `at: Program.cs:<linha>`.
2. **Given** a fixture, **Then** contém `http_serves ReceiveController.Post → POST /api/receive`
   com `meta.request = Acme.Receive.ReceiveRequest`, e `GET /api/health` do minimal API.
3. **Given** padrões `publish`/`consume` no config da fixture, **Then** contém
   `publishes FileProcessor.ProcessFile → msg:FileConverted` e
   `consumes msg:FileConverted → ConvertedHandler.Handle`.
4. **Given** `dotnet` ausente, **Then** o teste dá `skip`; o `deviakit index` avisa e segue
   com os outros adapters.

---

### User Story 3 — Adapter TS extrai chamadas HTTP com ts-morph (Priority: P1)

Num front TS, o adapter `adapters/ts` gera `boundaries.ts.json` com chamadas
`fetch/axios/<cliente configurado>`, URL literal ou template normalizada, com `confidence`.

**Why this priority**: sem o lado cliente não há ligação server↔client.

**Independent Test**: fixture `acme-web` → snapshot esperado.

**Acceptance Scenarios**:

1. **Given** `fetch('/api/receive', { method: 'POST' })`, **Then** aresta `http_calls` para
   `http:POST /api/receive` com `confidence: exact`.
2. **Given** `` axios.post(`${BASE}/api/receive`, body) ``, **Then** mesma rota com
   `confidence: template`.
3. **Given** `` fetch(`/api/files/${id}`) ``, **Then** rota `http:GET /api/files/{}`.
4. **Given** `fetch(url)` com `url` variável não resolvida, **Then** nenhuma aresta e
   `stats.unresolved` incrementado.

---

### User Story 4 — Consultas `route`, `impl`, `flow`, `impact` (Priority: P2)

A IA (ou o usuário) pergunta, via CLI, quem serve/chama uma rota, quem implementa uma
interface, qual a cadeia ponta a ponta entre dois símbolos e qual o impacto de mexer num
arquivo. Saída ≤ 25 linhas, pt-BR, `--json`.

**Why this priority**: é o ganho de navegação do objetivo §1.2; depende de US1–US3.

**Independent Test**: fixtures .NET + TS indexadas (e graphify gravado/real).

**Acceptance Scenarios** (spec de design §8.1 "Aceites"):

1. **When** `deviakit route POST /api/receive`, **Then** retorna o controller
   (`ReceiveController.Post`), os 2 chamadores TS e o DTO `ReceiveRequest`.
2. **When** `deviakit impl IFileProcessor`, **Then** retorna `FileProcessor`, `Scoped` e
   `Program.cs:<linha>` do registro.
3. **When** `deviakit flow ReceiveController.Post ConvertedHandler.Handle`, **Then** a cadeia tem
   ≥ 1 salto `di_binds` e 1 `publishes` + 1 `consumes`.
4. **When** `deviakit index` é re-rodado sem mudança de arquivo, **Then** termina em < 2 s e não
   reescreve nenhum arquivo (mtime igual).
5. **When** `deviakit impact <arquivo>`, **Then** a saída segue o formato §7.4 (≤ 12 linhas) e
   linha cuja fonte falta some sem erro; índice mais velho que o arquivo → `(desatualizado)`.
6. **When** a consulta é ambígua (2 nós com o mesmo nome), **Then** exit 2 com a lista de
   candidatos; não encontrada → exit 1.

---

### User Story 5 — H8 impact-brief antes da 1ª edição (Priority: P2)

Antes da 1ª edição de um arquivo com impacto na sessão, a IA recebe o resumo de impacto
(§7.4) — chamadores, fronteiras, testes, lições — e decide com contrato e chamadores na mão.

**Why this priority**: é o ganho de assertividade (§1.3) desta fase.

**Independent Test**: payloads gravados de PreToolUse `Edit` + fixture indexada.

**Acceptance Scenarios**:

1. **Given** modo `denyOnce` (default, research D1) e `Foo.cs` com ≥ `minCallers`
   chamadores, **When** a 1ª edição de `Foo.cs` na sessão chega, **Then** o hook responde
   `deny` com o resumo (chamadores corretos) no `permissionDecisionReason`.
2. **When** a 2ª edição do mesmo arquivo na mesma sessão chega, **Then** nada é devolvido
   (libera).
3. **Given** arquivo sem chamadores nem fronteira, **Then** libera em silêncio (sem deny).
4. **Given** modo `additionalContext`, **Then** devolve `hookSpecificOutput.additionalContext`
   com o resumo e não nega.
5. **Given** graphify ausente / `.deviakit` ausente / JSON inválido / timeout, **Then** fail-open
   (libera, linha em `hooks.log`).
6. Latência: sem índice no projeto ≤ 300 ms p95 (alvo da constituição; ver desvio aceito na
   Fase 1); cache frio com índice ≤ 1,5 s.

---

### User Story 6 — Empacotamento: plugins, comandos, skill S3, `init` passo 7 (Priority: P3)

O kit publica `deviakit-dotnet` e `deviakit-ts` no marketplace local; `/dk-flow` e
`/dk-impact` chamam o CLI; a skill S3 `impact-analysis` dá o roteiro de análise; o `deviakit
init` (Fase 4) ganha o passo 7 (`index`) sem editar arquivo da Fase 4; `tests-for` fica
reservado para a Fase 7.

**Independent Test**: testes de estrutura (marketplace, plugin.json, frontmatter) e do passo
com `ctx` falso.

**Acceptance Scenarios**:

1. **Given** `.claude-plugin/marketplace.json`, **Then** lista `deviakit-core`,
   `deviakit-dotnet` e `deviakit-ts` com `source` existente e `plugin.json` válido.
2. **When** `deviakit tests-for x`, **Then** imprime que é da Fase 7 e sai 2.
3. **Given** `ctx.stacks = ['dotnet']` e `ctx.flags.dryRun = true`, **When** o passo `index`
   roda, **Then** devolve `warn` `dry-run` e não escreve nada.

---

### User Story 7 — Validação em projeto real (MANUAL, usuário)

Em um projeto real do usuário, `deviakit flow` de um fluxo conhecido confere com o caminho real
validado pelo usuário (critério de aceite §11 Fase 5).

### Edge Cases

- `graphify-out/graph.json` ausente → `index` gera `boundaries.json` e um grafo mesclado só com
  os nós de fronteira; aviso "rode graphify".
- Fronteira cujo símbolo não existe no grafo (arquivo não indexado) → nó novo `_origin:
  "deviakit"`; contado em `unresolved` no relatório do `index`.
- Projeto em pasta sincronizada (`guards.syncedPaths`) → adapter .NET usa `--artifacts-path`
  em diretório temporário.
- Várias implementações de uma interface → uma aresta `di_binds` por registro; `impl` lista
  todas.
- Rota com prefixo não resolvido / concatenação → `template`/`guess`, marcado `(guess)` em
  toda saída.
- Session id com caracteres de caminho → sanitizado antes de virar nome de arquivo.
- `graphify path` sem caminho dirigido → `flow` diz "sem caminho dirigido" (exit 1).
- Grafo colapsando arestas (não-multigrafo) → tipo do salto vem do `boundaries.json`.
- Saída de `affected`/`path` com formato desconhecido (troca de versão) → erro "formato do
  graphify não reconhecido (versão X)" e o teste de contrato acusa.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O núcleo MUST validar `boundaries*.json` contra o esquema §8.1 (enum fechado de
  `kind` de nó e de aresta, `confidence` obrigatório em `http_calls`), sem dependência npm, e
  publicar o mesmo esquema em `cli/schema/boundaries.schema.json`.
- **FR-002**: `deviakit index [--root <dir>] [--json]` MUST descobrir adapters por
  `adapters/*/adapter.json`, rodar os aplicáveis ao projeto com `--root --config --out`,
  validar, mesclar em `.deviakit/boundaries.json` (juntando rotas server↔client) e gerar
  `.deviakit/graph.merged.json` segundo o ADR 0001, sem tocar `graphify-out/graph.json`.
- **FR-003**: `index` MUST ser incremental: sem mudança nos arquivos de entrada, < 2 s e nenhum
  arquivo reescrito.
- **FR-004**: `deviakit route <método> <path>`, `impl <interface>`, `flow <origem> [<destino>]`
  e `impact <símbolo|arquivo>` MUST ter saída ≤ 25 linhas em pt-BR (impact ≤ 12), `--json`,
  marcar `(guess)` e exit codes 0 (ok) / 1 (não encontrado, sem caminho, fonte ausente) / 2
  (uso inválido, ambíguo).
- **FR-005**: `flow` e `impact` MUST usar `graphify path/affected --graph
  .deviakit/graph.merged.json` (com fallback de `impact` para `graphify-out/graph.json`) e só
  pós-processar a saída.
- **FR-006**: Adapter .NET MUST ser projeto .NET em `adapters/dotnet` com Roslyn
  (`Microsoft.CodeAnalysis.Workspaces.MSBuild` 5.6.0, `Microsoft.Build.Locator` 1.11.2, net8.0)
  extraindo o que §8.1 lista, incluindo `meta.request` do DTO nas rotas.
- **FR-007**: Adapter TS MUST ser Node + `ts-morph` 28.0.0 em `adapters/ts` com `package.json`
  e lockfile próprios, normalizando URL (research D12) e marcando `confidence`.
- **FR-008**: H8 MUST rodar em PreToolUse `Edit|MultiEdit`, 1× por arquivo por sessão (estado
  em `<kitHome>/state/<session_id>.impact.json`), com modo `denyOnce` (default) ou
  `additionalContext`, gate por `minCallers`/fronteira, e fail-open.
- **FR-009**: Skill S3 `impact-analysis` MUST existir no core com o roteiro §7.3 e saída de ≤ 25
  linhas; comandos `/dk-flow` e `/dk-impact` MUST só chamar o CLI.
- **FR-010**: Plugins `deviakit-dotnet` e `deviakit-ts` MUST existir com a estrutura do core e
  constar do `marketplace.json` da raiz.
- **FR-011**: `deviakit init` MUST ganhar o passo `index` (order 70) como arquivo novo em
  `cli/src/init/steps/`, chamando a mesma função do comando.
- **FR-012**: `deviakit tests-for` MUST estar reservado (mensagem "Fase 7", exit 2).
- **FR-013**: ADR 0001 e ADR 0002 MUST existir em `docs/decisions/`.
- **FR-014**: Teste de contrato com o graphify real MUST existir e dar `skip` sem graphify.

### Key Entities

- **Boundaries** (`.deviakit/boundaries.json`, `.deviakit/state/boundaries.<lang>.json`):
  nós (`type|method|route|topic|config`) e arestas tipadas (§8.1). Ver `data-model.md`.
- **Grafo mesclado** (`.deviakit/graph.merged.json`): cópia node-link do graphify + nós/arestas
  de fronteira (ADR 0001).
- **Descritor de adapter** (`adapters/<lang>/adapter.json`).
- **Estado do H8** (`<kitHome>/state/<session_id>.impact.json`) e **cache de impacto**
  (`.deviakit/state/impact-cache.json`); **cache do index** (`.deviakit/state/index-cache.json`).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Os 4 aceites de §8.1 ("Aceites") e o aceite do ADR passam em teste automatizado
  sobre fixtures (o do ADR com graphify real quando presente).
- **SC-002**: `index` sem mudança < 2 s na fixture .NET + TS.
- **SC-003**: H8 entrega o resumo com os chamadores corretos na 1ª edição e nada na 2ª (teste).
- **SC-004**: Em projeto real do usuário, `flow` de um fluxo conhecido confere com o caminho
  validado pelo usuário (MANUAL).
- **SC-005**: `deviakit metrics` da fase comparado ao baseline: Reads/Greps antes da 1ª edição em
  tarefas que cruzam fronteira não sobem (MANUAL, junto do SC-004).

## Assumptions

- Graphify 0.9.65 é a versão de referência (research D2); o pin no manifest é da **Fase 3 T021** (esta fase só confere, T029).
- A Fase 4 entrega o registro de passos do `init` e o shim `bin/deviakit` conforme
  `specs/004-fase-4-contexto-sessao/`; se não existirem ao implementar, a tarefa de integração
  só cria o arquivo de passo e registra a pendência.
- A Fase 3 (H10) é dona do disparo em background do `graphify update`; regenerar o grafo mesclado
  depois disso fica com `deviakit index` (manual, `init`, ou H10 quando a Fase 3 chamar).
- `testmap.json` e `tests-for` são da Fase 7; a linha "testes" do impact-brief só aparece se
  `.deviakit/testmap.json` existir.
- Python/Go adapters estão fora de escopo.
